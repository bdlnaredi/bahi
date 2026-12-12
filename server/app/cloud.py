"""Copies of the nightly backups in the owner's Google Drive or OneDrive (with rclone), so the books survive
the server itself. Connected once from the Tally PC (Bahi Sync, Tools) or by pasting rclone's sign-in text."""
import json
import os
import re
import subprocess
import threading
import time
import urllib.request

DATA_DIR = os.environ.get("DATA_DIR", "/data")
CONF_DIR = os.path.join(DATA_DIR, "rclone")
CONF = os.path.join(CONF_DIR, "rclone.conf")
STATE = os.path.join(DATA_DIR, "cloud.json")
KINDS = {"drive": "Google Drive", "onedrive": "OneDrive"}
KEEP = 30
NAME = re.compile(r"^bahi-\d{4}-\d{2}-\d{2}\.zip$")
_lock = threading.Lock()


def _state():
    try:
        with open(STATE) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def _save(d):
    tmp = STATE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(d, f)
    os.replace(tmp, STATE)


def _rclone(*args, timeout=600):
    r = subprocess.run(["rclone", "--config", CONF, *args], capture_output=True, text=True, timeout=timeout)
    if r.returncode != 0:
        msg = (r.stderr or r.stdout or "").strip().splitlines()
        raise RuntimeError(msg[-1][-300:] if msg else f"rclone failed ({r.returncode})")
    return r.stdout


def available():
    try:
        subprocess.run(["rclone", "version"], capture_output=True, timeout=20)
        return True
    except (OSError, subprocess.TimeoutExpired):
        return False


def folder():
    return _state().get("folder") or "Bahi Backups"


def status():
    s = _state()
    on = bool(s.get("kind")) and os.path.exists(CONF)
    return {"on": on, "kind": s.get("kind", ""), "service": KINDS.get(s.get("kind", ""), ""), "folder": folder(),
            "keep": KEEP, "last": s.get("last"), "connected": s.get("connected"), "rclone": available(), "tally": s.get("tally"),
            "own_app": bool(s.get("own_app")) and on, "gapp": google_app()}


def token_from(text):
    """The token JSON out of whatever was pasted: rclone authorize's whole output, or just the {...} part."""
    m = re.search(r"\{.*\}", text or "", re.S)
    if not m:
        raise ValueError("That isn't rclone's sign-in text: it has no {...} part.")
    try:
        tok = json.loads(m.group(0))
    except ValueError:
        raise ValueError("The sign-in text is cut short. Copy all of it, from { to }.")
    if not tok.get("access_token") or not tok.get("refresh_token"):
        raise ValueError("The sign-in text has no access or refresh token.")
    return tok


def connect(kind, text, label="", client=None, keep_folder=False):
    if kind not in KINDS:
        raise ValueError("Choose Google Drive or OneDrive.")
    tok = token_from(text)
    lines = ["[cloud]"]
    if kind == "drive":
        lines += ["type = drive", "scope = drive"]
        if client:                     # the owner's own Google app, instead of rclone's shared one
            lines += [f"client_id = {client[0]}", f"client_secret = {client[1]}"]
    else:
        # OneDrive needs to know which drive: the signed-in account's own
        req = urllib.request.Request("https://graph.microsoft.com/v1.0/me/drive",
                                     headers={"Authorization": "Bearer " + tok["access_token"]})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                drv = json.loads(r.read())
        except Exception as e:
            raise ValueError(f"OneDrive didn't accept the sign-in ({e}). Sign in again.")
        lines += ["type = onedrive", f"drive_id = {drv['id']}", f"drive_type = {drv.get('driveType', 'personal')}"]
    lines.append("token = " + json.dumps(tok, separators=(",", ":")))
    # two Bahi servers on one Drive (Bahi Sync's "Also sync to") keep their backups apart
    label = re.sub(r"[^A-Za-z0-9 .\-]", "", label or "")[:60].strip()
    with _lock:
        s0 = _state()
        if not keep_folder:
            s0["folder"] = f"Bahi Backups ({label})" if label else "Bahi Backups"
        s0["own_app"] = bool(client)
        _save(s0)
        os.makedirs(CONF_DIR, exist_ok=True)
        with open(CONF + ".tmp", "w") as f:
            f.write("\n".join(lines) + "\n")
        os.chmod(CONF + ".tmp", 0o600)
        os.replace(CONF + ".tmp", CONF)
        try:
            _rclone("mkdir", f"cloud:{folder()}", timeout=120)
        except Exception as e:
            os.remove(CONF)
            raise ValueError(f"Couldn't reach {KINDS[kind]} with that sign-in: {e}")
        s = _state()
        s.update({"kind": kind, "connected": time.time(), "last": None})
        _save(s)
    return status()


def disconnect():
    with _lock:
        for p in (CONF, STATE):
            try:
                os.remove(p)
            except OSError:
                pass
    return status()


# a failed copy because the server couldn't reach the internet is tried again on its own, every half hour for 6 hours
NET_ERR = re.compile(r"no route to host|dial tcp|i/o timeout|no such host|connection refused|connection reset|network is unreachable|"
                     r"tls handshake timeout|temporary failure in name resolution|context deadline exceeded", re.I)
AUTH_ERR = re.compile(r"invalid_grant|token.*(expired|revoked)|unauthorized|invalid_client|reconnect", re.I)
RETRY_EVERY, RETRY_TIMES = 1800, 12
_retries = {}


def explain(e):
    """rclone's last line, said plainly. A network failure also mentions the token (rclone couldn't refresh it), so it
    is checked first."""
    raw = str(e)
    svc = KINDS.get(_state().get("kind", ""), "the cloud")
    if NET_ERR.search(raw):
        return f"couldn't reach {svc}: this server had no internet connection at the time. Bahi tries again every 30 minutes."
    if AUTH_ERR.search(raw):
        return (f"the sign-in to {svc} has expired or was removed. Connect again: on the Tally PC open Bahi Sync, Tools, "
                f"Back up to {svc}, and sign in.")
    return raw


def _retry_later(key, fn, *args):
    n = _retries.get(key, 0)
    if n >= RETRY_TIMES:
        _retries.pop(key, None)
        return
    _retries[key] = n + 1
    t = threading.Timer(RETRY_EVERY, fn, args)
    t.daemon = True
    t.start()


def _note(ok, msg):
    s = _state()
    s["last"] = {"time": time.time(), "ok": ok, "msg": msg}
    _save(s)


def upload(path):
    """Copy one backup up, then keep only the newest KEEP there. Never raises: the result is noted for Settings."""
    if not status()["on"]:
        return False
    name = os.path.basename(path)
    with _lock:
        try:
            _rclone("copyto", path, f"cloud:{folder()}/{name}")
            have = sorted((n for n in remote_names() if NAME.match(n)), reverse=True)
            for old in have[KEEP:]:
                _rclone("deletefile", f"cloud:{folder()}/{old}", timeout=120)
            _note(True, f"{name} copied to {KINDS[_state().get('kind', '')]}")
            _retries.pop("upload", None)
            return True
        except Exception as e:
            _note(False, f"{name} not copied: {explain(e)}")
            print("cloud backup failed:", e, flush=True)
            if NET_ERR.search(str(e)):
                _retry_later("upload", upload, path)
            return False


_mirroring = threading.Lock()


def mirror_tally(src):
    """Tally's own backup files, copied to "<folder>/Tally backups" (only new or changed files go up)."""
    if not status()["on"] or not os.path.isdir(src) or not _mirroring.acquire(blocking=False):
        return False
    try:
        _rclone("copy", src, f"cloud:{folder()}/Tally backups", "--exclude", ".part-*", timeout=6 * 3600)
        s = _state(); s["tally"] = {"time": time.time(), "ok": True, "msg": "Tally backups copied"}; _save(s)
        _retries.pop("tally", None)
        return True
    except Exception as e:
        s = _state(); s["tally"] = {"time": time.time(), "ok": False, "msg": f"Tally backups not copied: {explain(e)}"}; _save(s)
        print("cloud copy of Tally backups failed:", e, flush=True)
        if NET_ERR.search(str(e)):
            _retry_later("tally", mirror_tally, src)
        return False
    finally:
        _mirroring.release()


def mirror_tally_later(src):
    threading.Thread(target=mirror_tally, args=(src,), daemon=True).start()


def upload_later(path):
    threading.Thread(target=upload, args=(path,), daemon=True).start()


def remote_names():
    out = _rclone("lsf", "--files-only", f"cloud:{folder()}", timeout=120)
    return [l.strip() for l in out.splitlines() if l.strip()]


def remote_list():
    if not status()["on"]:
        return []
    out = _rclone("lsjson", "--files-only", f"cloud:{folder()}", timeout=120)
    rows = [{"name": x["Name"], "size": x.get("Size", 0), "time": x.get("ModTime", "")} for x in json.loads(out or "[]")
            if NAME.match(x.get("Name", ""))]
    return sorted(rows, key=lambda r: r["name"], reverse=True)


def fetch(name, dest_dir):
    """Bring one backup down into the local backups folder (then it can be restored like any other)."""
    if not NAME.match(name or ""):
        raise ValueError("Not a Bahi backup name.")
    os.makedirs(dest_dir, exist_ok=True)
    _rclone("copyto", f"cloud:{folder()}/{name}", os.path.join(dest_dir, name))
    return name


# ---------------------------------------------------------------- the owner's own Google app
# Signing in through rclone's shared Google app can hit Google's sign-in rate limit ("This app has reached its sign-in
# rate limit"). With their own OAuth client (Google Cloud Console, type Web application) the owner signs in from
# Settings in any browser: Google sends them back to /api/cloud/google/callback, and the server keeps the token.
GSCOPE = "https://www.googleapis.com/auth/drive"


def google_app():
    g = _state().get("gapp") or {}
    return {"client_id": g.get("id", ""), "has_secret": bool(g.get("secret"))}


def save_google_app(client_id, secret):
    client_id, secret = (client_id or "").strip(), (secret or "").strip()
    if client_id and not re.match(r"^[\w.-]+\.apps\.googleusercontent\.com$", client_id):
        raise ValueError("The Client ID ends with .apps.googleusercontent.com. Copy it from Google Cloud Console → Credentials.")
    with _lock:
        s = _state()
        g = s.get("gapp") or {}
        if not client_id:
            s.pop("gapp", None)
        else:
            s["gapp"] = {"id": client_id, "secret": secret or (g.get("secret") if g.get("id") == client_id else "")}
            if not s["gapp"]["secret"]:
                raise ValueError("Paste the Client secret too.")
        _save(s)
    return google_app()


def google_start(redirect):
    import secrets as _sec
    import urllib.parse
    g = _state().get("gapp") or {}
    if not g.get("id") or not g.get("secret"):
        raise ValueError("Save your Google app's Client ID and Client secret first.")
    st = _sec.token_urlsafe(24)
    with _lock:
        s = _state()
        s["gpending"] = {"state": st, "redirect": redirect, "time": time.time()}
        _save(s)
    return "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode({
        "client_id": g["id"], "redirect_uri": redirect, "response_type": "code", "scope": GSCOPE,
        "access_type": "offline", "prompt": "consent", "include_granted_scopes": "true", "state": st})


def google_finish(code, state):
    import urllib.parse
    from datetime import datetime, timedelta, timezone
    s = _state()
    pend, g = s.get("gpending") or {}, s.get("gapp") or {}
    if not state or state != pend.get("state") or time.time() - pend.get("time", 0) > 1800:
        raise ValueError("That sign-in is old or didn't start here. Start it again from Settings → Backups.")
    body = urllib.parse.urlencode({"code": code, "client_id": g.get("id", ""), "client_secret": g.get("secret", ""),
                                   "redirect_uri": pend["redirect"], "grant_type": "authorization_code"}).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request("https://oauth2.googleapis.com/token", data=body), timeout=30) as r:
            t = json.loads(r.read())
    except urllib.error.HTTPError as e:
        try:
            err = json.loads(e.read()).get("error_description") or ""
        except Exception:
            err = ""
        raise ValueError(f"Google didn't accept the sign-in ({err or e.code}). Check the Client secret and try again.")
    except Exception as e:
        raise ValueError(f"Couldn't reach Google from this server ({e}). Press Check internet in Settings → Backups to see why.")
    if not t.get("refresh_token"):
        raise ValueError("Google gave no lasting sign-in. Remove Bahi's access at myaccount.google.com/permissions and sign in again.")
    exp = datetime.now(timezone.utc) + timedelta(seconds=int(t.get("expires_in") or 3600) - 60)
    tok = {"access_token": t["access_token"], "token_type": t.get("token_type") or "Bearer", "refresh_token": t["refresh_token"],
           "expiry": exp.isoformat().replace("+00:00", "Z")}
    with _lock:
        s = _state()
        s.pop("gpending", None)
        _save(s)
    return connect("drive", json.dumps(tok), client=(g["id"], g["secret"]), keep_folder=bool(_state().get("folder")))


# ---------------------------------------------------------------- can this server reach the internet?
NETCHECK = [("Google sign-in", "oauth2.googleapis.com"), ("Google Drive", "www.googleapis.com"),
            ("Microsoft OneDrive", "graph.microsoft.com"), ("WhatsApp (Meta)", "graph.facebook.com"),
            ("Telegram", "api.telegram.org"), ("GitHub (updates)", "github.com")]


def net_check():
    """For each service: its addresses (IPv4 and IPv6) and whether this server can open a connection to each, so a
    blocked route ("no route to host") can be told apart from no internet at all."""
    import socket
    from concurrent.futures import ThreadPoolExecutor

    def one(item):
        label, host = item
        try:
            infos = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
        except OSError as e:
            return {"label": label, "host": host, "ok": False, "error": f"name not found ({e.strerror or e})", "addrs": []}
        addrs, seen = [], set()
        for fam, _, _, _, sa in infos:
            if sa[0] in seen or len(addrs) >= 4:
                continue
            seen.add(sa[0])
            s = socket.socket(fam, socket.SOCK_STREAM)
            s.settimeout(6)
            t0 = time.time()
            try:
                s.connect(sa[:2] if fam == socket.AF_INET else sa)
                addrs.append({"ip": sa[0], "v": 4 if fam == socket.AF_INET else 6, "ok": True, "ms": int((time.time() - t0) * 1000)})
            except OSError as e:
                addrs.append({"ip": sa[0], "v": 4 if fam == socket.AF_INET else 6, "ok": False, "error": e.strerror or str(e)})
            finally:
                s.close()
        return {"label": label, "host": host, "ok": any(a["ok"] for a in addrs), "addrs": addrs}
    with ThreadPoolExecutor(6) as ex:
        res = list(ex.map(one, NETCHECK))
    goog = [r for r in res if "Google" in r["label"]]
    others = [r for r in res if "Google" not in r["label"]]
    if all(r["ok"] for r in res):
        verdict = "This server reaches all of them. If a copy failed earlier, the internet was down for a while then."
    elif not any(r["ok"] for r in res):
        verdict = ("This server can't reach any of them: it has no internet right now. Check the server's network cable or "
                   "Wi-Fi, the router, and (on Unraid) the container's Network type.")
    elif all(r.get("error", "").startswith("name not found") for r in res if not r["ok"]) and sum(not r["ok"] for r in res) >= 2:
        verdict = ("This server can't look up some web addresses (DNS). Check the DNS server set on the router or on Unraid "
                   "(for example 1.1.1.1 or 8.8.8.8), or a Pi-hole / AdGuard blocking them.")
    elif not any(r["ok"] for r in goog) and all(r["ok"] for r in others):
        verdict = ("Only Google is blocked. Something between this server and the internet stops Google's addresses: a "
                   "firewall or router rule, a VPN or ad-blocker (Pi-hole, AdGuard), or the container's network on Unraid. "
                   "Check those for the addresses shown below.")
    else:
        verdict = "Some are blocked (see below). A firewall, VPN or ad-blocker on your network may be stopping them."
    return {"results": res, "verdict": verdict}
