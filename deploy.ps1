# =================================================================
# VISYA - Deploy seguro do backend pro Azure App Service
# =================================================================
# Uso: .\deploy.ps1
# Pre-requisitos:
#   1. Azure CLI instalado e logado (az login)
#   2. Estar na raiz do projeto (onde esta package.json)
# =================================================================

$ErrorActionPreference = "Stop"

$ResourceGroup = "Linhagro"
$AppName = "org-dash-api"
$Timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$ZipName = "deploy-$Timestamp.zip"
$TempStage = ".deploy-stage-$Timestamp"

$ExcludeDirs = @("node_modules", ".git", ".vscode", ".idea", "logs", "dist", "build", ".npm", ".cache")
$ExcludeFiles = @(".env", "*.log", "deploy-*.zip", ".DS_Store", "Thumbs.db")

# =================================================================
# HELPERS DE TEMPO
# =================================================================
$ScriptStart = Get-Date

function Format-Elapsed($start) {
    $diff = (Get-Date) - $start
    if ($diff.TotalMinutes -ge 1) {
        return "{0:N0}m {1:N0}s" -f $diff.Minutes, $diff.Seconds
    }
    return "{0:N1}s" -f $diff.TotalSeconds
}

function Format-Bytes($bytes) {
    if ($bytes -ge 1GB) { return "{0:N2} GB" -f ($bytes / 1GB) }
    if ($bytes -ge 1MB) { return "{0:N2} MB" -f ($bytes / 1MB) }
    if ($bytes -ge 1KB) { return "{0:N1} KB" -f ($bytes / 1KB) }
    return "$bytes B"
}

function Step-Start($mensagem) {
    Write-Host ""
    Write-Host "==> $mensagem" -ForegroundColor Cyan
    return Get-Date
}

function Step-End($start, $msg = "Concluido") {
    $elapsed = Format-Elapsed $start
    Write-Host "    [OK] $msg em $elapsed" -ForegroundColor Green
}

# =================================================================

Write-Host ""
Write-Host "=========================================" -ForegroundColor Green
Write-Host " VISYA - Deploy para Azure App Service" -ForegroundColor Green
Write-Host "=========================================" -ForegroundColor Green

# --- 1) Valida package.json ---
if (-not (Test-Path "package.json")) {
    Write-Host "[ERRO] package.json nao encontrado. Rode na raiz do projeto." -ForegroundColor Red
    exit 1
}

# --- 2) Garante .deployment ---
$t = Step-Start "Configurando .deployment"
$deploymentContent = @"
[config]
SCM_DO_BUILD_DURING_DEPLOYMENT = true
"@
Set-Content -Path ".deployment" -Value $deploymentContent -Encoding ascii -NoNewline
Step-End $t "SCM_DO_BUILD_DURING_DEPLOYMENT=true gravado"

# --- 3) Limpa zips e stages antigos ---
$t = Step-Start "Limpando arquivos antigos"
Get-ChildItem -Path . -Filter "deploy-*.zip" -ErrorAction SilentlyContinue | Remove-Item -Force
Get-ChildItem -Path . -Filter ".deploy-stage-*" -Directory -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force
Step-End $t

# --- 4) Robocopy pra stage ---
$t = Step-Start "Preparando arquivos (robocopy - excluindo node_modules, .git)"
New-Item -ItemType Directory -Path $TempStage -Force | Out-Null

$xdArgs = @(); foreach ($d in $ExcludeDirs) { $xdArgs += "/XD"; $xdArgs += $d }
$xfArgs = @(); foreach ($f in $ExcludeFiles) { $xfArgs += "/XF"; $xfArgs += $f }

$robocopyArgs = @(".", $TempStage, "/E", "/NFL", "/NDL", "/NJH", "/NJS", "/NC", "/NS", "/NP") + $xdArgs + $xfArgs
& robocopy @robocopyArgs | Out-Null
if ($LASTEXITCODE -ge 8) {
    Write-Host "[ERRO] robocopy falhou (codigo $LASTEXITCODE)" -ForegroundColor Red
    Remove-Item -Recurse -Force $TempStage -ErrorAction SilentlyContinue
    exit 1
}
$global:LASTEXITCODE = 0

$arquivos = Get-ChildItem -Path $TempStage -Recurse -File
$totalArquivos = $arquivos.Count
$totalBytes = ($arquivos | Measure-Object -Property Length -Sum).Sum
Step-End $t "$totalArquivos arquivos ($(Format-Bytes $totalBytes))"

# --- 5) Zip com barra de progresso ---
$t = Step-Start "Compactando para $ZipName"
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$fullStagePath = (Resolve-Path $TempStage).Path
$fullZipPath = Join-Path (Get-Location) $ZipName

# Cria o zip arquivo por arquivo pra ter progresso
$zipStream = [System.IO.File]::Open($fullZipPath, [System.IO.FileMode]::Create)
$archive = New-Object System.IO.Compression.ZipArchive($zipStream, [System.IO.Compression.ZipArchiveMode]::Create)

$progressStart = Get-Date
$lastUpdate = Get-Date
$i = 0

try {
    foreach ($arq in $arquivos) {
        $i++
        $relativePath = $arq.FullName.Substring($fullStagePath.Length + 1).Replace('\', '/')

        try {
            $entry = $archive.CreateEntry($relativePath, [System.IO.Compression.CompressionLevel]::Optimal)
            $entryStream = $entry.Open()
            $fileStream = [System.IO.File]::OpenRead($arq.FullName)
            $fileStream.CopyTo($entryStream)
            $fileStream.Close()
            $entryStream.Close()
        } catch {
            # ignora arquivos com erro (locked, etc.)
        }

        # Atualiza barra a cada 100ms pra nao gastar CPU
        if (((Get-Date) - $lastUpdate).TotalMilliseconds -ge 100 -or $i -eq $totalArquivos) {
            $pct = [int](($i / $totalArquivos) * 100)
            $elapsed = (Get-Date) - $progressStart
            $eta = if ($i -gt 0) {
                $secPerFile = $elapsed.TotalSeconds / $i
                $remain = ($totalArquivos - $i) * $secPerFile
                if ($remain -ge 60) { "{0:N0}m {1:N0}s" -f ([int]($remain / 60)), ([int]($remain % 60)) }
                else { "{0:N0}s" -f $remain }
            } else { "..." }
            Write-Progress -Activity "Compactando" `
                -Status "$i de $totalArquivos arquivos ($pct%) - ETA $eta" `
                -PercentComplete $pct
            $lastUpdate = Get-Date
        }
    }
} finally {
    $archive.Dispose()
    $zipStream.Close()
}
Write-Progress -Activity "Compactando" -Completed

$zipSize = (Get-Item $ZipName).Length
Step-End $t "Zip: $(Format-Bytes $zipSize)"

# --- 6) Limpa stage ---
$t = Step-Start "Limpando pasta temporaria"
Remove-Item -Recurse -Force $TempStage -ErrorAction SilentlyContinue
Step-End $t

# --- 7) Variaveis Azure ---
$t = Step-Start "Confirmando variaveis no Azure"
az webapp config appsettings set `
    --resource-group $ResourceGroup `
    --name $AppName `
    --settings SCM_DO_BUILD_DURING_DEPLOYMENT=true ENABLE_ORYX_BUILD=true WEBSITE_RUN_FROM_PACKAGE=0 `
    --output none
Step-End $t

# --- 8) Deploy ---
$t = Step-Start "Enviando para Azure (npm install rodara no servidor, 3-5 min)"
az webapp deploy `
    --resource-group $ResourceGroup `
    --name $AppName `
    --src-path $ZipName `
    --type zip `
    --async false

if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERRO] Deploy falhou. Logs:" -ForegroundColor Red
    Write-Host "   az webapp log tail --resource-group $ResourceGroup --name $AppName"
    exit 1
}
Step-End $t "Upload concluido"

# --- 9) Limpa zip ---
Remove-Item $ZipName -Force -ErrorAction SilentlyContinue

# --- 10) Aguarda boot ---
$t = Step-Start "Aguardando aplicacao reiniciar"
for ($s = 40; $s -gt 0; $s--) {
    Write-Progress -Activity "Aguardando boot" -Status "$s segundos restantes" -PercentComplete ((40 - $s) / 40 * 100)
    Start-Sleep -Seconds 1
}
Write-Progress -Activity "Aguardando boot" -Completed
Step-End $t

# --- 11) Healthcheck ---
$t = Step-Start "Testando healthcheck"
$url = "https://$AppName-e4epa4anfpguandz.canadacentral-01.azurewebsites.net/api/v1/ping"
try {
    $response = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 30
    Step-End $t "HTTP $($response.StatusCode)"
}
catch {
    Write-Host "    [AVISO] Ping nao respondeu (pode ser auth obrigatoria, normal)" -ForegroundColor Yellow
}

# --- 12) Resumo final ---
$totalElapsed = Format-Elapsed $ScriptStart
Write-Host ""
Write-Host "=========================================" -ForegroundColor Green
Write-Host " DEPLOY FINALIZADO em $totalElapsed" -ForegroundColor Green
Write-Host "=========================================" -ForegroundColor Green
Write-Host ""
Write-Host "Logs em tempo real:" -ForegroundColor Cyan
Write-Host "  az webapp log tail --resource-group $ResourceGroup --name $AppName"