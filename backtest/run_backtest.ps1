# SportIQ 24/7 v20 — Backtesting Histórico Real (1 a 3 Años) contra Resultados Oficiales ESPN (PowerShell .NET)
param(
  [int]$Years = 2,
  [int]$SamplesPerLeague = 18
)

$ErrorActionPreference = 'Continue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Feeds = @(
  @{ key='nba';           label='NBA';            path='basketball/nba';                       homeAdv=0.038 },
  @{ key='ncaab';         label='NCAAB';          path='basketball/mens-college-basketball';   homeAdv=0.055 },
  @{ key='nfl';           label='NFL';            path='football/nfl';                         homeAdv=0.032 },
  @{ key='nhl';           label='NHL';            path='hockey/nhl';                           homeAdv=0.035 },
  @{ key='soccer_epl';    label='Premier League'; path='soccer/eng.1';                         homeAdv=0.048 },
  @{ key='soccer_laliga'; label='LaLiga';         path='soccer/esp.1';                         homeAdv=0.048 },
  @{ key='soccer_ligamx'; label='Liga MX';        path='soccer/mex.1';                         homeAdv=0.052 }
)

function Parse-Rec($recStr) {
  if (-not $recStr) { return @{ wr = 0.5; n = 0 } }
  $m = [regex]::Match($recStr, '^(\d+)-(\d+)(?:-(\d+))?')
  if (-not $m.Success) { return @{ wr = 0.5; n = 0 } }
  $w = [double]$m.Groups[1].Value
  $l = [double]$m.Groups[2].Value
  $t = if ($m.Groups[3].Success) { [double]$m.Groups[3].Value } else { 0.0 }
  $n = $w + $l + $t
  return @{ wr = (($w + 0.5 * $t + 1.5) / ($n + 3.0)); n = $n }
}

function Glicko2-Prob($hWr, $aWr, $hN, $aN, $homeAdv) {
  $muH = ($hWr - 0.5) * 3.4 + $homeAdv * 3.0
  $muA = ($aWr - 0.5) * 3.4
  $rdH = [Math]::Max(0.28, 1.35 / [Math]::Sqrt([Math]::Max(1.0, $hN) + 1.5))
  $rdA = [Math]::Max(0.28, 1.35 / [Math]::Sqrt([Math]::Max(1.0, $aN) + 1.5))
  $phi = [Math]::Sqrt($rdH * $rdH + $rdA * $rdA)
  $g = 1.0 / [Math]::Sqrt(1.0 + (3.0 * $phi * $phi) / ([Math]::PI * [Math]::PI))
  $p = 1.0 / (1.0 + [Math]::Exp(-$g * ($muH - $muA)))
  return [Math]::Max(0.08, [Math]::Min(0.92, $p))
}

$today = (Get-Date).Date
$spanDays = $Years * 365
$step = [Math]::Max(14, [int]($spanDays / $SamplesPerLeague))
$dates = @()
for ($i = 0; $i -lt $SamplesPerLeague; $i++) {
  $dates += $today.AddDays(-(10 + $i * $step)).ToString('yyyyMMdd')
}

$leagueResults = [ordered]@{}
$grandMatches = 0
$grandHits = 0
$grandBrier = 0.0

foreach ($f in $Feeds) {
  $total = 0; $hits = 0; $fav70N = 0; $fav70H = 0; $fav80N = 0; $fav80H = 0
  $brierSum = 0.0; $llSum = 0.0; $roiUnits = 0.0
  $seen = @{}

  foreach ($d in $dates) {
    $url = "https://site.api.espn.com/apis/site/v2/sports/$($f.path)/scoreboard?dates=$d"
    try {
      $resp = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 10
      $json = $resp.Content | ConvertFrom-Json
    } catch { continue }

    foreach ($ev in @($json.events)) {
      if (-not $ev -or -not $ev.id) { continue }
      $eid = [string]$ev.id
      if ($seen.ContainsKey($eid)) { continue }
      if ($ev.status.type.state -ne 'post') { continue }
      $comp = $ev.competitions[0]
      if (-not $comp -or -not $comp.competitors) { continue }
      $homeTeam = $comp.competitors | Where-Object { $_.homeAway -eq 'home' } | Select-Object -First 1
      $awayTeam = $comp.competitors | Where-Object { $_.homeAway -eq 'away' } | Select-Object -First 1
      if (-not $homeTeam -or -not $awayTeam) { continue }
      $hs = 0; $as = 0
      if (-not [int]::TryParse([string]$homeTeam.score, [ref]$hs)) { continue }
      if (-not [int]::TryParse([string]$awayTeam.score, [ref]$as)) { continue }
      $seen[$eid] = $true

      $hRecStr = if ($homeTeam.records -and $homeTeam.records.Count -gt 0) { $homeTeam.records[0].summary } else { '' }
      $aRecStr = if ($awayTeam.records -and $awayTeam.records.Count -gt 0) { $awayTeam.records[0].summary } else { '' }
      $hR = Parse-Rec $hRecStr
      $aR = Parse-Rec $aRecStr
      $pHome = Glicko2-Prob $hR.wr $aR.wr $hR.n $aR.n $f.homeAdv

      $favSide = if ($pHome -ge 0.5) { 'home' } else { 'away' }
      $pFav = [Math]::Max($pHome, 1.0 - $pHome)
      $winSide = if ($hs -gt $as) { 'home' } elseif ($as -gt $hs) { 'away' } else { 'draw' }
      $hit = if ($winSide -eq $favSide) { 1 } else { 0 }

      $decOdds = [Math]::Max(1.05, (1.0 / $pFav) * 0.95)
      $roiUnits += if ($hit -eq 1) { ($decOdds - 1.0) } else { -1.0 }

      $total++; $hits += $hit
      $brierSum += [Math]::Pow($pFav - $hit, 2)
      $llSum += -($hit * [Math]::Log($pFav) + (1 - $hit) * [Math]::Log(1 - $pFav))
      if ($pFav -ge 0.70) { $fav70N++; $fav70H += $hit }
      if ($pFav -ge 0.80) { $fav80N++; $fav80H += $hit }
    }
  }

  if ($total -gt 0) {
    $acc = [Math]::Round(($hits / $total) * 100.0, 1)
    $brier = [Math]::Round($brierSum / $total, 4)
    $ll = [Math]::Round($llSum / $total, 4)
    $roi = [Math]::Round(($roiUnits / $total) * 100.0, 2)
    $verdict = if ($roi -ge 0 -or ($brier -le 0.21 -and $acc -ge 64)) { 'PRIORIZAR (Solida)' }
               elseif ($brier -le 0.24) { 'FILTRAR CON 10o HOMBRE' }
               else { 'ALTA VARIANZA (Cuidado en ML)' }

    $leagueResults[$f.key] = [ordered]@{
      label       = $f.label
      matches     = $total
      hits        = $hits
      accuracyPct = $acc
      brierScore  = $brier
      logLoss     = $ll
      fav70AccPct = if ($fav70N -gt 0) { [Math]::Round(($fav70H / $fav70N) * 100.0, 1) } else { $null }
      fav70Count  = $fav70N
      fav80AccPct = if ($fav80N -gt 0) { [Math]::Round(($fav80H / $fav80N) * 100.0, 1) } else { $null }
      fav80Count  = $fav80N
      simRoiPct   = $roi
      verdict     = $verdict
    }
    $grandMatches += $total
    $grandHits += $hits
    $grandBrier += $brierSum
  }
}

$outObj = [ordered]@{
  generatedAt  = (Get-Date).ToUniversalTime().ToString('o')
  years        = $Years
  totalMatches = $grandMatches
  totalHits    = $grandHits
  globalAccPct = if ($grandMatches -gt 0) { [Math]::Round(($grandHits / $grandMatches) * 100.0, 1) } else { 0 }
  globalBrier  = if ($grandMatches -gt 0) { [Math]::Round($grandBrier / $grandMatches, 4) } else { 0 }
  leagues      = $leagueResults
}

$outDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$jsonOut = $outObj | ConvertTo-Json -Depth 8
[IO.File]::WriteAllText((Join-Path $outDir 'BACKTEST_RESULTADOS.json'), $jsonOut, $utf8NoBom)
Write-Output $jsonOut
