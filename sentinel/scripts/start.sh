#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -x .venv/bin/python || ! -f frontend/dist/index.html ]]; then
  echo 'Подготовьте окружение и соберите frontend по инструкции README.md.' >&2
  exit 1
fi
export PYTHONPATH="$PWD/backend${PYTHONPATH:+:$PYTHONPATH}"
exec .venv/bin/python -m uvicorn sentinel.api:app --host 127.0.0.1 --port "${SENTINEL_PORT:-8010}"
