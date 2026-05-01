#!/usr/bin/env bash
# Drive `npm run db:push --force` without a real terminal.
#
# Background: drizzle-kit's TUI puts up arrow-key prompts on rename and
# data-loss confirmations. The original implementation of this script
# piped carriage returns through `script(1)` to fake a tty, but the CLI
# reads stdin in raw mode and never picked up the keystrokes — so every
# task that touched the schema had to fall back to manual `psql` DDL
# (see notes in replit.md for tasks #201, #222 and #224 onwards).
#
# Task #571 replaces that with a real pty driven from Python. The
# wrapper streams stdout, watches for drizzle-kit's "❯" highlight on
# the choice line, waits for the prompt to settle, and then sends a
# single Enter — which selects the currently highlighted default:
#   - "+ create table"  / "+ create column"   (correct for new objects)
#   - "No, ... without truncating"            (safe for unique adds)
#   - "No, abort"                             (safe for data-loss prompts)
#
# IMPORTANT: This always picks "create" — never "rename" — so make sure
# any add+drop on the same table is intentional (the dropped columns
# will not survive). If you have actual renames, run `npm run db:push`
# interactively instead. For destructive drops, run `psql` directly
# first.
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec python3 "$SCRIPT_DIR/db-push-pty.py" "$@"
