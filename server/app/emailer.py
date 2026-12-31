"""Receipts and invoices by email. The owner gives Bahi an email account to send from (Gmail with an app password, or any mail
service's SMTP details). When a new receipt from a party reaches Bahi, the party gets an email with the receipt PDF,
the amount and their balance. Each company can have its own account to send from (one Gmail per business); a company
without one uses the main account. A party's email address is the one they gave on their customer link, or else the one
in their Tally ledger. Nothing is ever sent to Tally."""
import json
import os
import re
import smtplib
import ssl
import threading
import time
from datetime import date, timedelta
from email.message import EmailMessage
from email.utils import formataddr, make_msgid

import store

DATA_DIR = os.environ.get("DATA_DIR", "/data")
FILE = os.path.join(DATA_DIR, "email.json")
PARTY_FILE = os.path.join(DATA_DIR, "party_emails.json")
_lock = threading.Lock()
EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$")
ACCT = ("host", "port", "security", "user", "password", "from_name", "reply_to")
PRESETS = {"gmail": ("smtp.gmail.com", 465, "ssl"), "outlook": ("smtp.office365.com", 587, "starttls"),
           "zoho": ("smtp.zoho.in", 465, "ssl"), "yahoo": ("smtp.mail.yahoo.com", 465, "ssl")}


def _read(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def _write(path, d):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(d, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def load():
    d = _read(FILE, {})
    d.setdefault("host", "")
    d.setdefault("port", 465)
    d.setdefault("security", "ssl")
    d.setdefault("user", "")
    d.setdefault("password", "")
    d.setdefault("from_name", "")
    d.setdefault("reply_to", "")
    d.setdefault("receipts", False)
    d.setdefault("invoices", False)
    d.setdefault("inv_since", "")
    d.setdefault("since", "")          # receipts dated from this day on are emailed (the day it was switched on)
    d.setdefault("sent", {})
    d.setdefault("log", [])
    d.setdefault("tries", {})
    d.setdefault("origin", "")         # the address Bahi is opened with, for links in emails
    d.setdefault("monthly", False)     # email each customer last month's statement once a month
    d.setdefault("monthly_day", 3)     # ...on or after this day of the month
    d.setdefault("mstmt", {})          # "YYYY-MM" -> {company|party: time sent}, this month only
    d.setdefault("accounts", {})       # company name -> its own account (same fields as the main one)
    return d


def _blank():
    return {"host": "", "port": 465, "security": "ssl", "user": "", "password": "", "from_name": "", "reply_to": ""}


def account(company=None, d=None):
    """The account a company's emails go out from: its own if it has a working one, else the main account."""
    d = d or load()
    own = d["accounts"].get(company) if company else None
    if own and ready(own):
        return {**_blank(), **own, "own": True}
    return {**{k: d[k] for k in ACCT}, "own": False}


def any_ready(d=None):
    d = d or load()
    return ready(d) or any(ready(a) for a in d["accounts"].values())


def ready(d=None):
    d = d or load()
    return bool(d.get("host") and d.get("user") and d.get("password"))


def _pub_acct(a):
    a = {**_blank(), **a}
    return {"host": a["host"], "port": a["port"], "security": a["security"], "user": a["user"], "password_set": bool(a["password"]),
            "from_name": a["from_name"], "reply_to": a["reply_to"], "ready": ready(a)}


def public(d=None):
    d = d or load()
    names = [c["name"] for c in store.companies()]
    return {"accounts": [{"company": n, "own": n in d["accounts"], **_pub_acct(d["accounts"].get(n, {}))} for n in names],
            "main_ready": ready(d), "host": d["host"], "port": d["port"], "security": d["security"], "user": d["user"],
            "password_set": bool(d["password"]), "from_name": d["from_name"], "reply_to": d["reply_to"],
            "receipts": d["receipts"], "since": d["since"], "invoices": d["invoices"], "inv_since": d["inv_since"], "monthly": d["monthly"], "monthly_day": d["monthly_day"],
            "monthly_sent": len(d["mstmt"].get(date.today().strftime("%Y-%m"), {})), "ready": any_ready(d), "log": d["log"][-30:][::-1],
            "customers": sum(1 for x in _read(PARTY_FILE, {}).values() if x.get("email"))}


def save(data):
    with _lock:
        d = load()
        co = str(data.get("company") or "")
        if co:
            if co not in [c["name"] for c in store.companies()]:
                raise ValueError("That company isn't in Bahi.")
            if data.get("use_main"):                  # back to the main account
                d["accounts"].pop(co, None)
            else:
                d["accounts"][co] = _apply({**_blank(), **d["accounts"].get(co, {})}, data)
        else:
            _apply(d, data)
        if re.match(r"^https://[A-Za-z0-9.:-]+$", str(data.get("origin") or "")):
            d["origin"] = data["origin"]
        if "receipts" in data:
            on = bool(data["receipts"])
            if on and not d["receipts"]:
                d["since"] = date.today().isoformat()     # only receipts from today on; never the old ones
            d["receipts"] = on
        if "monthly" in data:
            d["monthly"] = bool(data["monthly"])
        if "monthly_day" in data:
            try:
                d["monthly_day"] = min(28, max(1, int(data["monthly_day"])))
            except (TypeError, ValueError):
                pass
        if "invoices" in data:
            on = bool(data["invoices"])
            if on and not d["invoices"]:
                d["inv_since"] = date.today().isoformat()
            d["invoices"] = on
        _write(FILE, d)
    return public()


def _apply(d, data):
    """Copy the account fields (server, login, names) from a form onto an account."""
    if data.get("preset") in PRESETS:
        d["host"], d["port"], d["security"] = PRESETS[data["preset"]]
    if "host" in data:
        h = str(data["host"] or "").strip()
        if h and not re.match(r"^[A-Za-z0-9.-]+$", h):
            raise ValueError("That mail server name doesn't look right.")
        d["host"] = h
    if "port" in data:
        p = int(data["port"] or 0)
        if not 1 <= p <= 65535:
            raise ValueError("The port is a number such as 465 or 587.")
        d["port"] = p
    if data.get("security") in ("ssl", "starttls"):
        d["security"] = data["security"]
    if "user" in data:
        d["user"] = str(data["user"] or "").strip()[:200]
    if data.get("password"):                      # empty keeps the saved one
        d["password"] = str(data["password"]).replace(" ", "") if "gmail" in d["host"] else str(data["password"])
    if data.get("forget_password"):
        d["password"] = ""
    if "from_name" in data:
        d["from_name"] = re.sub(r"[\r\n<>\"]", "", str(data["from_name"] or ""))[:100]
    if "reply_to" in data:
        r = str(data["reply_to"] or "").strip()
        if r and not EMAIL_RE.match(r):
            raise ValueError("The reply-to address doesn't look like an email address.")
        d["reply_to"] = r
    return d


# ---------------------------------------------------------------- the party's address
def _key(company, party):
    return f"{company}|{party}"


def clean_list(raw):
    out = []
    for x in re.split(r"[,;\s]+", str(raw or "")):
        x = x.strip().strip(".")
        if x and EMAIL_RE.match(x) and x.lower() not in [o.lower() for o in out]:
            out.append(x)
    return out[:3]


def party_email(cid, company, party):
    """(addresses, where from): the customer's own from their link, else the Tally ledger's."""
    own = _read(PARTY_FILE, {}).get(_key(company, party))
    if own and own.get("stop"):                       # the customer asked for no emails
        return [], "stopped"
    if own and own.get("email"):
        return clean_list(own["email"]), "link"
    with store.conn() as c:
        r = c.execute("SELECT email FROM ledger WHERE company_id=? AND name=?", (cid, party)).fetchone()
    return (clean_list(r["email"]) if r else []), "tally"


def set_party_email(company, party, email, by="customer"):
    email = str(email or "").strip()
    if email and not EMAIL_RE.match(email):
        raise ValueError("That doesn't look like an email address.")
    with _lock:
        d = _read(PARTY_FILE, {})
        if email:
            d[_key(company, party)] = {"email": email, "at": time.time(), "by": by}
        else:                                         # no emails at all, not even to the address in Tally
            d[_key(company, party)] = {"email": "", "stop": True, "at": time.time(), "by": by}
        _write(PARTY_FILE, d)
    return email


def mask(e):
    if not e:
        return ""
    u, _, dom = e.partition("@")
    return (u[:2] + "•" * max(1, len(u) - 2)) + "@" + dom


# ---------------------------------------------------------------- sending
def send(to, subject, text, html=None, attach=None, d=None, company=None, name=""):
    d = account(company, d)
    if not ready(d):
        raise RuntimeError(f"Email isn't set up yet for {company} (Settings, Email)." if company else "Email isn't set up yet (Settings, Email).")
    m = EmailMessage()
    m["From"] = formataddr((d["from_name"] or name or "", d["user"]))
    m["To"] = ", ".join(to)
    m["Subject"] = subject
    m["Message-ID"] = make_msgid(domain=d["user"].split("@")[-1] or "bahi")
    if d["reply_to"]:
        m["Reply-To"] = d["reply_to"]
    m.set_content(text)
    if html:
        m.add_alternative(html, subtype="html")
    if attach:
        name, data = attach
        m.add_attachment(data, maintype="application", subtype="pdf", filename=name)
    ctx = ssl.create_default_context()
    try:
        if d["security"] == "ssl":
            with smtplib.SMTP_SSL(d["host"], int(d["port"]), context=ctx, timeout=30) as s:
                s.login(d["user"], d["password"])
                s.send_message(m)
        else:
            with smtplib.SMTP(d["host"], int(d["port"]), timeout=30) as s:
                s.starttls(context=ctx)
                s.login(d["user"], d["password"])
                s.send_message(m)
    except smtplib.SMTPAuthenticationError:
        raise RuntimeError("The mail server refused the login. For Gmail, use an app password (Google Account, Security, "
                           "2-Step Verification, App passwords), not your normal password.")
    except (smtplib.SMTPException, OSError) as e:
        raise RuntimeError(f"Couldn't send: {e}")


def _log(to, subject, ok, err="", key=None, company=None):
    with _lock:
        d = load()
        frm = account(company, d)["user"]
        d["log"] = (d["log"] + [{"at": time.time(), "to": ", ".join(to), "subject": subject, "ok": ok, "err": err[:200],
                                 "from": frm, "company": company or ""}])[-60:]
        if key and ok:
            d["sent"][key] = time.time()
            # marks older than 120 days are dropped
            cut = time.time() - 120 * 86400
            d["sent"] = {k: t for k, t in d["sent"].items() if t > cut}
        _write(FILE, d)


def _inr(x):
    s = f"{abs(x):,.2f}"
    whole, dec = s.split(".")
    whole = whole.replace(",", "")
    if len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        head = re.sub(r"(\d)(?=(\d{2})+$)", r"\1,", head)
        whole = head + "," + tail
    return "₹" + whole + "." + dec


def voucher_mail(cid, vid, to=None, origin=""):
    """Email one receipt or sales invoice to its party, with its PDF. Returns (addresses, subject)."""
    import html as H
    import links
    import pdf
    v = store.voucher(cid, vid)
    if not v:
        raise ValueError("Voucher not found.")
    vv = v["voucher"]
    co = next((c for c in store.companies() if c["id"] == cid), {})
    company, party = co.get("name", ""), vv.get("party") or ""
    if not party:
        raise ValueError("This voucher has no party.")
    addrs = clean_list(to) if to else party_email(cid, company, party)[0]
    if not addrs:
        raise ValueError(f"No email address for {party}.")
    led = store.ledger(cid, party, None, None) or {}
    bal = led.get("closing") or 0
    biz = re.sub(r"[\s(\-–]*(FY\s*)?\d{4}\s*[-–/]\s*\d{2,4}\)?\s*$", "", company, flags=re.I).strip() or company
    tok = links.get(company, party) if links.enabled() else None
    link = links.url(tok, origin or load()["origin"]) if tok else ""
    link = link if link.startswith("https://") else ""
    amt = _inr(vv.get("amount") or 0)
    d8 = date.fromisoformat(vv["date"]).strftime("%d %b %Y")
    baltxt = (f"{_inr(bal)} due from you" if bal > 0.5 else f"{_inr(bal)} in your favour" if bal < -0.5 else "nothing due")
    num = vv.get("number") or ""
    inv = vv.get("base") == "Sales"
    if inv:
        what = "invoice"
        subject = f"Invoice {num}: {amt} - {biz}"
        line = f"Thank you for your purchase. Here is invoice {num} dated {d8} for {amt}."
    else:
        what = "receipt"
        subject = f"Payment received: {amt} - {biz}"
        line = f"Thank you. We have received {amt} on {d8} (receipt {num})."
    text = (f"Dear {party},\n\n{line}\n"
            f"Your balance with us now: {baltxt}.\n\nThe {what} is attached."
            + (f"\nSee your account any time: {link}" if link else "") + f"\n\nRegards,\n{biz}\n")
    e = H.escape
    html = f"""<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;color:#1d1d1b">
<p>Dear {e(party)},</p><p>{e(line).replace(e(amt), "<b>" + e(amt) + "</b>", 1)}</p>
<p style="background:#f2f7f3;border-radius:10px;padding:12px 14px;margin:14px 0">Your balance with us now: <b>{e(baltxt)}</b></p>
<p>The {what} is attached.{f' <a href="{e(link)}">See your account any time</a>.' if link else ''}</p>
<p>Regards,<br>{e(biz)}</p></div>"""
    if inv and not vv.get("status"):            # a "scan to pay" UPI QR on the invoice, as in the app
        try:
            import upi
            u = upi.uri(company, abs(vv.get("amount") or 0), f"Invoice {num}")
            if u:
                v["upi"] = {"uri": u, "vpa": upi.get(company)["vpa"]}
        except Exception:
            pass
    data = pdf.voucher_pdf(v)
    send(addrs, subject, text, html, (f"{'Invoice' if inv else 'Receipt'} {num or vid}.pdf".replace("/", "-"), data),
         company=company, name=biz)
    return addrs, subject


def _biz(company):
    return re.sub(r"[\s(\-–]*(FY\s*)?\d{4}\s*[-–/]\s*\d{2,4}\)?\s*$", "", company, flags=re.I).strip() or company


def report_mail(cid, kind, party, f=None, t=None, to=None, origin="", side=None, lang="en"):
    """Email a party its ledger statement (kind "statement", for dates f..t) or its pending bills (kind
    "outstanding"), with the PDF, from the company's own account. Returns (addresses, subject)."""
    import html as H
    import json
    import links
    import pdf
    co = next((c for c in store.companies() if c["id"] == cid), None)
    if not co:
        raise ValueError("Company not found.")
    company = co["name"]
    addrs = clean_list(to) if to else party_email(cid, company, party)[0]
    if not addrs:
        raise ValueError(f"No email address for {party}.")
    biz = _biz(company)
    tok = links.get(company, party) if links.enabled() else None
    link = links.url(tok, origin or load()["origin"]) if tok else ""
    link = link if link.startswith("https://") else ""
    fd = lambda x: date.fromisoformat(x).strftime("%d %b %Y")
    if kind == "statement":
        led = store.ledger(cid, party, f, t)
        if not led:
            raise ValueError(f"{party} isn't a ledger in {company}.")
        bal = led.get("closing") or 0
        span = f"{fd(led['from'])} to {fd(led['to'])}" if led.get("from") and led.get("to") else "all dates"
        subject = f"Statement of account {span} - {biz}"
        line = f"Please find attached your statement of account with us for {span}."
        data = pdf.ledger_pdf(led, "hi" if lang == "hi" else "en")
        fname = f"Statement {party}.pdf"
        baltxt = (f"{_inr(bal)} due from you" if bal > 0.5 else f"{_inr(bal)} in your favour" if bal < -0.5 else "nothing due")
        baltxt = f"Balance on {fd(led['to'])}: {baltxt}" if led.get("to") else f"Balance: {baltxt}"
    elif kind == "outstanding":
        side = "payable" if side == "payable" else "receivable"
        p_ = next((x for x in store.outstanding(cid, side)["parties"] if x["name"] == party), None)
        if not p_:
            raise ValueError(f"Nothing pending for {party}.")
        with store.conn() as c:
            crow = c.execute("SELECT info FROM company WHERE id=?", (cid,)).fetchone()
        dd = {"company": company, "company_info": json.loads((crow["info"] if crow else None) or "{}"), "kind": side,
              "as_on": date.today().isoformat(), "party": party, "bills": sorted(p_["bills"], key=lambda b: b.get("date") or "")}
        data = pdf.outstanding_pdf(dd)
        n, tot = len(p_["bills"]), sum(b.get("amount") or 0 for b in p_["bills"])
        od = sum(b.get("amount") or 0 for b in p_["bills"] if (b.get("overdue") or 0) > 0 and (b.get("amount") or 0) > 0)
        subject = f"Pending bills as on {fd(dd['as_on'])} - {biz}"
        line = f"Please find attached the list of {n} pending bill{'' if n == 1 else 's'} as on {fd(dd['as_on'])}."
        baltxt = (f"Total pending: {_inr(tot)}" + (f", of which {_inr(od)} is overdue" if od > 0.5 else ""))
        fname = f"Pending bills {party}.pdf"
    else:
        raise ValueError("Unknown report.")
    text = (f"Dear {party},\n\n{line}\n{baltxt}.\n"
            + (f"\nSee your account any time: {link}" if link else "") + f"\n\nRegards,\n{biz}\n")
    e = H.escape
    html = f"""<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;color:#1d1d1b">
<p>Dear {e(party)},</p><p>{e(line)}</p>
<p style="background:#f2f7f3;border-radius:10px;padding:12px 14px;margin:14px 0"><b>{e(baltxt)}</b></p>
{f'<p><a href="{e(link)}">See your account any time</a>.</p>' if link else ''}
<p>Regards,<br>{e(biz)}</p></div>"""
    send(addrs, subject, text, html, (fname.replace("/", "-"), data), company=company, name=biz)
    return addrs, subject


def monthly_statements(force=False, limit=150):
    """Once a month (on or after the chosen day), email each customer last month's statement: customers (Sundry
    Debtors) with an email address who had entries last month or still have a balance. Each goes once a month;
    a company whose account refuses the login is skipped. Gmail allows about 500 emails a day, so at most
    `limit` go per run and the rest follow at the next sync."""
    d = load()
    today = date.today()
    if not ((d["monthly"] and today.day >= d["monthly_day"]) or force) or not any_ready(d):
        return 0
    month = today.strftime("%Y-%m")
    end = today.replace(day=1) - timedelta(days=1)
    start = end.replace(day=1).isoformat()
    end = end.isoformat()
    with _lock:
        d = load()
        d["mstmt"] = {month: d["mstmt"].get(month, {})}
        _write(FILE, d)
    done = 0
    for co in store.companies():
        if not ready(account(co["name"], d)):
            continue
        with store.conn() as c:
            names = [r[0] for r in c.execute("""SELECT name FROM ledger WHERE company_id=? AND chain LIKE '%|Sundry Debtors|%'
                ORDER BY name""", (co["id"],))]
        for party in names:
            key = f"{co['name']}|{party}"
            if key in d["mstmt"][month] or done >= limit:
                continue
            addrs = party_email(co["id"], co["name"], party)[0]
            if not addrs:
                continue
            led = store.ledger(co["id"], party, start, end)
            if not led or (not led.get("entries") and abs(led.get("closing") or 0) < 0.5):
                continue
            try:
                to, subj = report_mail(co["id"], "statement", party, start, end)
                _log(to, f"{subj} to {party}", True, company=co["name"])
                with _lock:
                    d2 = load()
                    d2["mstmt"].setdefault(month, {})[key] = time.time()
                    _write(FILE, d2)
                d["mstmt"][month][key] = time.time()
                done += 1
            except Exception as e:
                _log(addrs, f"Statement to {party}", False, str(e), company=co["name"])
                if "login" in str(e).lower() or "set up" in str(e):
                    break                           # this company's account is wrong: skip the rest of its customers
    return done


def auto_send():
    """After a sync: email each new receipt and sales invoice to its party (each kind only if switched on, dated from
    the day it was switched on and within the last 3 days). Cancelled ones and those without an address are skipped."""
    d = load()
    if not any_ready(d):
        return
    kinds = []
    broken = set()                                  # companies whose account refused the login this round
    if d["receipts"] and d["since"]:
        kinds.append(("Receipt", d["since"]))
    if d["invoices"] and d["inv_since"]:
        kinds.append(("Sales", d["inv_since"]))
    done = 0
    for base, start in kinds:
        since = max(start, (date.today() - timedelta(days=3)).isoformat())
        for co in store.companies():
            if co["name"] in broken or not ready(account(co["name"], d)):
                continue
            with store.conn() as c:
                rows = [dict(r) for r in c.execute("""SELECT id, guid, number, party FROM voucher WHERE company_id=? AND base=?
                    AND posting=1 AND status='' AND date>=? AND party<>'' ORDER BY date, id""", (co["id"], base, since))]
            for v in rows:
                key = f"{co['id']}:{v['guid'] or v['number']}"
                if key in d["sent"] or d["tries"].get(key, 0) >= 3 or done >= 60:
                    continue
                addrs = party_email(co["id"], co["name"], v["party"])[0]
                if not addrs:
                    continue
                try:
                    to, subj = voucher_mail(co["id"], v["id"])
                    _log(to, subj, True, key=key, company=co["name"])
                    d["sent"][key] = time.time()
                except Exception as e:
                    _log(addrs, f"{'Invoice' if base == 'Sales' else 'Receipt'} {v['number']} to {v['party']}", False, str(e), company=co["name"])
                    with _lock:                     # three tries, then it's left for the owner to send by hand
                        d2 = load()
                        d2["tries"][key] = d2["tries"].get(key, 0) + 1
                        d2["tries"] = dict(list(d2["tries"].items())[-300:])
                        _write(FILE, d2)
                    d["tries"][key] = d["tries"].get(key, 0) + 1
                    if "login" in str(e).lower() or "set up" in str(e):
                        broken.add(co["name"])      # this company's account is wrong: skip its other vouchers
                        break
                done += 1
    try:
        monthly_statements()
    except Exception:
        pass
