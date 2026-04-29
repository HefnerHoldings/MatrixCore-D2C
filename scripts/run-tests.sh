#!/usr/bin/env bash
# Kjør alle node:test-filer under server/ med tsx.
# Brukes som `test`-validation (se .local/skills/validation).
set -euo pipefail

mapfile -t TEST_FILES < <(find server -name '*.test.ts' -not -path '*/node_modules/*' | sort)

if [ "${#TEST_FILES[@]}" -eq 0 ]; then
  echo "No test files found under server/"
  exit 0
fi

echo "Running ${#TEST_FILES[@]} test file(s):"
printf '  - %s\n' "${TEST_FILES[@]}"
echo

exec npx tsx --test "${TEST_FILES[@]}"
