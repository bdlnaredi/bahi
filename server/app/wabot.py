"""WhatsApp bot: a customer (or supplier) sends "statement" to the business's WhatsApp number and Bahi answers on
its own with their ledger statement PDF, balance and pending bills.

It uses Meta's WhatsApp Cloud API with the business's own Meta app (no provider in between). Bahi only ever
replies to a message the party sent first, inside WhatsApp's 24-hour customer service window, which Meta doesn't
charge for (see Meta's pricing page; the rules can change). It never starts a conversation.

The party is found by the mobile number on their ledger in Tally (the last 10 digits). Messages that aren't one
of the words below are left for a person to answer, unless "help reply" is on.
"""
import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import date

import store

FILE = os.path.join(os.environ.get("DATA_DIR", "/data"), "wabot.json")
GRAPH = os.environ.get("WABOT_GRAPH", "https://graph.facebook.com")   # changed only by the tests
DEFAULT_WORDS = ["statement", "ledger", "hisab", "hisaab", "khata", "balance", "account", "bills", "हिसाब", "खाता", "बैलेंस", "स्टेटमेंट"]
_lock = threading.Lock()
_recent = {}            # number -> [times statements were sent], for the hourly limit
_seen = {}              # message id -> time, so a message Meta delivers twice is answered once
_unknown = {}           # number -> time we last said "not registered"
_human = {}             # number -> when you last wrote to them yourself from the WhatsApp Business app
HUMAN_QUIET = 30 * 60   # after that, Bahi doesn't send its "how to ask" reply in that chat for 30 minutes


def load():
    try:
        with open(FILE) as f:
            s = json.load(f)
    except (OSError, ValueError):
        s = {}
    if not s.get("verify_token"):
        s["verify_token"] = secrets.token_urlsafe(18)
        _write(s)
    s.setdefault("version", "v26.0")
    s.setdefault("words", DEFAULT_WORDS)
    s.setdefault("help_reply", False)
    s.setdefault("per_hour", 3)
    s.setdefault("companies", [])
    s.setdefault("log", [])
    s.setdefault("on", False)
    return s


def _write(s):
    tmp = FILE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(s, f)
    os.replace(tmp, FILE)


def public(s=None):
    """Settings for the app (the token and app secret never leave the server)."""
    s = s or load()
    return {"on": s["on"], "configured": bool(s.get("token") and s.get("phone_id") and s.get("app_secret")),
            "phone_id": s.get("phone_id", ""), "verify_token": s["verify_token"], "version": s["version"],
            "words": s["words"], "help_reply": s["help_reply"], "per_hour": s["per_hour"], "companies": s["companies"],
            "number": s.get("number", ""), "name": s.get("name", ""), "log": s["log"][-60:][::-1],
            "has_token": bool(s.get("token")), "has_secret": bool(s.get("app_secret")),
            "app_id": s.get("app_id", ""), "config_id": s.get("config_id", ""), "waba_id": s.get("waba_id", ""),
            "linked": s.get("linked", ""), "connected_at": s.get("connected_at", 0),}


def save(data):
    with _lock:
        s = load()
        for k in ("phone_id", "version", "app_id", "config_id"):
            if k in data:
                s[k] = re.sub(r"[^0-9A-Za-z.]", "", str(data[k] or ""))[:40]
        for k in ("token", "app_secret"):
            if data.get(k):                       # empty keeps the one already saved
                s[k] = str(data[k]).strip()[:600]
        if "words" in data:
            w = [x.strip().lower() for x in re.split(r"[,\n]", str(data["words"] or "")) if x.strip()]
            s["words"] = w[:30] or DEFAULT_WORDS
        if "help_reply" in data:
            s["help_reply"] = bool(data["help_reply"])
        if "per_hour" in data:
            s["per_hour"] = max(1, min(20, int(float(data["per_hour"] or 3))))
        if "companies" in data and isinstance(data["companies"], list):
            s["companies"] = [str(x) for x in data["companies"]][:20]
        if "on" in data:
            s["on"] = bool(data["on"])
        if data.get("new_verify_token"):
            s["verify_token"] = secrets.token_urlsafe(18)
        _write(s)
    return public(s)


def _log(text, number="", party=""):
    with _lock:
        s = load()
        s["log"] = (s["log"] + [{"t": round(time.time()), "number": number, "party": party, "text": text}])[-200:]
        _write(s)


# ---------------------------------------------------------------- Meta's API
def _api(s, path, payload=None, body=None, ctype="application/json", method=None):
    url = f"{GRAPH}/{s['version']}/{path}"
    data = body if body is not None else (json.dumps(payload).encode() if payload is not None else None)
    req = urllib.request.Request(url, data=data, method=method or ("POST" if data is not None else "GET"),
                                 headers={"Authorization": f"Bearer {s['token']}", "Content-Type": ctype})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            err = json.loads(e.read() or b"{}").get("error", {})
        except ValueError:
            err = {}
        raise RuntimeError(err.get("error_user_msg") or err.get("message") or f"HTTP {e.code}")
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise RuntimeError(f"Can't reach Meta: {e}")


def reply(to, text, by):
    """A message typed in Bahi's WhatsApp inbox. WhatsApp allows it only within 24 hours of the customer's last
    message (Meta doesn't charge for those)."""
    s = load()
    if not (s.get("token") and s.get("phone_id")):
        raise RuntimeError("WhatsApp isn't connected (Settings → WhatsApp statement bot).")
    text = (text or "").strip()
    if not text:
        raise RuntimeError("Type a message.")
    return send_text(s, re.sub(r"\D", "", to), text, by=by)


def media(media_id):
    """(bytes, mime) of a photo or file a customer sent, fetched from Meta."""
    s = load()
    info = _api(s, re.sub(r"\D", "", media_id))
    req = urllib.request.Request(info["url"], headers={"Authorization": f"Bearer {s['token']}"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read(), info.get("mime_type", "application/octet-stream")


def check():
    """Ask Meta about the number, to show it's connected."""
    s = load()
    if not (s.get("token") and s.get("phone_id")):
        raise RuntimeError("Enter the phone number ID and the access token first.")
    r = _api(s, f"{s['phone_id']}?fields=display_phone_number,verified_name,quality_rating")
    with _lock:
        s = load()
        s["number"], s["name"] = r.get("display_phone_number", ""), r.get("verified_name", "")
        _write(s)
    return {"number": s["number"], "name": s["name"], "quality": r.get("quality_rating", "")}


def send_text(s, to, text, reply_to=None, by="Bahi bot", keep=True):
    msg = {"messaging_product": "whatsapp", "recipient_type": "individual", "to": to, "type": "text",
           "text": {"preview_url": True, "body": text[:4000]}}
    if reply_to:
        msg["context"] = {"message_id": reply_to}
    r = _api(s, f"{s['phone_id']}/messages", msg)
    if keep:
        _sent(r, to, "text", text, "", by)
    return r


def _sent(r, to, kind, text, media, by):
    try:
        import crm
        wid = ((r or {}).get("messages") or [{}])[0].get("id", "")
        crm.wa_store(wid, to, "out", kind, text, media, by, time.time(), "sent")
    except Exception as e:
        print("wa keep failed:", e)


def send_pdf(s, to, data, filename, caption, by="Bahi bot"):
    b = uuid.uuid4().hex
    body = (f"--{b}\r\nContent-Disposition: form-data; name=\"messaging_product\"\r\n\r\nwhatsapp\r\n"
            f"--{b}\r\nContent-Disposition: form-data; name=\"type\"\r\n\r\napplication/pdf\r\n"
            f"--{b}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{filename}\"\r\n"
            f"Content-Type: application/pdf\r\n\r\n").encode() + data + f"\r\n--{b}--\r\n".encode()
    media = _api(s, f"{s['phone_id']}/media", body=body, ctype=f"multipart/form-data; boundary={b}")
    r = _api(s, f"{s['phone_id']}/messages", {"messaging_product": "whatsapp", "recipient_type": "individual", "to": to,
                                                "type": "document", "document": {"id": media["id"], "filename": filename,
                                                                                 "caption": caption[:1000]}})
    _sent(r, to, "document", caption, json.dumps({"id": media["id"], "mime": "application/pdf", "name": filename}), by)
    return r


# ---------------------------------------------------------------- linking the WhatsApp Business app (coexistence)
# Meta's Embedded Signup (opened from Bahi with the Facebook JS SDK) lets the owner connect the number already on
# their WhatsApp Business app: they keep using the app, and the API (Bahi) works on the same number. The signup
# gives a one-time code, exchanged here (with the app secret) for a token for that WhatsApp account.
def connect(code, waba_id="", phone_id="", page=""):
    s = load()
    if not (s.get("app_id") and s.get("app_secret")):
        raise RuntimeError("Save the App ID and App secret first.")
    # Meta checks that the exchange names the page the sign-up pop-up ran on (its redirect_uri). Bahi tries that
    # page's address, then the site's root, then none: a wrong address is refused before the code is used up.
    page = page if re.match(r"^https?://[^\s]+$", page or "") else ""
    tries, seen = [], set()
    for ru in (page, page.split("#")[0].rstrip("/") + "/" if page else "", re.sub(r"^(https?://[^/]+).*$", r"\1/", page) if page else "", None):
        if ru is not None and not ru:
            continue
        if ru in seen:
            continue
        seen.add(ru)
        tries.append(ru)
    tok, last = None, ""
    for ru in tries:
        p = {"client_id": s["app_id"], "client_secret": s["app_secret"], "code": code}
        if ru:
            p["redirect_uri"] = ru
        try:
            with urllib.request.urlopen(f"{GRAPH}/{s['version']}/oauth/access_token?{urllib.parse.urlencode(p)}", timeout=40) as r:
                tok = json.loads(r.read() or b"{}").get("access_token")
            break
        except urllib.error.HTTPError as e:
            try:
                err = json.loads(e.read() or b"{}").get("error", {})
            except ValueError:
                err = {}
            last = err.get("message", "") or f"Meta refused the code (HTTP {e.code})."
            if "redirect_uri" not in last:          # anything but an address mismatch: no point trying others
                break
        except (urllib.error.URLError, OSError) as e:
            raise RuntimeError(f"Can't reach Meta: {e}")
    if not tok:
        if "redirect_uri" in last:
            raise RuntimeError(last.rstrip(".") + ". In your Meta app, open Facebook Login for Business → Settings and add "
                               + (re.sub(r"^(https?://[^/]+).*$", r"\1/", page) if page else "your Bahi address")
                               + " to Valid OAuth Redirect URIs and Allowed Domains for the JavaScript SDK, then connect again.")
        raise RuntimeError((last or "Meta sent no token.") + " Try connecting again.")
    s2 = {**s, "token": tok}
    waba_id = re.sub(r"\D", "", str(waba_id or ""))
    phone_id = re.sub(r"\D", "", str(phone_id or ""))
    if not waba_id:
        raise RuntimeError("Meta didn't say which WhatsApp account was connected. Try again and finish all the steps.")
    if not phone_id:                       # find the number on the account
        nums = _api(s2, f"{waba_id}/phone_numbers").get("data", [])
        if not nums:
            raise RuntimeError("No phone number on the connected WhatsApp account.")
        phone_id = nums[0]["id"]
    s2["phone_id"] = phone_id
    _api(s2, f"{waba_id}/subscribed_apps", {})              # send this account's messages to the webhook
    notes = []
    for kind in ("smb_app_state_sync", "history"):          # Meta asks for these soon after linking
        try:
            _api(s2, f"{phone_id}/smb_app_data", {"messaging_product": "whatsapp", "sync_type": kind})
        except RuntimeError as e:
            if "135000" not in str(e) and "already" not in str(e).lower():
                notes.append(f"{kind}: {e}")
    with _lock:
        cur = load()
        cur.update(token=tok, phone_id=phone_id, waba_id=waba_id, linked="app", connected_at=round(time.time()))
        _write(cur)
    out = {"phone_id": phone_id, "waba_id": waba_id, "notes": notes}
    try:
        out.update(check())
    except RuntimeError as e:
        out["notes"].append(str(e))
    _log("Connected the WhatsApp Business app" + (f" ({out.get('number')})" if out.get("number") else ""))
    return out


# ---------------------------------------------------------------- webhook
def verify_get(q):
    """Meta checks the webhook address once: echo its challenge if the verify token matches."""
    s = load()
    if q.get("hub.mode") == "subscribe" and q.get("hub.verify_token") and \
            hmac.compare_digest(q.get("hub.verify_token", ""), s["verify_token"]):
        return q.get("hub.challenge", "")
    return None


def disconnect(forget_app=False):
    """Stop Bahi using WhatsApp: tell Meta to stop sending this account's messages here (best effort), then forget the
    token and the number. The bot goes off and messages are ignored. The chats already in Bahi's inbox stay.
    forget_app also forgets the Meta app's ID, secret and sign-up configuration."""
    notes = []
    with _lock:
        s = load()
        if s.get("token") and s.get("waba_id"):
            try:
                _api(s, f"{s['waba_id']}/subscribed_apps", method="DELETE")
            except RuntimeError as e:
                notes.append(f"Meta didn't confirm it stopped sending messages ({e}); Bahi ignores them anyway.")
        for k in ("token", "phone_id", "waba_id", "linked", "connected_at", "number", "name"):
            s.pop(k, None)
        s["on"] = False
        if forget_app:
            for k in ("app_id", "app_secret", "config_id"):
                s.pop(k, None)
        _write(s)
    _human.clear()
    _recent.clear()
    return {**public(), "notes": notes}


def receive(raw, signature):
    """A message from Meta. Only accepted with a valid signature (made with the app secret)."""
    s = load()
    secret = s.get("app_secret", "")
    if not secret:
        return False
    good = "sha256=" + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(good, signature or ""):
        return False
    try:
        data = json.loads(raw or b"{}")
    except ValueError:
        return True
    for entry in data.get("entry", []):
        for ch in entry.get("changes", []):
            v = ch.get("value", {})
            if str(v.get("metadata", {}).get("phone_number_id", "")) != str(s.get("phone_id", "")):
                continue
            if ch.get("field") in ("smb_message_echoes",):
                # with the WhatsApp Business app linked: what you send from the phone comes back as an "echo"
                for m in v.get("message_echoes", []) + v.get("messages", []):
                    if m.get("to"):
                        _human[m["to"]] = time.time()
                        _keep(m, "echo", m["to"], "You (phone)")
                continue
            if ch.get("field") not in (None, "messages"):
                continue                       # contacts and chat history synced from the phone: not for Bahi
            for st in v.get("statuses", []):   # sent / delivered / read ticks for what Bahi sent
                try:
                    import crm
                    crm.wa_status(st.get("id", ""), st.get("status", ""))
                except Exception:
                    pass
            for m in v.get("messages", []):
                _keep(m, "in", m.get("from", ""))
                threading.Thread(target=_handle_safe, args=(m,), daemon=True).start()
    return True


def _keep(m, direction, number, by=""):
    """Every message goes into the CRM's WhatsApp inbox."""
    try:
        import crm
        t = m.get("type", "text")
        media = ""
        text = _text_of(m)
        if t in ("image", "document", "audio", "video", "sticker"):
            o = m.get(t, {})
            media = json.dumps({"id": o.get("id", ""), "mime": o.get("mime_type", ""), "name": o.get("filename", "")})
            text = o.get("caption", "") or text
        elif t == "location":
            loc = m.get("location", {})
            text = f"Location: {loc.get('name', '')} {loc.get('latitude', '')},{loc.get('longitude', '')}".strip()
        crm.wa_store(m.get("id", ""), number, direction, t, text, media, by, float(m.get("timestamp") or time.time()))
    except Exception as e:
        print("wa keep failed:", e)


def _text_of(m):
    t = m.get("type")
    if t == "text":
        return m.get("text", {}).get("body", "")
    if t == "button":
        return m.get("button", {}).get("text", "")
    if t == "interactive":
        i = m.get("interactive", {})
        return (i.get("button_reply") or i.get("list_reply") or {}).get("title", "")
    return ""


def _handle_safe(m):
    try:
        handle(m)
    except Exception as e:
        _log(f"Error: {e}", m.get("from", ""))


def _parties(number, companies):
    """Ledgers of customers and suppliers with this mobile number (by its last 10 digits)."""
    last10 = re.sub(r"\D", "", number)[-10:]
    if len(last10) < 10:
        return []
    out = []
    for co in store.companies():
        if companies and co["name"] not in companies:
            continue
        with store.conn() as c:
            for r in c.execute("""SELECT name, mobile, phone FROM ledger WHERE company_id=? AND
                    (chain LIKE '%|Sundry Debtors|%' OR chain LIKE '%|Sundry Creditors|%')""", (co["id"],)):
                nums = re.split(r"[,/;]", f"{r['mobile'] or ''},{r['phone'] or ''}")
                if any(re.sub(r"\D", "", x)[-10:] == last10 for x in nums if len(re.sub(r"\D", "", x)) >= 10):
                    out.append((co, r["name"]))
    return out


def _inr(n):
    return store._inr(n)


# A customer who sends one of these has what Bahi keeps of their WhatsApp chat deleted (the public data deletion
# page tells them so). Works even with the statement bot off.
FORGET_WORDS = ("delete my data", "delete my information", "मेरा डेटा हटाओ", "मेरा डेटा हटाएं", "मेरा डेटा हटाएँ", "मेरा डाटा हटाओ")


def forget(number):
    """Delete what Bahi keeps of a WhatsApp number: its messages, its lines in the bot's log, and enquiries made from
    it that never became a party. Accounting records (Tally) are the business's, kept as tax law requires."""
    number = re.sub(r"\D", "", number or "")
    if len(number) < 10:
        return 0
    n = 0
    try:
        import crm
        n = crm.wa_forget(number)
    except Exception as e:
        print("forget failed:", e)
    with _lock:
        st = load()
        st["log"] = [x for x in st["log"] if re.sub(r"\D", "", x.get("number", ""))[-10:] != number[-10:]]
        _write(st)
    _human.pop(number, None)
    _recent.pop(number, None)
    _unknown.pop(number, None)
    return n


def handle(m):
    s = load()
    if not s.get("token"):
        return
    mid, frm = m.get("id", ""), m.get("from", "")
    now = time.time()
    with _lock:
        for k in [k for k, t in _seen.items() if now - t > 3600]:
            _seen.pop(k, None)
        if mid in _seen:
            return
        _seen[mid] = now
    text = _text_of(m).strip().lower()
    if re.sub(r"[^\w\s\u0900-\u097f]", "", text).strip() in FORGET_WORDS:
        forget(frm)
        try:
            send_text(s, frm, "Done. We've deleted your WhatsApp messages and request history from our system. "
                              "Your account records (bills and payments) are kept as the tax law requires.", keep=False)
        except RuntimeError:
            pass
        return
    if not s["on"]:
        return
    words = s["words"]
    asked = any(re.search(r"(^|\W)" + re.escape(w) + r"($|\W)", text) for w in words) if text else False
    if not asked:
        if s["help_reply"] and text and now - _human.get(frm, 0) > HUMAN_QUIET:
            send_text(s, frm, "Send *" + words[0] + "* to get your account statement and pending bills.", mid)
        return
    try:                                          # show the customer it was read
        _api(s, f"{s['phone_id']}/messages", {"messaging_product": "whatsapp", "status": "read", "message_id": mid})
    except RuntimeError:
        pass
    found = _parties(frm, s["companies"])
    if not found:
        if now - _unknown.get(frm, 0) > 6 * 3600:
            _unknown[frm] = now
            send_text(s, frm, "Sorry, this WhatsApp number isn't on any of our accounts. Please call us, or ask us to "
                              "add this number to your account.", mid)
        _log("Number not on any ledger", frm)
        return
    with _lock:
        times = [t for t in _recent.get(frm, []) if now - t < 3600]
        if len(times) >= s["per_hour"]:
            _recent[frm] = times
            limited = True
        else:
            _recent[frm] = times + [now]
            limited = False
    if limited:
        send_text(s, frm, "We've just sent your statement. Please try again in an hour.", mid)
        _log("Hourly limit reached", frm)
        return
    import pdf
    from telebot import party_link
    today = date.today()
    fy = date(today.year if today.month >= 4 else today.year - 1, 4, 1)
    for co, name in found[:3]:
        d = store.ledger(co["id"], name, fy.isoformat(), today.isoformat())
        if not d:
            continue
        bal = d.get("closing") or 0
        pending = [b for b in (d.get("bills") or []) if abs(b.get("amount") or 0) >= 0.5]
        overdue = sum(b["amount"] for b in pending if (b.get("overdue") or 0) > 0)
        lines = [f"Namaste {name} 🙏", f"{co['name']}",
                 f"Balance as on {today:%d %b %Y}: *{_inr(bal)} {'Dr' if bal > 0 else 'Cr' if bal < 0 else ''}*"
                 + (" (payable by you)" if bal > 0.5 and d.get("bill_kind") == "receivable" else "")]
        if pending:
            lines.append(f"Pending bills: {len(pending)}" + (f", overdue {_inr(overdue)}" if overdue >= 0.5 else ""))
        if d.get("interest"):
            lines.append(f"Interest: {_inr(d['interest'])}")
        lines.append(f"Statement {fy:%d %b %Y} to {today:%d %b %Y} attached.")
        try:
            link = party_link(co["id"], name)
        except Exception:
            link = ""
        if link:
            lines.append(f"See your account any time: {link}")
        fname = re.sub(r"[^\w &.()-]", "", f"{name} statement {today:%d-%m-%Y}")[:80] + ".pdf"
        send_pdf(s, frm, pdf.ledger_pdf(d), fname, "\n".join(lines))
        _log("Statement sent", frm, f"{name} ({co['name']})")
