"""Barcode and price labels for stock items: item name, MRP, your price, "you save", the barcode and its number,
on label-printer rolls or A4 label sheets. MRPs typed here and the last label settings are kept in labels.json;
barcodes are the ones linked to items in Bahi (barcodes.py), and an item without one can be given a new code.
Tally is never changed."""
import json
import os
import threading
import time
import uuid

import barcodes
import store

PATH = os.path.join(os.path.dirname(store.DB_PATH), "labels.json")
_lock = threading.Lock()
_jobs = {}            # print jobs waiting to be opened as a PDF: token -> (time, company id, payload)

MM = 72 / 25.4
# label sizes: page (w, h) in mm, label (w, h), columns, rows, left and top margins, horizontal and vertical pitch
SIZES = {
    "r50x25": {"name": "Roll 50 × 25 mm", "page": (50, 25), "label": (50, 25), "cols": 1, "rows": 1, "left": 0, "top": 0, "px": 50, "py": 25},
    "r38x25": {"name": "Roll 38 × 25 mm", "page": (38, 25), "label": (38, 25), "cols": 1, "rows": 1, "left": 0, "top": 0, "px": 38, "py": 25},
    "r50x30": {"name": "Roll 50 × 30 mm", "page": (50, 30), "label": (50, 30), "cols": 1, "rows": 1, "left": 0, "top": 0, "px": 50, "py": 30},
    "r2x38x25": {"name": "Roll 2 across, 38 × 25 mm each", "page": (80, 25), "label": (38, 25), "cols": 2, "rows": 1, "left": 1, "top": 0, "px": 40, "py": 25},
    "a4_65": {"name": "A4 sheet, 65 labels (38.1 × 21.2 mm)", "page": (210, 297), "label": (38.1, 21.2), "cols": 5, "rows": 13,
              "left": 4.65, "top": 10.7, "px": 40.64, "py": 21.2},
    "a4_24": {"name": "A4 sheet, 24 labels (63.5 × 33.9 mm)", "page": (210, 297), "label": (63.5, 33.9), "cols": 3, "rows": 8,
              "left": 7.2, "top": 12.9, "px": 66.04, "py": 33.9},
    "a4_14": {"name": "A4 sheet, 14 labels (99.1 × 38.1 mm)", "page": (210, 297), "label": (99.1, 38.1), "cols": 2, "rows": 7,
              "left": 4.65, "top": 15.15, "px": 101.6, "py": 38.1},
}
SHOW = {"shop": True, "name": True, "mrp": True, "price": True, "save": True, "barcode": True, "code": True, "unit": False, "packed": False}


def _load():
    try:
        with open(PATH) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def _save(d):
    tmp = PATH + ".tmp"
    with open(tmp, "w") as f:
        json.dump(d, f, indent=1)
    os.replace(tmp, PATH)


def _co(company):
    d = _load().get(company) or {}
    d.setdefault("mrp", {})
    d.setdefault("settings", {})
    return d


def settings(company):
    s = _co(company)["settings"]
    return {"size": s.get("size") if s.get("size") in SIZES else "r50x25",
            "show": {k: bool(s.get("show", {}).get(k, v)) for k, v in SHOW.items()},
            "price_gst": s.get("price_gst", True) is not False, "shop": str(s.get("shop") or "")[:60]}


def items(cid, company):
    """Stock items with what a label needs: unit, group, the item's barcode (the first linked one), the MRP typed
    here, and a selling price (the last rate it was sold at in Tally, or Tally's stock rate), before and with GST."""
    import invoice
    fm = invoice.form(cid, "sales")
    with store.conn() as c:
        group = {r["name"]: r["parent"] or "" for r in c.execute("SELECT name, parent FROM stock WHERE company_id=?", (cid,))}
    mrp = _co(company)["mrp"]
    code_of = {}
    for code, item in barcodes.codes(company).items():
        code_of.setdefault(item, code)
    out = []
    for it in fm["items"]:
        r = it.get("rate") or 0
        g = it.get("gst") or 0
        out.append({"name": it["name"], "unit": it.get("unit") or "", "group": group.get(it["name"], ""), "code": code_of.get(it["name"], ""),
                    "mrp": mrp.get(it["name"]), "rate": round(r, 2), "gst": g, "price": round(r * (1 + g / 100), 2) if r else 0,
                    "in_hand": it.get("in_hand")})
    out.sort(key=lambda x: x["name"].lower())
    return {"items": out, "sizes": [{"key": k, "name": v["name"], "sheet": v["page"][0] == 210} for k, v in SIZES.items()],
            "settings": settings(company)}


def set_mrp(company, item, mrp):
    with _lock:
        d = _load()
        co = d.setdefault(company, {})
        m = co.setdefault("mrp", {})
        if mrp in (None, "", 0, "0"):
            m.pop(item, None)
        else:
            try:
                v = round(float(str(mrp).replace(",", "")), 2)
            except ValueError:
                raise ValueError("Type the MRP as a number.")
            if v <= 0:
                raise ValueError("The MRP should be more than zero.")
            m[item] = v
        _save(d)


def new_codes(company, names):
    """Gives each item without a barcode a new 12-digit code starting with 2 (the range shops use for their own
    codes, so it never clashes with a maker's barcode), linked in Bahi so scanning finds the item."""
    have = barcodes.codes(company)
    has_item = set(have.values())
    used = set(have)
    made = {}
    n = int(time.time()) % 10 ** 6 * 10 ** 4
    for name in names:
        if name in has_item or name in made:
            continue
        while True:
            n += 1
            code = "2" + str(n % 10 ** 11).zfill(11)
            if code not in used:
                break
        barcodes.add(company, code, name)
        used.add(code)
        made[name] = code
    return made


def make_job(cid, company, data):
    """Saves the label settings and holds what to print for a moment, so the PDF can be opened by a plain link (the
    Android app and browsers open PDFs that way)."""
    size = data.get("size") if data.get("size") in SIZES else "r50x25"
    show = {k: bool((data.get("show") or {}).get(k, v)) for k, v in SHOW.items()}
    lines = []
    for x in (data.get("items") or [])[:500]:
        try:
            copies = max(0, min(int(x.get("copies") or 1), 500))
        except ValueError:
            copies = 1
        if not copies or not str(x.get("name") or "").strip():
            continue

        def money(v):
            try:
                v = float(str(v).replace(",", ""))
                return round(v, 2) if v > 0 else None
            except (TypeError, ValueError):
                return None
        lines.append({"name": str(x["name"])[:120], "code": str(x.get("code") or "").strip()[:64], "unit": str(x.get("unit") or "")[:20],
                      "mrp": money(x.get("mrp")), "price": money(x.get("price")), "copies": copies})
    if not lines:
        raise ValueError("Pick at least one item to print.")
    if sum(x["copies"] for x in lines) > 3000:
        raise ValueError("That's more than 3,000 labels at once. Print them in parts.")
    try:
        skip = max(0, min(int(data.get("skip") or 0), 200))
    except ValueError:
        skip = 0
    st = {"size": size, "show": show, "price_gst": data.get("price_gst", True) is not False, "shop": str(data.get("shop") or "").strip()[:60]}
    with _lock:
        d = _load()
        d.setdefault(company, {}).setdefault("mrp", {})
        d[company]["settings"] = st
        _save(d)
    now = time.time()
    for k in [k for k, v in _jobs.items() if now - v[0] > 3600]:
        _jobs.pop(k, None)
    tok = uuid.uuid4().hex
    _jobs[tok] = (now, cid, {**st, "items": lines, "skip": skip, "packed_on": str(data.get("packed_on") or "")[:10]})
    return tok


def job(tok, cid):
    j = _jobs.get(tok or "")
    if not j or j[1] != cid:
        return None
    return j[2]
