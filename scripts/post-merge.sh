#!/bin/bash
set -e

echo "[post-merge] Pushing database schema..."
npx drizzle-kit push --force 2>&1 || echo "[post-merge] drizzle-kit push skipped or failed (non-fatal)"

echo "[post-merge] Done"
