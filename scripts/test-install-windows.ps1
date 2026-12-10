param(
  [string]$BundleDir = "target\release\bundle"
)

$ErrorActionPreference = "Stop"

Write-Host "[win-pkg-test] Inspecting bundle directory: $BundleDir"

# 1. MSI silent install & uninstall test
$msi = Get-ChildItem -Path $BundleDir -Recurse -Filter "*.msi" | Select-Object -First 1
if ($null -ne $msi) {
  Write-Host "[win-pkg-test] Found MSI: $($msi.FullName)"
  $installLog = Join-Path $env:TEMP "return-msi-install.log"
  $uninstallLog = Join-Path $env:TEMP "return-msi-uninstall.log"

  $pInstall = Start-Process -FilePath "msiexec.exe" -ArgumentList "/i `"$($msi.FullName)`" /qn /l*v `"$installLog`"" -Wait -PassThru
  if ($pInstall.ExitCode -ne 0) {
    throw "MSI install failed with exit code $($pInstall.ExitCode)"
  }

  $installedExe = Get-ChildItem -Path "$env:ProgramFiles\return" -Filter "*.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($null -eq $installedExe) {
    Write-Host "[win-pkg-test] Checking per-user Program Files fallback..."
    $installedExe = Get-ChildItem -Path "$env:LOCALAPPDATA\Programs\return" -Filter "*.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
  }
  if ($null -eq $installedExe) {
    throw "MSI installed binary not found after msiexec /i"
  }
  Write-Host "[win-pkg-test] Verified MSI installed binary: $($installedExe.FullName)"

  $pUninstall = Start-Process -FilePath "msiexec.exe" -ArgumentList "/x `"$($msi.FullName)`" /qn /l*v `"$uninstallLog`"" -Wait -PassThru
  if ($pUninstall.ExitCode -ne 0) {
    throw "MSI uninstall failed with exit code $($pUninstall.ExitCode)"
  }
  if (Test-Path $installedExe.FullName) {
    throw "MSI binary still exists after uninstall: $($installedExe.FullName)"
  }
  Write-Host "[win-pkg-test] MSI install + uninstall test PASSED."
} else {
  Write-Warning "[win-pkg-test] No .msi artifact found under $BundleDir"
}

# 2. NSIS silent per-user install & uninstall test (no UAC required)
$nsis = Get-ChildItem -Path $BundleDir -Recurse -Filter "*-setup.exe" | Select-Object -First 1
if ($null -ne $nsis) {
  Write-Host "[win-pkg-test] Found NSIS installer: $($nsis.FullName)"
  $pNsis = Start-Process -FilePath $nsis.FullName -ArgumentList "/S" -Wait -PassThru
  if ($pNsis.ExitCode -ne 0) {
    throw "NSIS silent install failed with exit code $($pNsis.ExitCode)"
  }

  $nsisDir = Join-Path $env:LOCALAPPDATA "return"
  $nsisExe = Get-ChildItem -Path $nsisDir -Filter "*.exe" -ErrorAction SilentlyContinue | Where-Object { $_.Name -notlike "*uninstall*" } | Select-Object -First 1
  if ($null -eq $nsisExe) {
    throw "NSIS installed binary not found in $nsisDir"
  }
  Write-Host "[win-pkg-test] Verified NSIS installed binary: $($nsisExe.FullName)"

  $uninstaller = Join-Path $nsisDir "uninstall.exe"
  if (Test-Path $uninstaller) {
    $pUn = Start-Process -FilePath $uninstaller -ArgumentList "/S" -Wait -PassThru
    if ($pUn.ExitCode -ne 0) {
      throw "NSIS silent uninstall failed with exit code $($pUn.ExitCode)"
    }
    Start-Sleep -Seconds 2
  }
  Write-Host "[win-pkg-test] NSIS install + uninstall test PASSED."
} else {
  Write-Warning "[win-pkg-test] No NSIS *-setup.exe artifact found under $BundleDir"
}
