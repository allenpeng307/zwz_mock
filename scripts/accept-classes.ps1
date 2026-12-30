# Class group acceptance: dynamic roster from classes, and started attempts keep access after removal.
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

function Clear-Fixtures {
    $psql = Join-Path $PgHome 'bin\psql.exe'
    $file = Join-Path $TmpDir 'accept-classes-cleanup.sql'
    @'
set client_min_messages to warning;
delete from "Attempt" where "examId" in (select id from "Exam" where title like 'Class acceptance%');
delete from "Exam" where title like 'Class acceptance%';
delete from "Question" where "sourceNote" = 'Class acceptance run';
delete from "ClassGroup" where name like 'Acceptance class%';
delete from "User" where username in ('cls_stu1', 'cls_stu2', 'cls_stu3');
'@ | Set-Content -Path $file -Encoding ASCII
    & $psql -h 127.0.0.1 -p $Port -U satmock -d satmock -f $file | Out-Null
}

Clear-Fixtures

$teacherLogin = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'teacher'; password = 'demo1234' }
$teacherToken = ($teacherLogin.Content | ConvertFrom-Json).accessToken
$adminLogin = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'admin'; password = 'demo1234' }
$adminToken = ($adminLogin.Content | ConvertFrom-Json).accessToken

$students = @{}
foreach ($name in 'cls_stu1', 'cls_stu2', 'cls_stu3') {
    $created = Invoke-Api -Method POST -Path '/students' -Body @{
        username = $name; displayName = "班级验收 $name"; password = 'demo1234'
    } -Token $teacherToken
    if ($created.Status -ne 201) { throw "创建学生 $name 失败：$($created.Status) $($created.Content)" }
    $students[$name] = ($created.Content | ConvertFrom-Json).id
}

$questionIds = @()
foreach ($index in 1..2) {
    $created = Invoke-Api -Method POST -Path '/questions' -Body @{
        type        = 'SINGLE_CHOICE'
        status      = 'ACTIVE'
        stemHtml    = "<p>Class question $index</p>"
        choices     = @(
            @{ key = 'A'; html = 'first' },
            @{ key = 'B'; html = 'second' },
            @{ key = 'C'; html = 'third' },
            @{ key = 'D'; html = 'fourth' }
        )
        answerKey   = @{ type = 'single_choice'; correct = 'A' }
        skillDomain = 'RW_INFORMATION_AND_IDEAS'
        sourceNote  = 'Class acceptance run'
    } -Token $adminToken
    $questionIds += ($created.Content | ConvertFrom-Json).id
}

$exam = Invoke-Api -Method POST -Path '/exams' -Body @{ title = 'Class acceptance exam' } -Token $teacherToken
$examId = ($exam.Content | ConvertFrom-Json).id
$draft = @{
    title    = 'Class acceptance exam'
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
Invoke-Api -Method PUT -Path "/exams/$examId" -Body $draft -Token $teacherToken | Out-Null
$ready = Invoke-Api -Method POST -Path "/exams/$examId/ready" -Token $teacherToken
Assert-Equal 'exam ready' 201 $ready.Status
$code = ($ready.Content | ConvertFrom-Json).code

$class = Invoke-Api -Method POST -Path '/classes' -Body @{ name = 'Acceptance class A' } -Token $teacherToken
Assert-Equal 'create class' 201 $class.Status
$classId = ($class.Content | ConvertFrom-Json).id

$dup = Invoke-Api -Method POST -Path '/classes' -Body @{ name = 'Acceptance class A' } -Token $teacherToken
Assert-Equal 'duplicate class name refused' 400 $dup.Status

$added = Invoke-Api -Method POST -Path "/classes/$classId/members" -Body @{ studentIds = @($students['cls_stu1'], $students['cls_stu2']) } -Token $teacherToken
Assert-Equal 'add class members' 201 $added.Status
Assert-Equal 'class member count' 2 (@(($added.Content | ConvertFrom-Json).items).Count)

$list = Invoke-Api -Method GET -Path '/classes' -Token $teacherToken
$classRow = @(($list.Content | ConvertFrom-Json).items | Where-Object { $_.id -eq $classId })[0]
Assert-Equal 'class list shows member count' 2 $classRow.memberCount

$linked = Invoke-Api -Method PUT -Path "/exams/$examId/classes" -Body @{ classIds = @($classId) } -Token $teacherToken
Assert-Equal 'link class to exam' 200 $linked.Status
$linkedBody = $linked.Content | ConvertFrom-Json
Assert-Equal 'exam roster count from class' 2 $linkedBody.rosterCount
Assert-Equal 'exam detail lists class' 'Acceptance class A' $linkedBody.classes[0].name

$attemptList = (Invoke-Api -Method GET -Path "/exams/$examId/attempts" -Token $teacherToken).Content | ConvertFrom-Json
Assert-Equal 'attempt list includes class members' 2 (@($attemptList.items).Count)

$stu1Login = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'cls_stu1'; password = 'demo1234' }
$stu1Token = ($stu1Login.Content | ConvertFrom-Json).accessToken
$stu2Login = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'cls_stu2'; password = 'demo1234' }
$stu2Token = ($stu2Login.Content | ConvertFrom-Json).accessToken
$stu3Login = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'cls_stu3'; password = 'demo1234' }
$stu3Token = ($stu3Login.Content | ConvertFrom-Json).accessToken

$preview1 = (Invoke-Api -Method GET -Path "/student/exam/$code" -Token $stu1Token).Content | ConvertFrom-Json
Assert-Equal 'class member can join' 'True' $preview1.canJoinNow
Assert-Equal 'class member marked in roster' 'True' $preview1.iAmInRoster

$preview3 = (Invoke-Api -Method GET -Path "/student/exam/$code" -Token $stu3Token).Content | ConvertFrom-Json
Assert-Equal 'outsider cannot join' 'False' $preview3.canJoinNow
$join3 = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $code } -Token $stu3Token
Assert-Equal 'outsider join refused' 403 $join3.Status
Assert-Equal 'outsider join code' 'NOT_IN_ROSTER' (($join3.Content | ConvertFrom-Json).code)

$join1 = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $code } -Token $stu1Token
Assert-Equal 'member join' 201 $join1.Status
$attempt1 = ($join1.Content | ConvertFrom-Json).attemptId

$removed1 = Invoke-Api -Method DELETE -Path "/classes/$classId/members/$($students['cls_stu1'])" -Token $teacherToken
Assert-Equal 'remove student from class' 200 $removed1.Status

$preview1b = (Invoke-Api -Method GET -Path "/student/exam/$code" -Token $stu1Token).Content | ConvertFrom-Json
Assert-Equal 'removed student with attempt can still join' 'True' $preview1b.canJoinNow
$join1b = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $code } -Token $stu1Token
Assert-Equal 'removed student resumes' 201 $join1b.Status
Assert-Equal 'resume same attempt' $attempt1 (($join1b.Content | ConvertFrom-Json).attemptId)
Assert-Equal 'resumed flag' 'True' (($join1b.Content | ConvertFrom-Json).resumed)
$questions1 = Invoke-Api -Method GET -Path "/attempts/$attempt1/questions" -Token $stu1Token
Assert-Equal 'removed student keeps loading questions' 200 $questions1.Status

$join2 = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $code } -Token $stu2Token
Assert-Equal 'other member join' 201 $join2.Status
Invoke-Api -Method DELETE -Path "/classes/$classId/members/$($students['cls_stu2'])" -Token $teacherToken | Out-Null

$attempt2 = ($join2.Content | ConvertFrom-Json).attemptId
$join2b = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $code } -Token $stu2Token
Assert-Equal 'member removed midway still resumes' $attempt2 (($join2b.Content | ConvertFrom-Json).attemptId)

$submit = Invoke-Api -Method POST -Path "/attempts/$attempt1/submit" -Body @{
    attemptId           = $attempt1
    answers             = @()
    moduleStates        = @()
    clientSubmittedAtMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
} -Token $stu1Token
Assert-Equal 'removed student can submit' 201 $submit.Status

Invoke-Api -Method PATCH -Path "/exams/$examId/report-settings" -Body @{ showResult = $true } -Token $teacherToken | Out-Null
$published = Invoke-Api -Method POST -Path "/exams/$examId/publish-report" -Token $teacherToken
Assert-Equal 'publish report' 201 $published.Status
$report = Invoke-Api -Method GET -Path "/attempts/$attempt1/review" -Token $stu1Token
Assert-Equal 'removed student can view report' 200 $report.Status

$deletedClass = Invoke-Api -Method DELETE -Path "/classes/$classId" -Token $teacherToken
Assert-Equal 'delete class' 200 $deletedClass.Status
$join3b = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $code } -Token $stu3Token
Assert-Equal 'outsider still refused after class deleted' 403 $join3b.Status
$join2c = Invoke-Api -Method POST -Path '/student/join' -Body @{ code = $code } -Token $stu2Token
Assert-Equal 'started attempt survives class deletion' $attempt2 (($join2c.Content | ConvertFrom-Json).attemptId)

$studentClasses = Invoke-Api -Method GET -Path '/classes' -Token $stu1Token
Assert-Equal 'student cannot list classes' 403 $studentClasses.Status

Clear-Fixtures

if ($failures.Count -gt 0) {
    Write-Host ''
    Write-Host "Class acceptance failed: $($failures.Count) check(s) did not pass" -ForegroundColor Red
    $failures | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
    throw "Class acceptance failed: $($failures.Count) check(s) did not pass"
}

Write-Host ''
Write-Host 'Class acceptance passed' -ForegroundColor Green
