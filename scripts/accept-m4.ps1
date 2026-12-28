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
        return [pscustomobject]@{ Status = [int]$response.StatusCode; Content = $response.Content; Headers = $response.Headers }
    }
    catch {
        $response = $_.Exception.Response
        if (-not $response) { throw }
        $bodyText = $_.ErrorDetails.Message
        if (-not $bodyText) {
            $reader = New-Object IO.StreamReader($response.GetResponseStream(), [System.Text.Encoding]::UTF8)
            $bodyText = $reader.ReadToEnd()
        }
        return [pscustomobject]@{ Status = [int]$response.StatusCode; Content = $bodyText; Headers = $response.Headers }
    }
}

function Get-JwtPayload {
    param([string]$Jwt)
    $parts = $Jwt.Split('.')
    if ($parts.Count -ne 3) { throw "JWT 格式错误：$Jwt" }
    $payload = $parts[1].Replace('-', '+').Replace('_', '/')
    switch ($payload.Length % 4) {
        2 { $payload += '==' }
        3 { $payload += '=' }
    }
    $bytes = [Convert]::FromBase64String($payload)
    return ([Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json)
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
$adminLogin = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'admin'; password = 'demo1234' }
Assert-Equal 'admin login' 201 $adminLogin.Status
$adminToken = ($adminLogin.Content | ConvertFrom-Json).accessToken
$teacherPayload = Get-JwtPayload $teacherToken
Assert-Equal 'session ttl is one hour' 3600 (([int64]$teacherPayload.exp) - ([int64]$teacherPayload.iat))
$renewMe = Invoke-Api -Method GET -Path '/auth/me' -Token $teacherToken
Assert-Equal 'session renewal header present' 'True' ([string]::IsNullOrEmpty($renewMe.Headers['x-access-token']) -eq $false)
$renewedToken = [string]$renewMe.Headers['x-access-token']
$renewedPayload = Get-JwtPayload $renewedToken
Assert-Equal 'renewed session ttl is one hour' 3600 (([int64]$renewedPayload.exp) - ([int64]$renewedPayload.iat))
$renewMeAgain = Invoke-Api -Method GET -Path '/auth/me' -Token $renewedToken
Assert-Equal 'renewed token accepted' 200 $renewMeAgain.Status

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
    $created = Invoke-Api -Method POST -Path '/questions' -Body $body -Token $adminToken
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
  select "questionId", "exposureCount", "correctCount",
         "choiceACount", "choiceBCount", "choiceCCount", "choiceDCount",
         "timeSampleCount", "medianTimeMs"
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
Assert-Equal 'stat q1 choice B' 1 $statByQuestion[($questionIds[0])].choiceBCount
Assert-Equal 'stat q2 choice A' 1 $statByQuestion[($questionIds[1])].choiceACount
Assert-Equal 'stat q2 choice C' 0 $statByQuestion[($questionIds[1])].choiceCCount
Assert-Equal 'stat q3 choice C' 1 $statByQuestion[($questionIds[2])].choiceCCount
Assert-Equal 'stat q4 choice D' 1 $statByQuestion[($questionIds[3])].choiceDCount
Assert-Equal 'stat q5 choice A' 1 $statByQuestion[($questionIds[4])].choiceACount
Assert-Equal 'stat q1 median time' 10000 $statByQuestion[($questionIds[0])].medianTimeMs
Assert-Equal 'stat q2 median time' 15000 $statByQuestion[($questionIds[1])].medianTimeMs
Assert-Equal 'stat q3 median time' 4000 $statByQuestion[($questionIds[2])].medianTimeMs
Assert-Equal 'stat q4 median time is null' 'True' ($null -eq $statByQuestion[($questionIds[3])].medianTimeMs)
Assert-Equal 'stat q5 median time is null' 'True' ($null -eq $statByQuestion[($questionIds[4])].medianTimeMs)
Assert-Equal 'stat q2 time samples' 1 $statByQuestion[($questionIds[1])].timeSampleCount

$resubmit = Invoke-Api -Method POST -Path "/attempts/$attemptId/submit" -Body $submitPayload -Token $studentToken
Assert-Equal 'resubmit is idempotent' 201 $resubmit.Status
$statsAfter = (& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -tAf $statQuery).Trim() | ConvertFrom-Json
$afterByQuestion = @{}
foreach ($row in $statsAfter) { $afterByQuestion[$row.questionId] = $row }
Assert-Equal 'resubmit does not double exposure' 1 $afterByQuestion[($questionIds[0])].exposureCount
Assert-Equal 'resubmit does not double choice count' 1 $afterByQuestion[($questionIds[1])].choiceACount
Assert-Equal 'resubmit does not double time samples' 1 $afterByQuestion[($questionIds[1])].timeSampleCount

Write-Host ''
Write-Host 'Overall question stats across exams' -ForegroundColor Cyan
$student2Login = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'stu02'; password = 'demo1234' }
Assert-Equal 'second student login' 201 $student2Login.Status
$student2Token = ($student2Login.Content | ConvertFrom-Json).accessToken

$exam2 = Invoke-Api -Method POST -Path '/exams' -Body @{ title = 'M4 acceptance exam' } -Token $teacherToken
$exam2Id = ($exam2.Content | ConvertFrom-Json).id
Assert-Equal 'create second exam' 201 $exam2.Status
$draft2 = @{
    title    = 'M4 acceptance exam'
    sections = @(
        @{
            sectionKey = 's1'
            title      = 'Reading and Writing'
            modules    = @(
                @{ moduleKey = 'm1'; title = 'Module 1'; durationSec = 60; allowReview = $true; questionIds = @($questionIds[1]) }
            )
        }
    )
}
$saved2 = Invoke-Api -Method PUT -Path "/exams/$exam2Id" -Body $draft2 -Token $teacherToken
Assert-Equal 'save second draft' 200 $saved2.Status
$ready2 = Invoke-Api -Method POST -Path "/exams/$exam2Id/ready" -Token $teacherToken
Assert-Equal 'second exam ready' 201 $ready2.Status
$code2 = ($ready2.Content | ConvertFrom-Json).code
$roster2 = Invoke-Api -Method POST -Path "/exams/$exam2Id/roster" -Body @{ usernames = @('stu02') } -Token $teacherToken
Assert-Equal 'second roster import' 1 (($roster2.Content | ConvertFrom-Json).added)
$join2 = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $code2 } -Token $student2Token
$attempt2Id = ($join2.Content | ConvertFrom-Json).attemptId
Assert-Equal 'join second exam' 201 $join2.Status
$questions2Body = (Invoke-Api -Method GET -Path "/attempts/$attempt2Id/questions" -Token $student2Token).Content | ConvertFrom-Json
$module2Id = $questions2Body.sections[0].modules[0].id
$start2 = Invoke-Api -Method POST -Path "/attempts/$attempt2Id/modules/$module2Id/start" -Token $student2Token
Assert-Equal 'start second module' 201 $start2.Status
$events2 = Invoke-Api -Method POST -Path "/attempts/$attempt2Id/events" -Body @{
    events = @(
        @{ seq = 1; type = 'module_start'; moduleId = $module2Id; clientElapsedMs = 0 },
        @{ seq = 2; type = 'question_view'; moduleId = $module2Id; questionId = $questionIds[1]; clientElapsedMs = 1000 },
        @{ seq = 3; type = 'module_submit'; moduleId = $module2Id; clientElapsedMs = 6000 }
    )
} -Token $student2Token
Assert-Equal 'append second attempt events' 201 $events2.Status
$submit2 = Invoke-Api -Method POST -Path "/attempts/$attempt2Id/submit" -Body @{
    attemptId           = $attempt2Id
    answers             = @(
        @{ questionId = $questionIds[1]; choiceKey = 'C'; flagged = $false; changeCount = 1 }
    )
    moduleStates        = @()
    clientSubmittedAtMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
} -Token $student2Token
Assert-Equal 'submit second attempt' 201 $submit2.Status

$reviewAfter = (Invoke-Api -Method GET -Path "/attempts/$attemptId" -Token $teacherToken).Content | ConvertFrom-Json
$reviewAfterQ2 = $reviewAfter.questions | Where-Object { $_.questionId -eq $questionIds[1] }
Assert-Equal 'overall q2 accuracy' 0.5 $reviewAfterQ2.stats.accuracy
Assert-Equal 'overall q2 choice A count' 1 (($reviewAfterQ2.choiceStats | Where-Object { $_.key -eq 'A' }).count)
Assert-Equal 'overall q2 choice A percent' 50 (($reviewAfterQ2.choiceStats | Where-Object { $_.key -eq 'A' }).percent)
Assert-Equal 'overall q2 choice C count' 1 (($reviewAfterQ2.choiceStats | Where-Object { $_.key -eq 'C' }).count)
Assert-Equal 'overall q2 choice C percent' 50 (($reviewAfterQ2.choiceStats | Where-Object { $_.key -eq 'C' }).percent)
Assert-Equal 'overall q2 median time from histogram' 10000 $reviewAfterQ2.stats.medianTimeMs

$statsOverall = (& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -tAf $statQuery).Trim() | ConvertFrom-Json
$overallByQuestion = @{}
foreach ($row in $statsOverall) { $overallByQuestion[$row.questionId] = $row }
$overallQ2 = $overallByQuestion[($questionIds[1])]
Assert-Equal 'overall stat q2 exposure' 2 $overallQ2.exposureCount
Assert-Equal 'overall stat q2 correct' 1 $overallQ2.correctCount
Assert-Equal 'overall stat q2 choice A' 1 $overallQ2.choiceACount
Assert-Equal 'overall stat q2 choice C' 1 $overallQ2.choiceCCount
Assert-Equal 'overall stat q2 time samples' 2 $overallQ2.timeSampleCount
Assert-Equal 'overall stat q2 median time from histogram' 10000 $overallQ2.medianTimeMs

$bankDetail = (Invoke-Api -Method GET -Path "/exams/$examId/bank" -Token $teacherToken).Content | ConvertFrom-Json
$bankModule = $bankDetail.modules | Where-Object { $_.title -eq 'Module 1' }
Assert-Equal 'module equal-weight accuracy' 0.8333 $bankModule.stats.accuracy
$bankQ2 = $bankModule.questions | Where-Object { $_.questionId -eq $questionIds[1] }
Assert-Equal 'bank q2 participants' 2 $bankQ2.stats.participants
Assert-Equal 'bank q2 median time from histogram' 10000 $bankQ2.stats.medianTimeMs

Write-Host ''
Write-Host 'Wrong question notebook' -ForegroundColor Cyan
$wrongList = Invoke-Api -Method GET -Path "/wrong-questions?examId=$examId" -Token $studentToken
$wrongBody = $wrongList.Content | ConvertFrom-Json
Assert-Equal 'wrong list status' 200 $wrongList.Status
Assert-Equal 'wrong list total' 2 $wrongBody.total
Assert-Equal 'wrong list page items' 2 (@($wrongBody.items).Count)
$wrongQ2 = @($wrongBody.items | Where-Object { $_.questionId -eq $questionIds[1] })[0]
$wrongQ5 = @($wrongBody.items | Where-Object { $_.questionId -eq $questionIds[4] })[0]
Assert-Equal 'wrong q2 my choice' 'A' $wrongQ2.myChoiceKey
Assert-Equal 'wrong q2 correct choice' 'C' $wrongQ2.correctChoiceKey
Assert-Equal 'wrong q2 module' 'Module 1' $wrongQ2.moduleTitle
Assert-Equal 'wrong q2 analyzed false' 'False' $wrongQ2.analyzed
Assert-Equal 'wrong q5 my choice' 'A' $wrongQ5.myChoiceKey
Assert-Equal 'wrong q5 correct choice' 'B' $wrongQ5.correctChoiceKey
$wrongAll = (Invoke-Api -Method GET -Path '/wrong-questions' -Token $studentToken).Content | ConvertFrom-Json
Assert-Equal 'wrong list includes m4 exam facet' 1 (@($wrongAll.facets.exams | Where-Object { $_.examId -eq $examId }).Count)

$wrongSearch = (Invoke-Api -Method GET -Path "/wrong-questions?examId=$examId&keyword=question%202" -Token $studentToken).Content | ConvertFrom-Json
Assert-Equal 'wrong search total' 1 $wrongSearch.total
Assert-Equal 'wrong search q2' $questionIds[1] $wrongSearch.items[0].questionId
$wrongExam = (Invoke-Api -Method GET -Path "/wrong-questions?examId=$examId" -Token $studentToken).Content | ConvertFrom-Json
Assert-Equal 'wrong exam filter total' 2 $wrongExam.total
$wrongSorted = (Invoke-Api -Method GET -Path "/wrong-questions?examId=$examId&sortBy=questionOrder&sortOrder=asc" -Token $studentToken).Content | ConvertFrom-Json
Assert-Equal 'wrong sort first q2' $questionIds[1] $wrongSorted.items[0].questionId
Assert-Equal 'wrong sort second q5' $questionIds[4] $wrongSorted.items[1].questionId
$wrongUnanalyzed = (Invoke-Api -Method GET -Path "/wrong-questions?examId=$examId&status=unanalyzed" -Token $studentToken).Content | ConvertFrom-Json
Assert-Equal 'wrong unanalyzed total' 2 $wrongUnanalyzed.total

$saveWrong = Invoke-Api -Method PUT -Path "/wrong-questions/$attemptId/$($questionIds[1])/analysis" -Body @{
    contentHtml = '<p><b>bold</b><i>italic</i><u>underline</u><mark>highlight</mark><script>alert(1)</script></p>'
} -Token $studentToken
$saveWrongBody = $saveWrong.Content | ConvertFrom-Json
Assert-Equal 'save wrong analysis status' 200 $saveWrong.Status
Assert-Equal 'save wrong analysis analyzed' 'True' $saveWrongBody.analyzed
Assert-Equal 'wrong analysis keeps bold' 'True' ($saveWrongBody.contentHtml.Contains('<b>bold</b>'))
Assert-Equal 'wrong analysis keeps italic' 'True' ($saveWrongBody.contentHtml.Contains('<i>italic</i>'))
Assert-Equal 'wrong analysis keeps underline' 'True' ($saveWrongBody.contentHtml.Contains('<u>underline</u>'))
Assert-Equal 'wrong analysis keeps highlight' 'True' ($saveWrongBody.contentHtml.Contains('<mark>highlight</mark>'))
Assert-Equal 'wrong analysis strips script' 'False' ($saveWrongBody.contentHtml.Contains('<script'))

$getWrong = Invoke-Api -Method GET -Path "/wrong-questions/$attemptId/$($questionIds[1])/analysis" -Token $studentToken
$getWrongBody = $getWrong.Content | ConvertFrom-Json
Assert-Equal 'get wrong analysis status' 200 $getWrong.Status
Assert-Equal 'get wrong analysis analyzed' 'True' $getWrongBody.analyzed
Assert-Equal 'get wrong analysis persists html' $saveWrongBody.contentHtml $getWrongBody.contentHtml

$wrongAnalyzed = (Invoke-Api -Method GET -Path "/wrong-questions?examId=$examId&status=analyzed" -Token $studentToken).Content | ConvertFrom-Json
Assert-Equal 'wrong analyzed total' 1 $wrongAnalyzed.total
Assert-Equal 'wrong analyzed q2' $questionIds[1] $wrongAnalyzed.items[0].questionId
Assert-Equal 'wrong analyzed flag' 'True' $wrongAnalyzed.items[0].analyzed
Assert-Equal 'wrong analyzed html present' 'True' ($wrongAnalyzed.items[0].analysisHtml.Contains('<mark>highlight</mark>'))
$wrongUnanalyzedAfter = (Invoke-Api -Method GET -Path "/wrong-questions?examId=$examId&status=unanalyzed" -Token $studentToken).Content | ConvertFrom-Json
Assert-Equal 'wrong unanalyzed after save' 1 $wrongUnanalyzedAfter.total
Assert-Equal 'wrong unanalyzed after save q5' $questionIds[4] $wrongUnanalyzedAfter.items[0].questionId

$examAttemptsAfterSave = (Invoke-Api -Method GET -Path "/exams/$examId/attempts" -Token $teacherToken).Content | ConvertFrom-Json
$attemptRowAfterSave = @($examAttemptsAfterSave.items | Where-Object { $_.username -eq 'stu01' })[0]
Assert-Equal 'teacher table wrong count' 2 $attemptRowAfterSave.wrongQuestionCount
Assert-Equal 'teacher table analyzed count' 1 $attemptRowAfterSave.analyzedWrongQuestionCount
Assert-Equal 'teacher table status after partial analysis' 'SUBMITTED' $attemptRowAfterSave.status
$reviewWithAnalysis = (Invoke-Api -Method GET -Path "/attempts/$attemptId" -Token $teacherToken).Content | ConvertFrom-Json
$reviewAnalysisQ2 = @($reviewWithAnalysis.questions | Where-Object { $_.questionId -eq $questionIds[1] })[0]
$reviewAnalysisQ1 = @($reviewWithAnalysis.questions | Where-Object { $_.questionId -eq $questionIds[0] })[0]
Assert-Equal 'teacher review q2 analysis present' 'True' ($reviewAnalysisQ2.analysisHtml.Contains('<mark>highlight</mark>'))
Assert-Equal 'teacher review q1 analysis empty' 'True' ($null -eq $reviewAnalysisQ1.analysisHtml)

$saveWrong5 = Invoke-Api -Method PUT -Path "/wrong-questions/$attemptId/$($questionIds[4])/analysis" -Body @{
    contentHtml = '<p>second</p>'
} -Token $studentToken
Assert-Equal 'save second wrong analysis status' 200 $saveWrong5.Status
$examAttemptsReviewed = (Invoke-Api -Method GET -Path "/exams/$examId/attempts" -Token $teacherToken).Content | ConvertFrom-Json
$attemptRowReviewed = @($examAttemptsReviewed.items | Where-Object { $_.username -eq 'stu01' })[0]
Assert-Equal 'teacher table status reviewed' 'REVIEWED' $attemptRowReviewed.status
Assert-Equal 'teacher table analyzed all wrong' 2 $attemptRowReviewed.analyzedWrongQuestionCount
$clearWrong5 = Invoke-Api -Method PUT -Path "/wrong-questions/$attemptId/$($questionIds[4])/analysis" -Body @{
    contentHtml = '<p><br></p>'
} -Token $studentToken
Assert-Equal 'clear second wrong analysis status' 200 $clearWrong5.Status

$notWrong = Invoke-Api -Method GET -Path "/wrong-questions/$attemptId/$($questionIds[0])/analysis" -Token $studentToken
Assert-Equal 'correct question is not in wrong notebook' 400 $notWrong.Status
$otherStudentWrong = Invoke-Api -Method GET -Path "/wrong-questions/$attemptId/$($questionIds[1])/analysis" -Token $student2Token
Assert-Equal 'other student cannot read wrong analysis' 403 $otherStudentWrong.Status
$teacherWrong = Invoke-Api -Method GET -Path '/wrong-questions' -Token $teacherToken
Assert-Equal 'teacher cannot use student wrong notebook' 403 $teacherWrong.Status

$clearWrong = Invoke-Api -Method PUT -Path "/wrong-questions/$attemptId/$($questionIds[1])/analysis" -Body @{
    contentHtml = '<p><br></p>'
} -Token $studentToken
$clearWrongBody = $clearWrong.Content | ConvertFrom-Json
Assert-Equal 'clear wrong analysis status' 200 $clearWrong.Status
Assert-Equal 'clear wrong analysis analyzed false' 'False' $clearWrongBody.analyzed
$wrongAfterClear = (Invoke-Api -Method GET -Path "/wrong-questions?examId=$examId&status=unanalyzed" -Token $studentToken).Content | ConvertFrom-Json
Assert-Equal 'wrong unanalyzed after clear' 2 $wrongAfterClear.total

& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $cleanupFile | Out-Null

Write-Host ''
if ($failures.Count -gt 0) {
    throw "M4 acceptance failed: $($failures.Count) check(s) did not pass"
}

Write-Host 'M4 acceptance passed' -ForegroundColor Green
