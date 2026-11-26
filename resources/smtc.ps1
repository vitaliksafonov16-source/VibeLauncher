param(
  [string]$Action = 'status',
  [double]$Position = -1
)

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
$manager = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$session = $manager.GetCurrentSession()
if (-not $session) {
  @{ active = $false; source = ''; title = ''; artist = ''; album = ''; status = 'none'; position = 0; duration = 0 } | ConvertTo-Json -Compress
  exit 0
}

if ($Action -eq 'playpause') {
  [void](Await ($session.TryTogglePlayPauseAsync()) ([bool]))
} elseif ($Action -eq 'next') {
  [void](Await ($session.TrySkipNextAsync()) ([bool]))
} elseif ($Action -eq 'prev') {
  [void](Await ($session.TrySkipPreviousAsync()) ([bool]))
} elseif ($Action -eq 'seek' -and $Position -ge 0) {
  [void](Await ($session.TryChangePlaybackPositionAsync([TimeSpan]::FromSeconds($Position))) ([bool]))
}

$props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
$timeline = $session.GetTimelineProperties()
$info = $session.GetPlaybackInfo()
[pscustomobject]@{
  active = $true
  source = [string]$session.SourceAppUserModelId
  title = [string]$props.Title
  artist = [string]$props.Artist
  album = [string]$props.AlbumTitle
  status = [string]$info.PlaybackStatus
  position = [double]$timeline.Position.TotalSeconds
  duration = [double]$timeline.EndTime.TotalSeconds
} | ConvertTo-Json -Compress
