# Builds dist/writeright-<version>.zip containing only the files the extension needs
# (no tests, no git data), ready to share or upload to the Chrome Web Store.
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

$root = Split-Path -Parent $PSScriptRoot
$version = (Get-Content "$root\manifest.json" -Raw | ConvertFrom-Json).version
$dist = Join-Path $root "dist"
$zipPath = Join-Path $dist "writeright-$version.zip"

New-Item -ItemType Directory -Force $dist | Out-Null
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }

$files = @(Get-Item "$root\manifest.json", "$root\PRIVACY.md") +
         @(Get-ChildItem "$root\src", "$root\icons" -Recurse -File)

$zip = [System.IO.Compression.ZipFile]::Open($zipPath, "Create")
try {
  foreach ($f in $files) {
    # Forward slashes: zips made with backslashes are rejected by the Chrome Web Store.
    $name = $f.FullName.Substring($root.Length + 1).Replace("\", "/")
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, $name) | Out-Null
  }
} finally {
  $zip.Dispose()
}

Write-Host "Created $zipPath"
Write-Host "SHA-256: $((Get-FileHash $zipPath -Algorithm SHA256).Hash)"
