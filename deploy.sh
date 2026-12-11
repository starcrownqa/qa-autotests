#!/usr/bin/env bash
# Разворачивание одного бренда. Запускать из его папки: bash ../deploy.sh
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.." 2>/dev/null || true
cd "$PWD"
BRAND=$(basename "$PWD")

echo "== $BRAND =="

command -v node >/dev/null || { echo "нет Node.js — поставить и повторить"; exit 1; }
echo "Node $(node -v)"

[ -f package.json ] || { echo "запускать из папки бренда, здесь нет package.json"; exit 1; }

echo "-- зависимости"
npm install --no-audit --no-fund

echo "-- браузер"
npx playwright install chromium
npx playwright install-deps chromium 2>/dev/null || echo "   (install-deps пропущен — нужен root на Linux)"

echo "-- проверка окружения"
: "${TEST_EMAIL:?не задан TEST_EMAIL — без него проверка входа пропустится}"
GEN=${GEN_ACCOUNT:-../../Platform/gen_account.py}
[ -f "$GEN" ] || { echo "не найден gen_account.py по пути $GEN — задать GEN_ACCOUNT"; exit 1; }
echo "   gen_account.py: $GEN"

echo "-- пробный прогон"
npx playwright test > /tmp/$BRAND-e2e.log 2>&1 || true
node tools/slack-report.js

echo
echo "Готово. Лог прогона: /tmp/$BRAND-e2e.log"
echo "Эту же пару команд выполняет нода Execute Command в n8n."
