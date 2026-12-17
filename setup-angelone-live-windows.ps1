$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$envPath = Join-Path $projectRoot '.env'

if (-not (Test-Path $envPath)) {
    throw 'Missing .env. Run Copy-Item .env.example .env first.'
}

$network = Get-NetIPConfiguration |
    Where-Object {
        $_.NetAdapter.Status -eq 'Up' -and
        $_.IPv4DefaultGateway -and
        $_.IPv4Address
    } |
    Select-Object -First 1

if (-not $network) {
    throw 'No active IPv4 network adapter with a default gateway was found.'
}

$localAddress = @($network.IPv4Address) |
    Where-Object { $_.IPAddress -and $_.IPAddress -notlike '169.254*' } |
    Select-Object -First 1

$localIp = $localAddress.IPAddress
$macAddress = $network.NetAdapter.MacAddress

if (-not $localIp -or -not $macAddress) {
    throw 'Could not determine the local IPv4 address or MAC address.'
}

try {
    $publicIp = (Invoke-RestMethod -Uri 'https://api.ipify.org' -TimeoutSec 10).ToString().Trim()
} catch {
    $publicIp = Read-Host 'Could not detect public IP automatically. Enter the public IPv4 registered with Angel One'
}

if ($publicIp -notmatch '^\d{1,3}(\.\d{1,3}){3}$') {
    throw 'A valid public IPv4 address is required.'
}

$lines = [System.Collections.Generic.List[string]]::new()
[System.IO.File]::ReadAllLines($envPath) | ForEach-Object { [void]$lines.Add($_) }

function Get-DotEnvValue([string]$Name) {
    $pattern = '^\s*' + [regex]::Escape($Name) + '\s*=\s*(.*)$'
    foreach ($line in $lines) {
        if ($line -match $pattern) { return $Matches[1].Trim().Trim('"').Trim("'") }
    }
    return ''
}

$key = Get-DotEnvValue 'ANGELONE_CREDENTIAL_ENCRYPTION_KEY'
if ([string]::IsNullOrWhiteSpace($key)) {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $key = [System.BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
} else {
    $validHex = $key -match '^[0-9a-fA-F]{64}$'
    $validBase64 = $false
    try {
        $decoded = [Convert]::FromBase64String($key)
        $validBase64 = ($decoded.Length -eq 32 -and [Convert]::ToBase64String($decoded) -eq $key)
    } catch { $validBase64 = $false }
    if (-not ($validHex -or $validBase64)) {
        throw 'Existing ANGELONE_CREDENTIAL_ENCRYPTION_KEY is invalid. It was not replaced; inspect it manually to avoid losing access to stored encrypted credentials.'
    }
}

$settings = [ordered]@{
    ANGELONE_USER_CONNECTIONS_ENABLED = 'true'
    ANGELONE_PERSONAL_LOCAL_MODE = 'true'
    ANGELONE_COMMERCIAL_APPROVAL_CONFIRMED = 'false'
    ANGELONE_CREDENTIAL_ENCRYPTION_KEY = $key
    ANGELONE_CLIENT_LOCAL_IP = $localIp
    ANGELONE_CLIENT_PUBLIC_IP = $publicIp
    ANGELONE_MAC_ADDRESS = $macAddress
}

foreach ($name in $settings.Keys) {
    $pattern = '^\s*' + [regex]::Escape($name) + '\s*='
    $found = $false
    for ($i = 0; $i -lt $lines.Count; $i++) {
        if ($lines[$i] -match $pattern) {
            $lines[$i] = "$name=$($settings[$name])"
            $found = $true
            break
        }
    }
    if (-not $found) { [void]$lines.Add("$name=$($settings[$name])") }
}

[System.IO.File]::WriteAllLines($envPath, $lines, [System.Text.UTF8Encoding]::new($false))

Write-Host ''
Write-Host 'Angel One local connection settings saved to .env.' -ForegroundColor Green
Write-Host "Local IP : $localIp"
Write-Host "Public IP: $publicIp"
Write-Host "MAC      : $macAddress"
Write-Host 'Encryption key: retained/generated and NOT printed.' -ForegroundColor Green
Write-Host 'Next: restart npm run dev, then save your API key/client code and log in from Account & Security.' -ForegroundColor Cyan
Write-Host 'Do not share .env, API key, PIN, TOTP, JWT or feed token.' -ForegroundColor Yellow
