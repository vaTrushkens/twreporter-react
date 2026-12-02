[CmdletBinding()]
param(
  [ValidateSet('spec', 'dot')]
  [string]$Reporter = 'spec',
  [switch]$Browser,
  [string]$BrowserHttpUrl = $env:SEARCH_BROWSER_HTTP_URL
)

# The host only orchestrates Docker. All project/Node commands run in containers.
# Keep this file ASCII so Windows PowerShell 5.1 reads it without a UTF-8 BOM.
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$results = @()
$exitCode = 2
$logDirectory = Join-Path ([IO.Path]::GetTempPath()) ('search-tests-' + [Guid]::NewGuid().ToString('N'))

function Invoke-TestSuite {
  param(
    [string]$Name,
    [string[]]$DockerArguments,
    [switch]$BrowserSuite
  )

  Write-Host "`n=== $Name ===" -ForegroundColor Cyan
  $timer = [Diagnostics.Stopwatch]::StartNew()
  $lines = New-Object 'System.Collections.Generic.List[string]'
  $nativeExit = 1
  $previousPreference = $ErrorActionPreference
  try {
    # In Windows PowerShell, native stderr becomes ErrorRecord objects.
    # Warnings on stderr must not abort the suite; use Docker's exit code.
    $ErrorActionPreference = 'Continue'
    & docker @DockerArguments 2>&1 | ForEach-Object {
      $line = $_.ToString()
      $lines.Add($line)
      Write-Host $line
    }
    $nativeExit = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previousPreference
    $timer.Stop()
  }

  $logFile = Join-Path $logDirectory ($Name + '.log')
  [IO.File]::WriteAllLines($logFile, $lines.ToArray(), [Text.UTF8Encoding]::new($false))
  $text = [regex]::Replace(($lines -join "`n"), '\x1B\[[0-?]*[ -/]*[@-~]', '')
  $pattern = if ($BrowserSuite) { '(?m)^\s*(\d+) passed, (\d+) failed;' } else { '(?m)^\s*(\d+) passing\b' }
  $summary = [regex]::Match($text, $pattern)
  $failedSummary = [regex]::Match($text, '(?m)^\s*(\d+) failing\b')
  $passed = if ($summary.Success) { [int]$summary.Groups[1].Value } else { $null }
  $failed = if ($BrowserSuite -and $summary.Success) {
    [int]$summary.Groups[2].Value
  } elseif ($failedSummary.Success) {
    [int]$failedSummary.Groups[1].Value
  } elseif ($nativeExit -eq 0 -and $summary.Success) {
    0
  } else {
    $null
  }

  # A successful command without a test summary is not a successful test run.
  [PSCustomObject]@{
    Suite = $Name
    Status = if ($nativeExit -eq 0 -and $summary.Success -and $failed -eq 0) { 'PASS' } else { 'FAIL' }
    Passed = $passed
    Failed = $failed
    Seconds = [math]::Round($timer.Elapsed.TotalSeconds, 2)
    ExitCode = $nativeExit
    Log = $logFile
  }
}

Push-Location -LiteralPath $repoRoot
try {
  Get-Command docker -ErrorAction Stop | Out-Null
  if ($Browser -and [string]::IsNullOrWhiteSpace($BrowserHttpUrl)) {
    throw 'For -Browser, supply -BrowserHttpUrl or set SEARCH_BROWSER_HTTP_URL. Chrome and dev services must already be running.'
  }
  [IO.Directory]::CreateDirectory($logDirectory) | Out-Null
  Write-Host "Logs: $logDirectory"

  $mocha = @('compose', '-f', 'compose.dev.yaml', 'run', '--rm', '--no-deps', 'dev', 'yarn', 'mocha')
  $serverTests = @(
    'src/redux/search-history.test.js'
    'src/utils/search-option-window.test.js'
    'src/utils/search-history.test.js'
    'src/containers/Search.test.js'
    'src/data-loaders/search-page.test.js'
    'src/redux/create-store.test.js'
    'src/redux/search.test.js'
    'src/mock-api/search.test.js'
    'src/api/search.test.js'
    'src/utils/search-content.test.js'
    'src/utils/local-search.test.js'
    'src/utils/search-query.test.js'
    'src/utils/jai-popup.test.js'
  )
  $serverArguments = $mocha + @('--require', '@babel/register', '--reporter', $Reporter) + $serverTests
  $results += Invoke-TestSuite -Name 'Server' -DockerArguments $serverArguments

  # Each DOM file closes jsdom/globals, so each must get its own Mocha process.
  $dom = $mocha + @('--require', './src/test/setup-search-dom.js', '--require', '@babel/register', '--reporter', $Reporter)
  $results += Invoke-TestSuite -Name 'UI' -DockerArguments ($dom + 'src/components/search/search-interactions.test.js')
  $results += Invoke-TestSuite -Name 'Discovery' -DockerArguments ($dom + 'src/components/search/search-discovery.test.js')
  $results += Invoke-TestSuite -Name 'AdvancedFilters' -DockerArguments ($dom + 'src/components/search/search-filters-advanced.test.js')
  $results += Invoke-TestSuite -Name 'OptionWindow' -DockerArguments ($dom + 'src/components/search/search-options-window.test.js')

  if ($Browser) {
    $browserArguments = @('compose', '-f', 'compose.dev.yaml', 'exec', '-T', '-e', "SEARCH_BROWSER_HTTP_URL=$BrowserHttpUrl", 'dev', 'node', 'src/test/search-browser-smoke.js')
    $results += Invoke-TestSuite -Name 'Browser' -DockerArguments $browserArguments -BrowserSuite
  }

  $report = Join-Path $logDirectory 'results.json'
  [IO.File]::WriteAllText($report, (ConvertTo-Json -InputObject @($results) -Depth 4), [Text.UTF8Encoding]::new($false))
  Write-Host "`n=== Results ===" -ForegroundColor Cyan
  $results | Select-Object Suite, Status, Passed, Failed, Seconds | Format-Table -AutoSize | Out-Host
  if (@($results | Where-Object { $null -eq $_.Passed -or $null -eq $_.Failed }).Count) {
    Write-Host 'Blank counts mean no complete test summary was received; inspect the suite log.' -ForegroundColor Yellow
  }
  Write-Host "JSON report: $report"
  $exitCode = if (@($results | Where-Object { $_.Status -ne 'PASS' }).Count) { 1 } else { 0 }
  if ($exitCode -eq 0) {
    $total = ($results | Measure-Object -Property Passed -Sum).Sum
    Write-Host "All requested suites passed ($total tests/scenarios)." -ForegroundColor Green
  } else {
    Write-Host 'Some test suites failed. See the logs above.' -ForegroundColor Red
  }
} catch {
  Write-Host ("Runner error: " + $_.Exception.Message) -ForegroundColor Red
  Write-Host "Logs, if created: $logDirectory"
} finally {
  Pop-Location
}

# 0 = success, 1 = test failure, 2 = runner/setup failure.
exit $exitCode
