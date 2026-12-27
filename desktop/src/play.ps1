$ErrorActionPreference = 'Stop'
try {
    Add-Type -AssemblyName WindowsBase
    Add-Type -AssemblyName PresentationCore
    $player = New-Object System.Windows.Media.MediaPlayer
    try {
        $player.Open([Uri]::new($env:VEXON_AUDIO_PATH))
        $player.Play()
        $watch = [Diagnostics.Stopwatch]::StartNew()
        while ($watch.Elapsed.TotalSeconds -lt 180) {
            [System.Windows.Threading.Dispatcher]::CurrentDispatcher.Invoke(
                [Action] { }, [System.Windows.Threading.DispatcherPriority]::Background)
            if ($player.NaturalDuration.HasTimeSpan -and
                $player.Position -ge $player.NaturalDuration.TimeSpan) { break }
            Start-Sleep -Milliseconds 80
        }
    } finally { $player.Close() }
} catch { exit 1 }
