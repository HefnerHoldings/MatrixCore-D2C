#!/usr/bin/env python3
"""Classify drizzle-kit `push --verbose` output as cosmetic vs. real drift.

Background (Task #745)
----------------------
drizzle-kit v0.31.4 has a known diff-bug: it always re-emits
`ALTER TABLE … ALTER COLUMN … SET DEFAULT '<lit>'::TYPE[]` for array
and jsonb defaults, even when Postgres already has the exact same
default. ~50 such no-op statements have been polluting every db:push.

This filter classifies emitted statements using a PRE-PUSH snapshot of
`pg_attrdef` (taken by the wrapper *before* drizzle-kit runs):

  - Parse `ALTER TABLE "T" ALTER COLUMN "C" SET DEFAULT <expr>;`
  - Look up the *pre-push* default for T.C in the snapshot
  - If both expressions are equal after normalization → cosmetic no-op
    (drizzle-kit re-emitted what was already there)
  - Otherwise → real schema change

Anything that is not a SET DEFAULT statement (CREATE TABLE, ADD COLUMN,
DROP COLUMN, ALTER COLUMN TYPE, CREATE/DROP INDEX, …) is always treated
as real.

When no snapshot is provided (e.g. running standalone for tests), we
fall back to a narrow syntactic allow-list of only `'{}'::TYPE(\\[\\])?`
— the exact empty-array/empty-object pattern that produces the bulk of
the known false positives. Non-empty array/jsonb defaults are reported
as real in fallback mode (the safe direction).

Usage
-----
    db-push-filter.py [--pre-defaults SNAPSHOT.json] LOG_PATH
    db-push-filter.py [--pre-defaults SNAPSHOT.json] -      # stdin

Snapshot JSON format: `{"<table>.<column>": "<pg_get_expr value>", ...}`

Exit codes
----------
0 — parsed successfully OR no statement block present (clean run).
2 — log clearly contained DDL output but the verbose-block could not be
    extracted (drizzle-kit format change → fail open, refuse to claim
    "OK" silently).
3 — destructive operations detected (DROP TABLE / DROP COLUMN /
    DROP INDEX / DROP CONSTRAINT). Drizzle-kit's `--force` auto-accepts
    data-loss; CI must catch this so the missing object is added back to
    the Drizzle schema (or the drop is acknowledged via
    `ALLOW_DESTRUCTIVE_DB_PUSH=1`).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from typing import Optional

ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
STMT_BLOCK_RE = re.compile(
    r"You are about to execute current statements:\s*\n(.*?)"
    r"(?:\n\[.\] Changes applied|\Z)",
    re.S,
)
SET_DEFAULT_RE = re.compile(
    r'^ALTER\s+TABLE\s+"(?P<table>[^"]+)"\s+'
    r'ALTER\s+COLUMN\s+"(?P<column>[^"]+)"\s+'
    r"SET\s+DEFAULT\s+(?P<expr>.+);$",
    re.S,
)
EMPTY_DEFAULT_RE = re.compile(r"^'\{\}'::[A-Za-z_]+(?:\[\])?$")
# Task #2381 — Destruktive operasjoner som sletter data eller schema-
# objekter. drizzle-kit kjører med `--force` og auto-aksepterer alle
# data-loss-prompts; uten denne sjekken ville en utviklet ensure-only
# tabell bli droppet stille og recreated først ved neste server-boot
# (med tap av all eksisterende data i mellomtiden).
DESTRUCTIVE_RE = re.compile(
    r"^\s*(?:"
    r"DROP\s+TABLE"
    r"|DROP\s+INDEX"
    r"|ALTER\s+TABLE\s+\"[^\"]+\"\s+DROP\s+COLUMN"
    r"|ALTER\s+TABLE\s+\"[^\"]+\"\s+DROP\s+CONSTRAINT"
    r")\b",
    re.I,
)
# Keywords whose presence in the log indicates drizzle actually emitted
# DDL — used to detect "block not parseable but changes happened" case.
DDL_HINT_RE = re.compile(
    r"^\s*(ALTER\s+TABLE|CREATE\s+TABLE|DROP\s+TABLE|CREATE\s+INDEX|DROP\s+INDEX|ADD\s+COLUMN|DROP\s+COLUMN)\b",
    re.M | re.I,
)

_TYPE_ALIASES = {
    "int": "integer",
    "int4": "integer",
    "int8": "bigint",
    "int2": "smallint",
    "bool": "boolean",
    "varchar": "character varying",
    "timestamptz": "timestamp with time zone",
    "timetz": "time with time zone",
}


def strip_noise(raw: str) -> str:
    """Remove ANSI escapes and CR-driven spinner overwrites.

    PTY output frequently uses CRLF (`\\r\\n`) line endings *and* uses
    standalone `\\r` (carriage return without newline) to overwrite the
    current line for spinner frames. We normalize CRLF first so each
    real line stops at `\\n`, then within each line we collapse any
    remaining `\\r`-separated segments to the last one (the final
    spinner frame).
    """
    no_ansi = ANSI_RE.sub("", raw)
    # Normalize CRLF -> LF so split('\n') yields real lines.
    no_ansi = no_ansi.replace("\r\n", "\n")
    cleaned = []
    for line in no_ansi.split("\n"):
        if "\r" in line:
            line = line.split("\r")[-1]
        cleaned.append(line)
    return "\n".join(cleaned)


def _canonical_jsonb_literal(literal: str) -> str:
    try:
        return json.dumps(json.loads(literal), sort_keys=True, separators=(",", ":"))
    except Exception:
        return literal


def normalize_expr(expr: str) -> str:
    """Normalize a default expression for equality comparison.

    Handles whitespace/quoting noise, type aliases (`int[]` ↔
    `integer[]`, `varchar` ↔ `character varying`, …), and jsonb key-
    ordering / whitespace differences.
    """
    expr = expr.strip()
    expr = re.sub(r"\s*::\s*", "::", expr)
    expr = re.sub(r"\s+", " ", expr)
    m = re.match(r"^(.+?)::([A-Za-z_][A-Za-z_0-9 ]*?)(\[\])?$", expr)
    if not m:
        return expr
    literal, raw_type, arr = m.group(1), m.group(2).strip().lower(), m.group(3) or ""
    canon_type = _TYPE_ALIASES.get(raw_type, raw_type)
    if canon_type in ("jsonb", "json") and not arr and literal.startswith("'") and literal.endswith("'"):
        inner = literal[1:-1].replace("''", "'")
        canon_inner = _canonical_jsonb_literal(inner)
        literal = "'" + canon_inner.replace("'", "''") + "'"
    return f"{literal}::{canon_type}{arr}"


def classify(
    statements: list[str], pre_defaults: Optional[dict[str, str]]
) -> tuple[list[str], list[str]]:
    """Return (cosmetic, real) classification for each statement.

    A SET DEFAULT statement is cosmetic IFF the column had an EQUAL
    default *before* the push. Without a snapshot, only `'{}'::TYPE`
    empties are considered cosmetic (fail-safe fallback).
    """
    cosmetic: list[str] = []
    real: list[str] = []
    for stmt in statements:
        m = SET_DEFAULT_RE.match(stmt)
        if not m:
            real.append(stmt)
            continue
        table = m.group("table")
        column = m.group("column")
        new_expr = normalize_expr(m.group("expr"))

        if pre_defaults is not None:
            key = f"{table}.{column}"
            old_expr = pre_defaults.get(key)
            if old_expr is not None and normalize_expr(old_expr) == new_expr:
                cosmetic.append(stmt)
            else:
                real.append(stmt)
        else:
            if EMPTY_DEFAULT_RE.match(new_expr):
                cosmetic.append(stmt)
            else:
                real.append(stmt)
    return cosmetic, real


def find_destructive(real: list[str]) -> list[str]:
    """Return real-statement subset that drops data or schema objects."""
    return [s for s in real if DESTRUCTIVE_RE.match(s)]


def render_summary(cosmetic: list[str], real: list[str]) -> str:
    if not cosmetic and not real:
        return "[db-push] OK — schema er i sync med DB (ingen statements emittert)."
    if not real:
        return (
            f"[db-push] OK — schema er i sync med DB "
            f"({len(cosmetic)} kosmetiske SET DEFAULT-no-ops filtrert; "
            f"drizzle-kit v0.31.4 array/jsonb diff-bug)."
        )
    lines = ["[db-push] ⚠ REELLE schema-endringer ble applisert:"]
    for s in real:
        lines.append(f"    {s}")
    if cosmetic:
        lines.append(
            f"[db-push] (i tillegg ble {len(cosmetic)} kosmetiske SET "
            f"DEFAULT-no-ops filtrert.)"
        )
    return "\n".join(lines)


def main(argv: list[str]) -> int:
    p = argparse.ArgumentParser()
    p.add_argument("log_path", help="Path to captured drizzle-kit log, or '-' for stdin")
    p.add_argument(
        "--pre-defaults",
        help="Path to pre-push snapshot JSON ({\"table.col\": \"expr\"}). "
        "Without it, only '{}'::TYPE defaults are filtered (fail-safe).",
    )
    args = p.parse_args(argv[1:])

    if args.log_path == "-":
        raw = sys.stdin.read()
    else:
        with open(args.log_path, "r", encoding="utf-8", errors="replace") as fh:
            raw = fh.read()

    pre_defaults: Optional[dict[str, str]] = None
    if args.pre_defaults:
        try:
            with open(args.pre_defaults, "r", encoding="utf-8") as fh:
                pre_defaults = json.load(fh)
        except Exception as exc:
            print(
                f"[db-push] ADVARSEL: kunne ikke lese pre-defaults snapshot ({exc}); "
                f"faller tilbake til snevert syntaks-filter.",
                file=sys.stderr,
            )

    cleaned = strip_noise(raw)
    m = STMT_BLOCK_RE.search(cleaned)
    if not m:
        # Fail-open: hvis loggen tydeligvis inneholder DDL men vi ikke
        # klarte å hente ut blokken, IKKE rapporter "OK". Da har drizzle
        # endret output-format og vi må fikse parseren.
        if DDL_HINT_RE.search(cleaned):
            sys.stdout.write(cleaned)
            print(
                "\n[db-push] FEIL: kunne ikke parse verbose-statement-blokken, "
                "men loggen inneholder DDL. Sjekk drizzle-kit-output manuelt.",
                file=sys.stderr,
            )
            return 2
        print("[db-push] OK — ingen verbose-statement-blokk funnet (drizzle-kit fant ingen endringer).")
        return 0

    statements = [
        line.strip() for line in m.group(1).splitlines() if line.strip()
    ]
    cosmetic, real = classify(statements, pre_defaults)
    print(render_summary(cosmetic, real))

    destructive = find_destructive(real)
    if destructive:
        if os.environ.get("ALLOW_DESTRUCTIVE_DB_PUSH") == "1":
            print(
                f"[db-push] ⚠ {len(destructive)} destruktive operasjon(er) "
                f"applisert — godkjent via ALLOW_DESTRUCTIVE_DB_PUSH=1.",
                file=sys.stderr,
            )
            return 0
        print(
            "\n[db-push] ✗ DESTRUKTIVE operasjoner oppdaget "
            "(DROP TABLE/COLUMN/INDEX/CONSTRAINT):",
            file=sys.stderr,
        )
        for s in destructive:
            print(f"    {s}", file=sys.stderr)
        print(
            "\n[db-push] Disse er ofte ensure-only-objekter som blir droppet "
            "av drizzle-kit fordi Drizzle-skjemaet ikke kjenner til dem.\n"
            "Legg objektet til i `shared/schema/`-skjemaet, eller bekreft "
            "tap med `ALLOW_DESTRUCTIVE_DB_PUSH=1 npm run db:push -- --force`.",
            file=sys.stderr,
        )
        return 3
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
