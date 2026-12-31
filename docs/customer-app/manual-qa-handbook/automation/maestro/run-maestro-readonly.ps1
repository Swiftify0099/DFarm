# Safe Prompt 2 Runner — Requires dedicated Android device/emulator (>=4GB free RAM) & Maestro CLI.
# NEVER run against owner's personal device or with DFARM_QA_ALLOW_LIVE_WRITES=true.
param(
  [string]$Target = "local",
  [string]$ApkPath = "apps/dfarm-customer-app/android/app/build/outputs/apk/debug/app-debug.apk"
)

if (-not (Get-Command maestro -ErrorAction SilentlyContinue)) {
  Write-Error "Maestro CLI is not installed. Install from https://docs.maestro.dev/ before running."
  exit 1
}
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
$devs = & $adb devices | Select-String "\tdevice$"
if (-not $devs) {
  Write-Error "No online Android device/emulator detected. Attach a dedicated test device or AVD (recommended hw.ramSize=4096MB on 8GB hosts)."
  exit 1
}
Write-Host "Running Maestro read-only flows against com.dfarm.customer (Target=$Target)..."
$outDir = Join-Path $PSScriptRoot "..\..\evidence\prompt2\maestro-artifacts"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
maestro test (Join-Path $PSScriptRoot "flows") --format junit --output (Join-Path $outDir "junit.xml")
