param(
  [string]$Action = 'status',
  [double]$Position = -1,
  [string]$Source = '',
  [string]$Group = ''
)

# System media session bridge (SMTC). Enumerates every Windows SMTC session,
# skips VibeLauncher's own media session, and surfaces Yandex Music, Spotify
# (desktop app or browser) and any other playing media app/browser as one
# generic source model. -Group filters preferred services (yandex/spotify);
# -Source pins an exact session AUMID returned in "sessions".
$ErrorActionPreference = 'Stop'
try {
  [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
} catch {}

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await($operation, $type) {
  $method = $asTaskGeneric.MakeGenericMethod($type)
  $task = $method.Invoke($null, @($operation))
  $task.Wait(-1) | Out-Null
  $task.Result
}

[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null

# WinRT streams are projected as __ComObject in Windows PowerShell, so the
# IInputStream cast needed by DataReader fails there. A tiny compiled helper
# reads artwork reliably. It is compiled once with csc and cached in %TEMP%.
$thumbHelperName = 'VibeLauncherSmtcThumb_v2'
$thumbHelperType = $null
function Ensure-ThumbHelper {
  if ($script:thumbHelperType) { return $true }
  try {
    $cacheDir = Join-Path ([System.IO.Path]::GetTempPath()) 'vibelauncher-smtc'
    if (-not (Test-Path $cacheDir)) { New-Item -ItemType Directory -Force -Path $cacheDir | Out-Null }
    $dll = Join-Path $cacheDir "$thumbHelperName.dll"
    if (-not (Test-Path $dll)) {
      $cscCandidates = @(
        (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
        (Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
      )
      $csc = $cscCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
      if (-not $csc) { return $false }
      $winMeta = Join-Path $env:WINDIR 'System32\WinMetadata'
      $rtPlatform = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\System.Runtime.WindowsRuntime.dll'
      if (-not (Test-Path $rtPlatform)) { $rtPlatform = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\System.Runtime.WindowsRuntime.dll' }
      $rtFacade = Join-Path ${env:ProgramFiles(x86)} 'Reference Assemblies\Microsoft\Framework\.NETFramework\v4.8\Facades\System.Runtime.dll'
      if (-not (Test-Path $rtFacade)) {
        $rtFacade = Get-ChildItem (Join-Path $env:WINDIR 'Microsoft.NET\assembly\GAC_MSIL\System.Runtime') -Recurse -Filter 'System.Runtime.dll' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
      }
      $referenceSets = New-Object System.Collections.ArrayList
      $unionCandidates = @()
      $kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\UnionMetadata'
      if (Test-Path $kits) {
        $unionCandidates = Get-ChildItem $kits -Recurse -Filter 'Windows.winmd' -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -ExpandProperty FullName
      }
      foreach ($union in @($unionCandidates)) {
        [void]$referenceSets.Add(@($union, $rtPlatform, $rtFacade))
      }
      $fallbackRefs = @(
        (Join-Path $winMeta 'Windows.Media.winmd'),
        (Join-Path $winMeta 'Windows.Storage.winmd'),
        (Join-Path $winMeta 'Windows.Foundation.winmd'),
        $rtPlatform,
        $rtFacade
      )
      $contract = Get-ChildItem (Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\References') -Recurse -Filter 'Windows.Foundation.FoundationContract.winmd' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
      if ($contract) { $fallbackRefs += $contract }
      [void]$referenceSets.Add($fallbackRefs)
      $cs = @'
using System;
using System.Runtime.InteropServices.WindowsRuntime;
using Windows.Media.Control;
using Windows.Storage.Streams;
public static class VibeLauncherSmtcThumb_v2 {
  public static string Read(RandomAccessStreamReference refThumb) {
    try {
      if (refThumb == null) return "";
      using (var stream = refThumb.OpenReadAsync().AsTask().GetAwaiter().GetResult()) {
        if (stream.Size <= 0 || stream.Size > 1500000) return "";
        using (var reader = new DataReader(stream.GetInputStreamAt(0))) {
          reader.LoadAsync((uint)stream.Size).AsTask().GetAwaiter().GetResult();
          var bytes = new byte[stream.Size];
          reader.ReadBytes(bytes);
          var type = stream.ContentType;
          if (string.IsNullOrEmpty(type)) type = "image/png";
          return "data:" + type + ";base64," + Convert.ToBase64String(bytes);
        }
      }
    } catch { return ""; }
  }
}
'@
      $csFile = Join-Path $cacheDir "$thumbHelperName.cs"
      Set-Content -Path $csFile -Value $cs -Encoding ascii
      $outDll = Join-Path $cacheDir ("$thumbHelperName." + [Guid]::NewGuid().ToString('N') + '.dll')
      $compiled = $false
      foreach ($refSet in $referenceSets) {
        $refs = @($refSet | Where-Object { $_ })
        $valid = $true
        foreach ($ref in $refs) { if (-not (Test-Path $ref)) { $valid = $false; break } }
        if (-not $valid) { continue }
        try { if (Test-Path $outDll) { Remove-Item $outDll -Force } } catch {}
        $argsList = @('/nologo', '/target:library', "/out:$outDll")
        foreach ($ref in $refs) { $argsList += "/reference:$ref" }
        $argsList += $csFile
        & $csc @argsList 2>&1 | Out-Null
        if (Test-Path $outDll) { $compiled = $true; break }
      }
      if (-not $compiled) { return $false }
      try { Move-Item -Path $outDll -Destination $dll -Force } catch { $dll = $outDll }
    }
    Add-Type -Path $dll
    $script:thumbHelperType = [VibeLauncherSmtcThumb_v2]
    return $true
  } catch {
    return $false
  }
}

function Get-SessionKind([string]$source) {
  $s = ([string]$source).ToLowerInvariant()
  if (-not $s) { return 'other' }
  if ($s -match 'vibelauncher') { return 'self' }
  if (($s -match 'yandex|\u044f\u043d\u0434\u0435\u043a\u0441') -and ($s -match 'music|\u043c\u0443\u0437\u044b\u043a')) { return 'yandex-desktop' }
  if ($s -match 'a025c540') { return 'yandex-desktop' }
  if ($s -match 'spotify') { return 'spotify-desktop' }
  if ($s -match 'yandexbrowser|chrome|msedge|microsoftedge|firefox|opera|brave|vivaldi|browser|chromium|safari') { return 'browser' }
  return 'desktop'
}

function Get-AppLabel([string]$source, [string]$kind) {
  if ($kind -eq 'yandex-desktop') { return 'Yandex Music' }
  $s = ([string]$source).ToLowerInvariant()
  if ($kind -eq 'spotify-desktop') { return 'Spotify' }
  if ($kind -eq 'browser') {
    if ($s -match 'yandex|browser') { return 'Yandex Browser' }
    if ($s -match 'msedge|microsoftedge|\bedge\b') { return 'Microsoft Edge' }
    if ($s -match 'chrome|chromium') { return 'Chrome' }
    if ($s -match 'firefox') { return 'Firefox' }
    if ($s -match 'opera') { return 'Opera' }
    if ($s -match 'brave') { return 'Brave' }
    if ($s -match 'vivaldi') { return 'Vivaldi' }
    if ($s -match 'safari') { return 'Safari' }
    return 'Browser'
  }
  if ($s -match 'zune|mediaplayer|media player') { return 'Media Player' }
  if ($s -match 'vlc') { return 'VLC' }
  if ($s -match 'musicbee') { return 'MusicBee' }
  if ($s -match 'aimp') { return 'AIMP' }
  if ($s -match 'foobar') { return 'foobar2000' }
  if ($s -match 'deezer') { return 'Deezer' }
  if ($s -match 'soundcloud') { return 'SoundCloud' }
  if ($s -match 'itunes|applemusic|apple music') { return 'Apple Music' }
  if ($kind -eq 'desktop') {
    $base = ($s -replace '!.*$', '') -replace '\.exe$', ''
    if ($base -match '([a-z0-9\u0400-\u04ff][a-z0-9\u0400-\u04ff ._-]+)$') { $base = $Matches[1].Trim() }
    if ($base.Length -gt 0 -and $base.Length -le 32) { return $base }
    return 'Media app'
  }
  return ''
}

function Get-BrowserHints {
  # Browsers expose only their own AUMID in SMTC, not the active site URL.
  # Window titles give light hints for Yandex Music and Spotify web players.
  $hints = [pscustomobject]@{ yandex = $false; spotify = $false }
  try {
    $yandexPattern = '\u044f\u043d\u0434\u0435\u043a\u0441[\s.]*\u043c\u0443\u0437\u044b\u043a|\u044f\u043d\u0434\u0435\u043a\u0441[\s.]*\u043c\u0443\u0437\u044b\u043a\u0430|yandex\s*music|music\.yandex'
    $spotifyPattern = 'spotify'
    $procs = Get-Process -ErrorAction SilentlyContinue | Where-Object {
      $_.MainWindowTitle -and $_.ProcessName -match 'browser|chrome|msedge|firefox|opera|brave|vivaldi|chromium'
    }
    foreach ($proc in $procs) {
      $title = [string]$proc.MainWindowTitle
      if ($title -match $yandexPattern) { $hints.yandex = $true }
      if ($title -match $spotifyPattern) { $hints.spotify = $true }
    }
  } catch {}
  return $hints
}

function Read-Thumbnail($props, [string]$key, [bool]$allowFetch) {
  try {
    $cacheDir = Join-Path ([System.IO.Path]::GetTempPath()) 'vibelauncher-smtc'
    if (-not (Test-Path $cacheDir)) { New-Item -ItemType Directory -Force -Path $cacheDir | Out-Null }
    $sha = [System.Security.Cryptography.SHA1]::Create()
    $hashBytes = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes([string]$key))
    $hash = ([BitConverter]::ToString($hashBytes) -replace '-', '').ToLowerInvariant()
    $cacheFile = Join-Path $cacheDir "thumb-$hash.txt"
    if (Test-Path $cacheFile) {
      $cached = (Get-Content -Raw -Encoding ASCII $cacheFile)
      if ($cached -and $cached.StartsWith('data:image/')) { return $cached.Trim() }
    }
    if (-not $allowFetch) { return '' }
    if (-not $props -or -not $props.Thumbnail) { return '' }
    if (-not (Ensure-ThumbHelper)) { return '' }
    $data = [VibeLauncherSmtcThumb_v2]::Read($props.Thumbnail)
    if ($data -and $data.StartsWith('data:image/')) {
      try { Set-Content -Path $cacheFile -Value $data -Encoding ASCII -NoNewline } catch {}
      return $data
    }
    return ''
  } catch {
    return ''
  }
}

function Read-Session($session, [string]$kind, [string]$serviceGroup) {
  $props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
  $timeline = $session.GetTimelineProperties()
  $play = $session.GetPlaybackInfo()
  $start = [double]$timeline.StartTime.TotalSeconds
  $duration = [Math]::Max(0, [double]$timeline.EndTime.TotalSeconds - $start)
  $position = [Math]::Max(0, [double]$timeline.Position.TotalSeconds - $start)
  [pscustomobject]@{
    session = $session
    source = [string]$session.SourceAppUserModelId
    kind = $kind
    group = $serviceGroup
    title = [string]$props.Title
    artist = [string]$props.Artist
    album = [string]$props.AlbumTitle
    status = [string]$play.PlaybackStatus
    position = $position
    duration = $duration
    props = $props
  }
}

$browserHints = Get-BrowserHints
$manager = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$records = New-Object System.Collections.ArrayList
foreach ($session in @($manager.GetSessions())) {
  if (-not $session) { continue }
  try {
    $source = [string]$session.SourceAppUserModelId
    $kind = Get-SessionKind $source
    if ($kind -eq 'self') { continue }
    if ($kind -eq 'other') { continue }
    $serviceGroup = 'app'
    if ($kind -eq 'yandex-desktop' -or ($kind -eq 'browser' -and $browserHints.yandex)) { $serviceGroup = 'yandex' }
    elseif ($kind -eq 'spotify-desktop' -or ($kind -eq 'browser' -and $browserHints.spotify)) { $serviceGroup = 'spotify' }
    elseif ($kind -eq 'browser') { $serviceGroup = 'browser' }
    $record = Read-Session $session $kind $serviceGroup
    if (-not $record.title -and -not $record.artist) { continue }
    [void]$records.Add($record)
  } catch {}
}

function Get-RecordScore($record) {
  $playing = $record.status -eq 'Playing'
  if ($record.kind -eq 'yandex-desktop' -or $record.kind -eq 'spotify-desktop') {
    if ($playing) { return 100 }
    if ($record.status -eq 'Paused' -or $record.status -eq 'Playing') { return 72 }
    return 46
  }
  if ($record.kind -eq 'browser') {
    $known = $record.group -eq 'yandex' -or $record.group -eq 'spotify'
    if ($playing -and $known) { return 94 }
    if ($playing) { return 64 }
    if ($known) { return 38 }
    return 14
  }
  if ($record.kind -eq 'desktop') {
    if ($playing) { return 84 }
    if ($record.status -eq 'Paused') { return 52 }
    return 24
  }
  return 0
}

$candidates = @($records)
$normalizedGroup = ([string]$Group).ToLowerInvariant()
if ($normalizedGroup -eq 'yandex' -or $normalizedGroup -eq 'spotify') {
  $candidates = @($records | Where-Object { $_.group -eq $normalizedGroup })
}

$selected = $null
if ($Source) {
  $pinned = $candidates | Where-Object { $_.source -ieq $Source } | Select-Object -First 1
  if ($pinned) { $selected = $pinned }
}
if (-not $selected) {
  $bestScore = -1
  foreach ($record in $candidates) {
    $score = Get-RecordScore $record
    if ($score -gt $bestScore) {
      $bestScore = $score
      $selected = $record
    } elseif ($score -eq $bestScore -and $selected -and $record.group -in @('yandex','spotify') -and $selected.group -notin @('yandex','spotify')) {
      $selected = $record
    }
  }
}

if ($selected -and $Action -ne 'status' -and $Action -ne 'list') {
  try {
    $session = $selected.session
    if ($Action -eq 'playpause') {
      [void](Await ($session.TryTogglePlayPauseAsync()) ([bool]))
    } elseif ($Action -eq 'play') {
      [void](Await ($session.TryPlayAsync()) ([bool]))
    } elseif ($Action -eq 'pause') {
      [void](Await ($session.TryPauseAsync()) ([bool]))
    } elseif ($Action -eq 'next') {
      [void](Await ($session.TrySkipNextAsync()) ([bool]))
    } elseif ($Action -eq 'prev') {
      [void](Await ($session.TrySkipPreviousAsync()) ([bool]))
    } elseif ($Action -eq 'seek' -and $Position -ge 0) {
      # TryChangePlaybackPositionAsync takes a TimeSpan in 100 ns ticks.
      $ticks = [int64]([TimeSpan]::FromSeconds($Position).Ticks)
      [void](Await ($session.TryChangePlaybackPositionAsync($ticks)) ([bool]))
    }
    Start-Sleep -Milliseconds 120
    $refreshed = Read-Session $session $selected.kind $selected.group
    if ($refreshed.title -or $refreshed.artist) { $selected = $refreshed }
  } catch {}
}

$sessionsOut = @()
foreach ($record in $records) {
  $sessionsOut += [ordered]@{
    source = $record.source
    kind = $record.kind
    group = $record.group
    appLabel = Get-AppLabel $record.source $record.kind
    title = $record.title
    artist = $record.artist
    status = $record.status
  }
}

if (-not $selected) {
  [ordered]@{
    active = $false
    source = ''
    sourceKind = ''
    appLabel = ''
    title = ''
    artist = ''
    album = ''
    status = 'none'
    position = 0
    duration = 0
    thumbnail = ''
    sessions = $sessionsOut
  } | ConvertTo-Json -Compress -Depth 5
  exit 0
}

$thumbnail = ''
if ($Action -ne 'list') {
  $thumbKey = "$($selected.source)|$($selected.title)|$($selected.artist)|$($selected.album)"
  $thumbnail = Read-Thumbnail $selected.props $thumbKey ($Action -eq 'status')
}
[ordered]@{
  active = $true
  source = $selected.source
  sourceKind = $selected.kind
  group = $selected.group
  appLabel = Get-AppLabel $selected.source $selected.kind
  title = $selected.title
  artist = $selected.artist
  album = $selected.album
  status = $selected.status
  position = [Math]::Round([double]$selected.position, 2)
  duration = [Math]::Round([double]$selected.duration, 2)
  thumbnail = $thumbnail
  browserYandexHint = [bool]$browserHints.yandex
  browserSpotifyHint = [bool]$browserHints.spotify
  sessions = $sessionsOut
} | ConvertTo-Json -Compress -Depth 5
