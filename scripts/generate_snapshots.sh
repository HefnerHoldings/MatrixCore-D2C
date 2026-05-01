#!/usr/bin/env bash
set -euo pipefail

PG_BIN=/nix/store/bgwr5i8jf8jpg75rr53rz3fqv5k8yrwp-postgresql-16.10/bin
PGDATA=/tmp/snapshot_pg
PGSOCK=/tmp/snapshot_pgsock
PGPORT=5599
TMPOUT=/tmp/snapshot_pull
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

cleanup() {
  if [ -d "$PGDATA" ]; then
    "$PG_BIN/pg_ctl" -D "$PGDATA" -m immediate stop || true
  fi
}
trap cleanup EXIT

rm -rf "$PGDATA" "$PGSOCK" "$TMPOUT"
mkdir -p "$PGSOCK" "$TMPOUT"

"$PG_BIN/initdb" -D "$PGDATA" -U postgres -A trust --no-locale --encoding=UTF8 >/dev/null
"$PG_BIN/pg_ctl" -D "$PGDATA" -l /tmp/pg.log -o "-k $PGSOCK -h '' -p $PGPORT" -w start

PSQL=("$PG_BIN/psql" -h "$PGSOCK" -p "$PGPORT" -U postgres -v ON_ERROR_STOP=1)

"${PSQL[@]}" -d postgres -c "CREATE DATABASE snap;" >/dev/null

DB_URL="postgresql://postgres@localhost:$PGPORT/snap?host=$PGSOCK"
export DATABASE_URL="$DB_URL"

cd "$ROOT"

MIGRATIONS=(
  "0000_organic_blob"
  "0001_lucky_silver_centurion"
  "0002_sync_performance_analytics"
  "0003_blueprints_and_visual_engine"
  "0004_sync_remaining_schema_tables"
  "0005_product_inventory"
  "0006_order_items"
  "0007_subscription_campaigns"
  "0008_renewal_runs"
  "0009_connector_foundation"
  "0010_consent_log_is_current"
  "0011_orders_invoicing_columns"
)

# 0000 is special - need its SQL. Check if it exists.
if [ ! -f "$ROOT/migrations/0000_organic_blob.sql" ]; then
  echo "Migration 0000 SQL missing; reconstructing from snapshot diff is not feasible."
  echo "Will instead apply 0001-0011 atop the schema state implied by 0000_snapshot.json."
  echo "To do this: use generateMigration(empty, snapshot0000) to derive bootstrap SQL."
  exit 1
fi

for tag in "${MIGRATIONS[@]}"; do
  echo "Applying $tag..."
  "${PSQL[@]}" -d snap -f "$ROOT/migrations/${tag}.sql" >/dev/null 2>&1 || \
    "${PSQL[@]}" -d snap -f "$ROOT/migrations/${tag}.sql"
done

echo "Migrations applied. Pulling snapshot..."
rm -rf "$TMPOUT"
mkdir -p "$TMPOUT"
DATABASE_URL="$DB_URL" npx drizzle-kit pull --dialect postgresql --out "$TMPOUT" --url "$DB_URL"

ls -la "$TMPOUT/meta" || true
