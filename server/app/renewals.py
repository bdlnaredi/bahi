"""Licenses and renewals: GST, FSSAI, shop license, trade license, weights and measures stamping, vehicle insurance
and fitness, fire NOC, digital signature and the like, each with its expiry date, a reminder before it, and photos or
PDFs of the document. Kept for the whole business (not per company) in renewals.json, the documents under
renewals/. Reminders show on Home and go to the owner on Telegram when Telegram is set up."""
import json
import os
import re
import threading
import time
import uuid
from datetime import date, timedelta

import store

DIR = os.path.join(os.path.dirname(store.DB_PATH), "renewals")
PATH = os.path.join(os.path.dirname(store.DB_PATH), "renewals.json")
MAX_FILE = 10 * 1024 * 1024
TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "application/pdf": ".pdf"}
_lock = threading.Lock()


def _load():
    try:
        with open(PATH) as f:
            d = json.load(f)
    except (OSError, ValueError):
        d = {}
    d.setdefault("items", [])
    d.setdefault("alerted", {})
    return d


def _save(d):
    os.makedirs(os.path.dirname(PATH), exist_ok=True)
    tmp = PATH + ".tmp"
    with open(tmp, "w") as f:
        json.dump(d, f, indent=1)
    os.replace(tmp, PATH)


def _date(v, what):
    v = str(v or "").strip()
    if not v:
        return ""
    try:
        return date.fromisoformat(v).isoformat()
    except ValueError:
        raise ValueError(f"Pick a proper {what}.")


def _add_months(d, months):
    y, m = divmod(d.month - 1 + months, 12)
    y += d.year
    m += 1
    for day in (d.day, 30, 29, 28):
        try:
            return date(y, m, day)
        except ValueError:
            continue


def clean(d):
    name = str(d.get("name") or "").strip()[:100]
    if not name:
        raise ValueError("Give it a name, for example \"FSSAI license\" or \"Vehicle insurance RJ23 GA 1234\".")
    try:
        remind = int(d.get("remind") or 30)
        period = int(d.get("period") or 0)
    except ValueError:
        raise ValueError("Type whole numbers for the reminder days and the renewal period.")
    return {"name": name, "kind": str(d.get("kind") or "other")[:30], "number": str(d.get("number") or "").strip()[:80],
            "authority": str(d.get("authority") or "").strip()[:100], "company": str(d.get("company") or "").strip()[:120],
            "issued": _date(d.get("issued"), "issue date"), "expiry": _date(d.get("expiry"), "expiry date"),
            "remind": max(1, min(remind, 365)), "period": max(0, min(period, 240)),
            "cost": round(float(str(d.get("cost") or 0).replace(",", "") or 0), 2), "note": str(d.get("note") or "").strip()[:500]}


def status(it, today=None):
    today = today or date.today()
    if not it.get("expiry"):
        return {"state": "none", "days": None}
    days = (date.fromisoformat(it["expiry"]) - today).days
    state = "expired" if days < 0 else "due" if days <= it.get("remind", 30) else "ok"
    return {"state": state, "days": days}


def listing():
    d = _load()
    items = []
    for it in d["items"]:
        items.append({**it, **status(it)})
    order = {"expired": 0, "due": 1, "ok": 2, "none": 3}
    items.sort(key=lambda x: (order[x["state"]], x.get("expiry") or "9999", x["name"].lower()))
    return {"items": items, "due": sum(x["state"] == "due" for x in items), "expired": sum(x["state"] == "expired" for x in items)}


def save(data, rid=""):
    it = clean(data)
    with _lock:
        d = _load()
        if rid:
            old = next((x for x in d["items"] if x["id"] == rid), None)
            if not old:
                raise ValueError("That one isn't here any more.")
            if old.get("expiry") != it["expiry"]:
                d["alerted"].pop(rid, None)                  # a new expiry gets its reminders afresh
            old.update(it, updated=time.time())
            it = old
        else:
            it.update(id=uuid.uuid4().hex[:10], created=time.time(), files=[], history=[])
            d["items"].append(it)
        _save(d)
    return {**it, **status(it)}


def renew(rid, data):
    """Renewed: the old expiry goes into the history, the new one starts (by default one renewal period later)."""
    with _lock:
        d = _load()
        it = next((x for x in d["items"] if x["id"] == rid), None)
        if not it:
            raise ValueError("That one isn't here any more.")
        new = _date(data.get("expiry"), "new expiry date")
        if not new:
            if not it.get("expiry") or not it.get("period"):
                raise ValueError("Pick the new expiry date.")
            new = _add_months(date.fromisoformat(it["expiry"]), it["period"]).isoformat()
        it.setdefault("history", []).insert(0, {"expiry": it.get("expiry", ""), "renewed": date.today().isoformat(),
                                                "cost": round(float(str(data.get("cost") or 0).replace(",", "") or 0), 2),
                                                "note": str(data.get("note") or "").strip()[:200]})
        it["history"] = it["history"][:30]
        it["expiry"] = new
        d["alerted"].pop(rid, None)
        _save(d)
    return {**it, **status(it)}


def remove(rid):
    with _lock:
        d = _load()
        d["items"] = [x for x in d["items"] if x["id"] != rid]
        d["alerted"].pop(rid, None)
        _save(d)
    folder = os.path.join(DIR, re.sub(r"\W", "", rid))
    if os.path.isdir(folder):
        for n in os.listdir(folder):
            try:
                os.remove(os.path.join(folder, n))
            except OSError:
                pass
        try:
            os.rmdir(folder)
        except OSError:
            pass


def add_file(rid, raw, ctype, name):
    ctype = (ctype or "").split(";")[0].strip().lower()
    if ctype not in TYPES:
        if raw[:4] == b"%PDF":
            ctype = "application/pdf"
        elif raw[:3] == b"\xff\xd8\xff":
            ctype = "image/jpeg"
        elif raw[:8] == b"\x89PNG\r\n\x1a\n":
            ctype = "image/png"
        else:
            raise ValueError("Add a photo (JPEG or PNG) or a PDF.")
    if not raw or len(raw) > MAX_FILE:
        raise ValueError("The file is bigger than 10 MB.")
    if ctype.startswith("image/") and len(raw) > 1_500_000:      # phone photos: smaller, still readable
        try:
            import io
            from PIL import Image, ImageOps
            im = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
            im.thumbnail((2200, 2200))
            buf = io.BytesIO()
            im.save(buf, "JPEG", quality=85)
            raw, ctype = buf.getvalue(), "image/jpeg"
        except Exception:
            pass
    fid = uuid.uuid4().hex[:12]
    with _lock:
        d = _load()
        it = next((x for x in d["items"] if x["id"] == rid), None)
        if not it:
            raise ValueError("That one isn't here any more.")
        if len(it.setdefault("files", [])) >= 12:
            raise ValueError("Up to 12 files each. Remove one first.")
        folder = os.path.join(DIR, re.sub(r"\W", "", rid))
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, fid + TYPES[ctype]), "wb") as f:
            f.write(raw)
        it["files"].append({"id": fid, "name": (str(name or "").strip() or "Document")[:80], "type": ctype,
                            "size": len(raw), "added": time.time()})
        _save(d)
    return {**it, **status(it)}


def get_file(rid, fid):
    it = next((x for x in _load()["items"] if x["id"] == rid), None)
    f = next((x for x in (it or {}).get("files", []) if x["id"] == fid), None)
    if not f:
        return None, None, None
    p = os.path.join(DIR, re.sub(r"\W", "", rid), re.sub(r"\W", "", fid) + TYPES.get(f["type"], ""))
    try:
        with open(p, "rb") as fh:
            return fh.read(), f["type"], f["name"]
    except OSError:
        return None, None, None


def remove_file(rid, fid):
    with _lock:
        d = _load()
        it = next((x for x in d["items"] if x["id"] == rid), None)
        if not it:
            raise ValueError("That one isn't here any more.")
        f = next((x for x in it.get("files", []) if x["id"] == fid), None)
        it["files"] = [x for x in it.get("files", []) if x["id"] != fid]
        _save(d)
    if f:
        try:
            os.remove(os.path.join(DIR, re.sub(r"\W", "", rid), re.sub(r"\W", "", fid) + TYPES.get(f["type"], "")))
        except OSError:
            pass
    return {**it, **status(it)}


# ---------------------------------------------------------------- reminders on Telegram
def _stage(it, st):
    """Which reminder is due now: when it first comes within its reminder days, at 7 days, 1 day, on the day, and once
    when it has expired."""
    days = st["days"]
    if days is None:
        return None
    if days < 0:
        return "expired"
    for k in (0, 1, 7):
        if days <= k:
            return f"d{k}"
    if days <= it.get("remind", 30):
        return "first"
    return None


def check_and_alert():
    try:
        import notify
        s = notify.load()
        if not (s.get("token") and s.get("chat_id")):
            return
        lines, mark = [], []
        d = _load()
        for it in d["items"]:
            st = status(it)
            stg = _stage(it, st)
            if not stg or stg in d["alerted"].get(it["id"], []):
                continue
            days = st["days"]
            when = (f"expired {-days} day{'s' if days != -1 else ''} ago" if days < 0 else
                    "expires today" if days == 0 else f"expires in {days} day{'s' if days != 1 else ''}")
            exp = date.fromisoformat(it["expiry"]).strftime("%d %b %Y")
            lines.append(f"• <b>{notify._esc(it['name'])}</b>{' (' + notify._esc(it['number']) + ')' if it.get('number') else ''}: {when}, on {exp}")
            mark.append((it["id"], stg))
        if not lines:
            return
        notify.send("🗓️ <b>Renewals due</b>\n" + "\n".join(lines) + "\n\nMark them renewed in Bahi: Settings → Licenses and renewals.", s)
        with _lock:
            d = _load()
            for rid, stg in mark:
                d["alerted"].setdefault(rid, []).append(stg)
            _save(d)
    except Exception as e:
        print("renewal reminders:", e, flush=True)


def _loop():
    time.sleep(90)
    while True:
        h = time.localtime().tm_hour
        if 9 <= h <= 21:                                    # not at night
            check_and_alert()
        time.sleep(3600)


def start():
    threading.Thread(target=_loop, daemon=True).start()
