#!/usr/bin/env bash
# Deploy do OpenJus: atualiza o código, gera o painel, publica e reinicia a API.
set -euo pipefail
source ~/.nvm/nvm.sh
APP=~/app
SITE=~/htdocs/app.openjus.criarcliques.com.br

cd "$APP"
# o servidor só segue o fork (nada é editado aqui): reset aceita o histórico reescrito ao juntar as novidades do Ulysses
git fetch -q origin
git reset -q --hard origin/main
echo "Código: $(git log -1 --oneline)"

cd "$APP/api" && npm ci --omit=dev --no-audit --no-fund --loglevel=error
cd "$APP/painel" && npm ci --no-audit --no-fund --loglevel=error && npm run build --silent

rsync -a --delete --exclude '.well-known' "$APP/painel/dist/" "$SITE/"

cd "$APP"
pm2 startOrReload ecosystem.config.cjs --update-env
pm2 save --force >/dev/null
echo "Deploy concluído."
