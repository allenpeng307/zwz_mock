# Smoke test against a running API instance: health, login, auth guard.
$ErrorActionPreference = 'Stop'

$BaseUrl = 'http://127.0.0.1:3000/api'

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
    if ($Body) {
        $params['ContentType'] = 'application/json'
        $params['Body'] = ($Body | ConvertTo-Json -Compress)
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

$failures = New-Object System.Collections.Generic.List[string]

function Assert-Equal {
    param([string]$Label, $Expected, $Actual)
    if ($Expected -ne $Actual) {
        $failures.Add("$Label expected [$Expected] but got [$Actual]")
        Write-Host "FAIL $Label -> $Actual"
    }
    else {
        Write-Host "PASS $Label"
    }
}

$health = Invoke-Api -Method GET -Path '/health'
$healthBody = $health.Content | ConvertFrom-Json
Assert-Equal 'health status' 200 $health.Status
Assert-Equal 'health ok' $true $healthBody.ok
Assert-Equal 'health db' 'up' $healthBody.db

$login = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'teacher'; password = 'demo1234' }
Assert-Equal 'login status' 201 $login.Status
$token = ($login.Content | ConvertFrom-Json).accessToken
Assert-Equal 'login role' 'TEACHER' ($login.Content | ConvertFrom-Json).user.role

$me = Invoke-Api -Method GET -Path '/auth/me' -Token $token
Assert-Equal 'me status' 200 $me.Status
Assert-Equal 'me username' 'teacher' ($me.Content | ConvertFrom-Json).username

$anonymous = Invoke-Api -Method GET -Path '/auth/me'
Assert-Equal 'anonymous me status' 401 $anonymous.Status

$wrongPassword = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'teacher'; password = 'not-the-password' }
$unknownUser = Invoke-Api -Method POST -Path '/auth/login' -Body @{ username = 'no-such-user'; password = 'not-the-password' }
Assert-Equal 'wrong password status' 401 $wrongPassword.Status
Assert-Equal 'unknown user status' 401 $unknownUser.Status
Assert-Equal 'wrong password message' ($wrongPassword.Content | ConvertFrom-Json).message ($unknownUser.Content | ConvertFrom-Json).message

if ($failures.Count -gt 0) {
    throw "Smoke test failed: $($failures.Count) check(s) did not pass"
}

Write-Host 'Smoke test passed'
