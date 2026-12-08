import json
import re
import secrets
import struct
import sys
from pathlib import Path

APP = "Sidekick.YouTube"
BUNDLED_NODE = Path(__file__).resolve().parent / "runtime" / "node.exe"
NODE = "node:" + str(BUNDLED_NODE) if BUNDLED_NODE.exists() else "node"
REDIRECT = "http://127.0.0.1:8898/callback"


def spotify_client():
    import keyring
    config = Path(__file__).with_name("spotify-client.json")
    if config.exists():
        client = json.loads(config.read_text(encoding="utf-8"))["client_id"]
        if not re.fullmatch(r"[a-fA-F0-9]{32}", client):
            raise ValueError("Invalid Spotify application configuration.")
        return client
    return keyring.get_password(APP, "spotify-client")


def spotify_auth():
    import keyring
    from spotipy.cache_handler import CacheHandler
    from spotipy.oauth2 import SpotifyPKCE

    class Vault(CacheHandler):
        def get_cached_token(self):
            return json.loads(keyring.get_password(APP, "spotify-token") or "null")

        def save_token_to_cache(self, token_info):
            keyring.set_password(APP, "spotify-token", json.dumps(token_info))

    client_id = spotify_client()
    if not client_id:
        raise ValueError("Connect Spotify in YT Sidekick settings")
    return SpotifyPKCE(client_id=client_id, redirect_uri=REDIRECT,
                       state=secrets.token_urlsafe(32), scope="user-library-modify", cache_handler=Vault())


def inspect_track(ident):
    import sqlite3
    import time
    from yt_dlp import YoutubeDL
    if not re.fullmatch(r"[a-zA-Z0-9_-]{11}", ident):
        raise ValueError("Invalid video ID")
    with sqlite3.connect(Path(__file__).with_name("tracks-v3.sqlite3"), timeout=10) as db:
        db.execute("CREATE TABLE IF NOT EXISTS tracks (id TEXT PRIMARY KEY, stamp INTEGER, record TEXT)")
        now = int(time.time())
        row = db.execute("SELECT record FROM tracks WHERE id=? AND stamp>?", (ident, now-86400)).fetchone()
        if row:
            return json.loads(row[0])
        with YoutubeDL({"quiet": True, "no_warnings": True, "noplaylist": True, "logtostderr": True, "js_runtimes": {"node": {"path": str(BUNDLED_NODE) if BUNDLED_NODE.exists() else None}}, "socket_timeout": 12}) as dl:
            info = dl.extract_info("https://www.youtube.com/watch?v="+ident, download=False)
        track = info.get("track")
        artist = info.get("artist")
        if not (track and artist) and "Music" in (info.get("categories") or []):
            match = re.fullmatch(r"(.+?) - (.+?)\s*(?:\(official (?:music )?video\)|\[official (?:music )?video\])(?:\s*\(4K remaster\))?", info.get("title") or "", re.I)
            if match and match[1].strip().casefold() == (info.get("channel") or "").strip().casefold():
                artist, track = match[1].strip(), match[2].strip()
        record = {"track": track, "artist": artist} if track and artist else {"track": None}
        db.execute("INSERT OR REPLACE INTO tracks VALUES (?,?,?)", (ident, now, json.dumps(record)))
        db.execute("DELETE FROM tracks WHERE id IN (SELECT id FROM tracks ORDER BY stamp DESC LIMIT -1 OFFSET 500)")
        return record


def handle(msg):
    action = msg.get("action")
    ident = str(msg.get("id", ""))
    if action in ("accounts", "connect"):
        import keyring
        if action == "accounts":
            return {k: bool(spotify_client() if k == "client" else keyring.get_password(APP, v)) for k, v in
                    (("spotify", "spotify-token"), ("yandex", "yandex"), ("client", "spotify-client"))}
        if msg.get("service") == "Spotify":
            cid = str(msg.get("client", "")).strip()
            if cid:
                if not re.fullmatch(r"[a-fA-F0-9]{32}", cid):
                    raise ValueError("Enter the 32-character Spotify Client ID.")
                if cid != keyring.get_password(APP, "spotify-client"):
                    if keyring.get_password(APP, "spotify-token"):
                        keyring.delete_password(APP, "spotify-token")
                    keyring.set_password(APP, "spotify-client", cid)
            spotify_auth().get_access_token()
        elif msg.get("service") == "Yandex Music":
            import ctypes
            import webbrowser
            from urllib.parse import urlsplit
            from yandex_music import Client
            def show_code(code):
                url = urlsplit(code.verification_url)
                if url.scheme != "https" or url.hostname not in ("ya.ru", "yandex.ru", "oauth.yandex.ru", "passport.yandex.ru", "yandex.com", "oauth.yandex.com"):
                    raise ValueError("Unexpected device login address.")
                webbrowser.open(code.verification_url)
                ctypes.windll.user32.MessageBoxW(None, f"Enter {code.user_code} at {code.verification_url}, then click OK.", "Connect Yandex Music", 0x40040)
            token = Client().device_auth(on_code=show_code).access_token
            Client(token).init()
            keyring.set_password(APP, "yandex", token)
        else:
            raise ValueError("Unknown music service.")
        return {}
    if action == "inspect":
        return inspect_track(ident)
    service = msg.get("service")
    query = str(msg.get("query", "")).strip()[:250]
    if action not in ("search", "like") or (action == "search" and not query):
        raise ValueError("Enter a track title")
    if service == "Spotify":
        import requests
        auth = spotify_auth()
        token = auth.validate_token(auth.cache_handler.get_cached_token())
        if not token:
            raise ValueError("Sign in to Spotify in YT Sidekick settings")
        headers = {"Authorization": "Bearer " + token["access_token"]}
        api = "https://api.spotify.com/v1/"
        if action == "search":
            res = requests.get(api + "search", headers=headers, timeout=20,
                               params={"q": query, "type": "track", "limit": 5})
            res.raise_for_status()
            return {"tracks": [{"id": t["id"], "artist": ", ".join(a["name"] for a in t["artists"]), "track": t["name"], "album": t["album"]["name"], "date": t["album"].get("release_date"), "isrc": (t.get("external_ids") or {}).get("isrc"), "duration": t.get("duration_ms"), "explicit": t.get("explicit"), "artists": [a["name"] for a in t["artists"]]}
                               for t in res.json()["tracks"]["items"] if t and t.get("id")]}
        if not re.fullmatch(r"[A-Za-z0-9]{22}", ident):
            raise ValueError("Invalid track ID")
        requests.put(api + "me/library", headers=headers, timeout=20,
                     params={"uris": "spotify:track:" + ident}).raise_for_status()
    elif service == "Yandex Music":
        import keyring
        from yandex_music import Client
        token = keyring.get_password(APP, "yandex")
        if not token:
            raise ValueError("Connect Yandex Music in YT Sidekick settings")
        client = Client(token).init()
        if action == "search":
            tracks = client.search(query, type_="track").tracks
            return {"tracks": [{"id": str(t.id), "artist": ", ".join(t.artists_name()), "track": t.title + (" (" + t.version + ")" if t.version else "")}
                               for t in (tracks.results if tracks else [])[:5]]}
        if not ident.isdecimal() or not client.users_likes_tracks_add(ident):
            raise ValueError("Yandex Music could not save this track")
    else:
        raise ValueError("Unknown service")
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
        answer = {"error": f"Service unavailable ({type(exc).__name__}). Check your connection and account in YT Sidekick settings."}
    data = json.dumps(answer).encode()
    sys.stdout.buffer.write(struct.pack("<I", len(data)) + data)
    sys.stdout.buffer.flush()


if __name__ == "__main__":
    main()

