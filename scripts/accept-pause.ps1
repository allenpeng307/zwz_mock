# Pause-on-exit acceptance: default paused timing, strict timing, expired module guard.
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

function Assert-Between {
    param([string]$Label, [long]$Minimum, [long]$Maximum, $Actual)
    $value = [long]$Actual
    if ($value -lt $Minimum -or $value -gt $Maximum) {
        $failures.Add("$Label expected between $Minimum and $Maximum but got $value")
        Write-Host "FAIL $Label -> $value" -ForegroundColor Red
    }
    else {
        Write-Host "PASS $Label -> $value"
    }
}

$psql = Join-Path $PgHome 'bin\psql.exe'
$cleanupFile = Join-Path $TmpDir 'accept-pause-cleanup.sql'
@'
set client_min_messages to warning;
delete from "Attempt" where "examId" in (select id from "Exam" where title in ('Pause acceptance exam', 'Strict acceptance exam'));
delete from "Exam" where title in ('Pause acceptance exam', 'Strict acceptance exam');
delete from "Question" where "sourceNote" = 'Pause acceptance run';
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

$question = Invoke-Api -Method POST -Path '/questions' -Body @{
    type            = 'SINGLE_CHOICE'
    status          = 'ACTIVE'
    passageHtml     = '<p>pause test passage</p>'
    stemHtml        = '<p>pause test question</p>'
    choices         = @(
        @{ key = 'A'; html = 'a' },
        @{ key = 'B'; html = 'b' },
        @{ key = 'C'; html = 'c' },
        @{ key = 'D'; html = 'd' }
    )
    answerKey       = @{ type = 'single_choice'; correct = 'B' }
    explanationHtml = '<p>pause test explanation</p>'
    skillDomain     = 'RW_INFORMATION_AND_IDEAS'
    sourceNote      = 'Pause acceptance run'
} -Token $adminToken
$questionId = ($question.Content | ConvertFrom-Json).id
Assert-Equal 'create question' 201 $question.Status

function New-PauseExam {
    param([string]$Title, [bool]$PauseOnExit)
    $exam = Invoke-Api -Method POST -Path '/exams' -Body @{ title = $Title } -Token $teacherToken
    $examId = ($exam.Content | ConvertFrom-Json).id
    $draft = @{
        title       = $Title
        pauseOnExit = $PauseOnExit
        sections    = @(
            @{
                sectionKey = 's1'
                title      = 'Reading and Writing'
                modules    = @(
                    @{ moduleKey = 'm1'; title = 'Module 1'; durationSec = 60; allowReview = $true; questionIds = @($questionId) }
                )
            }
        )
    }
    $saved = Invoke-Api -Method PUT -Path "/exams/$examId" -Body $draft -Token $teacherToken
    Assert-Equal "$Title save status" 200 $saved.Status
    $ready = Invoke-Api -Method POST -Path "/exams/$examId/ready" -Token $teacherToken
    Assert-Equal "$Title ready status" 201 $ready.Status
    $code = ($ready.Content | ConvertFrom-Json).code
    $roster = Invoke-Api -Method POST -Path "/exams/$examId/roster" -Body @{ usernames = @('stu01') } -Token $teacherToken
    Assert-Equal "$Title roster" 1 (($roster.Content | ConvertFrom-Json).added)
    $join = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $code } -Token $studentToken
    $attemptId = ($join.Content | ConvertFrom-Json).attemptId
    $questions = Invoke-Api -Method GET -Path "/attempts/$attemptId/questions" -Token $studentToken
    $moduleId = ($questions.Content | ConvertFrom-Json).sections[0].modules[0].id
    $start = Invoke-Api -Method POST -Path "/attempts/$attemptId/modules/$moduleId/start" -Token $studentToken
    Assert-Equal "$Title start module" 201 $start.Status
    return [pscustomobject]@{
        ExamId    = $examId
        AttemptId = $attemptId
        ModuleId  = $moduleId
        Deadline  = ($start.Content | ConvertFrom-Json).deadlineEpochMs
    }
}

Write-Host ''
Write-Host 'Default pause exam' -ForegroundColor Cyan
$pauseExam = New-PauseExam -Title 'Pause acceptance exam' -PauseOnExit $true
$detail = Invoke-Api -Method GET -Path "/exams/$($pauseExam.ExamId)" -Token $teacherToken
$detailBody = $detail.Content | ConvertFrom-Json
Assert-Equal 'pause exam detail flag' 'True' $detailBody.pauseOnExit
Assert-Equal 'pause exam draft flag' 'True' $detailBody.draft.pauseOnExit

$pauseResponse = Invoke-Api -Method POST -Path "/attempts/$($pauseExam.AttemptId)/pause" -Token $studentToken
Assert-Equal 'pause accepted' 201 $pauseResponse.Status
Assert-Equal 'pause result' 'True' ($pauseResponse.Content | ConvertFrom-Json).paused
Start-Sleep -Milliseconds 3200

$afterResume = Invoke-Api -Method GET -Path "/attempts/$($pauseExam.AttemptId)/questions" -Token $studentToken
$afterBody = $afterResume.Content | ConvertFrom-Json
$afterState = @($afterBody.moduleStates)[0]
Assert-Equal 'module still active after pause' 'ACTIVE' $afterState.status
$extension = [long]$afterState.deadlineEpochMs - [long]$pauseExam.Deadline
Assert-Between 'deadline extended by pause duration' 2500 5000 $extension

$pausedAtQuery = Join-Path $TmpDir 'accept-pause-state.sql'
"select coalesce((""pausedAt"")::text, 'null') from ""AttemptModuleState"" where ""attemptId"" = '$($pauseExam.AttemptId)' and ""moduleId"" = '$($pauseExam.ModuleId)';" | Set-Content -Path $pausedAtQuery -Encoding ASCII
$pausedAt = (& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -tAf $pausedAtQuery).Trim()
Assert-Equal 'pausedAt cleared after resume' 'null' $pausedAt

Write-Host ''
Write-Host 'Strict timing exam' -ForegroundColor Cyan
$strictExam = New-PauseExam -Title 'Strict acceptance exam' -PauseOnExit $false
$strictDetail = (Invoke-Api -Method GET -Path "/exams/$($strictExam.ExamId)" -Token $teacherToken).Content | ConvertFrom-Json
Assert-Equal 'strict exam detail flag' 'False' $strictDetail.pauseOnExit
Assert-Equal 'strict exam draft flag' 'False' $strictDetail.draft.pauseOnExit

$strictPause = Invoke-Api -Method POST -Path "/attempts/$($strictExam.AttemptId)/pause" -Token $studentToken
Assert-Equal 'strict pause result' 'False' ($strictPause.Content | ConvertFrom-Json).paused
Start-Sleep -Milliseconds 1200
$strictQuestions = (Invoke-Api -Method GET -Path "/attempts/$($strictExam.AttemptId)/questions" -Token $studentToken).Content | ConvertFrom-Json
$strictState = @($strictQuestions.moduleStates)[0]
Assert-Equal 'strict deadline unchanged' ([long]$strictExam.Deadline) ([long]$strictState.deadlineEpochMs)
$strictPausedAtQuery = Join-Path $TmpDir 'accept-pause-strict-state.sql'
"select coalesce((""pausedAt"")::text, 'null') from ""AttemptModuleState"" where ""attemptId"" = '$($strictExam.AttemptId)' and ""moduleId"" = '$($strictExam.ModuleId)';" | Set-Content -Path $strictPausedAtQuery -Encoding ASCII
$strictPausedAt = (& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -tAf $strictPausedAtQuery).Trim()
Assert-Equal 'strict pausedAt never set' 'null' $strictPausedAt

Write-Host ''
Write-Host 'Expired module is not revived' -ForegroundColor Cyan
$nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$expireFile = Join-Path $TmpDir 'accept-pause-expire.sql'
"update ""AttemptModuleState"" set ""deadlineEpoch"" = $($nowMs - 1000) where ""attemptId"" = '$($pauseExam.AttemptId)' and ""moduleId"" = '$($pauseExam.ModuleId)';" | Set-Content -Path $expireFile -Encoding ASCII
& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $expireFile | Out-Null
$latePause = Invoke-Api -Method POST -Path "/attempts/$($pauseExam.AttemptId)/pause" -Token $studentToken
Assert-Equal 'pause rejected after deadline' 'False' ($latePause.Content | ConvertFrom-Json).paused
$expiredQuestions = (Invoke-Api -Method GET -Path "/attempts/$($pauseExam.AttemptId)/questions" -Token $studentToken).Content | ConvertFrom-Json
$expiredState = @($expiredQuestions.moduleStates)[0]
Assert-Equal 'expired module settled' 'SUBMITTED' $expiredState.status

& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $cleanupFile | Out-Null

Write-Host ''
if ($failures.Count -gt 0) {
    throw "Pause acceptance failed: $($failures.Count) check(s) did not pass"
}

Write-Host 'Pause acceptance passed' -ForegroundColor Green
