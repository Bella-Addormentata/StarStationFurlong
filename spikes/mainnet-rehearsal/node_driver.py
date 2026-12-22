#!/usr/bin/env python3
"""Start one node the way the desktop app does (probe branch, never to merge).

    node_driver.py <node binary> <working folder> <log file> <hello file>

The desktop app spawns its node with SSF_SHELL_CHANNEL=1 and holds the node's
stdin and stdout: that channel is how the node knows the app is there, and off
a test network it makes a new wallet only while the channel is live. This does
the same, and nothing more of the app's:

- It says `hello` once at start, and again whenever the file
  `<hello file>.ask` appears. The answer (the node's network, the wallet's
  state and its receive address, all public) is written to <hello file>.
  The 24 words are never asked for, and a frame that held any is dropped.
- While the channel is on the node's own lines come on stderr. Each goes to
  <log file> with the time in front. Nothing is printed here: the caller
  decides what of the log is shown, and how much of each line.
- It keeps the node's stdin open until SIGTERM or SIGINT, then stops the node.
"""
import json
import os
import signal
import subprocess
import sys
import threading
import time


def main() -> int:
    binary, workdir, log_path, hello_path = sys.argv[1:5]
    env = dict(os.environ)
    env["SSF_SHELL_CHANNEL"] = "1"
    proc = subprocess.Popen([binary], cwd=workdir, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    log = open(log_path, "ab", buffering=0)
    lock = threading.Lock()

    def write(line: bytes) -> None:
        with lock:
            log.write(time.strftime("%H:%M:%S", time.gmtime()).encode() + b" " + line + b"\n")

    def note(text: str) -> None:
        write(b"[driver] " + text.encode())

    def pump_err() -> None:
        for raw in iter(proc.stderr.readline, b""):
            write(raw.rstrip(b"\r\n"))

    def pump_out() -> None:
        for raw in iter(proc.stdout.readline, b""):
            parts = raw.decode("utf-8", "replace").rstrip("\r\n").split(" ", 2)
            body = None
            if len(parts) == 3 and parts[0] == "ssf-shell/1":
                try:
                    body = json.loads(parts[2])
                except ValueError:
                    body = None
            if isinstance(body, dict) and "words" not in body:
                tmp = hello_path + ".tmp"
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump({"id": parts[1], "body": body}, f)
                os.replace(tmp, hello_path)
                note(f"the node answered request {parts[1]} on the app channel: ok={body.get('ok')} wallet={body.get('wallet')} address={'yes' if body.get('address') else 'no'}")
            else:
                note(f"a line on stdout that is no hello answer was dropped ({len(raw)} bytes)")

    threading.Thread(target=pump_err, daemon=True).start()
    threading.Thread(target=pump_out, daemon=True).start()

    asked = 0

    def hello() -> None:
        nonlocal asked
        asked += 1
        proc.stdin.write((json.dumps({"v": 1, "id": asked, "op": "hello"}) + "\n").encode())
        proc.stdin.flush()

    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    note(f"node started as the app starts it, pid {proc.pid}")
    hello()
    ask = hello_path + ".ask"
    while not stop.is_set() and proc.poll() is None:
        if os.path.exists(ask):
            try:
                os.remove(ask)
            except OSError:
                pass
            try:
                hello()
            except OSError as e:
                note(f"hello could not be sent: {e}")
        stop.wait(0.5)
    if proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(10)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(5)
    time.sleep(0.3)
    note(f"the node ended with {proc.returncode}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
