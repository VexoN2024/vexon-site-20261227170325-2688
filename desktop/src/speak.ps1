$ErrorActionPreference = 'Stop'
try {
    [Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
    Add-Type -AssemblyName System.Speech
    $text = [Console]::In.ReadToEnd()
    $speaker = New-Object System.Speech.Synthesis.SpeechSynthesizer
    try {
        $culture = [System.Globalization.CultureInfo]::GetCultureInfo($env:VEXON_LANGUAGE)
        try {
            $speaker.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::Male,
                [System.Speech.Synthesis.VoiceAge]::Adult, 0, $culture)
        } catch { }
        $speaker.Rate = -1
        $speaker.Speak($text)
    } finally { $speaker.Dispose() }
} catch { exit 1 }
