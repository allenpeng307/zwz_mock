# Milestone M1 acceptance: question CRUD, exam structure, ready gate, stored order.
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

$login = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'teacher'; password = 'demo1234' }
Assert-Equal 'login status' 201 $login.Status
$token = ($login.Content | ConvertFrom-Json).accessToken
$adminLogin = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'admin'; password = 'demo1234' }
Assert-Equal 'admin login status' 201 $adminLogin.Status
$adminToken = ($adminLogin.Content | ConvertFrom-Json).accessToken

Write-Host ''
Write-Host 'Question bank' -ForegroundColor Cyan
$list = Invoke-Api -Method GET -Path '/questions?pageSize=5' -Token $token
$listBody = $list.Content | ConvertFrom-Json
Assert-Equal 'question list status' 200 $list.Status
Assert-Equal 'question total' 57 $listBody.total

$questionBody = @{
    type        = 'SINGLE_CHOICE'
    status      = 'DRAFT'
    stemHtml    = '<p>2+2=?</p>'
    choices     = @(
        @{ key = 'A'; html = '3' },
        @{ key = 'B'; html = '4' },
        @{ key = 'C'; html = '5' },
        @{ key = 'D'; html = '6' }
    )
    answerKey   = @{ type = 'single_choice'; correct = 'B' }
    skillDomain = 'MATH_ALGEBRA'
    sourceNote  = 'M1 acceptance run'
}

$teacherCreate = Invoke-Api -Method POST -Path '/questions' -Body $questionBody -Token $token
Assert-Equal 'teacher cannot create question' 403 $teacherCreate.Status
$created = Invoke-Api -Method POST -Path '/questions' -Body $questionBody -Token $adminToken
$createdBody = $created.Content | ConvertFrom-Json
Assert-Equal 'create question status' 201 $created.Status
Assert-Equal 'create question state' 'DRAFT' $createdBody.status
Assert-Equal 'create question domain' 'MATH_ALGEBRA' $createdBody.skillDomain
$questionId = $createdBody.id

$updatedBody = $questionBody.Clone()
$updatedBody['answerKey'] = @{ type = 'single_choice'; correct = 'C' }
$teacherUpdate = Invoke-Api -Method PUT -Path "/questions/$questionId" -Body $updatedBody -Token $token
Assert-Equal 'teacher cannot update question' 403 $teacherUpdate.Status
$updated = Invoke-Api -Method PUT -Path "/questions/$questionId" -Body $updatedBody -Token $adminToken
Assert-Equal 'update question status' 200 $updated.Status

$reread = Invoke-Api -Method GET -Path "/questions/$questionId" -Token $token
Assert-Equal 'answer after update' 'C' (($reread.Content | ConvertFrom-Json).answerKey.correct)

$search = Invoke-Api -Method GET -Path '/questions?keyword=2%2B2' -Token $token
Assert-Equal 'search 2+2 matches' 1 (($search.Content | ConvertFrom-Json)).total

Write-Host ''
Write-Host 'Source bank' -ForegroundColor Cyan
$source = Invoke-Api -Method GET -Path '/exams/bank/source' -Token $token
$sourceBody = $source.Content | ConvertFrom-Json
Assert-Equal 'source bank status' 200 $source.Status
Assert-Equal 'source exam count' 1 @($sourceBody.items).Count
Assert-Equal 'source exam external id' '4075' $sourceBody.items[0].externalId
Assert-Equal 'source module count' 2 @($sourceBody.items[0].modules).Count
$routingModule = $sourceBody.items[0].modules | Where-Object { $_.externalKey -eq '11' }
$harderModule = $sourceBody.items[0].modules | Where-Object { $_.externalKey -eq '13' }
Assert-Equal 'routing module order' 1 $routingModule.orderIndex
Assert-Equal 'routing module ref rate' 84 $routingModule.refStats.correctRate
Assert-Equal 'harder module ref rate' 74 $harderModule.refStats.correctRate

$sourceId = $sourceBody.items[0].sourceExamId
$sourceDetail = Invoke-Api -Method GET -Path "/exams/bank/source/$sourceId" -Token $token
$sourceDetailBody = $sourceDetail.Content | ConvertFrom-Json
Assert-Equal 'source detail status' 200 $sourceDetail.Status
$harderDetail = $sourceDetailBody.modules | Where-Object { $_.externalKey -eq '13' }
Assert-Equal 'harder source question count' 27 @($harderDetail.questions).Count
Assert-Equal 'first source order' 1 $harderDetail.questions[0].sourceOrder
Assert-Equal 'first ref sample size' 905 $harderDetail.questions[0].refStats.sampleSize

Write-Host ''
Write-Host 'Exam structure' -ForegroundColor Cyan
$actives = Invoke-Api -Method GET -Path '/questions?status=ACTIVE&pageSize=3' -Token $token
$activeIds = @((($actives.Content | ConvertFrom-Json)).items | ForEach-Object { $_.id })
Assert-Equal 'active questions available' 3 $activeIds.Count

$exam = Invoke-Api -Method POST -Path '/exams' -Body @{ title = 'M1 acceptance exam' } -Token $token
$examBody = $exam.Content | ConvertFrom-Json
$examId = $examBody.id
Assert-Equal 'create exam status' 201 $exam.Status
Assert-Equal 'create exam module count' 0 $examBody.draft.sections[0].modules.Count

$draft = @{
    title    = 'M1 acceptance exam'
    sections = @(
        @{
            sectionKey = 's1'
            title      = 'Reading and Writing'
            modules    = @(
                @{ moduleKey = 'm1'; title = 'Module 1'; durationSec = 0; allowReview = $true; questionIds = @() }
            )
        }
    )
}

$saved = Invoke-Api -Method PUT -Path "/exams/$examId" -Body $draft -Token $token
Assert-Equal 'save draft without duration' 200 $saved.Status

$ready1 = Invoke-Api -Method POST -Path "/exams/$examId/ready" -Token $token
$ready1Body = $ready1.Content | ConvertFrom-Json
Assert-Equal 'ready without duration' 400 $ready1.Status
Assert-Equal 'blocking issues without duration' 2 (@($ready1Body.details.issues | Where-Object { $_.level -eq 'error' }).Count)

$draft.sections[0].modules[0].durationSec = 300
$null = Invoke-Api -Method PUT -Path "/exams/$examId" -Body $draft -Token $token
$ready2 = Invoke-Api -Method POST -Path "/exams/$examId/ready" -Token $token
$ready2Body = $ready2.Content | ConvertFrom-Json
Assert-Equal 'ready without questions' 400 $ready2.Status
Assert-Equal 'blocking issues without questions' 1 (@($ready2Body.details.issues | Where-Object { $_.level -eq 'error' }).Count)

$draft.sections[0].modules[0].questionIds = $activeIds
$null = Invoke-Api -Method PUT -Path "/exams/$examId" -Body $draft -Token $token
$ready3 = Invoke-Api -Method POST -Path "/exams/$examId/ready" -Token $token
Assert-Equal 'ready with three questions' 201 $ready3.Status
$ready3Body = $ready3.Content | ConvertFrom-Json
Assert-Equal 'exam status after ready' 'READY' $ready3Body.status
Assert-Equal 'short code issued on ready' 6 $ready3Body.code.Length

$editAfterReady = Invoke-Api -Method PUT -Path "/exams/$examId" -Body $draft -Token $token
Assert-Equal 'save after ready rejected' 409 $editAfterReady.Status

$detail = Invoke-Api -Method GET -Path "/exams/$examId" -Token $token
$detailBody = $detail.Content | ConvertFrom-Json
Assert-Equal 'stored question count' 3 ($detailBody.draft.sections[0].modules[0].questionIds).Count
Assert-Equal 'stored duration' 300 $detailBody.draft.sections[0].modules[0].durationSec

Write-Host ''
Write-Host 'Stored rows' -ForegroundColor Cyan
$queryFile = Join-Path $TmpDir 'accept-m1.sql'
@'
select string_agg(q."orderIndex"::text, ',' order by q."orderIndex")
from "ExamModuleQuestion" q
join "ExamModule" m on m.id = q."moduleId"
join "ExamSection" s on s.id = m."sectionId"
join "Exam" e on e.id = s."examId"
where e.title = 'M1 acceptance exam';
'@ | Set-Content -Path $queryFile -Encoding ASCII

$psql = Join-Path $PgHome 'bin\psql.exe'
$orderIndexes = & $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -tAf $queryFile
Assert-Equal 'module question order' '1,2,3' $orderIndexes.Trim()

$cleanupFile = Join-Path $TmpDir 'accept-m1-cleanup.sql'
@'
delete from "Exam" where title = 'M1 acceptance exam';
delete from "Question" where "sourceNote" = 'M1 acceptance run';
'@ | Set-Content -Path $cleanupFile -Encoding ASCII
& $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $cleanupFile | Out-Null

Write-Host ''
if ($failures.Count -gt 0) {
    throw "M1 acceptance failed: $($failures.Count) check(s) did not pass"
}

Write-Host 'M1 acceptance passed' -ForegroundColor Green
