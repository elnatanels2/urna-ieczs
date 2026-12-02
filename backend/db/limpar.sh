#!/usr/bin/env bash
set -euo pipefail

DATABASE_URL="${DATABASE_URL:-postgres://urna:urna@localhost:5432/urna}"
DIR="$(cd "$(dirname "$0")" && pwd)"

echo "Apaga votos, papéis, comparecimento, sessões, lacres, boletins e auditoria."
echo "Devolve a eleição para CONFIGURADA, sem zerésima, para abrir de novo."
echo "Mantém usuários, eleitores, chapas e urnas."
echo "Banco: ${DATABASE_URL}"

if [[ "${1:-}" != "--sim" ]]; then
  read -r -p "Digite LIMPAR para continuar: " conf
  if [[ "$conf" != "LIMPAR" ]]; then
    echo "cancelado"
    exit 1
  fi
fi

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$DIR/limpar.sql"
