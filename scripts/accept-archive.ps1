# Archive and delete acceptance: hard delete without attempts, archive when attempts exist.
. (Join-Path $PSScriptRoot 'pg-paths.ps1')

$ProgressPreference = 'SilentlyContinue'
$BaseUrl = 'http://127.0.0.1:3000/api'
$failures = New-Object System.Collections.Generic.List[string]

function Invoke-Api {
    param(
        [string]$Method,
        [string]$Path,
        $Body = $null,
        [string]$Token = ''
    )
    $headers = @{}
    if ($Token) { $headers['Authorization'] = "Bearer $Token" }
    $params = @{ Uri = "$BaseUrl$Path"; Method = $Method; Headers = $headers; UseBasicParsing = $true }
    if ($null -ne $Body) {
        $json = $Body | ConvertTo-Json -Depth 10 -Compress
        $params['ContentType'] = 'application/json; charset=utf-8'
        $params['Body'] = [System.Text.Encoding]::UTF8.GetBytes($json)
    }
    try {
        $response = Invoke-WebRequest @params
        return [pscustomobject]@{ Status = [int]$response.StatusCode; Content = $response.Content }
    }
    catch {
        $response = $_.Exception.Response
        if (-not $response) { throw }
        $bodyText = $_.ErrorDetails.Message
        if (-not $bodyText) {
            $reader = New-Object IO.StreamReader($response.GetResponseStream(), [System.Text.Encoding]::UTF8)
            $bodyText = $reader.ReadToEnd()
        }
        return [pscustomobject]@{ Status = [int]$response.StatusCode; Content = $bodyText }
    }
}

function Assert-Equal {
    param([string]$Label, $Expected, $Actual)
    if ([string]$Expected -ne [string]$Actual) {
        $failures.Add("$Label expected [$Expected] but got [$Actual]")
        Write-Host "FAIL $Label -> $Actual" -ForegroundColor Red
    }
    else {
        Write-Host "PASS $Label -> $Actual"
    }
}

$psql = Join-Path $PgHome 'bin\psql.exe'
$cleanupFile = Join-Path $TmpDir 'accept-archive-cleanup.sql'
@'
set client_min_messages to warning;
delete from "Attempt" where "examId" in (select id from "Exam" where title like 'Archive acceptance%');
delete from "Exam" where title like 'Archive acceptance%';
delete from "Question" where "sourceNote" = 'Archive acceptance run';
'@ | Set-Content -Path $cleanupFile -Encoding ASCII
& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $cleanupFile | Out-Null

$teacherLogin = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'teacher'; password = 'demo1234' }
Assert-Equal 'teacher login' 201 $teacherLogin.Status
$teacherToken = ($teacherLogin.Content | ConvertFrom-Json).accessToken
$adminLogin = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'admin'; password = 'demo1234' }
Assert-Equal 'admin login' 201 $adminLogin.Status
$adminToken = ($adminLogin.Content | ConvertFrom-Json).accessToken

$studentLogin = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'stu01'; password = 'demo1234' }
Assert-Equal 'student login' 201 $studentLogin.Status
$studentToken = ($studentLogin.Content | ConvertFrom-Json).accessToken

$questionIds = @()
foreach ($index in 1..2) {
    $created = Invoke-Api -Method POST -Path '/questions' -Body @{
        type        = 'SINGLE_CHOICE'
        status      = 'ACTIVE'
        stemHtml    = "<p>Archive question $index</p>"
        choices     = @(
            @{ key = 'A'; html = 'first' },
            @{ key = 'B'; html = 'second' },
            @{ key = 'C'; html = 'third' },
            @{ key = 'D'; html = 'fourth' }
        )
        answerKey   = @{ type = 'single_choice'; correct = 'A' }
        skillDomain = 'RW_INFORMATION_AND_IDEAS'
        sourceNote  = 'Archive acceptance run'
    } -Token $adminToken
    $questionIds += ($created.Content | ConvertFrom-Json).id
}

function Build-Exam {
    param([string]$Title, [string]$Token)
    $exam = Invoke-Api -Method POST -Path '/exams' -Body @{ title = $Title } -Token $Token
    $examId = ($exam.Content | ConvertFrom-Json).id
    $draft = @{
        title    = $Title
        sections = @(
            @{
                sectionKey = 's1'
                title      = 'Reading and Writing'
                modules    = @(
                    @{ moduleKey = 'm1'; title = 'Module 1'; durationSec = 600; allowReview = $true; questionIds = $questionIds }
                )
            }
        )
    }
    Invoke-Api -Method PUT -Path "/exams/$examId" -Body $draft -Token $Token | Out-Null
    $ready = Invoke-Api -Method POST -Path "/exams/$examId/ready" -Token $Token
    $code = ($ready.Content | ConvertFrom-Json).code
    Invoke-Api -Method POST -Path "/exams/$examId/roster" -Body @{ usernames = @('stu01') } -Token $Token | Out-Null
    return [pscustomobject]@{ Id = $examId; Code = $code }
}

Write-Host ''
Write-Host 'Delete an exam without attempts' -ForegroundColor Cyan
$deletable = Build-Exam -Title 'Archive acceptance delete' -Token $teacherToken
$deleted = Invoke-Api -Method DELETE -Path "/exams/$($deletable.Id)" -Token $teacherToken
Assert-Equal 'delete without attempts' 200 $deleted.Status
Assert-Equal 'delete returns id' $deletable.Id (($deleted.Content | ConvertFrom-Json).id)
Assert-Equal 'deleted exam is gone' 404 (Invoke-Api -Method GET -Path "/exams/$($deletable.Id)" -Token $teacherToken).Status

$ghostFile = Join-Path $TmpDir 'accept-archive-ghost.sql'
@"
select (select count(*) from "ExamSection" where "examId" = '$($deletable.Id)')::text
     || ',' || (select count(*) from "ExamRoster" where "examId" = '$($deletable.Id)')::text
     || ',' || (select count(*) from "ExamModuleQuestion" where "moduleId" not in (select id from "ExamModule"))::text;
"@ | Set-Content -Path $ghostFile -Encoding ASCII
$ghostRows = @(& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -tAf $ghostFile | ForEach-Object { $_.Trim() })
Assert-Equal 'no leftover sections, roster or orphan questions' '0,0,0' $ghostRows[0]

Write-Host ''
Write-Host 'Archive an exam with attempts' -ForegroundColor Cyan
$kept = Build-Exam -Title 'Archive acceptance keep' -Token $teacherToken
$join = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $kept.Code } -Token $studentToken
Assert-Equal 'student joins' 201 $join.Status

$blockedDelete = Invoke-Api -Method DELETE -Path "/exams/$($kept.Id)" -Token $teacherToken
Assert-Equal 'delete with attempts is refused' 409 $blockedDelete.Status
Assert-Equal 'delete refusal code' 'EXAM_HAS_ATTEMPTS' (($blockedDelete.Content | ConvertFrom-Json).code)

$archived = Invoke-Api -Method POST -Path "/exams/$($kept.Id)/archive" -Token $teacherToken
$archivedBody = $archived.Content | ConvertFrom-Json
Assert-Equal 'archive status' 201 $archived.Status
Assert-Equal 'archive timestamp set' 'True' ($null -ne $archivedBody.archivedAt)

$listDefault = (Invoke-Api -Method GET -Path '/exams' -Token $teacherToken).Content | ConvertFrom-Json
$listArchived = (Invoke-Api -Method GET -Path '/exams?archived=1' -Token $teacherToken).Content | ConvertFrom-Json
Assert-Equal 'archived hidden from default list' '0' (@($listDefault.items | Where-Object { $_.id -eq $kept.Id }).Count)
Assert-Equal 'archived listed under archived=1' '1' (@($listArchived.items | Where-Object { $_.id -eq $kept.Id }).Count)

$joinBlocked = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $kept.Code } -Token $studentToken
Assert-Equal 'student cannot join archived exam' 409 $joinBlocked.Status
Assert-Equal 'join refusal code' 'EXAM_ARCHIVED' (($joinBlocked.Content | ConvertFrom-Json).code)

$preview = (Invoke-Api -Method GET -Path "/student/exam/$($kept.Code)" -Token $studentToken).Content | ConvertFrom-Json
Assert-Equal 'preview blocks join' 'False' $preview.canJoinNow
Assert-Equal 'preview explains archive' '本套题已归档，请联系老师' $preview.joinBlockedReason

$saveBlocked = Invoke-Api -Method PUT -Path "/exams/$($kept.Id)" -Body @{
    title    = 'Archive acceptance keep'
    sections = @(
        @{ sectionKey = 's1'; title = 'Reading and Writing'; modules = @(
            @{ moduleKey = 'm1'; title = 'Module 1'; durationSec = 600; allowReview = $true; questionIds = $questionIds }
        ) }
    )
} -Token $teacherToken
Assert-Equal 'save blocked when archived' 409 $saveBlocked.Status
Assert-Equal 'save refusal code' 'EXAM_ARCHIVED' (($saveBlocked.Content | ConvertFrom-Json).code)

$rosterBlocked = Invoke-Api -Method POST -Path "/exams/$($kept.Id)/roster" -Body @{ usernames = @('stu02') } -Token $teacherToken
Assert-Equal 'roster import blocked when archived' 409 $rosterBlocked.Status

$attemptsVisible = Invoke-Api -Method GET -Path "/exams/$($kept.Id)/attempts" -Token $teacherToken
Assert-Equal 'attempts still readable when archived' 200 $attemptsVisible.Status

$restored = Invoke-Api -Method POST -Path "/exams/$($kept.Id)/restore" -Token $teacherToken
$restoredBody = $restored.Content | ConvertFrom-Json
Assert-Equal 'restore status' 201 $restored.Status
Assert-Equal 'restore clears timestamp' 'True' ($null -eq $restoredBody.archivedAt)

$rejoined = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $kept.Code } -Token $studentToken
$rejoinedBody = $rejoined.Content | ConvertFrom-Json
Assert-Equal 'student can join after restore' 201 $rejoined.Status
Assert-Equal 'restore reuses existing attempt' 'True' $rejoinedBody.resumed

& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $cleanupFile | Out-Null

Write-Host ''
if ($failures.Count -gt 0) {
    throw "Archive acceptance failed: $($failures.Count) check(s) did not pass"
}

Write-Host 'Archive acceptance passed' -ForegroundColor Green
