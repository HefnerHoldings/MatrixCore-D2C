#!/usr/bin/env python3
"""Drive `npm run db:push -- --force` through a real pty, accepting the
default highlighted choice for every drizzle-kit prompt.

drizzle-kit puts up an arrow-key TUI on rename prompts and on data-loss
confirmations. Newlines piped through `script` don't reach it because
the CLI reads in raw mode. This wrapper forks a true pty using Python's
`pty` module, streams output to stdout, and writes "\r" whenever it
detects a prompt — which selects the currently highlighted default.

The defaults drizzle-kit ships are:
  - "+ create table"  / "+ create column"   (correct for new objects)
  - "No, ... without truncating"            (safe for unique adds)
  - "No, abort"                             (safe for data-loss prompts)

Use this when interactive `npm run db:push` blocks but no actual rename
or destructive change is desired.

Exit code semantics
-------------------
The wrapper waits for the npm child to exit and propagates its real
status (0 on success, non-zero on failure). Idle/hard timeouts are
treated as **errors** (124 / 125 respectively) — never as silent
success — so callers can fail their pipelines correctly.
"""

import os
import pty
import re
import select
import signal
import sys
import time

CMD = ["npm", "run", "db:push:raw", "--", "--force", "--verbose"]

# A drizzle-kit prompt always ends with a question-line followed by a
# highlighted "❯" cursor on the choice line. We treat "❯" as the marker
# and require the buffer to be quiet for QUIET_BEFORE_REPLY seconds before
# pressing Enter — otherwise we race the TUI redraw.
QUIET_BEFORE_REPLY = 0.4
IDLE_TIMEOUT = 60.0   # seconds without any output → treat as hung
HARD_TIMEOUT = 600.0  # absolute upper bound

ANSI_RE = re.compile(rb"\x1b\[[0-9;?]*[A-Za-z]")
CARET = "❯".encode("utf-8")


def _reap(pid: int, timeout: float = 5.0) -> int:
    """Wait for `pid` to exit and return a shell-style exit code.

    Returns the real exit code on normal exit, or 128 + signal number on
    signal termination (matching shell convention). Returns 255 if the
    child cannot be reaped within `timeout` seconds.
    """
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            wpid, status = os.waitpid(pid, os.WNOHANG)
        except ChildProcessError:
            return 0
        if wpid == 0:
            time.sleep(0.05)
            continue
        if os.WIFEXITED(status):
            return os.WEXITSTATUS(status)
        if os.WIFSIGNALED(status):
            return 128 + os.WTERMSIG(status)
        return 1
    return 255


def _kill_tree(pid: int) -> None:
    for sig in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.kill(pid, sig)
        except (ProcessLookupError, PermissionError):
            return
        # Give the child a moment to die before escalating.
        for _ in range(10):
            try:
                wpid, _ = os.waitpid(pid, os.WNOHANG)
            except ChildProcessError:
                return
            if wpid != 0:
                return
            time.sleep(0.1)


def main() -> int:
    pid, fd = pty.fork()
    if pid == 0:
        # Child branch: exec npm. If exec itself fails, exit non-zero so
        # the parent can surface the failure via waitpid.
        try:
            os.execvp(CMD[0], CMD)
        except OSError as exc:
            sys.stderr.write(f"db-push-pty: exec failed: {exc}\n")
            os._exit(127)

    started = time.monotonic()
    last_output = time.monotonic()
    buffer = bytearray()
    answered_signature: bytes = b""
    timeout_kind: str | None = None

    try:
        while True:
            now = time.monotonic()
            if now - started > HARD_TIMEOUT:
                print(
                    f"\n[db-push-pty] HARD_TIMEOUT ({HARD_TIMEOUT}s) reached, killing.",
                    flush=True,
                )
                timeout_kind = "hard"
                break
            if now - last_output > IDLE_TIMEOUT:
                print(
                    f"\n[db-push-pty] no output for {IDLE_TIMEOUT}s — drizzle-kit looks hung. Killing.",
                    flush=True,
                )
                timeout_kind = "idle"
                break

            r, _, _ = select.select([fd], [], [], 0.2)
            if fd in r:
                try:
                    chunk = os.read(fd, 4096)
                except OSError:
                    # PTY closed → child finished writing. Fall through to
                    # waitpid below to capture the real exit status.
                    break
                if not chunk:
                    break
                last_output = time.monotonic()
                sys.stdout.buffer.write(chunk)
                sys.stdout.buffer.flush()
                buffer.extend(chunk)
                if len(buffer) > 32768:
                    del buffer[: len(buffer) - 32768]
                continue

            # No new bytes this tick. If the tail looks like a settled
            # prompt (contains ❯ near the end) and is different from the
            # last one we answered, send Enter to accept the default.
            if now - last_output < QUIET_BEFORE_REPLY:
                continue
            tail = bytes(buffer[-1024:])
            if CARET not in tail:
                continue
            sig = ANSI_RE.sub(b"", tail).replace(b"\r", b"").strip()
            if sig == answered_signature:
                continue
            answered_signature = sig
            try:
                os.write(fd, b"\r")
            except OSError:
                break
    finally:
        try:
            os.close(fd)
        except OSError:
            pass

    if timeout_kind is not None:
        _kill_tree(pid)
        # Reap to avoid zombies; ignore the status — timeout itself is
        # the failure signal we want to bubble up.
        _reap(pid, timeout=2.0)
        # 124 = idle/inactivity (matches GNU `timeout` convention),
        # 125 = absolute hard cap reached.
        return 124 if timeout_kind == "idle" else 125

    return _reap(pid, timeout=15.0)


if __name__ == "__main__":
    sys.exit(main())
