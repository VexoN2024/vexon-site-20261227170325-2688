$ErrorActionPreference = 'Stop'
try {
    [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
    Add-Type -AssemblyName System.Speech
    $culture = [System.Globalization.CultureInfo]::GetCultureInfo($env:VEXON_LANGUAGE)
    $recognizers = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
    $selected = $recognizers | Where-Object { $_.Culture.Name -eq $culture.Name } | Select-Object -First 1
    if (-not $selected) {
        $selected = $recognizers | Where-Object { $_.Culture.TwoLetterISOLanguageName -eq $culture.TwoLetterISOLanguageName } | Select-Object -First 1
    }
    if (-not $selected) { throw 'No matching recognizer installed' }
    $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($selected)
    try {
        $engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
        $engine.SetInputToDefaultAudioDevice()
        $result = $engine.Recognize([TimeSpan]::FromSeconds(15))
        if ($result) { [Console]::Write($result.Text) }
    } finally { $engine.Dispose() }
} catch { exit 1 }
