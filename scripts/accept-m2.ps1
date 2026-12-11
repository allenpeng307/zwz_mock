# Milestone M2 acceptance: exam short code, roster, entry preview, attempt snapshot, question delivery.
. (Join-Path $PSScriptRoot 'pg-paths.ps1')

$ProgressPreference = 'SilentlyContinue'
$BaseUrl = 'http://127.0.0.1:3000/api'
$ExamTitle = 'M2 acceptance exam'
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

$cleanupFile = Join-Path $TmpDir 'accept-m2-cleanup.sql'
@'
set client_min_messages to warning;
delete from "Attempt" where "examId" in (select id from "Exam" where title = 'M2 acceptance exam');
delete from "Exam" where title = 'M2 acceptance exam';
drop table if exists "M2QuestionBackup";
'@ | Set-Content -Path $cleanupFile -Encoding ASCII
& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $cleanupFile | Out-Null

$teacherLogin = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'teacher'; password = 'demo1234' }
Assert-Equal 'teacher login' 201 $teacherLogin.Status
$teacherToken = ($teacherLogin.Content | ConvertFrom-Json).accessToken

$studentLogin = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'stu01'; password = 'demo1234' }
Assert-Equal 'student login' 201 $studentLogin.Status
$studentToken = ($studentLogin.Content | ConvertFrom-Json).accessToken

$otherLogin = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'stu02'; password = 'demo1234' }
$otherToken = ($otherLogin.Content | ConvertFrom-Json).accessToken

Write-Host ''
Write-Host 'Draft exam has no short code' -ForegroundColor Cyan
$created = Invoke-Api -Method POST -Path '/exams' -Body @{ title = $ExamTitle } -Token $teacherToken
Assert-Equal 'create exam' 201 $created.Status
$createdBody = $created.Content | ConvertFrom-Json
$examId = $createdBody.id
Assert-Equal 'draft exam code' '' $createdBody.code
Assert-Equal 'draft exam roster count' 0 $createdBody.rosterCount

Write-Host ''
Write-Host 'Ready issues short code' -ForegroundColor Cyan
$questionList = Invoke-Api -Method GET -Path '/questions?status=ACTIVE&pageSize=3' -Token $teacherToken
$questionIds = @(($questionList.Content | ConvertFrom-Json).items | ForEach-Object { $_.id })
Assert-Equal 'active questions available' 3 $questionIds.Count

$draft = @{
    title    = $ExamTitle
    sections = @(
        @{
            sectionKey = 'section-1'
            title      = 'Reading & Writing'
            modules    = @(
                @{
                    moduleKey   = 'module-1'
                    title       = 'Module 1'
                    durationSec = 300
                    allowReview = $false
                    questionIds = $questionIds
                }
            )
        }
    )
}
$saved = Invoke-Api -Method PUT -Path "/exams/$examId" -Body $draft -Token $teacherToken
Assert-Equal 'save draft' 200 $saved.Status

$ready = Invoke-Api -Method POST -Path "/exams/$examId/ready" -Token $teacherToken
$readyBody = $ready.Content | ConvertFrom-Json
Assert-Equal 'ready exam' 201 $ready.Status
Assert-Equal 'ready exam status' 'READY' $readyBody.status
Assert-Equal 'short code length' 6 $readyBody.code.Length
$code = $readyBody.code

Write-Host ''
Write-Host 'Roster import' -ForegroundColor Cyan
$roster = Invoke-Api -Method POST -Path "/exams/$examId/roster" -Body @{ usernames = @('stu01', 'stu99') } -Token $teacherToken
$rosterBody = $roster.Content | ConvertFrom-Json
Assert-Equal 'roster import added' 1 $rosterBody.added
Assert-Equal 'roster import not found' 'stu99' ($rosterBody.notFound -join ',')

$rosterAgain = Invoke-Api -Method POST -Path "/exams/$examId/roster" -Body @{ usernames = @('stu01') } -Token $teacherToken
Assert-Equal 'roster import is idempotent' 1 (($rosterAgain.Content | ConvertFrom-Json).skipped)

Write-Host ''
Write-Host 'Student entry preview' -ForegroundColor Cyan
$preview = Invoke-Api -Method GET -Path "/student/exam/$($code.ToLower())" -Token $studentToken
$previewBody = $preview.Content | ConvertFrom-Json
Assert-Equal 'preview with lowercase code' 200 $preview.Status
Assert-Equal 'preview exam title' $ExamTitle $previewBody.examTitle
Assert-Equal 'preview in roster' 'True' $previewBody.iAmInRoster
Assert-Equal 'preview can join' 'True' $previewBody.canJoinNow
Assert-Equal 'preview block reason' '' $previewBody.joinBlockedReason
Assert-Equal 'preview question count' 3 $previewBody.questionCount

$unknownCode = Invoke-Api -Method GET -Path '/student/exam/ZZZZZZ' -Token $studentToken
Assert-Equal 'unknown code rejected' 404 $unknownCode.Status

Write-Host ''
Write-Host 'Join and question delivery' -ForegroundColor Cyan
$join = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $code } -Token $studentToken
$joinBody = $join.Content | ConvertFrom-Json
Assert-Equal 'join exam' 201 $join.Status
Assert-Equal 'join not resumed' 'False' $joinBody.resumed
$attemptId = $joinBody.attemptId

$joinAgain = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $code } -Token $studentToken
$joinAgainBody = $joinAgain.Content | ConvertFrom-Json
Assert-Equal 'join is resumed on second call' 'True' $joinAgainBody.resumed
Assert-Equal 'resume returns same attempt' $attemptId $joinAgainBody.attemptId

$questions = Invoke-Api -Method GET -Path "/attempts/$attemptId/questions" -Token $studentToken
Assert-Equal 'questions status' 200 $questions.Status
Assert-Equal 'no correct key in response' 'False' ($questions.Content -match '"correct"')
Assert-Equal 'no explanation key in response' 'False' ($questions.Content -match 'explanationHtml')
Assert-Equal 'question payload has choices' 'True' ($questions.Content -match '"choices"')

$otherRead = Invoke-Api -Method GET -Path "/attempts/$attemptId/questions" -Token $otherToken
Assert-Equal 'other student cannot read attempt' 403 $otherRead.Status

$teacherRead = Invoke-Api -Method GET -Path "/attempts/$attemptId/questions" -Token $teacherToken
Assert-Equal 'teacher cannot use student question endpoint' 403 $teacherRead.Status

Write-Host ''
Write-Host 'Snapshot immunity' -ForegroundColor Cyan
$questionsBody = $questions.Content | ConvertFrom-Json
$firstQuestionId = $questionsBody.sections[0].modules[0].questionIds[0]
$beforeStem = $questionsBody.questions.$firstQuestionId.stemHtml

$mutateFile = Join-Path $TmpDir 'accept-m2-mutate.sql'
@"
set client_min_messages to warning;
drop table if exists "M2QuestionBackup";
create table "M2QuestionBackup" as select id, "stemHtml", "stemPlain" from "Question" where id = '$firstQuestionId';
update "Question" set "stemHtml" = '<p>MUTATED-STEM</p>', "stemPlain" = 'MUTATED-STEM' where id = '$firstQuestionId';
"@ | Set-Content -Path $mutateFile -Encoding ASCII
& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $mutateFile | Out-Null

$afterMutation = Invoke-Api -Method GET -Path "/attempts/$attemptId/questions" -Token $studentToken
$afterMutationBody = $afterMutation.Content | ConvertFrom-Json
$afterStem = $afterMutationBody.questions.$firstQuestionId.stemHtml
Assert-Equal 'student stem unchanged after question edit' $beforeStem $afterStem
Assert-Equal 'mutated text not delivered' 'False' ($afterMutation.Content -match 'MUTATED-STEM')

$restoreFile = Join-Path $TmpDir 'accept-m2-restore.sql'
@'
set client_min_messages to warning;
update "Question" q set "stemHtml" = b."stemHtml", "stemPlain" = b."stemPlain"
from "M2QuestionBackup" b where q.id = b.id;
drop table "M2QuestionBackup";
'@ | Set-Content -Path $restoreFile -Encoding ASCII
& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $restoreFile | Out-Null

Write-Host ''
Write-Host 'Attempt list and snapshot rows' -ForegroundColor Cyan
$attemptList = Invoke-Api -Method GET -Path "/exams/$examId/attempts" -Token $teacherToken
$attemptListBody = $attemptList.Content | ConvertFrom-Json
Assert-Equal 'exam attempt count' 1 (@($attemptListBody.items).Count)
Assert-Equal 'attempt status in progress' 'IN_PROGRESS' $attemptListBody.items[0].status

$snapshotFile = Join-Path $TmpDir 'accept-m2-snapshot.sql'
"select (snapshot::text like '%""correct""%')::text from ""Attempt"" where id = '$attemptId';" |
    Set-Content -Path $snapshotFile -Encoding ASCII
$snapshotHasCorrect = (& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -tAf $snapshotFile).Trim()
Assert-Equal 'snapshot contains correct answer' 'true' $snapshotHasCorrect

$stateFile = Join-Path $TmpDir 'accept-m2-states.sql'
"select count(*)::text from ""AttemptModuleState"" where ""attemptId"" = '$attemptId';" |
    Set-Content -Path $stateFile -Encoding ASCII
$stateCount = (& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -tAf $stateFile).Trim()
Assert-Equal 'module states created' 1 $stateCount

Write-Host ''
Write-Host 'Lazy module settlement' -ForegroundColor Cyan
$expireFile = Join-Path $TmpDir 'accept-m2-expire.sql'
"update ""AttemptModuleState"" set status = 'ACTIVE', ""deadlineEpoch"" = (extract(epoch from now()) * 1000 - 60000)::bigint where ""attemptId"" = '$attemptId';" |
    Set-Content -Path $expireFile -Encoding ASCII
& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $expireFile | Out-Null

$settled = Invoke-Api -Method GET -Path "/attempts/$attemptId/questions" -Token $studentToken
$settledBody = $settled.Content | ConvertFrom-Json
$settledState = $settledBody.moduleStates | Select-Object -First 1
Assert-Equal 'expired module settled on read' 'SUBMITTED' $settledState.status
Assert-Equal 'expired module has submitted time' 'True' ($null -ne $settledState.submittedAtMs)

Write-Host ''
Write-Host 'Submitted attempt is closed' -ForegroundColor Cyan
$submitFile = Join-Path $TmpDir 'accept-m2-submit.sql'
"update ""Attempt"" set status = 'SUBMITTED', ""submittedAt"" = now() where id = '$attemptId';" |
    Set-Content -Path $submitFile -Encoding ASCII
& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $submitFile | Out-Null

$rejoin = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $code } -Token $studentToken
Assert-Equal 'rejoin after submit rejected' 409 $rejoin.Status

$previewAfterSubmit = Invoke-Api -Method GET -Path "/student/exam/$code" -Token $studentToken
$previewAfterBody = $previewAfterSubmit.Content | ConvertFrom-Json
Assert-Equal 'preview blocked after submit' 'False' $previewAfterBody.canJoinNow

& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $cleanupFile | Out-Null

Write-Host ''
if ($failures.Count -gt 0) {
    throw "M2 acceptance failed: $($failures.Count) check(s) did not pass"
}

Write-Host 'M2 acceptance passed' -ForegroundColor Green
