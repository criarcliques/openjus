# Atualizar o OpenJus com as novidades do Ulysses (rodar no computador, na pasta sistema)
# 1) busca o que o Ulysses publicou  2) mostra o que mudou  3) junta no nosso fork  4) envia para o GitHub
# Depois, no servidor: bash ~/app/deploy.sh
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

git -c http.sslBackend=openssl fetch -q upstream
$novos = git log --oneline main..upstream/main
if (-not $novos) { Write-Host 'Nada novo no repositório do Ulysses.'; exit 0 }

Write-Host "`nNovidades do Ulysses:" -ForegroundColor Yellow
$novos
Write-Host "`nArquivos alterados:" -ForegroundColor Yellow
git diff --stat main...upstream/main | Select-Object -Last 25

$resposta = Read-Host "`nJuntar no nosso fork? (s/n)"
if ($resposta -ne 's') { exit 0 }

git rebase upstream/main
if ($LASTEXITCODE -ne 0) {
  Write-Host 'Conflito entre as nossas mudanças e as do Ulysses. Peça ajuda ao agente para resolver (git status mostra os arquivos).' -ForegroundColor Red
  exit 1
}
git -c http.sslBackend=openssl push --force-with-lease origin main
Write-Host "`nPronto. Agora, no servidor: bash ~/app/deploy.sh" -ForegroundColor Green
