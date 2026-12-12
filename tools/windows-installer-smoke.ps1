$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
$diag = Join-Path $PWD 'windows-smoke-artifacts'
New-Item -ItemType Directory -Force -Path $diag | Out-Null
$transcript = Join-Path $diag 'smoke-transcript.log'
Start-Transcript -Path $transcript -Force | Out-Null
$exitCode = 0
$installCode = 'not-run'
$uninstallCode = 'not-run'
$appProcess = $null
$installer = Get-ChildItem release -Filter '*-Setup-*.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
$installLog = Join-Path $diag 'install.log'
$uninstallLog = Join-Path $diag 'uninstall.log'
$serverLogDir = Join-Path $diag 'server'
$healthLog = Join-Path $diag 'health-check.log'
$serviceLog = Join-Path $diag 'services.log'
$eventsLog = Join-Path $diag 'application-events.log'
$folderLog = Join-Path $diag 'installed-folder.txt'
try {
  if (-not $installer) { throw 'Installer EXE not found in release/.' }
  $env:INFOFLEX_SERVER_MODE = 'server'
  $env:INFOFLEX_DIAGNOSTICS_DIR = $serverLogDir
  $install = Start-Process -FilePath $installer.FullName -ArgumentList "/S /LOG=`"$installLog`"" -PassThru
  if (-not $install.WaitForExit(180000)) { Stop-Process -Id $install.Id -Force -ErrorAction SilentlyContinue; throw 'Silent installer exceeded 180-second timeout.' }
  $install.Refresh()
  $installCode = $install.ExitCode
  "installer=$($installer.FullName)`ninstall_exit_code=$installCode`ninstall_log=$installLog`nadmin=$( [bool](([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) )" | Set-Content (Join-Path $diag 'run-context.txt')
  if ($installCode -ne 0) { throw "Silent install exited $installCode" }
  $app = Join-Path $env:ProgramFiles 'Infoflex/Infoflex.exe'
  $uninstaller = Join-Path $env:ProgramFiles 'Infoflex/Uninstall Infoflex.exe'
  $end = (Get-Date).AddSeconds(90)
  while ((Get-Date) -lt $end -and -not (Test-Path $app)) { Start-Sleep -Milliseconds 500 }
  if (Test-Path (Join-Path $env:ProgramFiles 'Infoflex')) { Get-ChildItem (Join-Path $env:ProgramFiles 'Infoflex') -Recurse -Force | Select-Object FullName,Length,Mode | Format-Table -AutoSize | Out-String -Width 300 | Set-Content $folderLog } else { 'Install folder missing' | Set-Content $folderLog }
  if (-not (Test-Path $app)) { throw "Installed executable missing at $app (installer may have presented UI/input gate)." }
  $appProcess = Start-Process -FilePath $app -PassThru
  $deadline = (Get-Date).AddSeconds(60)
  $healthy = $false
  while ((Get-Date) -lt $deadline) {
    try {
      $response = Invoke-WebRequest -Uri 'http://127.0.0.1:4310/api/health' -TimeoutSec 3 -UseBasicParsing
      "$(Get-Date -Format o) HTTP $($response.StatusCode)`n$($response.Content)" | Add-Content $healthLog
      if ($response.StatusCode -eq 200) { $healthy = $true; break }
    } catch { "$(Get-Date -Format o) $($_.Exception.Message)" | Add-Content $healthLog }
    Start-Sleep -Seconds 2
  }
  if (-not $healthy) { throw 'Server health check failed after 60 seconds of retries.' }
  $setup = Invoke-WebRequest -Uri 'http://127.0.0.1:4310/api/setup/status' -TimeoutSec 5 -UseBasicParsing
  "setup_status=$($setup.StatusCode)`n$($setup.Content)" | Add-Content $healthLog
  if ($setup.Content -notmatch 'needsSetup') { throw 'Setup status response did not contain needsSetup.' }
} catch { $exitCode = 1; "SMOKE_ERROR: $($_ | Out-String)" | Add-Content $transcript }
finally {
  Get-Service -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'infoflex' -or $_.DisplayName -match 'infoflex' } | Format-List * | Out-String -Width 300 | Set-Content $serviceLog
  if (-not (Get-Item $serviceLog).Length) { 'No Infoflex Windows services found.' | Set-Content $serviceLog }
  try { Get-WinEvent -FilterHashtable @{LogName='Application'; StartTime=(Get-Date).AddHours(-2)} -ErrorAction Stop | Where-Object { $_.ProviderName -match 'Infoflex|Application Error|Windows Error Reporting|.NET Runtime' -or $_.Message -match 'Infoflex' } | Select-Object TimeCreated,ProviderName,Id,LevelDisplayName,Message | Format-List | Out-String -Width 300 | Set-Content $eventsLog } catch { "Event log query failed/no matching events: $_" | Set-Content $eventsLog }
  Get-Process Infoflex -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  if ($appProcess) { Stop-Process -Id $appProcess.Id -Force -ErrorAction SilentlyContinue }
  $uninstaller = Join-Path $env:ProgramFiles 'Infoflex/Uninstall Infoflex.exe'
  if (Test-Path $uninstaller) {
    try { $remove = Start-Process -FilePath $uninstaller -ArgumentList "/S /LOG=`"$uninstallLog`"" -PassThru; if (-not $remove.WaitForExit(120000)) { Stop-Process -Id $remove.Id -Force -ErrorAction SilentlyContinue; throw 'Uninstaller exceeded 120-second timeout.' }; $remove.Refresh(); $uninstallCode = $remove.ExitCode } catch { "uninstall_exception=$_" | Add-Content $transcript; $uninstallCode = 'exception'; $exitCode = 1 }
  }
  "uninstall_exit_code=$uninstallCode" | Set-Content (Join-Path $diag 'uninstall-result.txt')
  if ($uninstallCode -ne 0 -and $uninstallCode -ne 'not-run') { $exitCode = 1 }
  $installDir = Join-Path $env:ProgramFiles 'Infoflex'
  "install_folder_exists_after_uninstall=$(Test-Path $installDir)`ninfoflex_processes_after_uninstall=$((Get-Process Infoflex -ErrorAction SilentlyContinue | Measure-Object).Count)" | Set-Content (Join-Path $diag 'post-uninstall.txt')
  Stop-Transcript | Out-Null
  Get-ChildItem $diag -File | ForEach-Object { "===== $($_.Name) (last 100 lines) ====="; Get-Content $_.FullName -Tail 100 -ErrorAction SilentlyContinue }
}
if ($exitCode -ne 0) { exit 1 }
