# Offline-first acceptance: client reported module timeline, remaining time alignment, pause accumulation, offline submit.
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

function Now-Ms {
    return [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
}

$psql = Join-Path $PgHome 'bin\psql.exe'
$cleanupFile = Join-Path $TmpDir 'accept-offline-cleanup.sql'
@'
set client_min_messages to warning;
delete from "Attempt" where "examId" in (select id from "Exam" where title = 'Offline acceptance exam');
delete from "Exam" where title = 'Offline acceptance exam';
delete from "Question" where "sourceNote" = 'Offline acceptance run';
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
$correctKeys = @('A', 'B', 'C', 'D', 'A', 'B')
$questionIds = @()
for ($index = 0; $index -lt $correctKeys.Count; $index++) {
    $body = @{
        type        = 'SINGLE_CHOICE'
        status      = 'ACTIVE'
        stemHtml    = "<p>Offline question $($index + 1)</p>"
        choices     = @(
            @{ key = 'A'; html = 'first' },
            @{ key = 'B'; html = 'second' },
            @{ key = 'C'; html = 'third' },
            @{ key = 'D'; html = 'fourth' }
        )
        answerKey   = @{ type = 'single_choice'; correct = $correctKeys[$index] }
        skillDomain = if ($index -lt 3) { 'RW_INFORMATION_AND_IDEAS' } else { 'MATH_ALGEBRA' }
        sourceNote  = 'Offline acceptance run'
    }
    $created = Invoke-Api -Method POST -Path '/questions' -Body $body -Token $adminToken
    Assert-Equal "create question $($index + 1)" 201 $created.Status
    $questionIds += ($created.Content | ConvertFrom-Json).id
}

$exam = Invoke-Api -Method POST -Path '/exams' -Body @{ title = 'Offline acceptance exam' } -Token $teacherToken
$examId = ($exam.Content | ConvertFrom-Json).id
Assert-Equal 'create exam' 201 $exam.Status

$draft = @{
    title    = 'Offline acceptance exam'
    sections = @(
        @{
            sectionKey = 's1'
            title      = 'Reading and Writing'
            modules    = @(
                @{ moduleKey = 'm1'; title = 'Module 1'; durationSec = 60; allowReview = $true; questionIds = @($questionIds[0], $questionIds[1]) },
                @{ moduleKey = 'm2'; title = 'Module 2'; durationSec = 60; allowReview = $true; questionIds = @($questionIds[2], $questionIds[3]) },
                @{ moduleKey = 'm3'; title = 'Module 3'; durationSec = 60; allowReview = $false; questionIds = @($questionIds[4], $questionIds[5]) }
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

$questions = Invoke-Api -Method GET -Path "/attempts/$attemptId/questions" -Token $studentToken
$questionsBody = $questions.Content | ConvertFrom-Json
Assert-Equal 'questions status' 200 $questions.Status
Assert-Equal 'pause policy exposed' 'True' ($questionsBody.pauseOnExit)
$module1Id = $questionsBody.sections[0].modules[0].id
$module2Id = $questionsBody.sections[0].modules[1].id
$module3Id = $questionsBody.sections[0].modules[2].id

Write-Host ''
Write-Host 'Legacy payload still works' -ForegroundColor Cyan
$legacy = Invoke-Api -Method PUT -Path "/attempts/$attemptId/progress" -Body @{
    moduleId = $module1Id
    answers  = @(
        @{ questionId = $questionIds[0]; choiceKey = 'A'; flagged = $false; changeCount = 1 }
    )
} -Token $studentToken
Assert-Equal 'progress without offline fields' 200 $legacy.Status

Write-Host ''
Write-Host 'Client reported timeline' -ForegroundColor Cyan
$start1 = Now-Ms
$m1Started = $start1 - 70000
$m1Submitted = $start1 - 10000
$offlineProgress = Invoke-Api -Method PUT -Path "/attempts/$attemptId/progress" -Body @{
    moduleId     = $module2Id
    answers      = @(
        @{ questionId = $questionIds[0]; choiceKey = 'A'; flagged = $false; changeCount = 1 },
        @{ questionId = $questionIds[1]; choiceKey = 'C'; flagged = $false; changeCount = 2 },
        @{ questionId = $questionIds[2]; choiceKey = 'C'; flagged = $false; changeCount = 1 }
    )
    remainingMs  = 45000
    pausedMs     = 30000
    moduleStates = @(
        @{ moduleId = $module1Id; status = 'SUBMITTED'; startedAtMs = $m1Started; submittedAtMs = $m1Submitted },
        @{ moduleId = $module2Id; status = 'ACTIVE'; startedAtMs = $m1Submitted; submittedAtMs = $null }
    )
} -Token $studentToken
Assert-Equal 'progress with offline timeline' 200 $offlineProgress.Status

$afterTimeline = (Invoke-Api -Method GET -Path "/attempts/$attemptId/questions" -Token $studentToken).Content | ConvertFrom-Json
$state1 = $afterTimeline.moduleStates | Where-Object { $_.moduleId -eq $module1Id }
$state2 = $afterTimeline.moduleStates | Where-Object { $_.moduleId -eq $module2Id }
$state3 = $afterTimeline.moduleStates | Where-Object { $_.moduleId -eq $module3Id }
Assert-Equal 'offline finished module is submitted' 'SUBMITTED' $state1.status
Assert-Equal 'offline started module is active' 'ACTIVE' $state2.status
Assert-Equal 'untouched module stays pending' 'PENDING' $state3.status
$deadlineDelta = [math]::Abs($state2.deadlineEpochMs - ((Now-Ms) + 45000))
Assert-Equal 'deadline follows reported remaining time' 'True' ($deadlineDelta -lt 5000)

Write-Host ''
Write-Host 'Pause accumulation' -ForegroundColor Cyan
$pausedProgress = Invoke-Api -Method PUT -Path "/attempts/$attemptId/progress" -Body @{
    moduleId     = $module2Id
    answers      = @()
    remainingMs  = 40000
    pausedMs     = 90000
    moduleStates = @(
        @{ moduleId = $module2Id; status = 'ACTIVE'; startedAtMs = $m1Submitted; submittedAtMs = $null }
    )
} -Token $studentToken
Assert-Equal 'progress with pause total' 200 $pausedProgress.Status

$pausedFile = Join-Path $TmpDir 'accept-offline-paused.sql'
"select ""pausedTotalMs""::text from ""AttemptModuleState"" where ""attemptId"" = '$attemptId' and ""moduleId"" = '$module2Id';" |
    Set-Content -Path $pausedFile -Encoding ASCII
$pausedRows = @(& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -tAf $pausedFile | ForEach-Object { $_.Trim() })
Assert-Equal 'pause total stored' '90000' $pausedRows[0]

$pausedState = ((Invoke-Api -Method GET -Path "/attempts/$attemptId/questions" -Token $studentToken).Content | ConvertFrom-Json).moduleStates |
    Where-Object { $_.moduleId -eq $module2Id }
$pausedDeadlineDelta = [math]::Abs($pausedState.deadlineEpochMs - ((Now-Ms) + 40000))
Assert-Equal 'deadline still follows client clock' 'True' ($pausedDeadlineDelta -lt 5000)

Write-Host ''
Write-Host 'Module state guards' -ForegroundColor Cyan
$rewind = Invoke-Api -Method PUT -Path "/attempts/$attemptId/progress" -Body @{
    moduleId     = $module2Id
    answers      = @()
    moduleStates = @(
        @{ moduleId = $module1Id; status = 'ACTIVE'; startedAtMs = $m1Started; submittedAtMs = $null }
    )
} -Token $studentToken
Assert-Equal 'submitted module report is accepted' 200 $rewind.Status
$rewindState = ((Invoke-Api -Method GET -Path "/attempts/$attemptId/questions" -Token $studentToken).Content | ConvertFrom-Json).moduleStates |
    Where-Object { $_.moduleId -eq $module1Id }
Assert-Equal 'submitted module does not reopen' 'SUBMITTED' $rewindState.status

$skipAhead = Invoke-Api -Method PUT -Path "/attempts/$attemptId/progress" -Body @{
    moduleId     = $module2Id
    answers      = @()
    moduleStates = @(
        @{ moduleId = $module3Id; status = 'ACTIVE'; startedAtMs = (Now-Ms); submittedAtMs = $null }
    )
} -Token $studentToken
Assert-Equal 'cannot skip a module' 409 $skipAhead.Status
Assert-Equal 'skip error code' 'MODULE_ORDER_VIOLATION' (($skipAhead.Content | ConvertFrom-Json).code)

$foreignModule = Invoke-Api -Method PUT -Path "/attempts/$attemptId/progress" -Body @{
    moduleId     = $module2Id
    answers      = @()
    moduleStates = @(
        @{ moduleId = 'not-in-this-exam'; status = 'ACTIVE'; startedAtMs = (Now-Ms); submittedAtMs = $null }
    )
} -Token $studentToken
Assert-Equal 'reject foreign module state' 400 $foreignModule.Status

Write-Host ''
Write-Host 'Offline submit' -ForegroundColor Cyan
$events = Invoke-Api -Method POST -Path "/attempts/$attemptId/events" -Body @{
    events = @(
        @{ seq = 1; type = 'module_start'; moduleId = $module1Id; clientElapsedMs = 0 },
        @{ seq = 2; type = 'question_view'; moduleId = $module1Id; questionId = $questionIds[0]; clientElapsedMs = 1000 },
        @{ seq = 3; type = 'module_start'; moduleId = $module2Id; clientElapsedMs = 60000 }
    )
} -Token $studentToken
Assert-Equal 'offline events accepted' 3 (($events.Content | ConvertFrom-Json).accepted)
$replayedEvents = Invoke-Api -Method POST -Path "/attempts/$attemptId/events" -Body @{
    events = @(
        @{ seq = 2; type = 'question_view'; moduleId = $module1Id; questionId = $questionIds[0] },
        @{ seq = 3; type = 'module_start'; moduleId = $module2Id }
    )
} -Token $studentToken
Assert-Equal 'replayed events ignored' 0 (($replayedEvents.Content | ConvertFrom-Json).accepted)

$m2Submitted = Now-Ms - 5000
$submitPayload = @{
    attemptId           = $attemptId
    answers             = @(
        @{ questionId = $questionIds[0]; choiceKey = 'A'; flagged = $false; changeCount = 1 },
        @{ questionId = $questionIds[1]; choiceKey = 'C'; flagged = $false; changeCount = 2 },
        @{ questionId = $questionIds[2]; choiceKey = 'C'; flagged = $false; changeCount = 1 },
        @{ questionId = $questionIds[3]; choiceKey = 'D'; flagged = $false; changeCount = 1 },
        @{ questionId = $questionIds[4]; choiceKey = 'B'; flagged = $false; changeCount = 1 },
        @{ questionId = $questionIds[5]; choiceKey = 'B'; flagged = $false; changeCount = 1 }
    )
    moduleStates        = @(
        @{ moduleId = $module1Id; status = 'SUBMITTED'; startedAtMs = $m1Started; submittedAtMs = $m1Submitted },
        @{ moduleId = $module2Id; status = 'SUBMITTED'; startedAtMs = $m1Submitted; submittedAtMs = $m2Submitted },
        @{ moduleId = $module3Id; status = 'ACTIVE'; startedAtMs = $m2Submitted; submittedAtMs = $null }
    )
    clientSubmittedAtMs = (Now-Ms)
}
$submit = Invoke-Api -Method POST -Path "/attempts/$attemptId/submit" -Body $submitPayload -Token $studentToken
$submitBody = $submit.Content | ConvertFrom-Json
Assert-Equal 'submit status' 201 $submit.Status
Assert-Equal 'submit state' 'SUBMITTED' $submitBody.status
Assert-Equal 'graded score' 4 $submitBody.rawScore
Assert-Equal 'graded max score' 6 $submitBody.maxScore

$replay = Invoke-Api -Method POST -Path "/attempts/$attemptId/submit" -Body $submitPayload -Token $studentToken
$replayBody = $replay.Content | ConvertFrom-Json
Assert-Equal 'replayed submit keeps score' $submitBody.rawScore $replayBody.rawScore

$storedFile = Join-Path $TmpDir 'accept-offline-stored.sql'
@"
select count(*)::text from "Attempt" where "examId" = '$examId';
select count(*)::text from "AttemptModuleState" where "attemptId" = '$attemptId' and status = 'SUBMITTED';
select (extract(epoch from "startedAt") * 1000)::bigint::text from "AttemptModuleState" where "attemptId" = '$attemptId' and "moduleId" = '$module2Id';
select (extract(epoch from "submittedAt") * 1000)::bigint::text from "AttemptModuleState" where "attemptId" = '$attemptId' and "moduleId" = '$module2Id';
select count(*)::text from "ResponseEvent" where "attemptId" = '$attemptId';
"@ | Set-Content -Path $storedFile -Encoding ASCII
$rows = @(& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -tAf $storedFile | ForEach-Object { $_.Trim() })
Assert-Equal 'single attempt stored' '1' $rows[0]
Assert-Equal 'all modules submitted' '3' $rows[1]
Assert-Equal 'offline started time adopted' 'True' ([math]::Abs([int64]$rows[2] - $m1Submitted) -lt 2000)
Assert-Equal 'offline submitted time adopted' 'True' ([math]::Abs([int64]$rows[3] - $m2Submitted) -lt 2000)
Assert-Equal 'events stored once' '3' $rows[4]

& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $cleanupFile | Out-Null

Write-Host ''
if ($failures.Count -gt 0) {
    throw "Offline acceptance failed: $($failures.Count) check(s) did not pass"
}

Write-Host 'Offline acceptance passed' -ForegroundColor Green
