param([string]$dir)
Add-Type -AssemblyName System.Speech
$lines = Get-Content -Raw -Encoding UTF8 (Join-Path $dir "lines.json") | ConvertFrom-Json
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoice("Microsoft Hortense Desktop")
$s.Rate = 1
foreach ($l in $lines) {
  $out = Join-Path $dir ("audio\" + $l.id + ".wav")
  $s.SetOutputToWaveFile($out)
  $s.Speak($l.say)
}
$s.SetOutputToNull()
$s.Dispose()
