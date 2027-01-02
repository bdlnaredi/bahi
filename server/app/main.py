"""Tally Mobile server: receives Tally data from the sync agent and serves the phone app.

Standard library only. Settings come from environment variables:
  APP_PASSWORD  password for the phone app (required)
  SYNC_TOKEN    secret the sync agent sends (required)
  DATA_DIR      where the database lives (default /data)
  PORT          default 8780
"""
import gzip
import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import shutil
import sys
import time
import traceback
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, unquote, urlparse

sys.path.insert(0, os.path.dirname(__file__))
import store  # noqa: E402
import tally_parse as tp  # noqa: E402
import pdf  # noqa: E402
import export  # noqa: E402
import notify  # noqa: E402
import telebot  # noqa: E402
import backup  # noqa: E402
import users  # noqa: E402
import entries  # noqa: E402
import bankrec  # noqa: E402
import links  # noqa: E402
import cloud  # noqa: E402
import tallybk  # noqa: E402
import activity
import cheques
import stockcount
import lkreports
import brand
import wabot
import crm
import emailer
import greetings
import bizpage
import desk
import labels
import renewals
import schemes
import interest
import gstr1
import gstr3b
import insights  # noqa: E402
import gstr  # noqa: E402
import quotes  # noqa: E402
import invoice  # noqa: E402
import upi  # noqa: E402
import barcodes  # noqa: E402
import threading  # noqa: E402

DATA_DIR = os.environ.get("DATA_DIR", "/data")
STAGING = os.path.join(DATA_DIR, "staging")
STATIC = os.path.join(os.path.dirname(__file__), "static")
APP_PASSWORD = os.environ.get("APP_PASSWORD", "")
SYNC_TOKEN = os.environ.get("SYNC_TOKEN", "")
PORT = int(os.environ.get("PORT", "8780"))
SESSION_DAYS = 30
APP_VERSION = "5.0.27"
MAX_PART = 200 * 1024 * 1024
RUN_RE = re.compile(r"^[A-Za-z0-9_-]{6,64}$")


PW_FILE = os.path.join(DATA_DIR, "app_password.json")


def _stored_pw():
    try:
        with open(PW_FILE) as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def check_password(pw):
    """A password changed in the app (stored hashed in the data folder) replaces APP_PASSWORD."""
    st = _stored_pw()
    if st:
        h = hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(st["salt"]), st["iter"]).hex()
        return hmac.compare_digest(h, st["hash"])
    return bool(APP_PASSWORD) and hmac.compare_digest(pw, APP_PASSWORD)


def set_password(pw):
    salt = secrets.token_bytes(16)
    it = 200_000
    data = {"salt": salt.hex(), "iter": it, "hash": hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, it).hex(),
            "changed": time.time()}
    tmp = PW_FILE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(data, f)
    os.replace(tmp, PW_FILE)


def _secret():
    p = os.path.join(DATA_DIR, "secret.key")
    if not os.path.exists(p):
        with open(p, "w") as f:
            f.write(secrets.token_hex(32))
    with open(p) as f:
        st = _stored_pw()
        # changing the password signs every other phone out
        return (f.read().strip() + (st["hash"] if st else APP_PASSWORD)).encode()


# ---------------------------------------------------------------- Tally PC files for self-update
AGENT_DIR = next((p for p in (os.path.join(os.path.dirname(__file__), "agent_files"),
                              os.path.join(os.path.dirname(__file__), "..", "..", "agent")) if os.path.isdir(p)), "")


def agent_files():
    """{name: bytes} of the Tally PC files this server carries (.bat/.vbs with Windows line ends)."""
    out = {}
    if not AGENT_DIR:
        return out
    for n in sorted(os.listdir(AGENT_DIR)):
        if re.match(r"^[A-Za-z0-9_.-]+\.(ps1|bat|vbs)$", n):
            with open(os.path.join(AGENT_DIR, n), "rb") as f:
                b = f.read()
            if n.endswith((".bat", ".vbs")):
                b = b.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
            out[n] = b
    return out


def agent_version():
    b = agent_files().get("TallySync.ps1", b"")
    m = re.search(rb'\$AgentVersion\s*=\s*"([^"]+)"', b)
    return m.group(1).decode() if m else ""


def make_session(user=None):
    """Owner: "exp.sig". Staff: "name-hex.gen.exp.sig" - changing their password or switching them off
    bumps gen, which signs them out."""
    exp = str(int(time.time()) + SESSION_DAYS * 86400)
    body = exp if not user or user["owner"] else f"{user['name'].encode().hex()}.{user['gen']}.{exp}"
    sig = hmac.new(_secret(), body.encode(), hashlib.sha256).hexdigest()
    return f"{body}.{sig}"


def check_session(tok):
    """The logged-in user (owner or staff), or None."""
    try:
        body, sig = tok.rsplit(".", 1)
        good = hmac.new(_secret(), body.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, good):
            return None
        parts = body.split(".")
        if int(parts[-1]) < time.time():
            return None
        if len(parts) == 1:
            return dict(users.OWNER)
        u = users.get(bytes.fromhex(parts[0]).decode())
        return u if u and str(u["gen"]) == parts[1] else None
    except Exception:
        return None


def _with_upi(d):
    """A sales invoice gets a "scan to pay" UPI QR for its amount when the company has a UPI ID."""
    if d and d["voucher"].get("base") == "Sales" and not d["voucher"].get("status"):
        v = d["voucher"]
        link = upi.uri(d["company"], abs(v.get("amount") or 0), f"Invoice {v['number']}")
        if link:
            d["upi"] = {"uri": link, "vpa": upi.get(d["company"])["vpa"]}
    return d


def _company_details(found, name, tax=None):
    """This company's details among those Tally sent (it sends every company it has open), with its GST
    registration (TallyPrime 3+) filling in what the company itself doesn't carry."""
    got = found.get(name)
    if got is None:
        key = " ".join(name.split()).lower()
        got = next((v for k, v in found.items() if " ".join(k.split()).lower() == key), None)
    if got is None:
        got = next(iter(found.values())) if len(found) == 1 else {}
    got = dict(got)
    for k, v in (tax or {}).items():
        if v and not got.get(k):
            got[k] = v
    return got


# wrong passwords: each address gets 10 tries in 15 minutes, and wrong tries are answered one at a time
FAIL_WINDOW, FAIL_MAX = 15 * 60, 10
_fails, _fail_lock, _slow_lock = {}, threading.Lock(), threading.Lock()


def _fail_key(h):
    return (h.headers.get("CF-Connecting-IP") or (h.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
            or h.client_address[0])


def locked_out(h):
    """Minutes left if this address has had too many wrong passwords lately, else 0."""
    now = time.time()
    with _fail_lock:
        ts = [t for t in _fails.get(_fail_key(h), []) if now - t < FAIL_WINDOW]
        _fails[_fail_key(h)] = ts
        if len(ts) >= FAIL_MAX:
            return max(1, int((FAIL_WINDOW - (now - ts[0])) // 60) + 1)
    return 0


def wrong_password(h):
    with _fail_lock:
        _fails.setdefault(_fail_key(h), []).append(time.time())
        if len(_fails) > 5000:                  # forget the oldest addresses
            for k in list(_fails)[:1000]:
                _fails.pop(k, None)
    with _slow_lock:                            # one wrong try at a time, however many arrive together
        time.sleep(1.5)


def _gunzip(data, limit):
    d = zlib.decompressobj(16 + zlib.MAX_WBITS)
    out = d.decompress(data, limit)
    if d.unconsumed_tail:
        raise ValueError("too large")
    return out


class Handler(BaseHTTPRequestHandler):
    server_version = "Bahi"
    sys_version = ""
    timeout = 300            # a connection that sends nothing for 5 minutes is closed

    def end_headers(self):
        # never shown inside another site's frame; files are what they say they are
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def log_message(self, fmt, *args):
        if os.environ.get("QUIET") != "1":
            sys.stderr.write("%s %s\n" % (self.log_date_time_string(), fmt % args))

    # ------------------------------------------------------------ helpers
    def send_json(self, obj, status=200, headers=None):
        self._status = status
        body = json.dumps(obj, default=str).encode()
        gz = "gzip" in (self.headers.get("Accept-Encoding") or "") and len(body) > 1024
        if gz:
            body = gzip.compress(body, 5)
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        if gz:
            self.send_header("Content-Encoding", "gzip")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_pdf(self, data, title):
        safe = re.sub(r"[^A-Za-z0-9 _.-]+", "", title).strip()[:80] or "statement"
        self.send_response(200)
        self.send_header("Content-Type", "application/pdf")
        self.send_header("Content-Disposition", f'inline; filename="{safe}.pdf"')
        self.send_header("X-Robots-Tag", "noindex")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def telegram(self, method, path):
        s = notify.load()
        data = json.loads(self.body(8192) or b"{}") if method == "POST" else {}
        try:
            if path == "/api/telegram" and method == "GET":
                return self.send_json(notify.public(s))
            if path == "/api/telegram" and method == "POST":
                if data.get("token"):
                    s["token"] = data["token"].strip()
                for k in ("chat_id", "time"):
                    if k in data:
                        s[k] = str(data[k]).strip()
                for k in ("daily", "alerts", "stock_alerts", "questions", "change_alerts"):
                    if k in data:
                        s[k] = bool(data[k])
                if "change_days" in data:
                    s["change_days"] = max(0, min(365, int(float(data["change_days"] or 0))))
                if "alert_min" in data:
                    s["alert_min"] = max(0, float(data["alert_min"] or 0))
                if data.get("off"):
                    s["token"], s["chat_id"] = "", ""
                s["offset"] = notify.load().get("offset", 0)      # the question listener moves this on
                notify.save(s)
                return self.send_json(notify.public(s))
            if path == "/api/telegram/find" and method == "POST":
                token = (data.get("token") or s["token"]).strip()
                chat = notify.find_chat(token)
                if not chat:
                    return self.send_json({"error": "No message found yet. Open your bot in Telegram, tap Start or send it any message, then try again."}, 400)
                s["token"], s["chat_id"] = token, chat["chat_id"]
                s["last_daily"] = time.strftime("%Y-%m-%d")  # the connect message already went out today
                notify.save(s)
                return self.send_json({**notify.public(s), "chat_name": chat["name"]})
            if path == "/api/telegram/test" and method == "POST":
                cid = int(data.get("cid") or 0)
                notify.send(notify.summary_text(cid) if cid else "Bahi is connected to this chat.", s)
                return self.send_json({"ok": True})
        except Exception as e:
            return self.send_json({"error": f"Telegram: {e}"}, 400)
        return self.send_json({"error": "not found"}, 404)

    def body(self, limit=MAX_PART):
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            raise ValueError("bad length")
        if n < 0 or n > limit:
            raise ValueError("too large")
        data = self.rfile.read(n) if n else b""
        if self.headers.get("X-Gzip") == "1":
            # only the Tally PC sends packed data, and it may unpack to at most 1 GB
            if not self.agent_ok():
                raise ValueError("not allowed")
            data = _gunzip(data, 1024 * 1024 * 1024)
        self._raw = data
        return data

    def cookie(self, name):
        for part in (self.headers.get("Cookie") or "").split(";"):
            k, _, v = part.strip().partition("=")
            if k == name:
                return v
        return ""

    def authed(self):
        self.user = check_session(self.cookie("tm_session"))
        return self.user

    def cookie_header(self, user):
        secure = "; Secure" if self.headers.get("X-Forwarded-Proto") == "https" else ""
        return {"Set-Cookie": f"tm_session={make_session(user)}; Path=/; HttpOnly; SameSite=Lax; "
                              f"Max-Age={SESSION_DAYS * 86400}{secure}"}

    def allowed(self, cid, what, q, arg):
        """Can the logged-in user see this? The owner sees everything."""
        u = self.user
        if u["owner"]:
            return True
        co = next((c for c in store.companies() if c["id"] == cid), None)
        if not co or not users.can_company(u, co["name"]):
            return False
        need = {"dashboard": "accounts", "daily": "sales", "group": "accounts", "stock": "stock", "stock_item": "stock", "godowns": "stock",
                "outstanding": "dues", "collections": "dues", "followup": "dues", "vouchers": "vouchers", "daybook": "vouchers", "vmonths": "vouchers", "vparties": "vouchers",
                "tb": "accounts", "expenses": "accounts", "topitems": "accounts", "overview": "accounts", "lkdash": "accounts", "desk": "accounts", "desk_dues": "dues", "outstanding_pdf": "dues",
                "pl": "accounts", "bs": "accounts", "cashbank": "accounts", "a_parties": "accounts",
                "a_items": "accounts", "a_years": "accounts", "a_slow": "accounts", "brs": "accounts", "voucher_ids": "vouchers",
                "duedates": "dues", "reminders": "dues", "compare": "accounts",
                "reorder": "stock", "profit": "accounts", "cashflow": "accounts", "lostcust": "dues", "statements": "dues",
                "target": "sales", "pricelist": "stock", "pricelist_pdf": "stock", "yearend": "accounts",
                "crm_timeline": "crm", "crm_tasks": "crm", "crm_leads": "crm", "crm_lead": "crm", "crm_counts": "crm", "greetings": "crm",
                "einvoice": "accounts", "gstr_one": "accounts", "gstr_three": "accounts", "tds": "accounts", "cheques": "accounts", "stockcounts": "stock", "stockcount": "stock",
                "labels": "stock", "schemes": "accounts"}
        if what == "export":
            w = q.get("what", "")
            what = {"outstanding": "outstanding", "stock": "stock", "daily": "daily", "vouchers": "vouchers",
                    "ledger": "ledger"}.get(w, "a_items" if w.startswith("a_") else "")
            if not what:
                return False
        if what in need:
            return users.can(u, need[what])
        if what in ("ledgers", "desk_parties"):
            return users.can(u, "ledgers") or users.can(u, "parties")
        if what in ("ledger", "ledger_pdf", "interest"):
            return users.can(u, "ledgers") or (users.can(u, "parties") and unquote(q.get("name", "")) in store.party_names(cid))
        if what in ("voucher", "voucher_pdf"):
            if users.can(u, "vouchers"):
                return True
            return (users.can(u, "parties") or users.can(u, "dues")) and arg and \
                store.voucher_party(cid, int(arg)) in store.party_names(cid)
        if what in ("quotes", "quote", "quote_pdf", "quote_form"):      # quotations: owner, or staff who can bill or take orders
            return users.can(u, "e_sales") or users.can(u, "e_order")
        if what in ("entry_form", "party_bills", "entries", "entry", "partycheck"):
            return any(users.can(u, p) for p in entries.PERM.values())
        return False

    def same_origin(self):
        """A change sent from a page of another site (in the owner's browser) is refused. Bahi's own pages,
        the Android app and the Tally PC either send no Origin or Bahi's own."""
        o = self.headers.get("Origin")
        if not o or o == "null":
            return o != "null"
        host = (self.headers.get("X-Forwarded-Host") or self.headers.get("Host") or "").split(",")[0].strip().lower()
        return urlparse(o).netloc.lower() == host

    def agent_ok(self):
        auth = self.headers.get("Authorization") or ""
        return bool(SYNC_TOKEN) and hmac.compare_digest(auth, "Bearer " + SYNC_TOKEN)

    def serve_static(self, path):
        if path in ("", "/"):
            path = "/index.html"
        full = os.path.normpath(os.path.join(STATIC, path.lstrip("/")))
        if not full.startswith(STATIC) or not os.path.isfile(full):
            full = os.path.join(STATIC, "index.html")
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        if full.endswith(".webmanifest"):
            ctype = "application/manifest+json"
        elif full.endswith(".woff2"):
            ctype = "font/woff2"
        with open(full, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        if full.endswith("index.html"):
            self.send_header("X-Bahi-Shell", "1")        # the app itself (the offline copy keeps only this)
            self.send_header("Vary", "Cookie")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    # ------------------------------------------------------------ routing
    def do_GET(self):
        self.route("GET")

    def do_POST(self):
        self.route("POST")

    def route(self, method):
        u = urlparse(self.path)
        path = u.path
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if path.startswith("/agent/"):
                return self.agent(method, path, q)
            if path.startswith("/api/"):
                self._status, self._raw = 0, b""
                r = self.api(method, path, q)
                if method == "POST" and self._status and self._status < 400 and not re.search(r"/(bulk|logout|find|test)$", path):
                    try:                        # the owner's activity log: who changed what
                        who = (getattr(self, "user", None) or {}).get("name") if path != "/api/login" else \
                            (json.loads(self._raw or b"{}").get("name") or "Owner")
                        activity.log(who or "Owner", path, self._raw, {c["id"]: c["name"] for c in store.companies()},
                                     self.headers.get("X-Forwarded-For") or self.client_address[0])
                    except Exception as e:
                        print("activity log:", e, flush=True)
                return r
            if re.match(r"^/p/[A-Za-z0-9_-]{8,64}/email$", path) and method == "POST":
                return self.party_email_post(path)
            if path.startswith("/p/") and method == "GET":
                return self.party_page(path, q)
            if path in ("/about", "/about/", "/privacy", "/privacy-policy", "/data-deletion", "/terms", "/terms-of-service") and method == "GET":
                # the business's public pages (home page, privacy policy, how to delete your data): no login
                page = bizpage.about if path.startswith("/about") else bizpage.deletion if path == "/data-deletion" else \
                    bizpage.terms if path.startswith("/terms") else bizpage.privacy
                return self.send_html(page(), public=True)
            if path == "/about/logo.png" and method == "GET":
                lp = bizpage.logo_path()
                if not lp:
                    return self.send_json({"error": "not found"}, 404)
                with open(lp, "rb") as f:
                    data = f.read()
                self.send_response(200)
                self.send_header("Content-Type", "image/png")
                self.send_header("Cache-Control", "public, max-age=3600")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            if method == "GET" and path in ("", "/") and not self.authed() \
                    and "BahiAndroid" not in (self.headers.get("User-Agent") or ""):
                # visitors who aren't logged in see the business's home page, with a Login button (to /login);
                # the Android app goes straight to its login
                return self.send_html(bizpage.about(home=True), public=True)
            if method == "GET":
                return self.serve_static(path)
            self.send_json({"error": "not found"}, 404)
        except Exception as e:
            traceback.print_exc()
            tb = traceback.extract_tb(e.__traceback__)
            where = f" (in {tb[-1].name}, {os.path.basename(tb[-1].filename)} line {tb[-1].lineno})" if tb else ""
            self.send_json({"error": f"{type(e).__name__}: {e}{where} [server {APP_VERSION}]"}, 500)

    # ------------------------------------------------------------ customer links (no login: the link is the key)
    _email_posts = {}

    def party_email_post(self, path):
        """A customer gives (or removes) the email their receipts and invoices go to, from their own link."""
        tok = path.split("/")[2]
        found = links.find(tok)
        if not found or not self.same_origin():
            time.sleep(0.8)
            return self.send_json({"error": "This link isn't valid any more."}, 404)
        now = time.time()
        hits = [t for t in Handler._email_posts.get(tok, []) if now - t < 3600]
        if len(hits) >= 6:
            return self.send_json({"error": "Too many changes. Please try again later."}, 429)
        Handler._email_posts[tok] = hits + [now]
        cid, company, party = found
        try:
            data = json.loads(self.body(2048) or b"{}")
            e = emailer.set_party_email(company, party, str(data.get("email") or "").strip(), "customer")
        except ValueError as ex:
            return self.send_json({"error": str(ex)}, 400)
        return self.send_json({"ok": True, "masked": emailer.mask(e)})

    def party_page(self, path, q):
        m = re.match(r"^/p/([A-Za-z0-9_-]{8,64})(/.*)?$", path)
        found = links.find(m.group(1)) if m else None
        rest = (m.group(2) or "/") if m else ""
        if not found:
            time.sleep(0.8)                       # slows down anyone trying links at random
            return self.send_html("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>"
                                  "<title>Link not valid</title><body style='font-family:system-ui;padding:24px;color:#333'>"
                                  "<h2>This link isn't valid any more</h2><p>Please ask for a new link.</p>", 404)
        cid, company, party = found
        if rest in ("", "/"):
            with open(os.path.join(STATIC, "party.html"), "rb") as f:
                return self.send_html(f.read())
        dates = lambda: (q.get("from") if re.match(r"^\d{4}-\d{2}-\d{2}$", q.get("from", "")) else None,
                         q.get("to") if re.match(r"^\d{4}-\d{2}-\d{2}$", q.get("to", "")) else None)
        if rest == "/data":
            f, t = dates()
            d = store.ledger(cid, party, f, t)
            if not d:
                return self.send_json({"error": "not found"}, 404)
            ci = d.get("company_info") or {}
            co = next((c for c in store.companies() if c["id"] == cid), {})
            return self.send_json({
                "company": company, "party": party, "upi": bool(upi.get(company)),
                "email": (lambda e: {"masked": emailer.mask(e[0][0]) if e[0] and e[1] == "link" else "",
                                     "tally": bool(e[0]) and e[1] == "tally", "ready": emailer.ready(emailer.account(company))})(emailer.party_email(cid, company, party)),
                "company_info": {k: ci.get(k) for k in ("address", "gstin", "state", "pincode", "email", "phone") if ci.get(k)},
                "from": d["from"], "to": d["to"], "first": co.get("first_vch") or d["from"], "last": co.get("last_vch") or d["to"],
                "synced": co.get("data_at") or co.get("last_sync"),
                "opening": d["opening"], "closing": d["closing"], "debit": d.get("debit"), "credit": d.get("credit"),
                "entries": [{k: e.get(k) for k in ("id", "date", "vtype", "number", "against", "amount", "balance")} for e in d["entries"]],
                "bills": [{k: b.get(k) for k in ("ref", "date", "due", "amount", "overdue", "interest")} for b in (d.get("bills") or [])
                          if abs(b.get("amount") or 0) > 0.5],
            })
        if rest == "/pay":
            if not upi.get(company):
                return self.send_html("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>"
                                      "<body style='font-family:system-ui;padding:24px'><p>UPI payments aren't set up. Please ask for the bank details.</p>", 404)
            try:
                amount = round(float(q.get("am") or 0), 2)
            except ValueError:
                amount = 0
            if amount <= 0:
                d = store.ledger(cid, party)
                amount = round(d["closing"], 2) if d and d["closing"] > 0 else 0
            return self.send_html(self.pay_page(company, party, amount, m.group(1)))
        if rest == "/ledger.pdf":
            f, t = dates()
            d = store.ledger(cid, party, f, t)
            if not d:
                return self.send_json({"error": "not found"}, 404)
            hi = q.get("lang") == "hi"
            return self.send_pdf(pdf.ledger_pdf(d, "hi" if hi else "en"), f"{party} statement")
        mv = re.match(r"^/v/(\d+)\.pdf$", rest)
        if mv:
            d = _with_upi(store.voucher(cid, int(mv.group(1))))
            # only this party's own vouchers
            if not d or not (d["voucher"].get("party") == party or any(l["ledger"] == party for l in d["lines"])):
                return self.send_json({"error": "not found"}, 404)
            v = d["voucher"]
            return self.send_pdf(pdf.voucher_pdf(d), f"{v['vtype']} {v['number']}")
        return self.send_json({"error": "not found"}, 404)

    def pay_page(self, company, party, amount, token):
        """The page a customer opens from a payment request: pay in their UPI app, or scan the QR from another phone."""
        esc = lambda t: (str(t).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;"))
        link = upi.uri(company, amount, f"{party} to {company}")
        u = upi.get(company)
        amt = f"₹{pdf.inr(amount)}" if amount > 0 else ""
        big = ("<div class=m style='color:#b42318;margin-top:8px'>UPI apps usually allow up to ₹1,00,000 in one payment. "
               "For more, pay in parts (change the amount above) or by bank transfer.</div>") if amount > 100000 else ""
        return f"""<!doctype html><html lang=en><head><meta charset=utf-8>
<meta name=viewport content="width=device-width, initial-scale=1"><meta name=robots content="noindex, nofollow"><meta name=referrer content=no-referrer>
<title>Pay {esc(company)}</title><style>
:root{{--bg:#f4f6f9;--paper:#fff;--ink:#111827;--ink3:#5b6474;--rule:#e2e7ef;--accent:#1d5fc4}}
@media (prefers-color-scheme:dark){{:root{{--bg:#10141b;--paper:#1a202b;--ink:#eef1f6;--ink3:#9ba5b8;--rule:#2c3546;--accent:#82aaff}}}}
body{{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}}
main{{max-width:440px;margin:0 auto;padding:20px 16px 40px;text-align:center}}
.card{{background:var(--paper);border:1px solid var(--rule);border-radius:14px;padding:20px 16px;margin-top:14px}}
h1{{font-size:19px;margin:0}} .m{{color:var(--ink3);font-size:14px}} .amt{{font-size:34px;font-weight:700;margin:6px 0}}
a.pay{{display:block;background:var(--accent);color:#fff;text-decoration:none;font-weight:650;font-size:18px;padding:14px;border-radius:10px;margin:16px 0 6px}}
.qr{{background:#fff;display:inline-block;padding:8px;border-radius:8px;margin-top:8px}} .qr svg{{width:220px;height:220px;display:block}}
input{{font:inherit;font-size:20px;width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--rule);border-radius:8px;text-align:center;background:var(--paper);color:var(--ink)}}
.back{{display:inline-block;margin-top:16px;color:var(--accent)}}
</style></head><body><main>
<h1>{esc(company)}</h1><div class=m>Payment from {esc(party)}</div>
<div class=card>
<div class=m>Amount</div>
<form id=f onsubmit="return false"><input id=a type=number inputmode=decimal min=1 step=0.01 value="{amount:.2f}" aria-label="Amount"></form>
<a class=pay id=pay href="{esc(link)}">Pay {esc(amt)} with UPI</a>{big}
<div class=m>Opens GPay, PhonePe, Paytm, BHIM or your bank's app with everything filled in. UPI ID: {esc(u["vpa"])}</div>
<div class=qr id=qr>{upi.qr_svg(link)}</div>
<div class=m>Paying from another phone? Scan this code with any UPI app.</div>
</div>
<a class=back href="/p/{esc(token)}">See your account</a>
</main><script>
document.getElementById("a").addEventListener("change", function () {{
  var v = parseFloat(this.value); if (!(v > 0)) return;
  location.replace(location.pathname + "?am=" + v.toFixed(2));
}});
</script></body></html>"""

    def send_html(self, body, status=200, public=False):
        body = body.encode() if isinstance(body, str) else body
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-cache" if public else "no-store")
        if not public:
            self.send_header("X-Robots-Tag", "noindex, nofollow")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    # ------------------------------------------------------------ agent endpoints
    def agent(self, method, path, q):
        if not self.agent_ok():
            return self.send_json({"error": "bad sync token"}, 401)
        if path == "/agent/cloud" and method == "POST":     # Bahi Sync on the Tally PC: Tools, connect Google Drive / OneDrive
            data = json.loads(self.body(65536) or b"{}")
            try:
                st = cloud.connect(str(data.get("kind", "")), str(data.get("text", "")), str(data.get("label", "")))
            except ValueError as e:
                return self.send_json({"error": str(e)}, 400)
            threading.Thread(target=lambda: cloud.upload(backup.run()), daemon=True).start()   # a first copy now
            return self.send_json(st)
        if path == "/agent/ping":
            return self.send_json({"ok": True, "time": time.time()})
        if path in ("/agent/plan", "/agent/part", "/agent/commit", "/agent/state", "/agent/outbox") or path.startswith("/agent/outbox/"):
            store.sync_step(q.get("company", ""))
        if path == "/agent/plan" and method == "POST":
            items = tp.parse_voucher_list(tp.parse_xml(self.body()))
            return self.send_json(store.plan(q.get("company", ""), q.get("from", ""), q.get("to", ""), items))
        if path == "/agent/stats" and method == "GET":
            return self.send_json(store.agent_stats())
        if path == "/agent/state" and method == "GET":
            return self.send_json(store.get_alt(q.get("company", "")))
        if path == "/agent/update" and method == "GET":
            files = agent_files()
            return self.send_json({"version": agent_version(), "auto": store.sync_settings().get("agent_auto", True),
                                   "files": [{"name": n, "sha256": hashlib.sha256(b).hexdigest(), "size": len(b)} for n, b in files.items()]})
        if path == "/agent/update/file" and method == "GET":
            b = agent_files().get(q.get("name", ""))
            if b is None:
                return self.send_json({"error": "not found"}, 404)
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)
            return
        if path == "/agent/schedule" and method == "GET":
            return self.send_json(store.sync_due(q.get("force") == "1"))
        if path == "/agent/outbox" and method == "GET":
            if store.is_paused(q.get("company", "")):
                return self.send_json({"entries": [], "paused": True})
            return self.send_json({"entries": entries.outbox(q.get("company", ""))})
        if path == "/agent/outbox/result" and method == "POST":
            r = json.loads(self.body(65536) or b"{}")
            entries.result(int(r.get("id", 0)), bool(r.get("ok")), str(r.get("error") or ""), bool(r.get("retry")))
            return self.send_json({"ok": True})
        # TallyPrime's own backup files, copied from the Tally PC's backup folder (read there, never changed)
        if path == "/agent/tallybackup" and method == "GET":
            return self.send_json(tallybk.index())
        if path == "/agent/tallybackup" and method == "POST":
            try:
                n = int(self.headers.get("Content-Length") or -1)
                r = tallybk.receive(q.get("path", ""), int(q.get("size", -1)), float(q.get("mtime", 0)), int(q.get("offset", 0)),
                                    self.rfile.read, n)
            except ValueError as e:
                return self.send_json({"error": str(e)}, 400)
            return self.send_json(r)
        if path == "/agent/tallybackup/present" and method == "POST":
            d = json.loads(self.body(4 << 20) or b"{}")
            tallybk.present(d.get("files") or [], d.get("folder", ""), d.get("note", ""))
            if d.get("new"):
                cloud.mirror_tally_later(tallybk.DIR)
            return self.send_json({"ok": True})
        if path == "/agent/heartbeat" and method == "POST":
            hb = json.loads(self.body(1 << 20) or b"{}")
            store.heartbeat(hb.get("companies", []), hb.get("current") or [])
            if hb.get("agent"):
                store.update_sync(agent_version=str(hb["agent"])[:20])
            return self.send_json({"ok": True})
        if path == "/agent/part" and method == "POST":
            run, kind = q.get("run", ""), q.get("kind", "")
            if not RUN_RE.match(run) or kind not in ("groups", "vtypes", "ledgers", "stock", "daybook", "bills_rec", "bills_pay",
                                                             "company", "company_x", "company_tax", "ledger_x", "stock_x", "stockat", "einv", "vchx", "gstrate", "stock_godown", "ledgerat"):
                return self.send_json({"error": "bad part"}, 400)
            if kind in ("stockat", "ledgerat"):
                day = q.get("date", "")
                if not re.match(r"^\d{4}-\d{2}-\d{2}$", day):
                    return self.send_json({"error": "bad date"}, 400)
                kind = kind + "@" + day + ("@open" if q.get("opening") == "1" else "")
            d = os.path.join(STAGING, run)
            os.makedirs(d, exist_ok=True)
            n = len(os.listdir(d))
            with open(os.path.join(d, f"{n:04d}_{kind}.xml"), "wb") as f:
                f.write(self.body())
            return self.send_json({"ok": True})
        if path == "/agent/commit" and method == "POST":
            meta = json.loads(self.body(1 << 20))
            run = meta.get("run", "")
            if store.is_paused(meta.get("company", "")):     # an agent too old to know about pausing
                shutil.rmtree(os.path.join(STAGING, run), ignore_errors=True) if RUN_RE.match(run) else None
                return self.send_json({"error": "Syncing is paused in the app (Reports, Settings). Nothing was changed."}, 409)
            if not RUN_RE.match(run):
                return self.send_json({"error": "bad run"}, 400)
            d = os.path.join(STAGING, run)
            try:
                res = self.commit(d, meta)
            finally:
                shutil.rmtree(d, ignore_errors=True)
            threading.Thread(target=notify.alert_new_receipts, daemon=True).start()
            threading.Thread(target=emailer.auto_send, daemon=True).start()
            threading.Thread(target=notify.alert_stock, daemon=True).start()
            threading.Thread(target=notify.alert_changes, daemon=True).start()
            return self.send_json(res)
        self.send_json({"error": "not found"}, 404)

    def commit(self, d, meta):
        parts = {"groups": [], "vtypes": [], "ledgers": [], "stock": [], "daybook": [],
                 "bills_rec": None, "bills_pay": None, "company": {}, "company_x": {}, "company_tax": {}, "ledger_x": {}, "stock_x": {}, "stock_at": {}, "ledger_at": {}, "einv": {}, "gstrate": {},
                 "stock_godown": None}
        skipped = []
        extra_fns = {"company": tp.parse_company_info, "company_x": tp.parse_company_regs, "company_tax": tp.parse_tax_units, "ledger_x": tp.parse_ledger_extra, "stock_x": tp.parse_stock_extra}
        fns = {"groups": tp.parse_groups, "vtypes": tp.parse_vtypes, "ledgers": tp.parse_ledgers,
               "stock": tp.parse_stock, "daybook": tp.parse_vouchers}
        for fn in sorted(os.listdir(d)) if os.path.isdir(d) else []:
            kind = fn.split("_", 1)[1].rsplit(".", 1)[0]
            with open(os.path.join(d, fn), "rb") as f:
                raw = f.read()
            if kind == "stock_godown":
                try:
                    parts["stock_godown"] = tp.parse_stock_godowns(tp.parse_xml(raw))
                except Exception as e:
                    print("godown openings not usable:", e, file=sys.stderr)
                continue
            if kind == "gstrate":
                try:
                    parts["gstrate"].update(tp.parse_gst_rates(tp.parse_xml(raw)))
                except Exception as e:   # optional: the invoice summary falls back to the voucher's own figures
                    print("GST rates not usable:", e, file=sys.stderr)
                continue
            if kind == "vchx":
                # what Tally keeps on each voucher (reverse charge, Stat Adjustment, post-dated, cheques), sent
                # apart when vouchers came from the voucher collection or one by one
                try:
                    for v in tp.parse_xml(raw).iter("VOUCHER"):
                        g = (v.findtext("GUID") or "").strip()
                        if not g:
                            continue
                        f_ = {}
                        if tp.is_rcm(v):
                            f_["rcm"] = True
                        f_.update(tp.gst_fields(v))
                        if tp.yes(v, "ISPOSTDATED"):
                            f_["postdated"] = True
                        ch = tp.cheques_of(v)
                        if ch:
                            f_["cheques"] = ch
                        if f_:
                            parts["einv"].setdefault(g, {}).update(f_)
                except Exception as e:   # optional details; the sync goes on without them
                    print("voucher GST/cheque details not usable:", e, file=sys.stderr)
                continue
            if kind == "einv":
                try:
                    for v in tp.parse_xml(raw).iter("VOUCHER"):
                        g = (v.findtext("GUID") or "").strip()
                        f_ = tp.einvoice_fields(v)
                        if g and f_:
                            parts["einv"].setdefault(g, {}).update(f_)
                except Exception as e:   # optional details; the sync goes on without them
                    print("e-invoice details not usable:", e, file=sys.stderr)
                continue
            if kind.startswith(("stockat@", "ledgerat@")):
                what, day, *flag = kind.split("@")
                try:
                    root = tp.parse_xml(raw)
                    if what == "stockat":
                        rows = tp.parse_stock(root)
                        if flag:      # the books' opening: Tally's opening figures are the stock at that day
                            rows = [{**r, "closing_qty": r["opening_qty"], "closing_value": r["opening_value"]} for r in rows]
                        parts["stock_at"][day] = rows
                    else:
                        parts["ledger_at"][day] = {r["name"]: r["opening" if flag else "closing"] for r in tp.parse_ledgers(root)}
                except Exception as e:  # month-end figures are a check and a refinement; the sync goes on without them
                    print(f"{what} as at {day} not usable:", e, file=sys.stderr)
                continue
            if kind in extra_fns:
                try:
                    parts[kind].update(extra_fns[kind](tp.parse_xml(raw)))
                except Exception as e:  # printing details are optional
                    print(f"{kind} not usable:", e, file=sys.stderr)
                continue
            if kind in ("bills_rec", "bills_pay"):
                try:
                    parts[kind] = tp.parse_bill_report(tp.parse_xml(raw))
                except Exception as e:  # report not available in this Tally - fall back to vouchers
                    print("bill report not usable:", e, file=sys.stderr)
                continue
            try:
                parts[kind] += fns[kind](tp.parse_xml(raw))
            except Exception as e:
                if kind != "daybook":
                    raise ValueError(f"could not read the {kind} data from Tally: {e}") from e
                skipped.append(str(e)[:200])
                print("voucher part skipped:", e, file=sys.stderr)
        if not parts["ledgers"]:
            raise ValueError("No ledgers received - is the right company open in Tally?")
        for name, x in parts["company_x"].items():      # everything on the company: fills what the first read missed
            have = parts["company"].setdefault(name, {})
            for k, v in x.items():
                if v and not have.get(k):
                    have[k] = v
        seen, vouchers = set(), []
        for v in parts["daybook"]:
            if v.get("guid") in parts["einv"]:
                v["extra"] = {**(v.get("extra") or {}), **parts["einv"][v["guid"]]}
            key = v["guid"] or id(v)
            if key in seen:
                continue
            seen.add(key)
            vouchers.append(v)
        if skipped:
            raise ValueError("Some voucher data from Tally could not be read: " + skipped[0])
        months = meta.get("months") if isinstance(meta.get("months"), list) else None
        held = []
        if not isinstance(meta.get("guids"), list):      # month or full sync: a month that would lose vouchers keeps its copy
            held = store.check_complete(meta["company"], vouchers, months, meta["from"], meta["to"])
        if held:
            keep = {h.split(":")[0] for h in held}
            if months is None:                            # a full sync becomes every month except those
                months = [m for m in store.month_list(meta["from"], meta["to"]) if m not in keep]
            else:
                months = [m for m in months if m not in keep]
            meta["alt_vch"] = ""                          # not complete: the Tally PC looks again next time
        res = store.ingest(meta["company"], meta["from"], meta["to"], meta.get("alt_vch", ""),
                            meta.get("alt_mst", ""), parts["groups"], parts["vtypes"],
                            parts["ledgers"], parts["stock"], vouchers, parts["bills_rec"], parts["bills_pay"],
                            _company_details(parts["company"], meta["company"], parts["company_tax"]),
                            parts["ledger_x"], parts["stock_x"],
                            months,
                            [str(g) for g in meta["guids"]] if isinstance(meta.get("guids"), list) else None,
                            parts["stock_at"], parts["stock_godown"], parts["ledger_at"])
        if parts["gstrate"]:
            try:
                store.merge_gst(meta["company"], parts["gstrate"])
            except Exception as e:
                print("GST rates not stored:", e, file=sys.stderr)
        if parts["einv"]:            # also reaches vouchers not in this batch (e-way bill made after the invoice)
            try:
                store.merge_einv(meta["company"], parts["einv"])
            except Exception as e:      # printing details only; the sync itself is already stored
                print("e-invoice details not stored:", e, file=sys.stderr)
        if held:
            res["held"] = "; ".join(held)
        if parts["company"] or parts["company_x"] or parts["company_tax"]:     # said in the Tally PC's log
            ci = _company_details(parts["company"], meta["company"], parts["company_tax"])
            res["details"] = ", ".join(x for x in (
                f"GSTIN {ci['gstin']}" if ci.get("gstin") else "no GSTIN",
                f"{len(ci.get('address') or [])} address line(s)", ci.get("state", ""),
                "e-mail" if ci.get("email") else "", "; ".join(ci.get("regs") or [])) if x)
        return res

    # ------------------------------------------------------------ app endpoints
    def api(self, method, path, q):
        if method == "POST" and not self.same_origin():
            return self.send_json({"error": "not allowed"}, 403)
        if path == "/api/login" and method == "POST":
            mins = locked_out(self)
            if mins:
                return self.send_json({"error": f"Too many wrong passwords. Try again in {mins} minute{'s' if mins > 1 else ''}."}, 429)
            data = json.loads(self.body(4096) or b"{}")
            name, pw = str(data.get("name", "")).strip(), str(data.get("password", ""))
            if not name and check_password(pw):
                return self.send_json({"ok": True}, headers=self.cookie_header(None))
            u = users.check(name, pw) if name else None
            if u:
                return self.send_json({"ok": True}, headers=self.cookie_header(u))
            wrong_password(self)
            return self.send_json({"error": "Wrong name or password" if name else "Wrong password"}, 401)
        if path == "/api/logout":
            return self.send_json({"ok": True}, headers={"Set-Cookie": "tm_session=; Path=/; Max-Age=0"})
        if path == "/api/wa/webhook":
            # Meta's WhatsApp webhook: no login; checked with the verify token (GET) and the app secret's signature (POST)
            if method == "GET":
                ch = wabot.verify_get(q)
                if ch is None:
                    return self.send_json({"error": "not allowed"}, 403)
                body = str(ch).encode()
                self.send_response(200)
                self.send_header("Content-Type", "text/plain")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            raw = self.body(2 * 1024 * 1024)
            if not wabot.receive(raw, self.headers.get("X-Hub-Signature-256", "")):
                return self.send_json({"error": "bad signature"}, 403)
            return self.send_json({"ok": True})
        if not self.authed():
            return self.send_json({"error": "login required"}, 401)

        u = self.user
        if path == "/api/activity":
            if not u["owner"]:
                return self.send_json({"error": "Only the owner sees this."}, 403)
            return self.send_json(activity.listing(unquote(q.get("user", ""))))
        if path == "/api/whatsnew":
            here = os.path.dirname(os.path.abspath(__file__))
            text = ""
            for f in (os.path.join(here, "CHANGELOG.md"), os.path.join(here, "..", "..", "CHANGELOG.md")):
                try:
                    with open(f, encoding="utf-8") as fh:
                        text = fh.read()
                    break
                except OSError:
                    pass
            return self.send_json({"version": APP_VERSION, "text": text})

        if path == "/api/me":
            out = {"name": u["name"], "owner": u["owner"], "perms": u["perms"], "version": APP_VERSION}
            if u["owner"]:
                out["perm_list"] = users.PERMS
            return self.send_json(out)

        if path == "/api/password" and method == "POST" and not u["owner"]:
            data = json.loads(self.body(4096) or b"{}")
            cur, new = str(data.get("current", "")), str(data.get("new", ""))
            if locked_out(self):
                return self.send_json({"error": "Too many wrong passwords. Try again later."}, 429)
            if not users.check(u["name"], cur):
                wrong_password(self)
                return self.send_json({"error": "Your current password isn't right."}, 400)
            if len(new) < 6:
                return self.send_json({"error": "Use at least 6 characters for the new password."}, 400)
            users.save(u["name"], password=new)
            return self.send_json({"ok": True}, headers=self.cookie_header(users.get(u["name"])))

        if path == "/api/sync/now" and method == "POST":
            self.body(4096)
            d = store.sync_settings()
            if d["mode"] == "paused":
                return self.send_json({"error": "Syncing is paused. Resume it in Settings first."}, 400)
            store.update_sync(request=True)
            return self.send_json({"ok": True})

        if path == "/api/credit":
            if method == "POST":
                if not u["owner"]:
                    return self.send_json({"error": "Only the owner can do that."}, 403)
                data = json.loads(self.body(4096) or b"{}")
                try:
                    return self.send_json(insights.set_credit(data.get("on"), data.get("days")))
                except (TypeError, ValueError):
                    return self.send_json({"error": "Enter a number of days."}, 400)
            return self.send_json(insights.credit_settings())
        if path == "/api/alerts":
            # the Android app asks every 15 minutes: payments received today and yesterday, for the phone to notify
            since = time.strftime("%Y-%m-%d", time.localtime(time.time() - 86400))
            out = []
            for co in store.companies():
                if not users.can_company(u, co["name"]) or not self.allowed(co["id"], "outstanding", {}, None):
                    continue
                with store.conn() as c:
                    for v in c.execute("""SELECT id, guid, date, number, party, amount FROM voucher WHERE company_id=? AND base='Receipt'
                            AND posting=1 AND status='' AND date>=? ORDER BY date, id""", (co["id"], since)):
                        out.append({"key": f"{co['id']}:{v['guid'] or v['number']}", "cid": co["id"], "company": co["name"], "id": v["id"],
                                    "party": v["party"] or "", "amount": round(abs(v["amount"] or 0), 2), "number": v["number"], "date": v["date"]})
            return self.send_json({"receipts": out[-100:]})
        if path == "/api/widget":
            # the Android home-screen widget: a few figures for one company, already worded
            try:
                cid = int(q.get("cid", "0"))
            except ValueError:
                cid = 0
            cos = [c for c in store.companies() if users.can_company(u, c["name"])]
            co = next((c for c in cos if c["id"] == cid), cos[0] if cos else None)
            if not co or not self.allowed(co["id"], "dashboard", {}, None):
                return self.send_json({"error": "No company to show."}, 404)
            dsh = store.dashboard(co["id"])
            today = time.strftime("%Y-%m-%d")
            with store.conn() as c:
                st = c.execute("""SELECT COALESCE(SUM(ABS(amount)),0), COUNT(*) FROM voucher WHERE company_id=? AND base='Sales'
                    AND posting=1 AND status='' AND date=?""", (co["id"], today)).fetchone()
            return self.send_json({"cid": co["id"], "company": co["name"], "sales_today": round(st[0], 2), "bills_today": st[1],
                                   "cash": dsh.get("cash", 0), "bank": dsh.get("bank_total", 0), "receivable": dsh.get("receivable", 0),
                                   "payable": dsh.get("payable", 0), "data_at": co.get("data_at") or co.get("last_sync")})
        if path in ("/api/statement_sent", "/api/target") and method == "POST":
            data = json.loads(self.body(4096) or b"{}")
            try:
                cid = int(data.get("cid"))
            except (TypeError, ValueError):
                return self.send_json({"error": "Which company?"}, 400)
            if path == "/api/statement_sent":
                if not self.allowed(cid, "statements", {}, None):
                    return self.send_json({"error": "Not allowed."}, 403)
                return self.send_json(insights.statement_sent(cid, str(data.get("party", ""))[:200], u.get("name") or "Owner"))
            if not u["owner"]:
                return self.send_json({"error": "Only the owner sets the sales target."}, 403)
            try:
                return self.send_json(insights.set_target(cid, data.get("monthly"), data.get("this_month")))
            except (TypeError, ValueError):
                return self.send_json({"error": "Enter the target as a number."}, 400)
        if path == "/api/reminded" and method == "POST":
            data = json.loads(self.body(4096) or b"{}")
            try:
                cid = int(data.get("cid"))
            except (TypeError, ValueError):
                return self.send_json({"error": "Which company?"}, 400)
            if not self.allowed(cid, "reminders", {}, None):
                return self.send_json({"error": "Not allowed."}, 403)
            return self.send_json(insights.mark_sent(cid, str(data.get("party", ""))[:200], u.get("name") or "Owner"))

        if path in ("/api/brand", "/api/brand/img", "/api/brand/remove", "/api/brand/opts"):
            # the company's logo and signature for the PDFs: only the owner changes them (staff see the logo, for
            # greeting cards)
            if not u["owner"] and not (path == "/api/brand/img" and q.get("kind") == "logo" and method == "GET"):
                return self.send_json({"error": "Only the owner can do that."}, 403)
            co = next((c for c in store.companies() if str(c["id"]) == str(q.get("cid", ""))), None)
            if not co or not users.can_company(u, co["name"]):
                return self.send_json({"error": "Pick a company first."}, 404)
            kind = q.get("kind", "")
            if path == "/api/brand/img":
                if kind not in brand.KINDS or not brand.has(co["name"], kind):
                    return self.send_json({"error": "not found"}, 404)
                with open(brand.path(co["name"], kind), "rb") as fh:
                    body = fh.read()
                self.send_response(200)
                self.send_header("Content-Type", "image/png")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            if path == "/api/brand/opts" and method == "POST":
                try:
                    return self.send_json(brand.save_opts(co["name"], json.loads(self.body(8192) or b"{}")))
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
            if method == "POST" and kind in brand.KINDS:
                try:
                    if path == "/api/brand/remove":
                        self.body(1024)
                        return self.send_json(brand.remove(co["name"], kind))
                    return self.send_json(brand.save(co["name"], kind, self.body(brand.MAX_BYTES)))
                except ValueError as e:
                    return self.send_json({"error": str(e) if str(e) != "too large" else "Pick a picture smaller than 8 MB."}, 400)
            with store.conn() as c:
                banks = store.bank_ledgers(c, co["id"]) if u["owner"] else []
            return self.send_json({**brand.info(co["name"]), "banks": banks})
        mp = re.match(r"^/api/c/(\d+)/email_voucher$", path)
        if mp and method == "POST":
            # send a receipt or invoice to its party by email now (staff who can see vouchers too)
            cid = int(mp.group(1))
            co = next((c for c in store.companies() if c["id"] == cid), None)
            data = json.loads(self.body(4096) or b"{}")
            vid = int(data.get("vid") or 0)
            if not co or not (u["owner"] or self.allowed(cid, "voucher", {}, str(vid))):
                return self.send_json({"error": "Not allowed."}, 403)
            v = store.voucher(cid, vid)
            if not v or v["voucher"].get("base") not in ("Sales", "Receipt"):
                return self.send_json({"error": "Only receipts and sales invoices can be emailed."}, 400)
            to = str(data.get("to") or "").strip()
            try:
                if to and data.get("save"):
                    emailer.set_party_email(co["name"], v["voucher"]["party"], to, u.get("name") or "Owner")
                origin = (self.headers.get("X-Forwarded-Proto") or "https") + "://" + (self.headers.get("X-Forwarded-Host") or self.headers.get("Host") or "")
                addrs, subj = emailer.voucher_mail(cid, vid, to or None, origin)
                emailer._log(addrs, subj, True, company=co["name"])
                return self.send_json({"ok": True, "to": addrs})
            except (ValueError, RuntimeError) as e:
                return self.send_json({"error": str(e)}, 400)
        mp = re.match(r"^/api/c/(\d+)/email_report$", path)
        if mp and method == "POST":
            # email a party its statement or its pending bills now, from the company's own account
            cid = int(mp.group(1))
            co = next((c for c in store.companies() if c["id"] == cid), None)
            data = json.loads(self.body(4096) or b"{}")
            kind = "outstanding" if data.get("kind") == "outstanding" else "statement"
            party = str(data.get("name") or "")
            side = "payable" if data.get("side") == "payable" else "receivable"
            if not co or not party or not (u["owner"] or self.allowed(cid, "ledger_pdf" if kind == "statement" else "outstanding_pdf",
                                                                     {"name": party, "kind": side}, None)):
                return self.send_json({"error": "Not allowed."}, 403)
            to = str(data.get("to") or "").strip()
            f_ = data.get("from") if re.match(r"^\d{4}-\d{2}-\d{2}$", str(data.get("from") or "")) else None
            t_ = data.get("to_date") if re.match(r"^\d{4}-\d{2}-\d{2}$", str(data.get("to_date") or "")) else None
            try:
                if to and data.get("save"):
                    emailer.set_party_email(co["name"], party, to, u.get("name") or "Owner")
                origin = (self.headers.get("X-Forwarded-Proto") or "https") + "://" + (self.headers.get("X-Forwarded-Host") or self.headers.get("Host") or "")
                addrs, subj = emailer.report_mail(cid, kind, party, f_, t_, to or None, origin, side, "hi" if data.get("lang") == "hi" else "en")
                emailer._log(addrs, f"{subj} to {party}", True, company=co["name"])
                return self.send_json({"ok": True, "to": addrs})
            except (ValueError, RuntimeError) as e:
                return self.send_json({"error": str(e)}, 400)
        mp = re.match(r"^/api/c/(\d+)/email_party$", path)
        if mp and method == "GET":
            # who a party's emails would go to, and from which address (for the Email buttons)
            cid = int(mp.group(1))
            co = next((c for c in store.companies() if c["id"] == cid), None)
            party = unquote(parse_qs(urlparse(self.path).query).get("name", [""])[0])
            if not co or not party or not (u["owner"] or self.allowed(cid, "ledger", {"name": party}, None) or self.allowed(cid, "dues", {}, None)):
                return self.send_json({"error": "Not allowed."}, 403)
            em = emailer.party_email(cid, co["name"], party)
            acct = emailer.account(co["name"])
            return self.send_json({"to": em[0], "from": em[1], "ready": emailer.ready(acct), "sender": acct["user"] if emailer.ready(acct) else ""})
        if path == "/api/email/monthly" and method == "POST":
            if not u["owner"]:
                return self.send_json({"error": "Only the owner can do this."}, 403)
            threading.Thread(target=emailer.monthly_statements, kwargs={"force": True}, daemon=True).start()
            return self.send_json({"ok": True})
        mp = re.match(r"^/api/c/(\d+)/crm$", path)
        if mp and method == "POST":
            cid = int(mp.group(1))
            co = next((c for c in store.companies() if c["id"] == cid), None)
            if not co or not (u["owner"] or (users.can(u, "crm") and users.can_company(u, co["name"]))):
                return self.send_json({"error": "Not allowed."}, 403)
            data = json.loads(self.body(32768) or b"{}")
            by = u.get("name") or "Owner"
            act = data.get("act")
            try:
                if act == "note":
                    return self.send_json(crm.add_note(cid, data.get("party"), data.get("kind"), data.get("text"), by, data.get("lead")))
                if act == "del_note":
                    return self.send_json({"ok": crm.delete_note(int(data.get("id") or 0), u)})
                if act == "task":
                    return self.send_json(crm.add_task(cid, data, by))
                if act == "task_update":
                    return self.send_json(crm.update_task(int(data.get("id") or 0), data, u))
                if act == "greet_sent":
                    return self.send_json(greetings.mark_sent(cid, str(data.get("key") or ""), str(data.get("party") or "")[:200], by))
                if act == "greet_settings":
                    if not u["owner"]:
                        return self.send_json({"error": "Only the owner can change the festivals."}, 403)
                    return self.send_json(greetings.settings(data))
                if act == "lead":
                    return self.send_json(crm.save_lead(cid, data, by, int(data["id"]) if data.get("id") else None))
            except PermissionError as e:
                return self.send_json({"error": str(e)}, 403)
            except (TypeError, ValueError) as e:
                return self.send_json({"error": str(e) or "Check what you entered."}, 400)
            return self.send_json({"error": "unknown action"}, 400)
        if path.startswith("/api/wa/") and path != "/api/wa/webhook":
            # the WhatsApp inbox: owner, or staff allowed to use it
            if not (u["owner"] or users.can(u, "wa_inbox")):
                return self.send_json({"error": "Not allowed."}, 403)
            if path == "/api/wa/chats":
                return self.send_json({"chats": crm.chats(unquote(q.get("q", ""))), "connected": wabot.public()["configured"]})
            if path == "/api/wa/chat":
                return self.send_json(crm.chat(q.get("number", "")))
            if path == "/api/wa/reply" and method == "POST":
                data = json.loads(self.body(16384) or b"{}")
                if not crm.chat(str(data.get("number") or ""), False)["open"]:
                    return self.send_json({"error": "WhatsApp allows a reply only within 24 hours of the customer's last message. Reply from the WhatsApp Business app on the phone, or wait for them to write."}, 400)
                try:
                    wabot.reply(crm.full_number(str(data.get("number") or "")), str(data.get("text") or ""), u.get("name") or "Owner")
                except RuntimeError as e:
                    return self.send_json({"error": str(e)}, 400)
                return self.send_json(crm.chat(str(data.get("number") or ""), False))
            if path == "/api/wa/media":
                try:
                    data, mime = wabot.media(q.get("id", ""))
                except Exception as e:
                    return self.send_json({"error": f"Couldn't get it from WhatsApp: {e}"}, 502)
                self.send_response(200)
                self.send_header("Content-Type", mime if re.match(r"^[\w.+-]+/[\w.+-]+$", mime or "") else "application/octet-stream")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "private, max-age=3600")
                self.end_headers()
                self.wfile.write(data)
                return
            return self.send_json({"error": "not found"}, 404)
        if path == "/api/interest":
            if method == "POST":
                if not u["owner"]:
                    return self.send_json({"error": "Only the owner can do that."}, 403)
                data = json.loads(self.body(4096) or b"{}")
                try:
                    return self.send_json(store.set_interest(data.get("on"), data.get("rate"), data.get("grace")))
                except (TypeError, ValueError):
                    return self.send_json({"error": "Enter a rate and a number of days."}, 400)
            return self.send_json(store.interest_settings())

        if path == "/api/companies":
            return self.send_json({"companies": [c for c in store.companies() if users.can_company(u, c["name"])],
                                   "now": time.time(), "sync": {**{k: v for k, v in store.sync_settings().items() if k != "companies"}, "agent_latest": agent_version(),
                                            "running": store.sync_running()},
                                   "approvals": sum(entries.pending_count(c["name"]) for c in store.companies()) if u["owner"] else 0})

        # everything below the staff list is for the owner only, except the company screens
        if not u["owner"] and not path.startswith("/api/c/"):
            return self.send_json({"error": "Only the owner can do that."}, 403)
        if path == "/api/email":                       # the account receipts and invoices are emailed from
            if method == "POST":
                try:
                    return self.send_json(emailer.save(json.loads(self.body(8192) or b"{}")))
                except (ValueError, TypeError) as e:
                    return self.send_json({"error": str(e)}, 400)
            return self.send_json(emailer.public())
        if path == "/api/email/test" and method == "POST":
            data = json.loads(self.body(2048) or b"{}")
            to = emailer.clean_list(data.get("to"))
            co = str(data.get("company") or "") or None
            if not to:
                return self.send_json({"error": "Enter an email address to send the test to."}, 400)
            subj = f"Test email from Bahi for {co}" if co else "Test email from Bahi"
            try:
                emailer.send(to, subj, "This is a test from Bahi. Receipts and invoices"
                             + (f" of {co}" if co else "") + " will come from this address.", company=co)
                emailer._log(to, subj, True, company=co)
                return self.send_json({"ok": True})
            except RuntimeError as e:
                emailer._log(to, subj, False, str(e), company=co)
                return self.send_json({"error": str(e)}, 400)
        mp = re.match(r"^/api/renewals(?:/([0-9a-f]{10}))?(?:/(renew|file|remove)(?:/([0-9a-f]{12}))?)?$", path)
        if mp:                                  # licenses and renewals (owner only, for the whole business)
            rid, act, fid = mp.groups()
            try:
                if act == "file" and fid and method == "GET":
                    raw, ctype, fname = renewals.get_file(rid, fid)
                    if raw is None:
                        return self.send_json({"error": "not found"}, 404)
                    self.send_response(200)
                    self.send_header("Content-Type", ctype)
                    self.send_header("Content-Disposition", "inline; filename=\"" + (re.sub(r"[^A-Za-z0-9 _.-]+", "", fname).strip() or "document")
                                     + renewals.TYPES.get(ctype, "") + "\"")
                    self.send_header("Cache-Control", "private, max-age=600")
                    self.send_header("Content-Length", str(len(raw)))
                    self.end_headers()
                    self.wfile.write(raw)
                    return
                if method == "POST":
                    if act == "file" and fid:
                        self.body(1024)
                        return self.send_json(renewals.remove_file(rid, fid))
                    if act == "file":
                        raw = self.body(renewals.MAX_FILE + 1)
                        return self.send_json(renewals.add_file(rid, raw, self.headers.get("Content-Type", ""), unquote(q.get("name", ""))))
                    data = json.loads(self.body(16 * 1024) or b"{}")
                    if act == "renew":
                        return self.send_json(renewals.renew(rid, data))
                    if act == "remove":
                        renewals.remove(rid)
                        return self.send_json({"ok": True})
                    return self.send_json(renewals.save(data, rid or ""))
            except ValueError as e:
                return self.send_json({"error": str(e)}, 400)
            return self.send_json(renewals.listing())
        if path == "/api/bizpage":                     # the public business page's details
            if method == "POST":
                try:
                    return self.send_json(bizpage.save(json.loads(self.body(16384) or b"{}")))
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
            return self.send_json(bizpage.settings())
        if path == "/api/wabot/connect" and method == "POST":
            data = json.loads(self.body(8192) or b"{}")
            try:
                return self.send_json(wabot.connect(str(data.get("code") or ""), data.get("waba_id"), data.get("phone_id"), str(data.get("page") or "")))
            except RuntimeError as e:
                return self.send_json({"error": str(e)}, 400)
        if path == "/api/wabot/disconnect" and method == "POST":
            data = json.loads(self.body(1024) or b"{}")
            return self.send_json(wabot.disconnect(bool(data.get("forget_app"))))
        if path in ("/api/wabot", "/api/wabot/check"):
            if method == "POST" and path == "/api/wabot/check":
                self.body(1024)
                try:
                    return self.send_json(wabot.check())
                except RuntimeError as e:
                    return self.send_json({"error": str(e)}, 400)
            if method == "POST":
                try:
                    return self.send_json(wabot.save(json.loads(self.body(16384) or b"{}")))
                except (TypeError, ValueError):
                    return self.send_json({"error": "Check the numbers you entered."}, 400)
            return self.send_json(wabot.public())
        if not u["owner"] and re.match(r"^/api/c/\d+/(purge|delete)$", path):
            return self.send_json({"error": "Only the owner can do that."}, 403)

        if path == "/api/sync" and method == "POST":
            data = json.loads(self.body(4096) or b"{}")
            d = store.update_sync(mode=data.get("mode"), every=data.get("every"), company=str(data.get("company") or ""),
                                  company_paused=bool(data.get("paused")),
                                  agent_auto=data.get("agent_auto") if isinstance(data.get("agent_auto"), bool) else None)
            return self.send_json(d)

        if path == "/api/users":
            if method == "POST":
                data = json.loads(self.body(8192) or b"{}")
                try:
                    if data.get("remove"):
                        users.remove(data.get("name", ""))
                    else:
                        users.save(data.get("name", ""), password=data.get("password") or None,
                                   perms=data.get("perms"), companies=data.get("companies"),
                                   active=data.get("active"), new=bool(data.get("new")))
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
            return self.send_json({"users": users.listing(), "perms": users.PERMS})

        if path == "/api/password" and method == "POST":
            data = json.loads(self.body(4096) or b"{}")
            cur, new = str(data.get("current", "")), str(data.get("new", ""))
            if locked_out(self):
                return self.send_json({"error": "Too many wrong passwords. Try again later."}, 429)
            if not check_password(cur):
                wrong_password(self)
                return self.send_json({"error": "Your current password isn't right."}, 400)
            if len(new) < 8:
                return self.send_json({"error": "Use at least 8 characters for the new password."}, 400)
            set_password(new)
            return self.send_json({"ok": True}, headers=self.cookie_header(None))

        if path.startswith("/api/telegram"):
            return self.telegram(method, path)

        if path == "/api/upi":                  # Settings: each company's UPI ID for payment requests
            if method == "POST":
                data = json.loads(self.body(4096) or b"{}")
                try:
                    upi.set_(str(data.get("company", "")), str(data.get("vpa", "")), str(data.get("name", "")))
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
            have = upi.all_()
            return self.send_json({"companies": [{"company": c["name"], **(have.get(c["name"]) or {"vpa": "", "name": ""})}
                                                 for c in store.companies()]})

        if path == "/api/links":                # Settings: the address customers use, and every link given out
            if method == "POST":
                data = json.loads(self.body(4096) or b"{}")
                if "base" in data:
                    links.set_base(str(data.get("base") or ""))
                if data.get("revoke"):
                    links.revoke(str(data["revoke"]))
                if isinstance(data.get("revoke_many"), list):
                    n = links.revoke_many(data["revoke_many"][:20000])
                    return self.send_json({**links.listing(), "stopped": n})
                if "on" in data:
                    links.set_enabled(bool(data["on"]))
            return self.send_json(links.listing())

        if path == "/api/netcheck":              # Settings → Backups → Check internet
            return self.send_json(cloud.net_check())
        if path == "/api/cloud/google":         # the owner's own Google app (Client ID and secret)
            if method == "POST":
                d = json.loads(self.body(4096) or b"{}")
                try:
                    return self.send_json(cloud.save_google_app(str(d.get("client_id") or ""), str(d.get("client_secret") or "")))
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
            return self.send_json(cloud.google_app())
        if path in ("/api/cloud/google/start", "/api/cloud/google/callback"):
            proto = (self.headers.get("X-Forwarded-Proto") or "http").split(",")[0].strip()
            host = (self.headers.get("X-Forwarded-Host") or self.headers.get("Host") or "").split(",")[0].strip()
            back = "/#/settings/backups"
            try:
                if path.endswith("/start"):
                    to = cloud.google_start(f"{proto}://{host}/api/cloud/google/callback")
                else:
                    if q.get("error"):
                        raise ValueError("Google sign-in was cancelled." if q.get("error") == "access_denied" else f"Google said: {q.get('error')}")
                    cloud.google_finish(unquote(q.get("code", "")), q.get("state", ""))
                    to = back + "?gdrive=ok"
            except (ValueError, RuntimeError) as e:
                to = back + "?gdrive=" + quote(str(e)[:300])
            self.send_response(302)
            self.send_header("Location", to)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if path == "/api/cloud":                # copies of the backups in Google Drive / OneDrive
            if method == "POST":
                data = json.loads(self.body(65536) or b"{}")
                act = data.get("action")
                try:
                    if act == "connect":
                        cloud.connect(str(data.get("kind", "")), str(data.get("text", "")))
                    elif act == "disconnect":
                        cloud.disconnect()
                    elif act == "upload":
                        latest = next((b for b in backup.listing() if "before-restore" not in b["name"]), None)
                        out = backup.path_of(latest["name"]) if latest else backup.run()
                        cloud.mirror_tally_later(tallybk.DIR)      # Tally's own backups too
                        if not cloud.upload(out):
                            return self.send_json({"error": (cloud.status().get("last") or {}).get("msg", "Not copied.")}, 400)
                    elif act == "fetch":
                        cloud.fetch(str(data.get("name", "")), backup.DIR)
                except (ValueError, RuntimeError) as e:
                    return self.send_json({"error": str(e)}, 400)
            st = cloud.status()
            try:
                st["files"] = cloud.remote_list() if st["on"] and q.get("files") == "1" else []
            except Exception as e:
                st["files"], st["error"] = [], str(e)
            return self.send_json(st)

        if path == "/api/tallybackups":
            st = tallybk.status()
            st["cloud"] = (cloud.status().get("tally") or {})
            return self.send_json(st)
        if path in ("/api/tallybackups/zip", "/api/tallybackups/file"):
            try:
                if path.endswith("/file"):
                    p, name = tallybk.full(q.get("path", "")), os.path.basename(tallybk.clean(q.get("path", "")))
                    if not os.path.isfile(p):
                        return self.send_json({"error": "That file isn't on the server any more."}, 404)
                else:
                    tmp = os.path.join(tallybk.DATA_DIR, ".tally-backups-download.zip")
                    p, name = tallybk.zip_to(tmp), "Tally backups " + time.strftime("%Y-%m-%d") + ".zip"
            except ValueError as e:
                return self.send_json({"error": str(e)}, 400)
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream" if path.endswith("/file") else "application/zip")
            self.send_header("Content-Disposition", f'attachment; filename="{name}"')
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(os.path.getsize(p)))
            self.end_headers()
            with open(p, "rb") as fh:
                shutil.copyfileobj(fh, self.wfile, 1 << 20)
            return
        if path == "/api/backups":
            if method == "POST":
                self.body(4096)
                backup.run()
            return self.send_json({"backups": backup.listing(), "keep": backup.KEEP, "at": backup.AT})
        if path == "/api/backups/restore" and method == "POST":
            name = q.get("name", "")
            if name:
                bp = backup.path_of(name)
                if not bp:
                    return self.send_json({"error": "That backup isn't on the server any more."}, 404)
                with open(bp, "rb") as fh:
                    raw = fh.read()
            else:
                raw = self.body(500 * 1024 * 1024)
            try:
                r = backup.restore(raw)
            except ValueError as e:
                return self.send_json({"error": str(e)}, 400)
            return self.send_json({"ok": True, **r})
        if path.startswith("/api/backups/"):
            p = backup.path_of(path.rsplit("/", 1)[-1])
            if not p:
                return self.send_json({"error": "not found"}, 404)
            with open(p, "rb") as fh:
                data = fh.read()
            self.send_response(200)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Disposition", f'attachment; filename="{os.path.basename(p)}"')
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        mp = re.match(r"^/api/c/(\d+)/entry_photo$", path)
        if mp and method == "POST":             # a bill photo for a phone entry
            if not self.allowed(int(mp.group(1)), "entry", q, None):
                return self.send_json({"error": "You can't make entries."}, 403)
            try:
                return self.send_json({"photo": entries.save_photo(self.body(6 * 1024 * 1024))})
            except ValueError as e:
                return self.send_json({"error": str(e)}, 400)
        mp = re.match(r"^/api/photo/([0-9a-f]{32})$", path)
        if mp:                                  # photos are named at random; anyone logged in to Bahi with the name may see one
            pth = entries.photo_path(mp.group(1))
            if not os.path.exists(pth):
                return self.send_json({"error": "not found"}, 404)
            with open(pth, "rb") as f:
                data = f.read()
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Cache-Control", "private, max-age=86400")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        mp = re.match(r"^/api/c/(\d+)/entry(?:/(\d+)/([a-z]+))?$", path)
        if mp and method == "POST":
            cid = int(mp.group(1))
            if not self.allowed(cid, "entry", q, None):
                return self.send_json({"error": "You can't make entries."}, 403)
            try:
                if mp.group(2):
                    e = entries.get(int(mp.group(2)))
                    co = next((c for c in store.companies() if c["id"] == cid), None)
                    if not e or not co or e["company"] != co["name"]:
                        return self.send_json({"error": "not found"}, 404)
                    self.body(4096)
                    return self.send_json({"entry": entries.action(e["id"], mp.group(3), u)})
                data = json.loads(self.body(65536) or b"{}")
                kind = data.get("kind", "")
                if kind not in entries.PERM or not users.can(u, entries.PERM[kind]):
                    return self.send_json({"error": "You can't make this kind of entry."}, 403)
                return self.send_json({"entry": entries.create(cid, kind, data, u)})
            except ValueError as e:
                return self.send_json({"error": str(e)}, 400)

        mp = re.match(r"^/api/c/(\d+)/brs$", path)
        if mp:
            cid = int(mp.group(1))
            if not self.allowed(cid, "brs", q, None):
                return self.send_json({"error": "You don't have access to this. Ask the owner."}, 403)
            co = next((c for c in store.companies() if c["id"] == cid), None)
            if not co:
                return self.send_json({"error": "not found"}, 404)
            leds = bankrec.bank_ledgers(cid)
            ledger = unquote(q.get("ledger", ""))
            if ledger and ledger not in leds:
                return self.send_json({"error": "That isn't a bank ledger in Tally."}, 400)
            if method == "POST":
                if q.get("action") == "clear":
                    bankrec.clear(co["name"], ledger)
                    return self.send_json({"ok": True})
                if q.get("action") == "pair":
                    data = json.loads(self.body(4096) or b"{}")
                    bankrec.pair(co["name"], ledger, int(data.get("n", -1)), data.get("vid"))
                    return self.send_json({"ok": True})
                raw = self.body(20 * 1024 * 1024)
                fname = unquote(self.headers.get("X-Filename") or "")
                try:
                    txns = bankrec.parse(raw, fname)
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
                except Exception as e:
                    return self.send_json({"error": f"Couldn't read that file ({type(e).__name__}). Download the statement as Excel or CSV."}, 400)
                added = bankrec.save(co["name"], ledger, txns, fname)
                saved = bankrec.load(co["name"], ledger)
                return self.send_json({**bankrec.check(cid, ledger, saved, txns[0]["date"], txns[-1]["date"]), "added": added})
            out = {"ledgers": [{"name": n, "saved": bool(bankrec.load(co["name"], n))} for n in leds]}
            if ledger:
                saved = bankrec.load(co["name"], ledger)
                if saved and saved.get("txns"):
                    f, t = q.get("from") or None, q.get("to") or None
                    out.update(bankrec.check(cid, ledger, saved, f, t))
            return self.send_json(out)

        mp = re.match(r"^/api/c/(\d+)/upi$", path)
        if mp:                                  # a UPI payment request: link, QR, and the page to send the party
            cid, party = int(mp.group(1)), unquote(q.get("party", "")).strip()
            if party and not self.allowed(cid, "ledger", {"name": party}, None):
                return self.send_json({"error": "not allowed"}, 403)
            co = next((c for c in store.companies() if c["id"] == cid), None)
            if not co or not upi.get(co["name"]):
                return self.send_json({"on": False})
            try:
                amount = round(float(q.get("amount") or 0), 2)
            except ValueError:
                amount = 0
            note = unquote(q.get("note", "")) or (f"{party} to {co['name']}" if party else f"Payment to {co['name']}")
            link = upi.uri(co["name"], amount, note)
            out = {"on": True, "uri": link, "qr": upi.qr_svg(link), "vpa": upi.get(co["name"])["vpa"]}
            tok = links.get(co["name"], party) if party and store.ledger_exists(cid, party) else None
            if tok:
                origin = (self.headers.get("X-Forwarded-Proto") or "http") + "://" + (self.headers.get("X-Forwarded-Host") or self.headers.get("Host") or "")
                out["pay_path"] = f"/p/{tok}/pay" + (f"?am={amount:.2f}" if amount > 0 else "")
                out["pay_url"] = links.url(tok, origin) + "/pay" + (f"?am={amount:.2f}" if amount > 0 else "")
                out["base"] = links.base()
            return self.send_json(out)

        mp = re.match(r"^/api/c/(\d+)/party_link$", path)
        if mp:                                  # a party's customer link (made the first time it is asked for)
            cid, party = int(mp.group(1)), unquote(q.get("party", "")).strip()
            if not party or not self.allowed(cid, "ledger", {"name": party}, None):
                return self.send_json({"error": "not allowed"}, 403)
            co = next((c for c in store.companies() if c["id"] == cid), None)
            if not co or not store.ledger_exists(cid, party):
                return self.send_json({"error": "No such ledger."}, 404)
            tok = links.get(co["name"], party)
            if not tok:
                return self.send_json({"error": "Customer links are off (Settings, Customer links).", "off": True}, 409)
            origin = (self.headers.get("X-Forwarded-Proto") or "http") + "://" + (self.headers.get("X-Forwarded-Host") or self.headers.get("Host") or "")
            return self.send_json({"url": links.url(tok, origin), "path": f"/p/{tok}", "base": links.base(), "upi": bool(upi.get(co["name"]))})

        mp = re.match(r"^/api/c/(\d+)/barcodes$", path)
        if mp:                                  # barcodes of stock items (kept by Bahi; Tally isn't changed)
            cid = int(mp.group(1))
            co = next((c for c in store.companies() if c["id"] == cid), None)
            if not co:
                return self.send_json({"error": "not found"}, 404)
            if method == "POST":
                if not self.allowed(cid, "stock", q, None):
                    return self.send_json({"error": "Only users who can see stock can set barcodes."}, 403)
                data = json.loads(self.body(4096) or b"{}")
                try:
                    if data.get("remove"):
                        barcodes.remove(co["name"], str(data.get("code", "")))
                        return self.send_json({"ok": True})
                    item = str(data.get("item", ""))
                    if item not in store.stock_names(cid):
                        return self.send_json({"error": "No such stock item in Tally."}, 400)
                    moved = barcodes.add(co["name"], str(data.get("code", "")), item)
                    return self.send_json({"ok": True, "moved_from": moved})
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
            return self.send_json({"codes": barcodes.codes(co["name"])})

        mp = re.match(r"^/api/c/(\d+)/labels(_pdf)?$", path)
        if mp:                                  # barcode and price labels (MRPs and settings kept by Bahi)
            cid = int(mp.group(1))
            co = next((c for c in store.companies() if c["id"] == cid), None)
            if not co:
                return self.send_json({"error": "not found"}, 404)
            if not self.allowed(cid, "labels", q, None):
                return self.send_json({"error": "Only users who can see stock can print labels."}, 403)
            if mp.group(2):
                d = labels.job(q.get("job", ""), cid)
                if not d:
                    return self.send_json({"error": "That print has expired. Press Print labels again."}, 404)
                return self.send_pdf(pdf.labels_pdf(d), f"Labels {co['name']}")
            if method == "POST":
                data = json.loads(self.body(256 * 1024) or b"{}")
                try:
                    act = data.get("action")
                    if act == "mrp":
                        if str(data.get("item", "")) not in store.stock_names(cid):
                            return self.send_json({"error": "No such stock item in Tally."}, 400)
                        labels.set_mrp(co["name"], str(data["item"]), data.get("mrp"))
                        return self.send_json({"ok": True})
                    if act == "codes":
                        names = set(store.stock_names(cid))
                        made = labels.new_codes(co["name"], [n for n in (data.get("items") or []) if n in names][:500])
                        return self.send_json({"made": made})
                    if act == "print":
                        tok = labels.make_job(cid, co["name"], data)
                        return self.send_json({"url": f"/api/c/{cid}/labels_pdf?job={tok}"})
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
                return self.send_json({"error": "unknown action"}, 400)
            return self.send_json(labels.items(cid, co["name"]))

        mp = re.match(r"^/api/c/(\d+)/schemes(?:/([0-9a-f]{10}))?$", path)
        if mp:                                  # supplier schemes: targets and rewards, worked out from purchases in Tally
            cid, sid = int(mp.group(1)), mp.group(2)
            co = next((c for c in store.companies() if c["id"] == cid), None)
            if not co:
                return self.send_json({"error": "not found"}, 404)
            if not self.allowed(cid, "schemes", q, None):
                return self.send_json({"error": "not allowed"}, 403)
            if method == "POST":
                if not self.user["owner"]:
                    return self.send_json({"error": "Only the owner can change schemes."}, 403)
                data = json.loads(self.body(64 * 1024) or b"{}")
                try:
                    if sid and data.get("remove"):
                        schemes.remove(co["name"], sid)
                        return self.send_json({"ok": True})
                    return self.send_json(schemes.progress(cid, schemes.save(co["name"], data, sid or "")))
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
            if sid:
                s_ = next((x for x in schemes.all_for(co["name"]) if x["id"] == sid), None)
                if not s_:
                    return self.send_json({"error": "That scheme isn't here any more."}, 404)
                return self.send_json(schemes.progress(cid, s_, bills=True))
            if q.get("form"):
                with store.conn() as c:
                    sup = [r["name"] for r in c.execute("""SELECT name FROM ledger WHERE company_id=? AND chain LIKE '%|Sundry Creditors|%'
                                                           ORDER BY name COLLATE NOCASE""", (cid,))]
                    grp = [r["parent"] for r in c.execute("SELECT DISTINCT parent FROM stock WHERE company_id=? AND parent<>'' ORDER BY parent", (cid,))]
                return self.send_json({"suppliers": sup, "items": sorted(store.stock_names(cid), key=str.lower), "groups": grp})
            if q.get("nudges"):
                return self.send_json({"nudges": schemes.nudges(cid, co["name"])})
            return self.send_json(schemes.overview(cid, co["name"]))

        mp = re.match(r"^/api/c/(\d+)/party_interest$", path)
        if mp and method == "POST":
            if not (self.user or {}).get("owner"):
                return self.send_json({"error": "Only the owner can change interest."}, 403)
            data = json.loads(self.body(8192) or b"{}")
            cid, name = int(mp.group(1)), str(data.get("name") or "")
            if name not in {l["name"] for l in store.ledgers(cid, "", "name")}:
                return self.send_json({"error": "No such ledger."}, 404)
            try:
                interest.save_party(cid, name, data)
            except ValueError as e:
                return self.send_json({"error": str(e)}, 400)
            return self.send_json(interest.calculate(cid, name, data.get("from"), data.get("to")))
        mp = re.match(r"^/api/c/(\d+)/tchanges_seen$", path)
        if mp and method == "POST":
            if not (self.user or {}).get("owner"):
                return self.send_json({"error": "not allowed"}, 403)
            return self.send_json(store.tally_changes_seen(int(mp.group(1))))
        mp = re.match(r"^/api/c/(\d+)/einv_settings$", path)
        if mp and method == "POST":
            if not (self.user or {}).get("owner") and not users.can(self.user, "accounts"):
                return self.send_json({"error": "not allowed"}, 403)
            if not self.allowed(int(mp.group(1)), "einvoice", q, None):
                return self.send_json({"error": "not allowed"}, 403)
            data = json.loads(self.body(4096) or b"{}")
            try:
                return self.send_json(gstr.set_einv(int(mp.group(1)), data.get("intra"), data.get("einvoice")))
            except (TypeError, ValueError) as e:
                return self.send_json({"error": str(e) or "Enter a number."}, 400)
        mp = re.match(r"^/api/c/(\d+)/stockmin$", path)
        if mp and method == "POST":
            if not self.allowed(int(mp.group(1)), "stock", q, None):
                return self.send_json({"error": "not allowed"}, 403)
            data = json.loads(self.body(4096) or b"{}")
            try:
                ok = store.set_stock_min(int(mp.group(1)), str(data.get("item", "")), data.get("min"))
            except (TypeError, ValueError):
                return self.send_json({"error": "Enter a quantity."}, 400)
            return self.send_json({"ok": ok})

        mp = re.match(r"^/api/c/(\d+)/gstr_one_tally/(\d{4}-\d{2})(/delete)?$", path)
        if mp and method == "POST":             # Tally's GSTR-1 export, to compare with
            cid = int(mp.group(1))
            if not self.allowed(cid, "gstr_one", q, None):
                return self.send_json({"error": "You don't have access to this."}, 403)
            try:
                if mp.group(3):
                    return self.send_json(gstr1.tally_remove(cid, mp.group(2)))
                if int(self.headers.get("Content-Length") or 0) > 40 * 1024 * 1024:
                    return self.send_json({"error": "The file is too big. Export GSTR-1 for one month only."}, 400)
                return self.send_json(gstr1.tally_save(cid, mp.group(2), self.body(40 * 1024 * 1024)))
            except ValueError as e:
                return self.send_json({"error": str(e)}, 400)

        mp = re.match(r"^/api/c/(\d+)/gstr_three_tally/(\d{4}-\d{2})(/delete)?$", path)
        if mp and method == "POST":             # Tally's GSTR-3B export, to compare with
            cid = int(mp.group(1))
            if not self.allowed(cid, "gstr_three", q, None):
                return self.send_json({"error": "You don't have access to this."}, 403)
            try:
                if mp.group(3):
                    return self.send_json(gstr3b.tally_remove(cid, mp.group(2)))
                if int(self.headers.get("Content-Length") or 0) > 40 * 1024 * 1024:
                    return self.send_json({"error": "The file is too big. Export GSTR-3B for one month only."}, 400)
                return self.send_json(gstr3b.tally_save(cid, mp.group(2), self.body(40 * 1024 * 1024)))
            except ValueError as e:
                return self.send_json({"error": str(e)}, 400)

        mp = re.match(r"^/api/c/(\d+)/cheques(?:/(\d+)/(status))?$", path)
        if mp and method == "POST":             # post-dated cheques written down in Bahi (not in Tally)
            cid = int(mp.group(1))
            if not self.allowed(cid, "cheques", q, None):
                return self.send_json({"error": "You don't have access to this."}, 403)
            data = json.loads(self.body(8192) or b"{}")
            try:
                if mp.group(2):
                    return self.send_json(cheques.set_status(cid, int(mp.group(2)), str(data.get("status", "")), u.get("name") or "Owner"))
                return self.send_json(cheques.save(cid, data, u.get("name") or "Owner"))
            except ValueError as e:
                return self.send_json({"error": str(e)}, 400)

        mp = re.match(r"^/api/c/(\d+)/stockcount(?:/(\d+)(?:/(item|status))?)?$", path)
        if mp and method == "POST":             # stock count on the phone (kept in Bahi; Tally's stock isn't changed)
            cid = int(mp.group(1))
            if not self.allowed(cid, "stockcount", q, None):
                return self.send_json({"error": "You don't have access to stock."}, 403)
            data = json.loads(self.body(8192) or b"{}")
            try:
                if not mp.group(2):
                    return self.send_json(stockcount.new(cid, str(data.get("name", "")), u.get("name") or "Owner"))
                kid = int(mp.group(2))
                if mp.group(3) == "status":
                    return self.send_json(stockcount.set_status(cid, kid, str(data.get("status", ""))))
                qty = data.get("qty")
                return self.send_json(stockcount.put(cid, kid, str(data.get("item", "")), None if qty in (None, "") else qty, u.get("name") or "Owner"))
            except (TypeError, ValueError) as e:
                return self.send_json({"error": str(e) if isinstance(e, ValueError) and str(e)[:1].isupper() else "Check the quantity."}, 400)

        mp = re.match(r"^/api/c/(\d+)/quotes(?:/(\d+)(?:/(status|delete))?)?$", path)
        if mp and method == "POST":
            cid = int(mp.group(1))
            if not self.allowed(cid, "quotes", q, None):
                return self.send_json({"error": "You can't make quotations."}, 403)
            data = json.loads(self.body(65536) or b"{}")
            try:
                if mp.group(3) == "status":
                    return self.send_json(quotes.set_status(cid, int(mp.group(2)), str(data.get("status", ""))))
                if mp.group(3) == "delete":
                    return self.send_json(quotes.delete(cid, int(mp.group(2))))
                if mp.group(2):
                    data["id"] = int(mp.group(2))
                return self.send_json(quotes.save(cid, data, u.get("name") or "Owner"))
            except ValueError as e:
                return self.send_json({"error": str(e)}, 400)

        mp = re.match(r"^/api/c/(\d+)/followup$", path)
        if mp and method == "POST":
            if not self.allowed(int(mp.group(1)), "followup", q, None):
                return self.send_json({"error": "not allowed"}, 403)
            data = json.loads(self.body(4096) or b"{}")
            promise = str(data.get("promise", "") or "")
            if promise and not re.match(r"^\d{4}-\d{2}-\d{2}$", promise):
                return self.send_json({"error": "Pick a date."}, 400)
            ok = store.set_followup(int(mp.group(1)), str(data.get("party", "")), str(data.get("note", "")).strip(), promise)
            return self.send_json({"ok": ok})

        mp = re.match(r"^/api/c/(\d+)/(purge|delete)$", path)
        if mp and method == "POST":
            cid = int(mp.group(1))
            if mp.group(2) == "delete":
                store.delete_company(cid)
                return self.send_json({"ok": True})
            data = json.loads(self.body(4096) or b"{}")
            day = str(data.get("before", ""))
            if not re.match(r"^\d{4}-\d{2}-\d{2}$", day):
                return self.send_json({"error": "Pick a date."}, 400)
            return self.send_json({"ok": True, "deleted": store.purge_before(cid, day)})

        m = re.match(r"^/api/c/(\d+)/([a-z_]+)(?:/(\d+))?$", path)
        if not m:
            return self.send_json({"error": "not found"}, 404)
        cid, what, arg = int(m.group(1)), m.group(2), m.group(3)
        if what == "bulk" and method == "POST":
            co = next((c for c in store.companies() if c["id"] == cid), None)
            if not co or not users.can_company(u, co["name"]):
                return self.send_json({"error": "You don't have access to this. Ask the owner."}, 403)
            return self.bulk(cid)
        if not self.allowed(cid, what, q, arg):
            return self.send_json({"error": "You don't have access to this. Ask the owner."}, 403)
        f, t = q.get("from"), q.get("to")
        name = unquote(q.get("name", ""))
        if what == "ledger_pdf":
            d = store.ledger(cid, name, f, t)
            if d:
                return self.send_pdf(pdf.ledger_pdf(d), d["ledger"]["name"] + " ledger")
            return self.send_json({"error": "not found"}, 404)
        if what == "pricelist_pdf":
            co = next((c for c in store.companies() if c["id"] == cid), None)
            d = insights.price_list(cid, unquote(q.get("group", "")), q.get("gst") == "1", q.get("stock") == "1")
            with store.conn() as c:
                crow = c.execute("SELECT info FROM company WHERE id=?", (cid,)).fetchone()
            d.update({"company": co["name"], "company_info": json.loads((crow["info"] if crow else None) or "{}"),
                      "date": time.strftime("%Y-%m-%d"), "note": unquote(q.get("note", ""))[:400]})
            return self.send_pdf(pdf.price_list_pdf(d), f"Price list {co['name']}")
        if what == "quote_pdf" and arg:
            qq = quotes.get(cid, int(arg))
            if not qq:
                return self.send_json({"error": "not found"}, 404)
            return self.send_pdf(pdf.voucher_pdf(quotes.pdf_data(cid, qq)), f"Quotation {qq['number']} {qq['party']}")
        if what == "voucher_pdf" and arg:
            d = _with_upi(store.voucher(cid, int(arg)))
            if d:
                v = d["voucher"]
                return self.send_pdf(pdf.voucher_pdf(d, q.get("fmt") if q.get("fmt") in ("a4", "80", "58") else None), f"{v['vtype']} {v['number']}")
        if what == "outstanding_pdf":
            kind = "payable" if q.get("kind") == "payable" else "receivable"
            co = next((c for c in store.companies() if c["id"] == cid), None)
            with store.conn() as c:
                crow = c.execute("SELECT info FROM company WHERE id=?", (cid,)).fetchone()
            d = {"company": co["name"], "company_info": json.loads((crow["info"] if crow else None) or "{}"), "kind": kind,
                 "as_on": time.strftime("%Y-%m-%d")}
            if name:
                p_ = next((x for x in store.outstanding(cid, kind)["parties"] if x["name"] == name), None)
                if not p_:
                    return self.send_json({"error": "Nothing pending for this party."}, 404)
                d.update({"party": name, "bills": sorted(p_["bills"], key=lambda b: b.get("date") or "")})
                return self.send_pdf(pdf.outstanding_pdf(d), f"{name} outstanding")
            d["parties"] = desk.dues(cid, kind)["parties"]
            return self.send_pdf(pdf.outstanding_pdf(d), f"{'Receivables' if kind == 'receivable' else 'Payables'} {co['name']}")
            return self.send_json({"error": "not found"}, 404)
        if what == "export":
            r = export.build(cid, q.get("what", ""), {k: unquote(v) for k, v in q.items()})
            if r:
                name, data = r
                safe = re.sub(r"[^A-Za-z0-9 _.-]+", "", name).strip()[:80] or "export"
                self.send_response(200)
                self.send_header("Content-Type", "text/csv; charset=utf-8")
                self.send_header("Content-Disposition", f'attachment; filename="{safe}.csv"')
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            return self.send_json({"error": "not found"}, 404)
        out = self.company_data(cid, what, arg, q)
        if isinstance(out, tuple):
            return self.send_json(*out)
        if out is None:
            return self.send_json({"error": "not found"}, 404)
        self.send_json(out)

    def bulk(self, cid):
        """Many screens in one request, for downloading everything to view offline. Each is checked against the
        user's permissions exactly as if it had been asked for on its own; what isn't allowed comes back empty."""
        data = json.loads(self.body(2 * 1024 * 1024) or b"{}")
        out = []
        for r in (data.get("requests") or [])[:300]:
            what, arg = str(r.get("what", "")), r.get("arg")
            arg = str(int(arg)) if isinstance(arg, (int, str)) and str(arg).isdigit() else None
            params = {str(k): str(v) for k, v in (r.get("params") or {}).items() if v not in (None, "")}
            res = None
            if re.match(r"^[a-z_]+$", what) and what not in ("bulk", "export", "ledger_pdf", "voucher_pdf", "entry_form",
                                                               "party_bills", "entries", "entry", "brs", "partycheck", "quote_form", "quote_pdf",
                                                               "pricelist_pdf", "statements", "outstanding_pdf"):
                try:
                    if self.allowed(cid, what, params, arg):
                        res = self.company_data(cid, what, arg, params)
                        if isinstance(res, tuple):
                            res = None
                except Exception as e:
                    print("offline item failed:", what, e, file=sys.stderr)
                    res = None
            out.append(res)
        self.send_json({"results": out})

    def company_data(self, cid, what, arg, q):
        """The data behind one screen, as the app asks for it (also used to download everything for offline)."""
        u = self.user
        f, t = q.get("from"), q.get("to")
        name = unquote(q.get("name", ""))
        if what == "ledgers" and not users.can(u, "ledgers"):
            pn = store.party_names(cid)
            return ({"ledgers": [r for r in store.ledgers(cid, q.get("q", ""), q.get("sort", "name")) if r["name"] in pn]})
        if what == "entry_form":
            k = q.get("kind", "")
            if k not in entries.PERM or not users.can(u, entries.PERM[k]):
                return ({"error": "You can't make this kind of entry."}, 403)
            return (entries.form(cid, k))
        if what == "party_bills":
            return (entries.party_bills(cid, name))
        if what == "partycheck":
            return insights.party_check(cid, name)
        if what == "duedates":
            return insights.due_dates(cid, q.get("kind", "receivable"))
        if what == "reminders":
            return insights.reminders(cid)
        if what == "reorder":
            return insights.reorder(cid)
        if what == "tds":
            return insights.tds(cid, f if q.get("from") else None, t if q.get("to") else None)
        if what == "cheques":
            return cheques.listing(cid)
        if what == "stockcounts":
            return stockcount.listing(cid)
        if what == "stockcount" and arg:
            try:
                return stockcount.get(cid, int(arg))
            except ValueError as e:
                return ({"error": str(e)}, 404)
        if what == "yearend":
            return insights.yearend(cid)
        if what == "gstr_one":
            m = q.get("month", "") or time.strftime("%Y-%m")
            if not re.match(r"^\d{4}-\d{2}$", m):
                return ({"error": "Choose a month."}, 400)
            return gstr1.with_tally(cid, m)
        if what == "gstr_three":
            m = q.get("month", "") or time.strftime("%Y-%m")
            if not re.match(r"^\d{4}-\d{2}$", m):
                return ({"error": "Choose a month."}, 400)
            return gstr3b.with_tally(cid, m)
        if what == "einvoice":
            m = q.get("month", "") or time.strftime("%Y-%m")
            if not re.match(r"^\d{4}-\d{2}$", m):
                return ({"error": "Choose a month."}, 400)
            return gstr.einvoice_status(cid, m)
        if what == "cashflow":
            return insights.cashflow(cid, 30)
        if what == "lostcust":
            return insights.lost_customers(cid)
        if what == "target":
            return insights.target(cid)
        if what == "pricelist":
            return insights.price_list(cid, unquote(q.get("group", "")), q.get("gst") == "1", q.get("stock") == "1")
        if what == "statements":
            co = next((c for c in store.companies() if c["id"] == cid), None)
            origin = (self.headers.get("X-Forwarded-Proto") or "http") + "://" + (self.headers.get("X-Forwarded-Host") or self.headers.get("Host") or "")
            return insights.statements(cid, co["name"], lambda p: links.url(links.get(co["name"], p), origin))
        if what == "profit":
            return insights.profit(cid, f, t)
        if what == "quotes":
            return quotes.listing(cid)
        if what == "quote" and arg:
            qq = quotes.get(cid, int(arg))
            return qq if qq else ({"error": "No such quotation."}, 404)
        if what == "quote_form":
            fm = invoice.form(cid, "sales")
            return {k: fm[k] for k in ("today", "company_state", "parties", "party_info", "items")}
        if what == "compare":
            a = q.get("at", "")
            return insights.compare(cid, q.get("mode", "month"), a if re.match(r"^\d{4}-\d{2}-\d{2}$", a) else None)
        if what == "entries":
            co = next((c for c in store.companies() if c["id"] == cid), None)
            return ({"entries": entries.with_vouchers(cid, entries.listing(co["name"], u)) if co else []})
        if what == "dashboard":
            out = store.dashboard(cid, f, t)
        elif what == "ledgers":
            out = {"ledgers": store.ledgers(cid, q.get("q", ""), q.get("sort", "name"))}
        elif what == "daily":
            out = store.daily(cid, q.get("kind", "sales"), f, t, unquote(q.get("sub", "")))
        elif what == "ledger":
            out = store.ledger(cid, name, f, t)
        elif what == "group":
            out = store.group(cid, name)
        elif what == "stock":
            out = store.stock(cid, q.get("q", ""), f, t)
        elif what == "godowns":
            out = store.godown_stock(cid)
        elif what == "stock_item":
            out = store.stock_item(cid, name, f, t)
        elif what == "outstanding":
            out = store.outstanding(cid, q.get("kind", "receivable"))
        elif what == "vouchers":
            ids = None
            if q.get("flt") == "irn":          # sales still waiting for an e-invoice
                with store.conn() as c_:
                    ff, tt = store.period(c_, cid, f, t)
                ids, m = [], ff[:7]
                while m <= tt[:7] and m <= time.strftime("%Y-%m"):
                    ids += [r["id"] for r in gstr.einvoice_status(cid, m)["need_irn"]]
                    y, mo = int(m[:4]), int(m[5:]) + 1
                    m = f"{y + (mo > 12)}-{(mo - 1) % 12 + 1:02d}"
            out = store.vouchers(cid, q.get("q", ""), f, t, q.get("type", ""), q.get("offset", 0), unquote(q.get("sub", "")), q.get("src", ""),
                                 ids, q.get("flt", ""))
        elif what == "vmonths":
            out = store.voucher_months(cid, q.get("type", ""), f, t)
        elif what == "interest":
            out = interest.calculate(cid, name, f, t)
            if out is None:
                return self.send_json({"error": "not found"}, 404)
        elif what == "crm_timeline":
            out = crm.timeline(cid, name, int(q.get("days") or 120))
            if not users.can(u, "wa_inbox"):
                out["items"] = [i for i in out["items"] if i["type"] != "wa"]
            out["wa"] = users.can(u, "wa_inbox")
            out["staff"] = [x["name"] for x in users.listing()]
        elif what == "crm_tasks":
            out = {"tasks": crm.tasks(cid, q.get("view", "open"), unquote(q.get("mine", "")) or None),
                   "staff": [x["name"] for x in users.listing()], "parties": sorted(store.party_names(cid))}
        elif what == "crm_leads":
            out = crm.leads(cid, q.get("stage", ""), unquote(q.get("q", "")))
            out["staff"] = [x["name"] for x in users.listing()]
        elif what == "crm_lead":
            out = crm.lead(cid, int(q.get("id") or 0))
            if out is None:
                return self.send_json({"error": "not found"}, 404)
            out["staff"] = [x["name"] for x in users.listing()]
        elif what == "crm_counts":
            out = {**crm.task_counts(cid, u), "unread": crm.unread() if users.can(u, "wa_inbox") else 0, "festival": greetings.upcoming()}
        elif what == "greetings":
            out = greetings.screen(cid, q.get("key", ""))
            if u["owner"]:
                out["all"] = greetings.calendar(True)
        elif what == "tchanges":
            out = store.tally_changes(cid, q.get("kind", ""))
        elif what == "tb":
            out = lkreports.trial_balance(cid)
        elif what == "expenses":
            out = lkreports.expenses(cid, f, t)
        elif what == "topitems":
            out = lkreports.top_items(cid, q.get("kind", "sales"), q.get("by", "value"), f, t)
        elif what == "overview":
            out = lkreports.sales_overview(cid, q.get("by", "month"), f, t, q.get("kind", "sales"))
        elif what == "lkdash":
            out = lkreports.dashboard(cid, f, t)
        elif what == "desk":
            out = desk.home(cid)
        elif what == "desk_dues":
            out = desk.dues(cid, "payable" if q.get("kind") == "payable" else "receivable")
        elif what == "desk_parties":
            out = desk.parties(cid)
            if not users.can(u, "ledgers"):          # staff who see only parties
                names = store.party_names(cid)
                out["parties"] = [p for p in out["parties"] if p["name"] in names]
        elif what == "vparties":
            out = store.voucher_parties(cid, q.get("type", ""), f, t, q.get("q", ""))
        elif what == "daybook":
            out = store.daybook(cid, f, t, q.get("type", ""), q.get("offset", 0), unquote(q.get("sub", "")))
        elif what == "voucher" and arg:
            out = store.voucher(cid, int(arg))
            if out and out["voucher"].get("base") in ("Sales", "Receipt") and out["voucher"].get("party"):
                co_name = next((c["name"] for c in store.companies() if c["id"] == cid), "")
                em, src = emailer.party_email(cid, co_name, out["voucher"]["party"])
                acct = emailer.account(co_name)
                out["email"] = {"to": em, "from": src, "ready": emailer.ready(acct), "sender": acct["user"] if emailer.ready(acct) else ""}
            if out and users.can(u, "accounts"):
                try:
                    out["gst_need"] = gstr.voucher_need(cid, int(arg))
                except Exception:          # a guide only: never stop the voucher from opening
                    out["gst_need"] = None
        elif what == "a_parties":
            out = store.analysis_parties(cid, q.get("kind", "sales"), f, t)
        elif what == "a_items":
            out = store.analysis_items(cid, f, t)
        elif what == "a_years":
            out = store.analysis_years(cid)
        elif what == "a_slow":
            out = store.slow_stock(cid, int(q.get("days", 60) or 60))
        elif what == "check":
            out = store.sync_check(cid)
        elif what == "voucher_ids":
            out = store.voucher_ids(cid, f, t)
        elif what == "bs":
            out = store.tally_bs(cid)
        elif what == "cashbank":
            out = store.cash_bank(cid, f, t)
        elif what == "collections":
            out = store.collections(cid, int(q.get("days", 7) or 7))
        elif what == "pl":
            out = store.tally_pl(cid, f, t)
        else:
            out = None
        return out


def main():
    if not APP_PASSWORD or not SYNC_TOKEN:
        print("Set APP_PASSWORD and SYNC_TOKEN environment variables.", file=sys.stderr)
        sys.exit(1)
    os.makedirs(STAGING, exist_ok=True)
    shutil.rmtree(STAGING, ignore_errors=True)
    os.makedirs(STAGING, exist_ok=True)
    store.init()
    notify.start()
    renewals.start()
    telebot.start()
    backup.start()
    srv = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    try:
        from PIL import features
        print("Hindi in PDFs:", "ready" if features.check("raqm") else "letters may not join (text layout library missing)", flush=True)
    except Exception:
        print("Hindi in PDFs: not available (Pillow missing)", flush=True)
    print(f"Tally Mobile listening on :{PORT}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
