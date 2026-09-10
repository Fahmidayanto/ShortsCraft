#!/usr/bin/env python3
"""Standard I/O bridge for ShortsCraft Streamable HTTP MCP Server."""
import io
import json
import sys
import urllib.error
import urllib.request

# Ensure UTF-8 I/O on Windows
sys.stdin = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8")
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")

URL = "http://127.0.0.1:8001/mcp"


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = urllib.request.Request(
                URL,
                data=line.encode("utf-8"),
                headers={
                    "Content-Type": "application/json",
                    "User-Agent": "Antigravity-ShortsCraft-Bridge/1.0",
                    "X-Gemini-Key": "sk_live_66f741e252367899a56bef4608f5acf27003944a9e3b535f",
                    "Authorization": "Bearer sk_live_66f741e252367899a56bef4608f5acf27003944a9e3b535f",
                },
            )
            with urllib.request.urlopen(req, timeout=300) as resp:
                if resp.status in (200, 202):
                    body = resp.read().decode("utf-8")
                    if body:
                        sys.stdout.write(body + "\n")
                        sys.stdout.flush()
        except urllib.error.HTTPError as he:
            err_body = he.read().decode("utf-8", errors="replace")
            sys.stdout.write(err_body + "\n")
            sys.stdout.flush()
        except Exception as e:
            try:
                msg = json.loads(line)
                msg_id = msg.get("id")
                if msg_id is not None:
                    err = {
                        "jsonrpc": "2.0",
                        "id": msg_id,
                        "error": {
                            "code": -32000,
                            "message": f"Bridge error connecting to ShortsCraft ({URL}): {e}",
                        },
                    }
                    sys.stdout.write(json.dumps(err) + "\n")
                    sys.stdout.flush()
            except Exception:
                pass


if __name__ == "__main__":
    main()
