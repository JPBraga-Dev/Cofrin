$ErrorActionPreference = "Stop"

$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$outputPath = Join-Path $repositoryRoot "cofrin-source.zip"
$temporaryRoot = Join-Path ([IO.Path]::GetTempPath()) ("cofrin-source-" + [Guid]::NewGuid().ToString("N"))
$packageRoot = Join-Path $temporaryRoot "Cofrin"

$sourcePaths = @(
  "frontend/src", "frontend/e2e", "frontend/index.html", "frontend/package.json",
  "frontend/tsconfig.json", "frontend/tsconfig.app.json", "frontend/vite.config.ts",
  "frontend/vitest.config.ts", "frontend/playwright.config.ts", "frontend/eslint.config.js",
  "frontend/.env.example", "frontend/vercel.json", "render.yaml", "frontend/public", "backend/src", "backend/tests", "backend/package.json",
  "backend/tsconfig.json", "backend/eslint.config.js", "backend/vitest.config.ts", "backend/certs", "backend/.env.example",
  "supabase", "scripts", ".gitignore", ".npmignore", "package.json", "package-lock.json", "README.md"
)

function Copy-SourceItem {
  param([string]$Source, [string]$Destination)

  $item = Get-Item -Force -LiteralPath $Source
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { return }
  if ($item.PSIsContainer) {
    if ($item.Name -in @(".git", ".temp", ".vercel", "node_modules", "dist", "coverage", "test-results", "playwright-report")) { return }
    New-Item -ItemType Directory -Force -Path $Destination | Out-Null
    foreach ($child in Get-ChildItem -Force -LiteralPath $Source) {
      Copy-SourceItem -Source $child.FullName -Destination (Join-Path $Destination $child.Name)
    }
    return
  }

  if (($item.Name -eq ".env" -or $item.Name.StartsWith(".env.")) -and $item.Name -ne ".env.example") { return }
  if ($item.Name -match '\.(log|tsbuildinfo|zip|tgz)$') { return }
  $destinationParent = Split-Path $Destination -Parent
  New-Item -ItemType Directory -Force -Path $destinationParent | Out-Null
  Copy-Item -LiteralPath $Source -Destination $Destination -Force
}

New-Item -ItemType Directory -Path $packageRoot | Out-Null
try {
  foreach ($relativePath in $sourcePaths) {
    $source = Join-Path $repositoryRoot $relativePath
    if (-not (Test-Path -LiteralPath $source)) { continue }
    $destination = Join-Path $packageRoot $relativePath
    Copy-SourceItem -Source $source -Destination $destination
  }

  if (Test-Path -LiteralPath $outputPath) { Remove-Item -LiteralPath $outputPath -Force }
  Compress-Archive -Path $packageRoot -DestinationPath $outputPath -CompressionLevel Optimal
  Write-Host "Pacote criado em $outputPath"
}
finally {
  $resolvedTemporaryRoot = [IO.Path]::GetFullPath($temporaryRoot)
  $systemTemporaryRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
  if ($resolvedTemporaryRoot.StartsWith($systemTemporaryRoot, [StringComparison]::OrdinalIgnoreCase) -and
      (Split-Path $resolvedTemporaryRoot -Leaf).StartsWith("cofrin-source-")) {
    Remove-Item -LiteralPath $resolvedTemporaryRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}
