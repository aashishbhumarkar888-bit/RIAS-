# setup-rias-env.ps1 — Secure RIAS OS .env.local Bootstrapper & Secret Generator
$ErrorActionPreference = "Stop"
$envFile = Join-Path (Get-Location) ".env.local"

function New-HexSecret([int]$bytes = 32) {
    $buf = New-Object byte[] $bytes
    [System.Security.Cryptography.RandomNumberGenerator]::Fill($buf)
    return ([System.BitConverter]::ToString($buf) -replace "-", "").ToLower()
}

function Read-SecretPlain([string]$prompt) {
    $sec = Read-Host $prompt -AsSecureString
    if ($sec.Length -eq 0) { return "" }
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try { return [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr) }
    finally { [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

# 1. Load existing .env.local into ordered map (preserves Groq, MongoDB, Gmail)
$envMap = [ordered]@{}
if (Test-Path $envFile) {
    foreach ($line in Get-Content $envFile) {
        if ($line -match '^\s*([^#\s=]+)\s*=\s*(.*)$') {
            $envMap[$matches[1].Trim()] = $matches[2].Trim()
        }
    }
    Write-Host "[OK] Loaded existing .env.local ($($envMap.Count) keys preserved)" -ForegroundColor Green
} else {
    Write-Host "[INFO] Creating new .env.local..." -ForegroundColor Yellow
}

# 2. Auto-generate missing cryptographic keys
if ([string]::IsNullOrWhiteSpace($envMap["RIAS_VAULT_KEY"])) {
    $envMap["RIAS_VAULT_KEY"] = New-HexSecret 32
    Write-Host "[GENERATED] RIAS_VAULT_KEY (AES-256-GCM 64-hex key)" -ForegroundColor Cyan
} else {
    Write-Host "[KEEP] RIAS_VAULT_KEY already set" -ForegroundColor DarkGray
}

if ([string]::IsNullOrWhiteSpace($envMap["N8N_API_SECRET"])) {
    $envMap["N8N_API_SECRET"] = New-HexSecret 24
    Write-Host "[GENERATED] N8N_API_SECRET (48-hex shared webhook secret)" -ForegroundColor Cyan
}

# 3. Disable WhatsApp cleanly
$envMap["WHATSAPP_MODE"] = "disabled"
$envMap["OWNER_WHATSAPP_NUMBER"] = ""

# 4. Interactive optional prompts (press Enter to skip or keep existing)
Write-Host "`n--- Optional Integrations (Press Enter to skip/keep current) ---" -ForegroundColor Magenta

$geminiKey = Read-SecretPlain "GEMINI_API_KEY (from aistudio.google.com/apikey for Visual Computer-Use)"
if ($geminiKey) { $envMap["GEMINI_API_KEY"] = $geminiKey }

$tgToken = Read-SecretPlain "TELEGRAM_BOT_TOKEN (from @BotFather)"
if ($tgToken) {
    $envMap["TELEGRAM_BOT_TOKEN"] = $tgToken
    Write-Host "Checking Telegram getUpdates for your chat ID (send 'hi' to your bot first)..." -ForegroundColor Yellow
    try {
        $resp = Invoke-RestMethod -Uri "https://api.telegram.org/bot$tgToken/getUpdates" -TimeoutSec 8
        $chatId = ($resp.result | Where-Object { $_.message.chat.id } | Select-Object -Last 1).message.chat.id
        if ($chatId) {
            $envMap["TELEGRAM_ALLOWED_CHAT_ID"] = "$chatId"
            Write-Host "[AUTO-DETECTED] TELEGRAM_ALLOWED_CHAT_ID=$chatId" -ForegroundColor Green
        } else {
            $manualChat = Read-Host "No message found yet. Enter TELEGRAM_ALLOWED_CHAT_ID manually (or Enter to skip)"
            if ($manualChat) { $envMap["TELEGRAM_ALLOWED_CHAT_ID"] = $manualChat }
        }
    } catch {
        Write-Host "[WARN] Could not auto-fetch chat ID. You can fill TELEGRAM_ALLOWED_CHAT_ID later." -ForegroundColor Yellow
    }
}

$n8nUrl = Read-Host "N8N_WEBHOOK_BASE_URL (default: http://localhost:5678/webhook, Enter to keep/skip)"
if ($n8nUrl) { $envMap["N8N_WEBHOOK_BASE_URL"] = $n8nUrl }
elseif (-not $envMap.Contains("N8N_WEBHOOK_BASE_URL")) { $envMap["N8N_WEBHOOK_BASE_URL"] = "" }

if (-not $envMap.Contains("MCP_SERVERS_JSON") -or [string]::IsNullOrWhiteSpace($envMap["MCP_SERVERS_JSON"])) {
    $envMap["MCP_SERVERS_JSON"] = "{}"
}

Write-Host "`n--- Coding Platform Credentials (Stored Locally Only, Press Enter to Skip) ---" -ForegroundColor Magenta
$gfgEmail = Read-Host "GFG_EMAIL"
if ($gfgEmail) { $envMap["GFG_EMAIL"] = $gfgEmail }
$gfgPass = Read-SecretPlain "GFG_PASSWORD"
if ($gfgPass) { $envMap["GFG_PASSWORD"] = $gfgPass }

$lcEmail = Read-Host "LEETCODE_EMAIL"
if ($lcEmail) { $envMap["LEETCODE_EMAIL"] = $lcEmail }
$lcPass = Read-SecretPlain "LEETCODE_PASSWORD"
if ($lcPass) { $envMap["LEETCODE_PASSWORD"] = $lcPass }

$ccUser = Read-Host "CODECHEF_USERNAME"
if ($ccUser) { $envMap["CODECHEF_USERNAME"] = $ccUser }
$ccPass = Read-SecretPlain "CODECHEF_PASSWORD"
if ($ccPass) { $envMap["CODECHEF_PASSWORD"] = $ccPass }

# 5. Write .env.local cleanly
$outputLines = @("# RIAS OS Local Environment — NEVER COMMIT THIS FILE")
foreach ($k in $envMap.Keys) {
    $outputLines += "$k=$($envMap[$k])"
}
Set-Content -Path $envFile -Value $outputLines -Encoding UTF8
Write-Host "`n[SAVED] Updated $envFile cleanly." -ForegroundColor Green

# 6. Git Leak Guardrail Check
if (Get-Command git -ErrorAction SilentlyContinue) {
    $ignored = git check-ignore .env.local 2>$null
    if ($ignored -match "\.env\.local") {
        Write-Host "[SAFE] Git is actively ignoring .env.local." -ForegroundColor Green
    } else {
        Write-Host "[DANGER] .env.local is NOT ignored by Git! Add .env.local to .gitignore immediately." -ForegroundColor Red
    }
}
