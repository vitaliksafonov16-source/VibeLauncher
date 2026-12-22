$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
$portable = Join-Path $root 'dist\VibeLauncher'
$outDir = Join-Path $root 'dist\setup'
$stage = Join-Path $env:TEMP 'vibelauncher-setup-payload'
$payload = Join-Path $env:TEMP 'vibelauncher-setup-payload.zip'
$version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$setup = Join-Path $root 'installer\Setup.exe'
$output = Join-Path $outDir "VibeLauncher-$version-Setup.exe"

if (!(Test-Path (Join-Path $portable 'VibeLauncher.exe'))) { throw 'dist\VibeLauncher\VibeLauncher.exe not found. Build portable first.' }
New-Item -ItemType Directory -Force $outDir | Out-Null
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force $stage | Out-Null

Write-Host '[setup] staging portable payload (without data)...'
robocopy $portable $stage /E /XD data /NFL /NDL /NJH /NJS /R:1 /W:1 | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed: $LASTEXITCODE" }

Write-Host '[setup] compressing payload...'
Add-Type -AssemblyName System.IO.Compression.FileSystem
if (Test-Path $payload) { Remove-Item $payload -Force }
[IO.Compression.ZipFile]::CreateFromDirectory($stage, $payload, [IO.Compression.CompressionLevel]::Optimal, $false)
$payloadMb = [math]::Round((Get-Item $payload).Length / 1MB, 1)
Write-Host "[setup] payload: $payloadMb MB"

Write-Host '[setup] compiling WPF installer...'
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$base = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319'
$refs = @(
  "$base\WPF\PresentationFramework.dll",
  "$base\WPF\PresentationCore.dll",
  "$base\WPF\WindowsBase.dll",
  "$base\System.Xaml.dll",
  "$base\System.IO.Compression.dll",
  "$base\System.IO.Compression.FileSystem.dll",
  "$base\System.IO.Compression.ZipFile.dll",
  "$base\System.Windows.Forms.dll",
  "$base\System.Drawing.dll",
  "$base\System.Core.dll"
)
if (Test-Path $output) { Remove-Item $output -Force }
$args = @('/nologo', '/target:winexe', '/platform:x64', '/optimize+', "/out:$setup")
foreach ($ref in $refs) { $args += "/r:$ref" }
$args += "/resource:$payload,payload.zip"
$args += "/resource:$(Join-Path $root 'build\icon.png'),icon.png"
$args += "/resource:$(Join-Path $root 'installer\assets\landscape.png'),landscape.png"
$args += "/resource:$(Join-Path $root 'installer\assets\MinecraftDefault-Regular.ttf'),fonts/MinecraftDefault-Regular.ttf"
$args += "/resource:$(Join-Path $root 'installer\assets\MinecraftDefault-Bold.ttf'),fonts/MinecraftDefault-Bold.ttf"
$args += (Join-Path $root 'installer\Setup.cs')
& $csc @args
if ($LASTEXITCODE -ne 0) { throw "csc failed: $LASTEXITCODE" }
Copy-Item $setup $output -Force
Remove-Item $setup -Force
$setupMb = [math]::Round((Get-Item $output).Length / 1MB, 1)
Write-Host "[setup] created $output ($setupMb MB)"
Write-Host '[setup] note: unsigned; SmartScreen may warn.'
