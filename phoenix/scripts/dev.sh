#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v uv >/dev/null || ! command -v npm >/dev/null; then
  printf '%s\n' 'Install uv and Node.js 22.12+ before starting Phoenix.' >&2
  exit 2
fi
test -x .venv/bin/python || uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r backend/requirements.lock --no-deps -e backend
npm --prefix frontend ci --no-audit --no-fund
npm --prefix frontend run build
exec .venv/bin/python -m uvicorn app.main:app --host "${PHOENIX_HOST:-127.0.0.1}" --port "${PHOENIX_PORT:-8000}"
