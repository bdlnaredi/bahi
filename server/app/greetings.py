"""Festival greetings: a calendar of Indian festivals (the owner can move a date, switch one off, change its message
or add an occasion of their own), and the customers to greet, each sent from the phone's WhatsApp in one tap.
Sends are marked per festival, so a second phone or a second sitting carries on where the first stopped."""
import json
import os
import re
import threading
import time
from datetime import date

import store

DATA_DIR = os.environ.get("DATA_DIR", "/data")
FILE = os.path.join(DATA_DIR, "greetings.json")
_lock = threading.Lock()

# (key, English name, Hindi name, date, emoji, colour) — dates as most of North India keeps them (drikpanchang /
# state holiday lists). Where a state keeps another day, the owner moves it in Bahi.
FESTIVALS = [
    ("christmas-2026", "Christmas", "क्रिसमस", "2026-12-25", "🎄", "#1f7a3a"),
    ("newyear-2027", "New Year", "नव वर्ष", "2027-01-01", "🎉", "#3b3fb5"),
    ("lohri-2027", "Lohri", "लोहड़ी", "2027-01-13", "🔥", "#c2410c"),
    ("sankranti-2027", "Makar Sankranti", "मकर संक्रांति", "2027-01-14", "🪁", "#d97706"),
    ("republic-2027", "Republic Day", "गणतंत्र दिवस", "2027-01-26", "🇮🇳", "#1d4ed8"),
    ("basant-2027", "Basant Panchami", "बसंत पंचमी", "2027-02-11", "🌼", "#ca8a04"),
    ("shivratri-2027", "Maha Shivratri", "महाशिवरात्रि", "2027-03-06", "🔱", "#4338ca"),
    ("eid-2027", "Eid ul-Fitr", "ईद", "2027-03-10", "🌙", "#047857"),
    ("holi-2027", "Holi", "होली", "2027-03-22", "🎨", "#db2777"),
    ("navvarsh-2027", "Navratri and Hindu New Year", "नवरात्रि और नव संवत्सर", "2027-04-07", "🪔", "#b45309"),
    ("ramnavami-2027", "Ram Navami", "राम नवमी", "2027-04-15", "🏹", "#c2410c"),
    ("mahavir-2027", "Mahavir Jayanti", "महावीर जयंती", "2027-04-18", "🙏", "#a16207"),
    ("akshaya-2027", "Akshaya Tritiya", "अक्षय तृतीया", "2027-05-09", "✨", "#b45309"),
    ("bakrid-2027", "Eid al-Adha", "बकरीद", "2027-05-17", "🌙", "#047857"),
    ("rakhi-2027", "Raksha Bandhan", "रक्षाबंधन", "2027-08-17", "🧵", "#be123c"),
    ("independence-2027", "Independence Day", "स्वतंत्रता दिवस", "2027-08-15", "🇮🇳", "#ea580c"),
    ("janmashtami-2027", "Janmashtami", "जन्माष्टमी", "2027-08-25", "🦚", "#1e40af"),
    ("ganesh-2027", "Ganesh Chaturthi", "गणेश चतुर्थी", "2027-09-04", "🐘", "#c2410c"),
    ("navratri-2027", "Navratri", "नवरात्रि", "2027-10-01", "🪔", "#b91c1c"),
    ("dussehra-2027", "Dussehra", "दशहरा", "2027-10-09", "🏹", "#c2410c"),
    ("dhanteras-2027", "Dhanteras", "धनतेरस", "2027-10-27", "🪙", "#a16207"),
    ("diwali-2027", "Diwali", "दीपावली", "2027-10-29", "🪔", "#b45309"),
    ("govardhan-2027", "Govardhan Puja", "गोवर्धन पूजा", "2027-10-30", "🐄", "#15803d"),
    ("bhaidooj-2027", "Bhai Dooj", "भाई दूज", "2027-10-31", "🪔", "#be185d"),
    ("chhath-2027", "Chhath Puja", "छठ पूजा", "2027-11-04", "🌅", "#ea580c"),
    ("gurunanak-2027", "Guru Nanak Jayanti", "गुरु नानक जयंती", "2027-11-14", "🙏", "#ca8a04"),
    ("christmas-2027", "Christmas", "क्रिसमस", "2027-12-25", "🎄", "#1f7a3a"),
]

MSG_EN = "Dear {name},\nWishing you and your family a very happy {festival}! May this {festival} bring you joy, good health and prosperity.\nThank you for your trust in us.\nWarm wishes,\n{company}"
MSG_HI = "आदरणीय {name},\nआपको और आपके परिवार को {festival_hi} की हार्दिक शुभकामनाएँ! यह पर्व आपके जीवन में सुख, समृद्धि और खुशियाँ लाए।\nहम पर भरोसे के लिए धन्यवाद।\nशुभकामनाओं सहित,\n{company}"


def _load():
    try:
        with open(FILE) as f:
            return json.load(f)
    except (FileNotFoundError, ValueError):
        return {}


def _save(d):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = FILE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(d, f, ensure_ascii=False, indent=1)
    os.replace(tmp, FILE)


def calendar(all_=False):
    """Festivals from yesterday on (or all of them, for the owner's list), with the owner's changes."""
    d = _load()
    ov, out = d.get("overrides", {}), []
    for key, en, hi, dt, emo, col in FESTIVALS:
        o = ov.get(key, {})
        out.append({"key": key, "name": en, "hi": hi, "date": o.get("date") or dt, "emoji": emo, "color": col,
                    "off": bool(o.get("off")), "msg": o.get("msg", ""), "own": False})
    for c in d.get("custom", []):
        out.append({"key": c["key"], "name": c["name"], "hi": c.get("hi") or c["name"], "date": c["date"], "emoji": c.get("emoji") or "🎉",
                    "color": c.get("color") or "#3b3fb5", "off": False, "msg": c.get("msg", ""), "own": True})
    out.sort(key=lambda x: x["date"])
    if not all_:
        today = date.today().toordinal()
        out = [f for f in out if not f["off"] and date.fromisoformat(f["date"]).toordinal() >= today - 1]
    return out


def lang():
    return _load().get("lang", "hi")


def upcoming(days=3):
    """The festival within the next few days (or yesterday), for the Home reminder."""
    today = date.today().toordinal()
    for f in calendar():
        n = date.fromisoformat(f["date"]).toordinal() - today
        if -1 <= n <= days:
            return {**f, "in": n}
    return None


def screen(cid, key=""):
    cal = calendar()
    f = next((x for x in cal if x["key"] == key), None) or (cal[0] if cal else None)
    sent = _load().get("sent", {}).get(str(cid), {}).get(f["key"], {}) if f else {}
    with store.conn() as c:
        rows = [dict(r) for r in c.execute("""SELECT name, mobile, phone, chain FROM ledger WHERE company_id=?
            AND (chain LIKE '%|Sundry Debtors|%' OR chain LIKE '%|Sundry Creditors|%') ORDER BY name""", (cid,))]
        # customers who bought in the last year come first
        recent = {r[0] for r in c.execute("""SELECT DISTINCT party FROM voucher WHERE company_id=? AND base='Sales'
            AND date>=? AND status=''""", (cid, date.fromordinal(date.today().toordinal() - 365).isoformat()))}
    parties = []
    for r in rows:
        ph = ""
        for x in re.split(r"[,/;]", f"{r['mobile'] or ''},{r['phone'] or ''}"):
            dg = re.sub(r"\D", "", x)[-10:]
            if len(dg) == 10 and dg[0] in "6789":
                ph = dg
                break
        parties.append({"party": r["name"], "phone": ph, "supplier": "|Sundry Creditors|" in (r["chain"] or ""),
                        "active": r["name"] in recent, "sent": sent.get(r["name"])})
    return {"festivals": cal, "festival": f, "lang": lang(), "parties": parties,
            "sent": sum(1 for p in parties if p["sent"]), "default_en": MSG_EN, "default_hi": MSG_HI}


def mark_sent(cid, key, party, by=""):
    with _lock:
        d = _load()
        co = d.setdefault("sent", {}).setdefault(str(cid), {})
        # marks for festivals more than 60 days gone are dropped
        dates = {f["key"]: f["date"] for f in calendar(True)}
        cut = date.fromordinal(date.today().toordinal() - 60).isoformat()
        for k in [k for k in co if dates.get(k, "9") < cut]:
            co.pop(k)
        co.setdefault(key, {})[party] = {"time": time.time(), "by": by}
        _save(d)
    return {"ok": True}


def settings(data):
    """The owner's changes: a festival's date, on/off or message; the language; their own occasions."""
    with _lock:
        d = _load()
        if data.get("lang") in ("hi", "en", "both"):
            d["lang"] = data["lang"]
        key = str(data.get("key") or "")
        builtin = {f[0] for f in FESTIVALS}
        if key in builtin:
            o = d.setdefault("overrides", {}).setdefault(key, {})
            if "date" in data:
                if data["date"]:
                    date.fromisoformat(data["date"])
                o["date"] = data["date"] or ""
            if "off" in data:
                o["off"] = bool(data["off"])
            if "msg" in data:
                o["msg"] = str(data["msg"] or "")[:1500]
        elif data.get("add") or key.startswith("own-"):
            own = d.setdefault("custom", [])
            if data.get("delete"):
                d["custom"] = [c for c in own if c["key"] != key]
            else:
                name = str(data.get("name") or "").strip()[:60]
                if not name:
                    raise ValueError("Enter the occasion's name.")
                date.fromisoformat(str(data.get("date") or ""))
                c = next((c for c in own if c["key"] == key), None)
                if not c:
                    c = {"key": "own-%d" % int(time.time() * 1000)}
                    own.append(c)
                c.update(name=name, hi=str(data.get("hi") or "").strip()[:60], date=data["date"],
                         msg=str(data.get("msg") or "")[:1500])
        _save(d)
    return {"ok": True}
