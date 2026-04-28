#!/bin/bash
# Drive `npm run db:push --force` through a pty, accepting the highlighted
# default for every prompt. drizzle-kit's TUI defaults are:
#   - rename prompts:        "+ create column"        (correct for new cols)
#   - unique-constraint adds: "No, ... without truncating" (safe)
# Use this when you've added new tables/columns to shared/schema and the
# interactive `npm run db:push` blocks on rename prompts.
#
# IMPORTANT: This always picks "create" — never "rename" — so make sure any
# add+drop on the same table is intentional (the dropped columns will not
# survive). If you have actual renames, run `npm run db:push` interactively
# instead.
#
# It also intentionally answers "No, abort" to data-loss confirmation, so
# nothing is dropped. If you need to drop columns, run `psql` directly first
# (preferred) or run `npm run db:push` interactively.
set -e
( for _ in $(seq 1 80); do printf "\r"; sleep 0.5; done ) \
  | script -qf -c "npm run db:push -- --force" /dev/null
