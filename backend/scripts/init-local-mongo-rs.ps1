param(
  [ValidateSet('start', 'stop', 'status')]
  [string]$Action = 'start',
  [int]$Port = 27017,
  [string]$DataDir = "$env:TEMP\bfms-pacs-mongo-rs"
)

$mongodPath = 'C:\Program Files\MongoDB\Server\8.3\bin\mongod.exe'
$pidFile = Join-Path $DataDir 'mongod.pid'

if ($Action -eq 'stop') {
  if (Test-Path $pidFile) {
    $procId = Get-Content $pidFile -ErrorAction SilentlyContinue
    if ($procId) {
      Stop-Process -Id ([int]$procId) -Force -ErrorAction SilentlyContinue
    }
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
  }
  Write-Output "Stopped local MongoDB replica set (pid file cleaned)."
  exit 0
}

if ($Action -eq 'status') {
  Test-NetConnection -ComputerName 127.0.0.1 -Port $Port -InformationLevel Detailed
  exit 0
}

if (-not (Test-Path $mongodPath)) {
  Write-Error "mongod.exe not found at $mongodPath"
  exit 1
}

New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
$logPath = Join-Path $DataDir 'mongod.log'

$proc = Start-Process -FilePath $mongodPath `
  -ArgumentList @('--replSet', 'rs0', '--port', "$Port", '--dbpath', $DataDir, '--logpath', $logPath, '--bind_ip', '127.0.0.1') `
  -PassThru -WindowStyle Hidden

Set-Content -Path $pidFile -Value $proc.Id
Write-Output "Started mongod (PID $($proc.Id)) on 127.0.0.1:$Port with replSet rs0"
