# Milestone M3 acceptance: module timers, progress saving, event ingestion, submit idempotency and grading.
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
$cleanupFile = Join-Path $TmpDir 'accept-m3-cleanup.sql'
@'
set client_min_messages to warning;
delete from "Attempt" where "examId" in (select id from "Exam" where title = 'M3 acceptance exam');
delete from "Exam" where title = 'M3 acceptance exam';
delete from "Question" where "sourceNote" = 'M3 acceptance run';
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

Write-Host ''
Write-Host 'Exam setup' -ForegroundColor Cyan
$correctKeys = @('B', 'C', 'C', 'D', 'B')
$questionIds = @()
for ($index = 0; $index -lt $correctKeys.Count; $index++) {
    $body = @{
        type        = 'SINGLE_CHOICE'
        status      = 'ACTIVE'
        stemHtml    = "<p>M3 question $($index + 1)</p>"
        choices     = @(
            @{ key = 'A'; html = 'first' },
            @{ key = 'B'; html = 'second' },
            @{ key = 'C'; html = 'third' },
            @{ key = 'D'; html = 'fourth' }
        )
        answerKey   = @{ type = 'single_choice'; correct = $correctKeys[$index] }
        skillDomain = if ($index -lt 3) { 'RW_INFORMATION_AND_IDEAS' } else { 'MATH_ALGEBRA' }
        sourceNote  = 'M3 acceptance run'
    }
    $created = Invoke-Api -Method POST -Path '/questions' -Body $body -Token $adminToken
    Assert-Equal "create question $($index + 1)" 201 $created.Status
    $questionIds += ($created.Content | ConvertFrom-Json).id
}

$exam = Invoke-Api -Method POST -Path '/exams' -Body @{ title = 'M3 acceptance exam' } -Token $teacherToken
$examId = ($exam.Content | ConvertFrom-Json).id
Assert-Equal 'create exam' 201 $exam.Status

$draft = @{
    title    = 'M3 acceptance exam'
    sections = @(
        @{
            sectionKey = 's1'
            title      = 'Reading and Writing'
            modules    = @(
                @{ moduleKey = 'm1'; title = 'Module 1'; durationSec = 60; allowReview = $true; questionIds = @($questionIds[0], $questionIds[1], $questionIds[2]) }
            )
        },
        @{
            sectionKey = 's2'
            title      = 'Math'
            modules    = @(
                @{ moduleKey = 'm2'; title = 'Module 2'; durationSec = 60; allowReview = $false; questionIds = @($questionIds[3], $questionIds[4]) }
            )
        }
    )
}

$saved = Invoke-Api -Method PUT -Path "/exams/$examId" -Body $draft -Token $teacherToken
Assert-Equal 'save draft' 200 $saved.Status
$ready = Invoke-Api -Method POST -Path "/exams/$examId/ready" -Token $teacherToken
$readyBody = $ready.Content | ConvertFrom-Json
Assert-Equal 'exam ready' 201 $ready.Status
$code = $readyBody.code

$roster = Invoke-Api -Method POST -Path "/exams/$examId/roster" -Body @{ usernames = @('stu01') } -Token $teacherToken
Assert-Equal 'roster import' 1 (($roster.Content | ConvertFrom-Json).added)

$join = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $code } -Token $studentToken
$attemptId = ($join.Content | ConvertFrom-Json).attemptId
Assert-Equal 'join exam' 201 $join.Status

Write-Host ''
Write-Host 'Module timers' -ForegroundColor Cyan
$questions = Invoke-Api -Method GET -Path "/attempts/$attemptId/questions" -Token $studentToken
$questionsBody = $questions.Content | ConvertFrom-Json
Assert-Equal 'questions status' 200 $questions.Status
Assert-Equal 'module state count' 2 (@($questionsBody.moduleStates).Count)
Assert-Equal 'answers initially empty' 0 (@($questionsBody.answers).Count)
$module1Id = $questionsBody.sections[0].modules[0].id
$module2Id = $questionsBody.sections[1].modules[0].id
Assert-Equal 'module states pending' 'PENDING' (($questionsBody.moduleStates | Where-Object { $_.moduleId -eq $module1Id }).status)

$start1 = Invoke-Api -Method POST -Path "/attempts/$attemptId/modules/$module1Id/start" -Token $studentToken
$start1Body = $start1.Content | ConvertFrom-Json
Assert-Equal 'start module 1' 201 $start1.Status
Assert-Equal 'module 1 active' 'ACTIVE' $start1Body.status
$nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$deadlineDelta = [math]::Abs($start1Body.deadlineEpochMs - ($nowMs + 60000))
Assert-Equal 'module 1 deadline is 60s out' 'True' ($deadlineDelta -lt 5000)

$startAgain = Invoke-Api -Method POST -Path "/attempts/$attemptId/modules/$module1Id/start" -Token $studentToken
Assert-Equal 'start module is idempotent' $start1Body.deadlineEpochMs (($startAgain.Content | ConvertFrom-Json).deadlineEpochMs)

$startSkipped = Invoke-Api -Method POST -Path "/attempts/$attemptId/modules/$module2Id/start" -Token $studentToken
Assert-Equal 'cannot skip module' 409 $startSkipped.Status
Assert-Equal 'skip error code' 'MODULE_ORDER_VIOLATION' (($startSkipped.Content | ConvertFrom-Json).code)

Write-Host ''
Write-Host 'Progress saving' -ForegroundColor Cyan
$progress = Invoke-Api -Method PUT -Path "/attempts/$attemptId/progress" -Body @{
    moduleId = $module1Id
    answers  = @(
        @{ questionId = $questionIds[0]; choiceKey = 'A'; flagged = $false; changeCount = 1 },
        @{ questionId = $questionIds[1]; choiceKey = 'B'; flagged = $true; changeCount = 2 }
    )
} -Token $studentToken
Assert-Equal 'save progress' 200 $progress.Status
Assert-Equal 'progress ack has server time' 'True' ((($progress.Content | ConvertFrom-Json).serverNowMs) -gt 0)

$reread = Invoke-Api -Method GET -Path "/attempts/$attemptId/questions" -Token $studentToken
$rereadBody = $reread.Content | ConvertFrom-Json
Assert-Equal 'answers persisted' 2 (@($rereadBody.answers).Count)
$answer1 = $rereadBody.answers | Where-Object { $_.questionId -eq $questionIds[0] }
Assert-Equal 'answer choice persisted' 'A' $answer1.choiceKey
Assert-Equal 'change count persisted' 1 $answer1.changeCount
$answer2 = $rereadBody.answers | Where-Object { $_.questionId -eq $questionIds[1] }
Assert-Equal 'flag persisted' 'True' $answer2.flagged

$unknownAnswer = Invoke-Api -Method PUT -Path "/attempts/$attemptId/progress" -Body @{
    moduleId = $module1Id
    answers  = @(
        @{ questionId = 'not-in-this-exam'; choiceKey = 'A'; flagged = $false; changeCount = 1 }
    )
} -Token $studentToken
Assert-Equal 'reject foreign question in progress' 400 $unknownAnswer.Status

Write-Host ''
Write-Host 'Event ingestion' -ForegroundColor Cyan
$events = Invoke-Api -Method POST -Path "/attempts/$attemptId/events" -Body @{
    events = @(
        @{ seq = 1; type = 'module_start'; moduleId = $module1Id; clientElapsedMs = 1200 },
        @{ seq = 2; type = 'question_view'; moduleId = $module1Id; questionId = $questionIds[0]; payload = @{ dwellMs = 20000 } },
        @{ seq = 3; type = 'answer_change'; moduleId = $module1Id; questionId = $questionIds[0]; payload = @{ from = $null; to = 'A' } }
    )
} -Token $studentToken
Assert-Equal 'append events' 201 $events.Status
Assert-Equal 'accepted events' 3 (($events.Content | ConvertFrom-Json).accepted)

$duplicated = Invoke-Api -Method POST -Path "/attempts/$attemptId/events" -Body @{
    events = @(
        @{ seq = 2; type = 'question_view'; moduleId = $module1Id; questionId = $questionIds[0] }
    )
} -Token $studentToken
Assert-Equal 'duplicate seq ignored' 0 (($duplicated.Content | ConvertFrom-Json).accepted)

$foreignEvent = Invoke-Api -Method POST -Path "/attempts/$attemptId/events" -Body @{
    events = @(
        @{ seq = 4; type = 'question_view'; moduleId = $module1Id; questionId = 'not-in-this-exam' }
    )
} -Token $studentToken
Assert-Equal 'reject foreign question event' 400 $foreignEvent.Status

Write-Host ''
Write-Host 'Lazy settlement and next module' -ForegroundColor Cyan
$expireFile = Join-Path $TmpDir 'accept-m3-expire.sql'
"update ""AttemptModuleState"" set ""deadlineEpoch"" = (extract(epoch from now()) * 1000 - 1000)::bigint where ""attemptId"" = '$attemptId' and ""moduleId"" = '$module1Id';" |
    Set-Content -Path $expireFile -Encoding ASCII
& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $expireFile | Out-Null

$afterExpire = Invoke-Api -Method GET -Path "/attempts/$attemptId/questions" -Token $studentToken
$afterExpireBody = $afterExpire.Content | ConvertFrom-Json
Assert-Equal 'module 1 settled' 'SUBMITTED' (($afterExpireBody.moduleStates | Where-Object { $_.moduleId -eq $module1Id }).status)
Assert-Equal 'module 2 still pending' 'PENDING' (($afterExpireBody.moduleStates | Where-Object { $_.moduleId -eq $module2Id }).status)

$reenter = Invoke-Api -Method POST -Path "/attempts/$attemptId/modules/$module1Id/start" -Token $studentToken
Assert-Equal 'closed module cannot restart' 409 $reenter.Status
Assert-Equal 'closed module error code' 'MODULE_CLOSED' (($reenter.Content | ConvertFrom-Json).code)

$start2 = Invoke-Api -Method POST -Path "/attempts/$attemptId/modules/$module2Id/start" -Token $studentToken
Assert-Equal 'start module 2' 201 $start2.Status
Assert-Equal 'module 2 active' 'ACTIVE' (($start2.Content | ConvertFrom-Json).status)

Write-Host ''
Write-Host 'Submit' -ForegroundColor Cyan
$submitPayload = @{
    attemptId           = $attemptId
    answers             = @(
        @{ questionId = $questionIds[0]; choiceKey = 'A'; flagged = $false; changeCount = 1 },
        @{ questionId = $questionIds[1]; choiceKey = 'C'; flagged = $false; changeCount = 3 },
        @{ questionId = $questionIds[2]; choiceKey = 'C'; flagged = $false; changeCount = 1 },
        @{ questionId = $questionIds[3]; choiceKey = 'D'; flagged = $false; changeCount = 1 },
        @{ questionId = $questionIds[4]; choiceKey = 'A'; flagged = $false; changeCount = 1 }
    )
    moduleStates        = @()
    clientSubmittedAtMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
}
$submit = Invoke-Api -Method POST -Path "/attempts/$attemptId/submit" -Body $submitPayload -Token $studentToken
$submitBody = $submit.Content | ConvertFrom-Json
Assert-Equal 'submit status' 201 $submit.Status
Assert-Equal 'submit state' 'SUBMITTED' $submitBody.status
Assert-Equal 'raw score' 3 $submitBody.rawScore
Assert-Equal 'max score' 5 $submitBody.maxScore

$resubmit = Invoke-Api -Method POST -Path "/attempts/$attemptId/submit" -Body $submitPayload -Token $studentToken
$resubmitBody = $resubmit.Content | ConvertFrom-Json
Assert-Equal 'resubmit is idempotent' $submitBody.rawScore $resubmitBody.rawScore
Assert-Equal 'resubmit keeps submitted state' 'SUBMITTED' $resubmitBody.status

$questionsAfterSubmit = Invoke-Api -Method GET -Path "/attempts/$attemptId/questions" -Token $studentToken
Assert-Equal 'questions closed after submit' 409 $questionsAfterSubmit.Status

Write-Host ''
Write-Host 'Stored rows' -ForegroundColor Cyan
$checkFile = Join-Path $TmpDir 'accept-m3-check.sql'
@"
select (select status from "Attempt" where id = '$attemptId');
select (select "rawScore"::text from "Attempt" where id = '$attemptId');
select count(*)::text from "AttemptModuleState" where "attemptId" = '$attemptId' and status = 'SUBMITTED';
select count(*)::text from "AttemptAnswer" where "attemptId" = '$attemptId';
select "changeCount"::text from "AttemptAnswer" where "attemptId" = '$attemptId' and "questionId" = '$($questionIds[1])';
select count(*)::text from "ResponseEvent" where "attemptId" = '$attemptId';
select coalesce(("perSection"::text like '%Math%')::text, 'false') from "Attempt" where id = '$attemptId';
"@ | Set-Content -Path $checkFile -Encoding ASCII
$rows = @(& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -tAf $checkFile | ForEach-Object { $_.Trim() })
Assert-Equal 'stored attempt status' 'SUBMITTED' $rows[0]
Assert-Equal 'stored raw score' '3' $rows[1]
Assert-Equal 'all modules submitted' '2' $rows[2]
Assert-Equal 'stored answers' '5' $rows[3]
Assert-Equal 'stored change count is monotonic' '3' $rows[4]
Assert-Equal 'stored events' '3' $rows[5]
Assert-Equal 'per section breakdown stored' 'true' $rows[6]

& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $cleanupFile | Out-Null

Write-Host ''
if ($failures.Count -gt 0) {
    throw "M3 acceptance failed: $($failures.Count) check(s) did not pass"
}

Write-Host 'M3 acceptance passed' -ForegroundColor Green
