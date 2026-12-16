# Milestone M4 acceptance: teacher attempt review, student report visibility, question stats.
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
$cleanupFile = Join-Path $TmpDir 'accept-m4-cleanup.sql'
@'
set client_min_messages to warning;
delete from "Attempt" where "examId" in (select id from "Exam" where title = 'M4 acceptance exam');
delete from "Exam" where title = 'M4 acceptance exam';
delete from "Question" where "sourceNote" = 'M4 acceptance run';
'@ | Set-Content -Path $cleanupFile -Encoding ASCII
& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $cleanupFile | Out-Null

$teacherLogin = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'teacher'; password = 'demo1234' }
Assert-Equal 'teacher login' 201 $teacherLogin.Status
$teacherToken = ($teacherLogin.Content | ConvertFrom-Json).accessToken

$studentLogin = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'stu01'; password = 'demo1234' }
Assert-Equal 'student login' 201 $studentLogin.Status
$studentToken = ($studentLogin.Content | ConvertFrom-Json).accessToken

Write-Host ''
Write-Host 'Exam setup' -ForegroundColor Cyan
$questionSpecs = @(
    @{ correct = 'B'; domain = 'RW_INFORMATION_AND_IDEAS'; explanation = '<p>q1 explanation</p>' },
    @{ correct = 'C'; domain = 'RW_CRAFT_AND_STRUCTURE'; explanation = '<p>q2 explanation</p>' },
    @{ correct = 'C'; domain = 'RW_INFORMATION_AND_IDEAS'; explanation = '<p>q3 explanation</p>' },
    @{ correct = 'D'; domain = 'MATH_ALGEBRA'; explanation = '<p>q4 explanation</p>' },
    @{ correct = 'B'; domain = 'MATH_ALGEBRA'; explanation = '<p>q5 explanation</p>' }
)
$questionIds = @()
for ($index = 0; $index -lt $questionSpecs.Count; $index++) {
    $spec = $questionSpecs[$index]
    $body = @{
        type            = 'SINGLE_CHOICE'
        status          = 'ACTIVE'
        passageHtml     = "<p>M4 passage $($index + 1)</p>"
        stemHtml        = "<p>M4 question $($index + 1)</p>"
        choices         = @(
            @{ key = 'A'; html = 'first' },
            @{ key = 'B'; html = 'second' },
            @{ key = 'C'; html = 'third' },
            @{ key = 'D'; html = 'fourth' }
        )
        answerKey       = @{ type = 'single_choice'; correct = $spec.correct }
        explanationHtml = $spec.explanation
        skillDomain     = $spec.domain
        sourceNote      = 'M4 acceptance run'
    }
    $created = Invoke-Api -Method POST -Path '/questions' -Body $body -Token $teacherToken
    Assert-Equal "create question $($index + 1)" 201 $created.Status
    $questionIds += ($created.Content | ConvertFrom-Json).id
}

$exam = Invoke-Api -Method POST -Path '/exams' -Body @{ title = 'M4 acceptance exam' } -Token $teacherToken
$examId = ($exam.Content | ConvertFrom-Json).id
Assert-Equal 'create exam' 201 $exam.Status

$draft = @{
    title    = 'M4 acceptance exam'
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
Assert-Equal 'exam ready' 201 $ready.Status
$code = ($ready.Content | ConvertFrom-Json).code

$roster = Invoke-Api -Method POST -Path "/exams/$examId/roster" -Body @{ usernames = @('stu01') } -Token $teacherToken
Assert-Equal 'roster import' 1 (($roster.Content | ConvertFrom-Json).added)

$join = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $code } -Token $studentToken
$attemptId = ($join.Content | ConvertFrom-Json).attemptId
Assert-Equal 'join exam' 201 $join.Status

$questions = Invoke-Api -Method GET -Path "/attempts/$attemptId/questions" -Token $studentToken
$questionsBody = $questions.Content | ConvertFrom-Json
$module1Id = $questionsBody.sections[0].modules[0].id
$start = Invoke-Api -Method POST -Path "/attempts/$attemptId/modules/$module1Id/start" -Token $studentToken
Assert-Equal 'start module 1' 201 $start.Status

Write-Host ''
Write-Host 'Timing events' -ForegroundColor Cyan
$events = Invoke-Api -Method POST -Path "/attempts/$attemptId/events" -Body @{
    events = @(
        @{ seq = 1; type = 'module_start'; moduleId = $module1Id; clientElapsedMs = 0 },
        @{ seq = 2; type = 'question_view'; moduleId = $module1Id; questionId = $questionIds[0]; clientElapsedMs = 1000 },
        @{ seq = 3; type = 'question_view'; moduleId = $module1Id; questionId = $questionIds[1]; clientElapsedMs = 11000 },
        @{ seq = 4; type = 'answer_change'; moduleId = $module1Id; questionId = $questionIds[1]; clientElapsedMs = 12000; payload = @{ from = $null; to = 'B' } },
        @{ seq = 5; type = 'answer_change'; moduleId = $module1Id; questionId = $questionIds[1]; clientElapsedMs = 20000; payload = @{ from = 'B'; to = 'A' } },
        @{ seq = 6; type = 'question_view'; moduleId = $module1Id; questionId = $questionIds[2]; clientElapsedMs = 26000 },
        @{ seq = 7; type = 'module_submit'; moduleId = $module1Id; clientElapsedMs = 30000 }
    )
} -Token $studentToken
Assert-Equal 'append events' 201 $events.Status
Assert-Equal 'accepted events' 7 (($events.Content | ConvertFrom-Json).accepted)

Write-Host ''
Write-Host 'Submit' -ForegroundColor Cyan
$submitPayload = @{
    attemptId           = $attemptId
    answers             = @(
        @{ questionId = $questionIds[0]; choiceKey = 'B'; flagged = $false; changeCount = 1 },
        @{ questionId = $questionIds[1]; choiceKey = 'A'; flagged = $true; changeCount = 2 },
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

Write-Host ''
Write-Host 'Teacher attempt review' -ForegroundColor Cyan
$review = Invoke-Api -Method GET -Path "/attempts/$attemptId" -Token $teacherToken
$reviewBody = $review.Content | ConvertFrom-Json
Assert-Equal 'teacher review status' 200 $review.Status
Assert-Equal 'review student' 'stu01' $reviewBody.username
Assert-Equal 'review exam code' $code $reviewBody.examCode
Assert-Equal 'review question count' 5 (@($reviewBody.questions).Count)
$reviewQ1 = $reviewBody.questions | Where-Object { $_.questionId -eq $questionIds[0] }
$reviewQ2 = $reviewBody.questions | Where-Object { $_.questionId -eq $questionIds[1] }
$reviewQ3 = $reviewBody.questions | Where-Object { $_.questionId -eq $questionIds[2] }
Assert-Equal 'review q1 time' 10000 $reviewQ1.timeSpentMs
Assert-Equal 'review q2 time' 15000 $reviewQ2.timeSpentMs
Assert-Equal 'review q3 time' 4000 $reviewQ3.timeSpentMs
Assert-Equal 'review q2 correct answer' 'C' $reviewQ2.correctChoiceKey
Assert-Equal 'review q2 explanation present' 'True' ($null -ne $reviewQ2.explanationHtml)
Assert-Equal 'review q2 flagged' 'True' $reviewQ2.flagged
Assert-Equal 'review q2 view count' 1 (@($reviewQ2.views).Count)
Assert-Equal 'review q2 view start' 11000 $reviewQ2.views[0].startMs
Assert-Equal 'review q2 view end' 26000 $reviewQ2.views[0].endMs
Assert-Equal 'review q2 change count' 2 (@($reviewQ2.changes).Count)
Assert-Equal 'review q2 first change at' 12000 $reviewQ2.changes[0].atMs
Assert-Equal 'review q2 first change from empty' 'True' ($null -eq $reviewQ2.changes[0].fromChoice)
Assert-Equal 'review q2 first change to' 'B' $reviewQ2.changes[0].toChoice
Assert-Equal 'review q2 first change view offset' 1000 $reviewQ2.changes[0].sinceViewMs
Assert-Equal 'review q2 first change question elapsed' 1000 $reviewQ2.changes[0].questionElapsedMs
Assert-Equal 'review q2 second change at' 20000 $reviewQ2.changes[1].atMs
Assert-Equal 'review q2 second change from' 'B' $reviewQ2.changes[1].fromChoice
Assert-Equal 'review q2 second change to' 'A' $reviewQ2.changes[1].toChoice
Assert-Equal 'review q2 second change view offset' 9000 $reviewQ2.changes[1].sinceViewMs
Assert-Equal 'review q2 second change question elapsed' 9000 $reviewQ2.changes[1].questionElapsedMs
Assert-Equal 'review module count' 2 (@($reviewBody.modules).Count)
Assert-Equal 'review module 1 section' 'Reading and Writing' $reviewBody.modules[0].sectionTitle
Assert-Equal 'review module 1 questions' 3 (@($reviewBody.modules[0].questionIds).Count)
Assert-Equal 'review module 2 questions' 2 (@($reviewBody.modules[1].questionIds).Count)
Assert-Equal 'review published flag off' 'False' $reviewBody.published
Assert-Equal 'review showResult flag off' 'False' $reviewBody.showResult
Assert-Equal 'review q2 skill domain' 'RW_CRAFT_AND_STRUCTURE' $reviewQ2.skillDomain
Assert-Equal 'review q2 source note' 'M4 acceptance run' $reviewQ2.sourceNote
Assert-Equal 'review q1 accuracy' 1 $reviewQ1.stats.accuracy
Assert-Equal 'review q2 accuracy' 0 $reviewQ2.stats.accuracy
Assert-Equal 'review q2 median time' 15000 $reviewQ2.stats.medianTimeMs
Assert-Equal 'review q2 discrimination empty' 'True' ($null -eq $reviewQ2.stats.discrimination)
Assert-Equal 'review q2 choice A count' 1 (($reviewQ2.choiceStats | Where-Object { $_.key -eq 'A' }).count)
Assert-Equal 'review q2 choice A percent' 100 (($reviewQ2.choiceStats | Where-Object { $_.key -eq 'A' }).percent)
Assert-Equal 'review q2 choice C marked correct' 'True' (($reviewQ2.choiceStats | Where-Object { $_.key -eq 'C' }).isCorrect)
Assert-Equal 'review footer present' 'True' ($reviewBody.footerText.Length -gt 0)

$studentOnReview = Invoke-Api -Method GET -Path "/attempts/$attemptId" -Token $studentToken
Assert-Equal 'student cannot open teacher review' 403 $studentOnReview.Status

Write-Host ''
Write-Host 'Student review before publish' -ForegroundColor Cyan
$beforePublish = Invoke-Api -Method GET -Path "/attempts/$attemptId/review" -Token $studentToken
$beforeBody = $beforePublish.Content | ConvertFrom-Json
Assert-Equal 'student review before publish status' 200 $beforePublish.Status
Assert-Equal 'student review published flag is false' 'False' $beforeBody.published
Assert-Equal 'student review hides score before publish' 'True' ($null -eq $beforeBody.rawScore)
Assert-Equal 'student review hides questions before publish' 0 (@($beforeBody.questions).Count)

Write-Host ''
Write-Host 'Report visibility switches' -ForegroundColor Cyan
$publish = Invoke-Api -Method POST -Path "/exams/$examId/publish-report" -Token $teacherToken
Assert-Equal 'publish report status' 201 $publish.Status
Assert-Equal 'publish report time stored' 'True' ($null -ne ($publish.Content | ConvertFrom-Json).reportPublishedAt)

$allOff = Invoke-Api -Method GET -Path "/attempts/$attemptId/review" -Token $studentToken
$allOffBody = $allOff.Content | ConvertFrom-Json
Assert-Equal 'all switches off published' 'True' $allOffBody.published
Assert-Equal 'all switches off showResult' 'False' $allOffBody.showResult
Assert-Equal 'all switches off hides score' 'True' ($null -eq $allOffBody.rawScore)

$resultOnly = Invoke-Api -Method PATCH -Path "/exams/$examId/report-settings" -Body @{ showResult = $true; showCorrectAnswer = $false; showExplanation = $false } -Token $teacherToken
Assert-Equal 'enable showResult' 200 $resultOnly.Status
$resultBody = (Invoke-Api -Method GET -Path "/attempts/$attemptId/review" -Token $studentToken).Content | ConvertFrom-Json
Assert-Equal 'student review raw score' 3 $resultBody.rawScore
Assert-Equal 'student review question count' 5 (@($resultBody.questions).Count)
Assert-Equal 'student review module count' 2 (@($resultBody.modules).Count)
$resultQ2 = @($resultBody.questions | Where-Object { $_.questionId -eq $questionIds[1] })[0]
Assert-Equal 'student review hides correct answer' 'True' ($null -eq $resultQ2.correctChoiceKey)
Assert-Equal 'student review hides explanation' 'True' ($null -eq $resultQ2.explanationHtml)
Assert-Equal 'student review my answer visible' 'A' $resultQ2.myChoiceKey
Assert-Equal 'student review hides choice correct flag' 'False' (@($resultQ2.choiceStats | Where-Object { $_.isCorrect }).Count -gt 0)
Assert-Equal 'student review total used is positive' 'True' ($resultBody.totalUsedMs -gt 0)

$withAnswer = Invoke-Api -Method PATCH -Path "/exams/$examId/report-settings" -Body @{ showResult = $true; showCorrectAnswer = $true; showExplanation = $false } -Token $teacherToken
Assert-Equal 'enable showCorrectAnswer' 200 $withAnswer.Status
$answerBody = (Invoke-Api -Method GET -Path "/attempts/$attemptId/review" -Token $studentToken).Content | ConvertFrom-Json
$answerQ2 = @($answerBody.questions | Where-Object { $_.questionId -eq $questionIds[1] })[0]
Assert-Equal 'student review shows correct answer' 'C' $answerQ2.correctChoiceKey
Assert-Equal 'student review marks correct choice' 1 (@($answerQ2.choiceStats | Where-Object { $_.isCorrect }).Count)
Assert-Equal 'student review still hides explanation' 'True' ($null -eq $answerQ2.explanationHtml)

$withExplanation = Invoke-Api -Method PATCH -Path "/exams/$examId/report-settings" -Body @{ showResult = $true; showCorrectAnswer = $true; showExplanation = $true } -Token $teacherToken
Assert-Equal 'enable showExplanation' 200 $withExplanation.Status
$explanationBody = (Invoke-Api -Method GET -Path "/attempts/$attemptId/review" -Token $studentToken).Content | ConvertFrom-Json
$explanationQ2 = $explanationBody.questions | Where-Object { $_.questionId -eq $questionIds[1] }
Assert-Equal 'student review shows explanation' 'True' ($null -ne $explanationQ2.explanationHtml)

Write-Host ''
Write-Host 'Question stats' -ForegroundColor Cyan
$statQuery = Join-Path $TmpDir 'accept-m4-stat.sql'
$idList = ($questionIds | ForEach-Object { "'$_'" }) -join ','
@"
select coalesce(json_agg(t), '[]') from (
  select "questionId", "exposureCount", "correctCount", "avgTimeMs"
  from "QuestionStat" where "questionId" in ($idList)
) t;
"@ | Set-Content -Path $statQuery -Encoding ASCII
$statJson = (& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -tAf $statQuery).Trim() | ConvertFrom-Json
Assert-Equal 'stat rows' 5 (@($statJson).Count)
$statByQuestion = @{}
foreach ($row in $statJson) { $statByQuestion[$row.questionId] = $row }
for ($index = 0; $index -lt 5; $index++) {
    $row = $statByQuestion[($questionIds[$index])]
    Assert-Equal "stat q$($index + 1) exposure" 1 $row.exposureCount
}
Assert-Equal 'stat q1 correct' 1 $statByQuestion[($questionIds[0])].correctCount
Assert-Equal 'stat q2 correct' 0 $statByQuestion[($questionIds[1])].correctCount
Assert-Equal 'stat q3 correct' 1 $statByQuestion[($questionIds[2])].correctCount
Assert-Equal 'stat q4 correct' 1 $statByQuestion[($questionIds[3])].correctCount
Assert-Equal 'stat q5 correct' 0 $statByQuestion[($questionIds[4])].correctCount
Assert-Equal 'stat q1 avg time' 10000 $statByQuestion[($questionIds[0])].avgTimeMs
Assert-Equal 'stat q2 avg time' 15000 $statByQuestion[($questionIds[1])].avgTimeMs
Assert-Equal 'stat q3 avg time' 4000 $statByQuestion[($questionIds[2])].avgTimeMs
Assert-Equal 'stat q4 avg time is null' 'True' ($null -eq $statByQuestion[($questionIds[3])].avgTimeMs)

$resubmit = Invoke-Api -Method POST -Path "/attempts/$attemptId/submit" -Body $submitPayload -Token $studentToken
Assert-Equal 'resubmit is idempotent' 201 $resubmit.Status
$statsAfter = (& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -tAf $statQuery).Trim() | ConvertFrom-Json
$afterByQuestion = @{}
foreach ($row in $statsAfter) { $afterByQuestion[$row.questionId] = $row }
Assert-Equal 'resubmit does not double exposure' 1 $afterByQuestion[($questionIds[0])].exposureCount

& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $cleanupFile | Out-Null

Write-Host ''
if ($failures.Count -gt 0) {
    throw "M4 acceptance failed: $($failures.Count) check(s) did not pass"
}

Write-Host 'M4 acceptance passed' -ForegroundColor Green
