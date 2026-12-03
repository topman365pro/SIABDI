#!/bin/sh
set -e

DB_PATH="${DATABASE_PATH:-/app/data/absensi.db}"
UP_DIR="${UPLOAD_DIR:-/app/data/uploads}"

mkdir -p "$(dirname "$DB_PATH")" "$UP_DIR"

if [ "${AUTO_SEED:-true}" = "true" ] && [ ! -f "$DB_PATH" ]; then
  echo "[siabsen] Database belum ada di $DB_PATH, menjalankan seed awal..."
  ./packages/db/node_modules/.bin/tsx packages/db/scripts/seed.ts
fi

if [ "${AUTO_SYNC_STUDENTS:-false}" = "true" ] && [ -n "${INTAKE_DATABASE_URL:-}" ]; then
  echo "[siabsen] Menyinkronkan daftar siswa dari INTAKE_DATABASE_URL..."
  ./packages/db/node_modules/.bin/tsx packages/db/scripts/sync-students.ts
fi

exec "$@"
