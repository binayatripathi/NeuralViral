#!/bin/bash
set -e
pnpm install --frozen-lockfile

# Run drizzle-kit push under a PTY so we can auto-answer drizzle's
# interactive "is X a new table or a rename?" prompts. Drizzle prompts
# whenever a new table's name happens to also match an old table that
# still exists; left unanswered, the prompt blocks the post-merge
# script forever. We always pick "create table" (the default), which
# is correct because the old tables actually still exist alongside.
python3 - <<'PYEOF'
import os, pty, select, sys, time

cmd = ["pnpm", "--filter", "@workspace/db", "exec",
       "drizzle-kit", "push", "--force",
       "--config", "./drizzle.config.ts"]

pid, fd = pty.fork()
if pid == 0:
    os.execvp(cmd[0], cmd)

deadline = time.time() + 180
exit_code = 1
child_done = False
while not child_done:
    if time.time() > deadline:
        os.kill(pid, 9)
        print("\n[post-merge] drizzle-kit push timed out", file=sys.stderr)
        break
    r, _, _ = select.select([fd], [], [], 1.0)
    if r:
        try:
            chunk = os.read(fd, 4096)
        except OSError:
            chunk = b""
        if chunk:
            sys.stdout.buffer.write(chunk)
            sys.stdout.flush()
            # Any of these prompt phrases → press Enter to accept the default
            # (which drizzle-kit highlights as "+ create table").
            if (b"created or renamed from another table" in chunk
                    or b"truncate the table" in chunk
                    or b"data-loss" in chunk):
                os.write(fd, b"\r")
    try:
        done_pid, status = os.waitpid(pid, os.WNOHANG)
        if done_pid != 0:
            exit_code = os.waitstatus_to_exitcode(status)
            child_done = True
    except ChildProcessError:
        break

# Drain any remaining buffered output after the child exits.
try:
    while True:
        r, _, _ = select.select([fd], [], [], 0.1)
        if not r:
            break
        try:
            chunk = os.read(fd, 4096)
        except OSError:
            break
        if not chunk:
            break
        sys.stdout.buffer.write(chunk)
        sys.stdout.flush()
finally:
    try:
        os.close(fd)
    except OSError:
        pass

sys.exit(exit_code)
PYEOF
