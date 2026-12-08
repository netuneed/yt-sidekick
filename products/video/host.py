import json
import re
import struct
import subprocess
import sys
from pathlib import Path

BUNDLED_NODE = Path(__file__).resolve().parent / "runtime" / "node.exe"
NODE = "node:" + str(BUNDLED_NODE) if BUNDLED_NODE.exists() else "node"

def handle(msg):
    if msg.get("action") != "download":
        raise ValueError("Unknown action")
    ident = msg.get("id","")
    if not re.fullmatch(r"[a-zA-Z0-9_-]{11}", ident):
        raise ValueError("Invalid video ID")
    command = [sys.executable, "-m", "yt_dlp", "--ignore-config", "--no-playlist",
               "--js-runtimes", NODE, "-f", "best[vcodec!=none][acodec!=none]/bestvideo+bestaudio", "--ffmpeg-location", str(BUNDLED_NODE.parent),
               "--windows-filenames", "-P", str(Path.home() / "Downloads" / "YT Sidekick Video"),
               "-o", "%(title).100B [%(id)s].%(ext)s", "--", "https://www.youtube.com/watch?v="+ident]
    result = subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)
    if result.returncode:
        raise ValueError("Could not download a video stream with audio.")
    return {}

def main():
    try:
        size, = struct.unpack("<I", sys.stdin.buffer.read(4))
        if size > 4096:
            raise ValueError("Request too long")
        answer = handle(json.loads(sys.stdin.buffer.read(size)))
    except ValueError as exc:
        answer = {"error": str(exc)[:500]}
    except Exception as exc:
        answer = {"error": f"Service unavailable ({type(exc).__name__}). Check your connection and try again."}
    data = json.dumps(answer).encode()
    sys.stdout.buffer.write(struct.pack("<I", len(data)) + data)
    sys.stdout.buffer.flush()


if __name__ == "__main__":
    main()


