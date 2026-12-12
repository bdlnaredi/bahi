"""The business's public web pages, open to anyone without a login: a home page about the business (/about), the
privacy policy (/privacy) and how a customer gets their data deleted (/data-deletion). Meta asks for all three
(website, privacy policy, data deletion) before it approves the WhatsApp app. The owner fills in the details in
Settings → Business web page; nothing from Tally's books is shown here."""
import html
import json
import os
import re
import threading

import brand
import holidays
import store
import wabot

FILE = os.path.join(os.environ.get("DATA_DIR", "/data"), "bizpage.json")
FIELDS = {"name": 120, "tagline": 160, "about": 2000, "deals": 600, "address": 300, "map": 500, "phone": 40,
          "email": 120, "hours": 200, "gstin": 15, "since": 10, "logo_company": 200, "wa_number": 20}
_lock = threading.Lock()


def load():
    try:
        with open(FILE) as f:
            d = json.load(f)
    except (OSError, ValueError):
        d = {}
    out = {k: str(d.get(k) or "") for k in FIELDS}
    out["holidays"] = holidays.clean(d.get("holidays"))
    out["show_wa"] = d.get("show_wa", True) is not False      # on unless switched off
    return out


def save(data):
    with _lock:
        d = load()
        for k, n in FIELDS.items():
            if k in data:
                v = str(data[k] or "").strip()[:n]
                if k == "gstin":
                    v = re.sub(r"[^0-9A-Z]", "", v.upper())
                if k == "map" and v and not v.startswith("https://"):
                    raise ValueError("The map link should start with https:// (copy it from Google Maps → Share).")
                d[k] = v
        if "show_wa" in data:
            d["show_wa"] = data["show_wa"] not in (False, "0", "off", "false", "", None)
        if "holidays" in data:
            d["holidays"] = holidays.clean(data["holidays"])
        os.makedirs(os.path.dirname(FILE), exist_ok=True)
        tmp = FILE + ".tmp"
        with open(tmp, "w") as f:
            json.dump(d, f, ensure_ascii=False, indent=1)
        os.replace(tmp, FILE)
    return settings()


def settings():
    d = load()
    cos = [c["name"] for c in store.companies()]
    return {**d, "companies": cos, "default_name": _biz()["name"], "wa_connected": re.sub(r"\D", "", wabot.load().get("number", "")),
            "upcoming": [{"date": x.isoformat(), "why": r} for x, r in holidays.upcoming(d["holidays"], 45, 8)],
            "has_logo": bool(_logo_company() and brand.has(_logo_company(), "logo"))}


def _logo_company():
    d = load()
    cos = [c["name"] for c in store.companies()]
    if d["logo_company"] in cos:
        return d["logo_company"]
    return next((c for c in cos if brand.has(c, "logo")), cos[0] if cos else "")


def logo_path():
    c = _logo_company()
    return brand.path(c, "logo") if c and brand.has(c, "logo") else None

UPDATED = "12 December 2026"
TERMS_UPDATED = "12 December 2026"


def _biz():
    s, d = wabot.load(), load()
    name = d["name"] or s.get("name") or ""
    if not name:
        cos = store.companies()
        if cos:
            # the company's name without the year Tally often adds ("Demo Traders 2026-27")
            name = re.sub(r"[\s(\-–]*(FY\s*)?\d{4}\s*[-–/]\s*\d{2,4}\)?\s*$", "", cos[0]["name"], flags=re.I).strip()
    # the number typed on the settings page, else the connected WhatsApp number; none when switched off
    num = re.sub(r"\D", "", d["wa_number"] or s.get("number", "")) if d["show_wa"] else ""
    if len(num) == 10:
        num = "91" + num
    wa = f"+91 {num[2:7]} {num[7:]}" if len(num) == 12 and num.startswith("91") else ("+" + num if num else "")
    return {**d, "name": name or "our business", "wa": wa, "wa_link": ("https://wa.me/" + num) if num else ""}


def _contact(b, e):
    rows = []
    if b["wa"]:
        rows.append(f'WhatsApp: <a href="{e(b["wa_link"])}">{e(b["wa"])}</a>')
    if b["phone"]:
        rows.append(f'Phone: <a href="tel:{e(re.sub(r"[^0-9+]", "", b["phone"]))}">{e(b["phone"])}</a>')
    if b["email"]:
        rows.append(f'Email: <a href="mailto:{e(b["email"])}">{e(b["email"])}</a>')
    if b["address"]:
        rows.append("Address: " + e(b["address"]))
    if b["gstin"]:
        rows.append("GSTIN: " + e(b["gstin"]))
    return "<br>".join(rows) or "Please contact us at our shop."


def _page(title, body, b):
    e = html.escape
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(title)} · {e(b["name"])}</title><meta name="robots" content="index,follow">
<style>
:root{{--bg:#f7f7f4;--card:#fff;--ink:#1d1d1b;--ink2:#55554f;--line:#e4e4dc;--acc:#1f7a3a}}
@media (prefers-color-scheme:dark){{:root{{--bg:#121311;--card:#1b1c1a;--ink:#ecece6;--ink2:#a9a9a0;--line:#2c2d29;--acc:#5fc47d}}}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}}
main{{max-width:760px;margin:0 auto;padding:28px 16px 48px}}
.card{{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:24px 22px}}
h1{{font-size:28px;line-height:1.25;margin:0 0 4px}}h2{{font-size:18px;margin:26px 0 6px}}
.sub{{color:var(--ink2);margin:0 0 18px}}p,li{{color:var(--ink)}}ul{{padding-left:22px}}li{{margin:4px 0}}
a{{color:var(--acc)}}.box{{border-left:4px solid var(--acc);background:color-mix(in srgb,var(--acc) 8%,transparent);padding:12px 14px;border-radius:8px;margin:12px 0}}
code{{font-size:15px;background:color-mix(in srgb,var(--ink) 8%,transparent);padding:2px 6px;border-radius:6px}}
footer{{color:var(--ink2);font-size:14px;margin-top:18px;text-align:center}}
</style></head><body><main><div class="card">{body}</div>
<footer><a href="/about">{e(b["name"])}</a> · <a href="/privacy">Privacy policy</a> · <a href="/terms">Terms of service</a> · <a href="/data-deletion">Delete your data</a></footer></main></body></html>"""


def privacy():
    b, e = _biz(), html.escape
    n = e(b["name"])
    body = f"""<h1>Privacy policy</h1><p class="sub">{n} · last updated {UPDATED}</p>
<p>This policy explains what information {n} ("we") keeps when you deal with us, including when you message our WhatsApp
Business number, and how we use it. We run our own business software (called Bahi) on a server we control. It answers
requests on WhatsApp, for example sending you your account statement when you ask for it.</p>
<h2>What we keep</h2><ul>
<li><b>Your account with us:</b> your name, address, phone number, email address, GSTIN, and the bills, payments and balances in our
accounts. We need these to run our business and keep our books.</li>
<li><b>WhatsApp:</b> your WhatsApp phone number and profile name, the messages you send us (text, photos, files and voice
notes), our replies, and whether a message was delivered and read.</li>
<li><b>Notes</b> our staff write about calls, visits and follow-ups with you.</li></ul>
<h2>How we use it</h2><ul>
<li>To reply to your messages and serve you as a customer or supplier.</li>
<li>To send you what you ask for, like your statement, balance and pending bills.</li>
<li>To email you a receipt when you pay and your invoices, if you gave us your email address (you can change or stop this on your account link).</li>
<li>To remind you about payments due, and to send greetings on festivals.</li></ul>
<p>We do <b>not</b> sell your information, use it for advertising, or share it with anyone else except:</p><ul>
<li><b>Meta (WhatsApp)</b>, which carries the messages between us. It handles them under
<a href="https://www.whatsapp.com/legal/privacy-policy" rel="noopener">WhatsApp's privacy policy</a>.</li>
<li><b>Google or Microsoft</b>, which store the owner's backup copy in their Drive (see below).</li>
<li><b>Government authorities</b>, when the law requires it (for example GST and income tax).</li></ul>
<h2>Where it's kept and who can see it</h2>
<p>On our own server, reached only over an encrypted connection (https). Only the owner and the staff the owner allows
can see it, each with their own password. A backup copy of our server's data is kept in the business owner's own Google
Drive or Microsoft OneDrive account, so our records survive if the server is lost; nobody else can open it.</p>
<h2>Google account data</h2>
<p>Our software (Bahi) connects to Google only with the business owner's own Google account, to copy and bring back
its backups in the owner's Google Drive. It does not sign in customers with Google and does not read anyone else's Google
data. The Google Drive access is used only to store, list and fetch these backup files; it is never sold, never used
for advertising, and never shared with anyone. The owner can remove the access at any time at
<a href="https://myaccount.google.com/permissions" rel="noopener">myaccount.google.com/permissions</a>.
Bahi's use of information received from Google APIs adheres to the
<a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener">Google API Services User Data Policy</a>,
including the Limited Use requirements.</p>
<h2>How long we keep it</h2><ul>
<li>WhatsApp messages: as long as you deal with us, or until you ask us to delete them.</li>
<li>Bills, payments and other accounting records: for as long as Indian GST and income-tax law requires us to keep
them.</li></ul>
<h2>Your choices</h2>
<p>You can ask us for a copy of what we keep about you, ask us to correct it, or ask us to delete it. You can also ask us
not to send you reminders or greetings. To delete your WhatsApp data, see <a href="/data-deletion">how to delete your data</a>.</p>
<h2>Children</h2><p>Our services are for businesses and adults. We don't knowingly keep information about children.</p>
<h2>Changes</h2><p>If we change this policy, we'll update this page and the date at the top.</p>
<h2>Contact us</h2><p>{_contact(b, e)}</p>"""
    return _page("Privacy policy", body, b)


def terms():
    b, e = _biz(), html.escape
    n = e(b["name"])
    body = f"""<h1>Terms of service</h1><p class="sub">{n} · last updated {TERMS_UPDATED}</p>
<p>These terms apply when you use the online services of {n} ("we", "us"): this website, the account link we send you
(to see your statement, pending bills and invoices, pay by UPI, or give us your email), and our WhatsApp Business
number. By using them you agree to these terms. Buying goods from us is also governed by the bill or agreement for that
sale.</p>
<h2>What the services are for</h2><ul>
<li>Seeing your account with us: statement, balance, pending bills and invoices.</li>
<li>Paying us by UPI, and getting your receipts and invoices on WhatsApp or by email.</li>
<li>Asking us questions and placing enquiries on WhatsApp.</li></ul>
<h2>Your account link</h2>
<p>The link we send you is personal. Anyone who has it can see your account with us, so please don't share it. If you
think someone else has it, tell us and we'll stop it and send you a new one.</p>
<h2>Accuracy of your account</h2>
<p>Your statement and bills come from our accounting books. We try to keep them correct and up to date, but they can be
a little behind our books. If something looks wrong, tell us and we'll check it. Our books and the signed bills are the
final record.</p>
<h2>Payments</h2>
<p>UPI payments go from your bank straight to ours; we never see your UPI PIN or bank details. A payment counts once
it reaches our account and is entered in our books. Keep your UPI transaction reference until it shows on your
statement.</p>
<h2>Messages from us</h2>
<p>We may send you your statement, payment reminders, receipts, invoices and festival greetings on WhatsApp, SMS or
email. Tell us any time to stop reminders or greetings. See our <a href="/privacy">privacy policy</a> for what we keep
and <a href="/data-deletion">how to delete your data</a>.</p>
<h2>Fair use</h2>
<p>Please don't try to open other people's accounts, overload or break the services, or use them for anything unlawful.
We may stop access for anyone who does.</p>
<h2>Availability</h2>
<p>We run these services on our own server and try to keep them working, but they may sometimes be unavailable, for
example during maintenance or internet outages. We aren't responsible for losses caused by such breaks; you can always
contact us directly.</p>
<h2>Changes</h2>
<p>We may update these terms. The date at the top shows the latest version; using the services after a change means
you accept it.</p>
<h2>Law</h2>
<p>These terms are governed by the laws of India.</p>
<h2>Contact us</h2><p>{_contact(b, e)}</p>"""
    return _page("Terms of service", body, b)


def deletion():
    b, e = _biz(), html.escape
    n = e(b["name"])
    wa = f' to <a href="{e(b["wa_link"])}">{e(b["wa"])}</a>' if b["wa"] else " to our business WhatsApp number"
    body = f"""<h1>Delete your data</h1><p class="sub">{n} · last updated {UPDATED}</p>
<p>You can ask {n} to delete the information we keep from your WhatsApp chats with us at any time.</p>
<h2>The quickest way</h2>
<div class="box">Send <code>DELETE MY DATA</code> (or <code>मेरा डेटा हटाओ</code>) on WhatsApp{wa}.</div>
<p>Our system deletes your data straight away and replies on WhatsApp to confirm.</p>
<h2>Other ways</h2>
<p>Call, email or visit us and ask us to delete your data. We'll do it within 30 days and confirm with you.</p>
<p>{_contact(b, e)}</p>
<h2>What gets deleted</h2><ul>
<li>All the WhatsApp messages between you and us that our system keeps (text, photos, files, voice notes), with their
delivery and read status.</li>
<li>The history of statements you asked for.</li>
<li>Enquiry records made from your number, if you never became our customer.</li></ul>
<h2>What we have to keep</h2>
<p>Bills, payments and other accounting records stay in our books for as long as Indian GST and income-tax law requires.
They're kept only for our accounts and the law, never for marketing.</p>
<p>Your chat also stays in the WhatsApp app on your phone and ours. You can delete it there yourself. Meta keeps its own
records under <a href="https://www.whatsapp.com/legal/privacy-policy" rel="noopener">WhatsApp's privacy policy</a>.</p>"""
    return _page("Delete your data", body, b)


def about(home=False):
    """The home page. home=True is the main address for visitors who aren't logged in: it adds the Login button."""
    b, e = _biz(), html.escape
    n = e(b["name"])
    logo = f'<img class="logo" src="/about/logo.png" alt="{n} logo">' if logo_path() else \
        f'<div class="mono" aria-hidden="true">{e(b["name"][:1].upper())}</div>'
    deals = [x.strip() for x in re.split(r"[,\n]", b["deals"]) if x.strip()]
    acts = []
    if b["phone"]:
        acts.append(f'<a class="btn" href="tel:{e(re.sub(r"[^0-9+]", "", b["phone"]))}">Call {e(b["phone"])}</a>')
    if b["wa"]:
        acts.append(f'<a class="btn wa" href="{e(b["wa_link"])}">WhatsApp us</a>')
    if b["map"]:
        acts.append(f'<a class="btn" href="{e(b["map"])}" rel="noopener">Directions</a>')
    info = []
    if b["address"]:
        info.append(f'<div><span>Address</span><b>{e(b["address"])}</b></div>')
    if b["hours"]:
        info.append(f'<div><span>Open</span><b>{e(b["hours"])}</b></div>')
    hol = b["holidays"]
    rules = holidays.describe(hol)
    if rules:
        info.append(f'<div><span>Closed</span><b>{"<br>".join(e(x) for x in rules)}</b></div>')
    # today, and the coming days off that aren't the plain weekly one
    soon = holidays.upcoming(hol, 45, 12) if holidays.any_set(hol) else []
    closed_today = soon[0][1] if soon and soon[0][0] == holidays.datetime.now(holidays.IST).date() else ""
    today = ""
    if closed_today:
        today = f'<p class="today shut">Closed today · {e(closed_today)}</p>'
    elif holidays.any_set(hol) or b["hours"]:
        today = f'<p class="today open">Open today{" · " + e(b["hours"]) if b["hours"] else ""}</p>'
    nxt = [(d, r) for d, r in soon if r != "Weekly off" and not (closed_today and d == soon[0][0])][:6]
    coming = "".join(f'<div><span>{d.strftime("%a")} {d.day} {d.strftime("%b")}</span><b>{e(r)}</b></div>' for d, r in nxt)
    if b["phone"]:
        info.append(f'<div><span>Phone</span><b>{e(b["phone"])}</b></div>')
    if b["wa"]:
        info.append(f'<div><span>WhatsApp</span><b>{e(b["wa"])}</b></div>')
    if b["email"]:
        info.append(f'<div><span>Email</span><b><a href="mailto:{e(b["email"])}">{e(b["email"])}</a></b></div>')
    if b["gstin"]:
        info.append(f'<div><span>GSTIN</span><b>{e(b["gstin"])}</b></div>')
    if b["since"]:
        info.append(f'<div><span>Since</span><b>{e(b["since"])}</b></div>')
    about_txt = "".join(f"<p>{e(p)}</p>" for p in b["about"].split("\n") if p.strip())
    top = '<div class="top"><a class="login" href="/login">Login</a></div>' if home else ""
    body = f"""{top}<div class="hero">{logo}<h1>{n}</h1>{f'<p class="sub">{e(b["tagline"])}</p>' if b["tagline"] else ""}
{today}<div class="acts">{"".join(acts)}</div></div>
{f'<h2>About us</h2>{about_txt}' if about_txt else ""}
{f'<h2>What we deal in</h2><div class="chips">{"".join(f"<span>{e(x)}</span>" for x in deals)}</div>' if deals else ""}
{f'<h2>Visit or contact us</h2><div class="kv">{"".join(info)}</div>' if info else ""}
{f'<h2>Coming holidays</h2><div class="kv">{coming}</div>' if coming else ""}"""
    page = _page(b["name"], body, b)
    css = """.hero{text-align:center;padding:8px 0 6px}.hero h1{margin:12px 0 2px}.hero .sub{margin:0 0 14px}
.logo{max-width:180px;max-height:110px;object-fit:contain}.mono{width:84px;height:84px;margin:0 auto;border-radius:22px;display:grid;
place-items:center;font-size:40px;font-weight:700;color:#fff;background:var(--acc)}
.acts{display:flex;flex-wrap:wrap;gap:8px;justify-content:center}.btn{display:inline-block;padding:10px 16px;border-radius:999px;
border:1px solid var(--line);text-decoration:none;font-weight:600;color:var(--ink)}.btn.wa{background:#25d366;border-color:#25d366;color:#fff}
.chips{display:flex;flex-wrap:wrap;gap:8px}.chips span{padding:6px 12px;border-radius:999px;background:color-mix(in srgb,var(--acc) 10%,transparent)}
.kv>div{display:flex;justify-content:space-between;gap:16px;padding:10px 0;border-bottom:1px solid var(--line)}.kv>div:last-child{border:0}
.top{display:flex;justify-content:flex-end;margin:-8px -6px 0}.login{display:inline-block;padding:8px 18px;border-radius:999px;
background:var(--acc);color:#fff;text-decoration:none;font-weight:600}.login:focus-visible{outline:3px solid var(--ink);outline-offset:2px}
.today{display:inline-block;margin:0 0 14px;padding:5px 14px;border-radius:999px;font-weight:600;font-size:15px}
.today.open{background:color-mix(in srgb,var(--acc) 14%,transparent);color:var(--acc)}
.today.shut{background:color-mix(in srgb,#c62828 14%,transparent);color:#c62828}
@media (prefers-color-scheme:dark){.today.shut{color:#ff8a80}}
.kv span{color:var(--ink2);flex:none}.kv b{font-weight:500;text-align:right;overflow-wrap:anywhere}"""
    return page.replace("</style>", css + "</style>", 1).replace(f"<title>{e(b['name'])} · {n}</title>", f"<title>{n}</title>"
        + (f'<meta name="description" content="{e(b["tagline"] or b["about"][:150])}">' if b["tagline"] or b["about"] else ""))
