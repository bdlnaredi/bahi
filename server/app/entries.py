"""Receipts, payments and sales orders made on the phone. They wait here until the Tally PC agent
puts them into Tally (on its next run). Staff entries wait for the owner's approval first."""
import re
import json
import os
import sqlite3
import time
import uuid
from datetime import date
from xml.sax.saxutils import escape as _esc


def escape(t):
    return _esc(str(t), {'"': "&quot;", "'": "&apos;"})

import invoice
import store

DATA_DIR = os.environ.get("DATA_DIR", "/data")
DB = os.path.join(DATA_DIR, "entries.db")
KINDS = {"receipt": "Receipt", "payment": "Payment", "order": "Sales Order", "journal": "Journal", "contra": "Contra",
         "sales": "Sales", "purchase": "Purchase", "stockitem": "Stock Item", "credit": "Credit Note", "debit": "Debit Note",
         "dnote": "Delivery Note", "rnote": "Receipt Note", "porder": "Purchase Order", "sjournal": "Stock Journal",
         "party": "Party"}
PERM = {"receipt": "e_receipt", "payment": "e_payment", "order": "e_order", "journal": "e_journal", "contra": "e_contra",
        "sales": "e_sales", "purchase": "e_purchase", "stockitem": "e_item", "credit": "e_sales", "debit": "e_purchase",
        "dnote": "e_sales", "rnote": "e_purchase", "porder": "e_purchase", "sjournal": "e_stock", "party": "e_party"}
MASTERS = ("stockitem", "party")       # these make a new master in Tally, not a voucher
# Tally's names for the states (and the first two digits of a GSTIN in each)
STATES = {"01": "Jammu & Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand",
          "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
          "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya",
          "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh",
          "24": "Gujarat", "26": "Dadra & Nagar Haveli and Daman & Diu", "27": "Maharashtra", "29": "Karnataka", "30": "Goa",
          "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman & Nicobar Islands",
          "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh"}
SLABS = [0, 0.1, 0.25, 1.5, 3, 5, 12, 18, 28, 40]
RESEND_AFTER = 15 * 60       # an entry handed to the agent but never reported back is offered again


def conn():
    c = sqlite3.connect(DB, check_same_thread=False)
    c.row_factory = sqlite3.Row
    c.execute("""CREATE TABLE IF NOT EXISTS entry(id INTEGER PRIMARY KEY, uid TEXT, company TEXT, kind TEXT, data TEXT,
        status TEXT, by TEXT, created REAL, approved_by TEXT, sent REAL, done REAL, error TEXT, tries INT DEFAULT 0)""")
    c.execute("CREATE INDEX IF NOT EXISTS ix_entry_uid ON entry(uid)")
    return c


def _row(r):
    d = dict(r)
    d["data"] = json.loads(d["data"])
    return d


# ---------------------------------------------------------------- voucher numbers
NUMBERED = ("receipt", "payment", "contra", "journal")      # accounting entries that get a voucher number box


def next_numbers(cid, vtypes):
    """The next voucher number for each voucher type: the latest voucher's number in Tally plus one, like Tally's own
    numbering, skipping numbers already used this financial year in Tally or held by entries made in Bahi that haven't
    reached Tally yet (so two entries waiting for the sync don't get the same number). Empty when Tally's numbers have
    no digits."""
    co = next((c["name"] for c in store.companies() if c["id"] == cid), "")
    waiting = {}
    with conn() as c:
        for r in c.execute("""SELECT data FROM entry WHERE company=? AND status IN ('approval','queued','sending','done')
                              AND created>?""", (co, time.time() - 45 * 86400)):
            d = json.loads(r["data"])
            if d.get("number") and d.get("vtype") in vtypes:
                waiting.setdefault(d["vtype"], set()).add(str(d["number"]))
    out = {}
    with store.conn() as c:
        for vt in vtypes:
            r = c.execute("SELECT number, date FROM voucher WHERE company_id=? AND vtype=? AND number<>'' ORDER BY date DESC, id DESC LIMIT 1",
                          (cid, vt)).fetchone()
            nxt = invoice._next_number(r["number"]) if r else ""
            if not nxt:
                out[vt] = ""
                continue
            y = int(r["date"][:4]) if int(r["date"][5:7]) >= 4 else int(r["date"][:4]) - 1
            used = {x["number"] for x in c.execute("SELECT number FROM voucher WHERE company_id=? AND vtype=? AND date>=?",
                                                   (cid, vt, f"{y}-04-01"))} | waiting.get(vt, set())
            for _ in range(1000):
                if nxt not in used:
                    break
                nxt = invoice._next_number(nxt)
            out[vt] = nxt
    return out


def _check_number(cid, vtype, number, day):
    """A number Tally already has for this voucher type in the same financial year is refused."""
    y = int(day[:4]) if int(day[5:7]) >= 4 else int(day[:4]) - 1
    with store.conn() as c:
        r = c.execute("SELECT date FROM voucher WHERE company_id=? AND vtype=? AND number=? AND date BETWEEN ? AND ? LIMIT 1",
                      (cid, vtype, number, f"{y}-04-01", f"{y + 1}-03-31")).fetchone()
    if r:
        raise ValueError(f"{vtype} no. {number} is already in Tally (dated {r['date'][8:]}-{r['date'][5:7]}-{r['date'][:4]}). "
                         "Use another number, or leave it empty and Tally numbers it.")


# ---------------------------------------------------------------- form data
def form(cid, kind):
    if kind in invoice.INV:
        f = invoice.form(cid, kind)
        if any(f["next_number"].values()):
            f["next_number"] = next_numbers(cid, f["vtypes"])
        if kind in ("sales", "dnote"):
            import gstr
            st = gstr.einv_settings(cid)
            with store.conn() as c:
                found = c.execute("""SELECT COUNT(*) FROM voucher WHERE company_id=? AND extra LIKE '%"irn"%'""", (cid,)).fetchone()[0] > 0
            f["gst_rules"] = {"inter": st["inter"], "intra": st["intra"],
                              "einvoice": st["einvoice"] == "yes" or (st["einvoice"] == "auto" and found)}
        return f
    if kind == "party":
        with store.conn() as c:
            groups = [r["name"] for r in c.execute(
                """SELECT name FROM grp WHERE company_id=? AND (chain LIKE '%|Sundry Debtors|%' OR chain LIKE '%|Sundry Creditors|%')
                   ORDER BY name""", (cid,))]
            names = [r["name"] for r in c.execute("SELECT name FROM ledger WHERE company_id=?", (cid,))]
        return {"kind": kind, "groups": ["Sundry Debtors", "Sundry Creditors"] + [g for g in groups if g not in ("Sundry Debtors", "Sundry Creditors")],
                "states": sorted(set(STATES.values())), "codes": STATES, "ledgers": names, "vtypes": ["Party"],
                "today": date.today().isoformat()}
    if kind == "sjournal":
        f = invoice.form(cid, "sales")
        with store.conn() as c:
            vtypes = [r["name"] for r in c.execute("SELECT name FROM vtype WHERE company_id=? AND base='Stock Journal' ORDER BY name<>'Stock Journal', name",
                                                   (cid,))] or ["Stock Journal"]
            rates = {r["name"]: r["closing_rate"] for r in c.execute("SELECT name, closing_rate FROM stock WHERE company_id=?", (cid,))}
        items = [{"name": i["name"], "unit": i["unit"], "rate": round(rates.get(i["name"]) or i["rate"] or 0, 2), "in_hand": i["in_hand"],
                  "godown": i["godown"]} for i in f["items"]]
        return {"kind": kind, "vtypes": vtypes, "items": items, "godowns": f["godowns"], "today": f["today"]}
    if kind == "stockitem":
        with store.conn() as c:
            rows = c.execute("SELECT name, parent, unit FROM stock WHERE company_id=?", (cid,)).fetchall()
        groups = sorted({r["parent"] for r in rows if r["parent"]} - {"Primary"}, key=str.lower)
        units = sorted({r["unit"] for r in rows if r["unit"]}, key=lambda u: (-sum(1 for r in rows if r["unit"] == u), u.lower()))
        return {"kind": kind, "groups": ["Primary"] + groups, "units": units, "slabs": SLABS, "items": [r["name"] for r in rows],
                "vtypes": ["Stock Item"], "today": date.today().isoformat()}
    with store.conn() as c:
        base = KINDS[kind]
        vtypes = [r["name"] for r in c.execute("SELECT name FROM vtype WHERE company_id=? AND base=? ORDER BY name<>?, name",
                                               (cid, base, base))] or [base]
        cash_bank = [r["name"] for r in c.execute(
            """SELECT name FROM ledger WHERE company_id=? AND (chain LIKE '%|Cash-in-Hand|%' OR chain LIKE '%|Bank Accounts|%'
               OR chain LIKE '%|Bank OD A/c|%') ORDER BY chain LIKE '%|Cash-in-Hand|%' DESC, name""", (cid,))]
        if kind in ("order", "porder"):
            grp_ = "%|Sundry Debtors|%" if kind == "order" else "%|Sundry Creditors|%"
            parties = [r["name"] for r in c.execute(
                "SELECT name FROM ledger WHERE company_id=? AND chain LIKE ? ORDER BY name", (cid, grp_))]
        else:
            first = "Sundry Debtors" if kind == "receipt" else "Sundry Creditors"
            parties = [r["name"] for r in c.execute(
                f"""SELECT name FROM ledger WHERE company_id=? AND NOT (chain LIKE '%|Cash-in-Hand|%' OR chain LIKE '%|Bank Accounts|%'
                    OR chain LIKE '%|Bank OD A/c|%') ORDER BY chain LIKE ? DESC, name""", (cid, f"%|{first}|%"))]
        out = {"kind": kind, "vtypes": vtypes, "accounts": cash_bank, "parties": parties, "today": date.today().isoformat()}
        if kind in NUMBERED:
            out["next_number"] = next_numbers(cid, vtypes)
        if kind == "journal":
            out["ledgers"] = [r["name"] for r in c.execute("SELECT name FROM ledger WHERE company_id=? ORDER BY name", (cid,))]
        if kind in ("order", "porder"):
            # each item's last selling (or buying) rate, else its stock rate
            last = {r["item"]: r["rate"] for r in c.execute(
                """SELECT vi.item, vi.rate FROM vitem vi JOIN voucher v ON v.id=vi.voucher_id
                   WHERE v.company_id=? AND v.base=? ORDER BY v.date""", (cid, "Sales" if kind == "order" else "Purchase"))}
            out["items"] = [{"name": r["name"], "unit": r["unit"], "rate": round(last.get(r["name"]) or r["closing_rate"] or 0, 2),
                             "in_hand": r["closing_qty"]}
                            for r in c.execute("SELECT name, unit, closing_rate, closing_qty FROM stock WHERE company_id=? ORDER BY name", (cid,))]
            out["sales_ledgers"] = [r["name"] for r in c.execute(
                """SELECT l.name, (SELECT COUNT(*) FROM vline vl WHERE vl.ledger=l.name) n FROM ledger l
                   WHERE l.company_id=? AND l.chain LIKE ? ORDER BY n DESC, l.name""",
                (cid, "%|Sales Accounts|%" if kind == "order" else "%|Purchase Accounts|%"))]
        return out


def party_bills(cid, name):
    with store.conn() as c:
        kind, bills = store.ledger_bills(c, cid, name)
    return {"kind": kind, "bills": [b for b in bills if b["amount"] > 0.5 and b["ref"] not in ("On account", "Advance / unadjusted")]}


# ---------------------------------------------------------------- checking and saving
def _num(x, what):
    try:
        v = round(float(x), 2)
    except (TypeError, ValueError):
        raise ValueError(f"Enter the {what}.")
    if v <= 0:
        raise ValueError(f"The {what} must be more than zero.")
    return v


def clean_item(cid, d):
    """A new stock item for Tally: name, group and unit as Tally has them; HSN and GST rate if given."""
    f = form(cid, "stockitem")
    name = re.sub(r"\s+", " ", str(d.get("name") or "")).strip()
    if not name or len(name) > 100:
        raise ValueError("Enter the item's name (up to 100 letters).")
    if name.lower() in {x.lower() for x in f["items"]}:
        raise ValueError(f"{name} is already a stock item in Tally.")
    with conn() as c:          # also not waiting to go in already
        for r in c.execute("SELECT data FROM entry WHERE company=(SELECT ?) AND kind='stockitem' AND status IN ('approval','queued','sending')",
                           (next((x["name"] for x in store.companies() if x["id"] == cid), ""),)):
            if json.loads(r["data"]).get("name", "").lower() == name.lower():
                raise ValueError(f"{name} is already waiting to go into Tally.")
    group = str(d.get("group") or "Primary")
    if group not in f["groups"]:
        raise ValueError("Pick a stock group from the list.")
    unit = str(d.get("unit") or "").strip()
    if unit not in f["units"]:
        raise ValueError("Pick a unit Tally already has (new units are made in Tally).")
    hsn = re.sub(r"\s", "", str(d.get("hsn") or ""))
    if hsn and not re.fullmatch(r"\d{4,8}", hsn):
        raise ValueError("The HSN code is 4 to 8 digits.")
    gst = d.get("gst")
    gst = None if gst in (None, "", "none") else float(gst)
    if gst is not None and gst not in SLABS:
        raise ValueError("Pick a GST rate from the list.")
    alias = re.sub(r"\s+", " ", str(d.get("alias") or "")).strip()[:100]
    barcode = str(d.get("barcode") or "").strip()[:64]
    return {"name": name, "alias": alias, "group": group, "unit": unit, "hsn": hsn, "gst": gst, "barcode": barcode,
            "vtype": "Stock Item", "party": name, "amount": 0, "date": date.today().isoformat(), "narration": ""}


def clean_party(cid, d):
    """A new customer or supplier ledger for Tally: under Sundry Debtors or Sundry Creditors (or a group inside them)."""
    f = form(cid, "party")
    name = re.sub(r"\s+", " ", str(d.get("name") or "")).strip()
    if not name or len(name) > 100:
        raise ValueError("Enter the party's name (up to 100 letters).")
    if name.lower() in {x.lower() for x in f["ledgers"]}:
        raise ValueError(f"{name} is already a ledger in Tally.")
    co = next((x["name"] for x in store.companies() if x["id"] == cid), "")
    with conn() as c:
        for r in c.execute("SELECT data FROM entry WHERE company=? AND kind='party' AND status IN ('approval','queued','sending')", (co,)):
            if json.loads(r["data"]).get("name", "").lower() == name.lower():
                raise ValueError(f"{name} is already waiting to go into Tally.")
    group = str(d.get("group") or "")
    if group not in f["groups"]:
        raise ValueError("Pick Sundry Debtors (customer) or Sundry Creditors (supplier).")
    gstin = re.sub(r"\s", "", str(d.get("gstin") or "")).upper()
    if gstin and not re.fullmatch(r"\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]", gstin):
        raise ValueError("That GSTIN doesn't look right: it is 15 letters and digits, like 08ABCDE1234F1Z5.")
    state = str(d.get("state") or "").strip()
    if gstin and gstin[:2] in STATES:
        state = STATES[gstin[:2]]             # the GSTIN says which state
    if state and state not in f["states"]:
        raise ValueError("Pick the state from the list.")
    mobile = re.sub(r"[\s-]", "", str(d.get("mobile") or ""))
    if mobile and not re.fullmatch(r"(\+?91)?\d{10}", mobile):
        raise ValueError("Enter a 10-digit mobile number.")
    email = str(d.get("email") or "").strip()[:100]
    if email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise ValueError("That email address doesn't look right.")
    pincode = str(d.get("pincode") or "").strip()
    if pincode and not re.fullmatch(r"\d{6}", pincode):
        raise ValueError("The PIN code is 6 digits.")
    address = [ln.strip()[:100] for ln in str(d.get("address") or "").splitlines() if ln.strip()][:4]
    days = str(d.get("credit_days") or "").strip()
    if days and not (days.isdigit() and int(days) <= 999):
        raise ValueError("Credit days is a number of days.")
    return {"name": name, "group": group, "gstin": gstin, "state": state, "mobile": mobile, "email": email,
            "pincode": pincode, "address": address, "credit_days": int(days) if days else None,
            "vtype": "Party", "party": name, "amount": 0, "date": date.today().isoformat(), "narration": ""}


def clean(cid, kind, d):
    if kind not in KINDS:
        raise ValueError("Unknown entry type.")
    if kind == "stockitem":
        return clean_item(cid, d)
    if kind == "party":
        return clean_party(cid, d)
    f = form(cid, kind)
    day = str(d.get("date") or "")
    try:
        date.fromisoformat(day)
    except ValueError:
        raise ValueError("Pick a date.")
    vtype = d.get("vtype") or f["vtypes"][0]
    if vtype not in f["vtypes"]:
        raise ValueError("Pick a voucher type.")
    narration = str(d.get("narration") or "").strip()[:500]
    number = str(d.get("number") or "").strip()[:40] if kind in NUMBERED else ""
    if number:
        _check_number(cid, vtype, number, day)
    if kind in invoice.INV:
        out = invoice.clean(cid, kind, d, f, _num, lambda p: party_bills(cid, p)["bills"])
        out.update({"date": day, "vtype": vtype, "narration": narration})
        return out
    if kind == "journal":
        lines = []
        for ln in d.get("lines") or []:
            name = str(ln.get("ledger") or "").strip()
            if not name:
                continue
            if name not in f["ledgers"]:
                raise ValueError(f"{name} isn't a ledger in Tally.")
            side = ln.get("side")
            if side not in ("dr", "cr"):
                raise ValueError(f"Pick Dr or Cr for {name}.")
            lines.append({"ledger": name, "side": side, "amount": _num(ln.get("amount"), f"amount for {name}")})
        dr = round(sum(x["amount"] for x in lines if x["side"] == "dr"), 2)
        cr = round(sum(x["amount"] for x in lines if x["side"] == "cr"), 2)
        if not any(x["side"] == "dr" for x in lines) or not any(x["side"] == "cr" for x in lines):
            raise ValueError("A journal needs at least one Dr line and one Cr line.")
        if abs(dr - cr) > 0.005:
            raise ValueError(f"Dr ({dr:.2f}) and Cr ({cr:.2f}) must be equal.")
        return {"date": day, "vtype": vtype, "party": next(x["ledger"] for x in lines if x["side"] == "dr"),
                "narration": narration, "lines": lines, "amount": dr, "number": number}
    if kind == "sjournal":
        known = {i["name"]: i for i in f["items"]}
        sides = {}
        for side in ("out", "in"):
            rows = []
            for it in d.get(side) or []:
                name = str(it.get("item") or "").strip()
                if not name:
                    continue
                if name not in known:
                    raise ValueError(f"{name} isn't a stock item in Tally.")
                q = _num(it.get("qty"), f"quantity of {name}")
                try:
                    r = round(float(it.get("rate") or 0), 2)
                except ValueError:
                    raise ValueError(f"Enter the rate of {name}.")
                if r < 0:
                    raise ValueError(f"The rate of {name} can't be below zero.")
                gd = str(it.get("godown") or known[name]["godown"])
                if gd not in f["godowns"]:
                    raise ValueError(f"Pick a godown for {name}.")
                rows.append({"item": name, "unit": known[name]["unit"], "qty": q, "rate": r, "amount": round(q * r, 2), "godown": gd})
            sides[side] = rows
        if not sides["out"] and not sides["in"]:
            raise ValueError("Add at least one item going out or coming in.")
        first = (sides["out"] or sides["in"])[0]["item"]
        return {"date": day, "vtype": vtype, "party": first, "narration": narration, "out": sides["out"], "in": sides["in"],
                "amount": round(sum(x["amount"] for x in sides["in"] or sides["out"]), 2)}
    if kind == "contra":
        src, dst = str(d.get("account") or ""), str(d.get("to") or "")
        if src not in f["accounts"] or dst not in f["accounts"]:
            raise ValueError("Pick both cash or bank accounts.")
        if src == dst:
            raise ValueError("Pick two different accounts.")
        return {"date": day, "vtype": vtype, "party": dst, "account": src, "to": dst, "narration": narration,
                "amount": _num(d.get("amount"), "amount"), "bills": [], "number": number}
    party = str(d.get("party") or "")
    if party not in f["parties"]:
        raise ValueError("Pick a party from the list.")
    out = {"date": day, "vtype": vtype, "party": party, "narration": narration}
    if kind in ("order", "porder"):
        items = []
        known = {i["name"]: i for i in f["items"]}
        for it in d.get("items") or []:
            if not it.get("item"):
                continue
            if it["item"] not in known:
                raise ValueError(f"{it['item']} isn't a stock item in Tally.")
            q = _num(it.get("qty"), f"quantity of {it['item']}")
            r = _num(it.get("rate"), f"rate of {it['item']}")
            items.append({"item": it["item"], "unit": known[it["item"]]["unit"], "qty": q, "rate": r, "amount": round(q * r, 2)})
        if not items:
            raise ValueError("Add at least one item.")
        sl = d.get("sales_ledger") or (f["sales_ledgers"][0] if f["sales_ledgers"] else "")
        if sl not in f["sales_ledgers"]:
            raise ValueError("Pick a sales ledger." if kind == "order" else "Pick a purchase ledger.")
        due = str(d.get("due") or "")
        if due:
            date.fromisoformat(due)
        out.update(items=items, sales_ledger=sl, due=due, amount=round(sum(i["amount"] for i in items), 2))
    else:
        acc = str(d.get("account") or "")
        if acc not in f["accounts"]:
            raise ValueError("Pick the cash or bank account.")
        amount = _num(d.get("amount"), "amount")
        bills = []
        if d.get("bills"):
            pend = {b["ref"]: b for b in party_bills(cid, party)["bills"]}
            for b in d["bills"]:
                if b.get("ref") not in pend:
                    raise ValueError(f"Bill {b.get('ref')} is not pending for {party}.")
                bills.append({"ref": b["ref"], "amount": _num(b.get("amount"), f"amount against {b['ref']}")})
            if sum(b["amount"] for b in bills) > amount + 0.005:
                raise ValueError("The bills add up to more than the amount.")
        out.update(account=acc, amount=amount, bills=bills, number=number)
    return out


def create(cid, kind, data, user):
    co = next((x for x in store.companies() if x["id"] == cid), None)
    if not co:
        raise ValueError("Company not found.")
    # an entry made on the phone without internet carries its own id: sent twice (the answer lost on the way back),
    # it is still only one entry
    uid = str(data.get("client_id") or "")
    if re.fullmatch(r"[0-9a-f]{32}", uid):
        with conn() as c:
            had = c.execute("SELECT id FROM entry WHERE uid=?", (uid,)).fetchone()
        if had:
            return get(had["id"])
    else:
        uid = uuid.uuid4().hex
    d = clean(cid, kind, data)
    ph = str(data.get("photo") or "")
    if re.match(r"^[0-9a-f]{32}$", ph) and os.path.exists(photo_path(ph)):
        d["photo"] = ph                       # the bill's photo, kept in Bahi for whoever approves (not sent to Tally)
    direct = user["owner"] or "e_direct" in user["perms"]
    with conn() as c:
        cur = c.execute("""INSERT INTO entry(uid, company, kind, data, status, by, created, approved_by)
            VALUES(?,?,?,?,?,?,?,?)""", (uid, co["name"], kind, json.dumps(d),
                                         "queued" if direct else "approval", user["name"] or "Owner", time.time(),
                                         (user["name"] or "Owner") if direct else ""))
        new_id = cur.lastrowid
    if kind == "stockitem" and d.get("barcode"):
        try:
            import barcodes
            barcodes.add(co["name"], d["barcode"], d["name"])
        except ValueError:
            pass
    return get(new_id)


PHOTOS = os.path.join(os.environ.get("DATA_DIR", "/data"), "photos")


def photo_path(pid):
    return os.path.join(PHOTOS, f"{pid}.jpg")


def save_photo(raw):
    """A bill photo from the phone (already made small there): kept as a JPEG under a random name."""
    if not raw or len(raw) > 6 * 1024 * 1024:
        raise ValueError("The photo is too large.")
    if raw[:3] != b"\xff\xd8\xff" and raw[:8] != b"\x89PNG\r\n\x1a\n" and raw[8:12] != b"WEBP":
        raise ValueError("That isn't a photo.")
    os.makedirs(PHOTOS, exist_ok=True)
    pid = uuid.uuid4().hex
    with open(photo_path(pid), "wb") as f:
        f.write(raw)
    return pid


def get(eid):
    with conn() as c:
        r = c.execute("SELECT * FROM entry WHERE id=?", (eid,)).fetchone()
        return _row(r) if r else None


def listing(company, user, limit=100):
    with conn() as c:
        if user["owner"]:
            rows = c.execute("SELECT * FROM entry WHERE company=? ORDER BY id DESC LIMIT ?", (company, limit))
        else:
            rows = c.execute("SELECT * FROM entry WHERE company=? AND by=? ORDER BY id DESC LIMIT ?", (company, user["name"], limit))
        return [_row(r) for r in rows]


def with_vouchers(cid, items):
    """Each entry that's in Tally, with the voucher it became (once the Tally PC has synced it back): found by the
    entry's number in the narration (Bahi #12), or, for older entries, by the phone mark, date, party and amount."""
    with store.conn() as c:
        for e in items:
            e["voucher_id"] = None
            if e["status"] != "done" or e["kind"] in MASTERS:
                continue
            d = e["data"]
            r = c.execute("SELECT id FROM voucher WHERE company_id=? AND narration LIKE ? ORDER BY id DESC LIMIT 1",
                          (cid, f"%Bahi #{e['id']})%")).fetchone()
            if not r:
                r = c.execute("""SELECT id FROM voucher WHERE company_id=? AND date=? AND party=? AND narration LIKE ?
                    ORDER BY ABS(ABS(amount) - ?) LIMIT 1""", (cid, d.get("date"), d.get("party"), f"%{store.APP_MARK}%",
                                                               abs(float(d.get("amount") or 0)))).fetchone()
            e["voucher_id"] = r["id"] if r else None
    return items


def action(eid, what, user):
    e = get(eid)
    if not e:
        raise ValueError("Entry not found.")
    mine = (e["by"] == (user["name"] or "Owner"))
    with conn() as c:
        if what == "approve" and user["owner"] and e["status"] == "approval":
            c.execute("UPDATE entry SET status='queued', approved_by='Owner' WHERE id=?", (eid,))
        elif what == "reject" and user["owner"] and e["status"] == "approval":
            c.execute("UPDATE entry SET status='rejected' WHERE id=?", (eid,))
        elif what == "cancel" and (user["owner"] or mine) and e["status"] in ("approval", "queued", "failed"):
            c.execute("UPDATE entry SET status='cancelled' WHERE id=?", (eid,))
        elif what == "retry" and (user["owner"] or mine) and e["status"] == "failed":
            direct = user["owner"] or "e_direct" in user["perms"]
            c.execute("UPDATE entry SET status=?, error='' WHERE id=?", ("queued" if direct else "approval", eid))
        else:
            raise ValueError("That can't be done to this entry now.")
    return get(eid)


def pending_count(company):
    with conn() as c:
        return c.execute("SELECT COUNT(*) n FROM entry WHERE company=? AND status='approval'", (company,)).fetchone()["n"]


# ---------------------------------------------------------------- for the Tally PC agent
def _amt(x):
    return f"{x:.2f}"


def _d(iso):
    return iso.replace("-", "")


def item_xml(e):
    """A new stock item, created in Tally (never an existing one changed: Tally refuses a name it already has)."""
    d = e["data"]
    co = escape(e["company"])
    names = f"<NAME>{escape(d['name'])}</NAME>" + (f"<NAME>{escape(d['alias'])}</NAME>" if d.get("alias") else "")
    gst = ""
    if d.get("hsn") or d.get("gst") is not None:
        rates = ""
        if d.get("gst") is not None:
            g = d["gst"]
            rates = "".join(f"<RATEDETAILS.LIST><GSTRATEDUTYHEAD>{h}</GSTRATEDUTYHEAD><GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>"
                            f"<GSTRATE>{r:g}</GSTRATE></RATEDETAILS.LIST>"
                            for h, r in (("CGST", g / 2), ("SGST/UTGST", g / 2), ("IGST", g)))
        gst = ("<GSTAPPLICABLE>&#4; Applicable</GSTAPPLICABLE><GSTTYPEOFSUPPLY>Goods</GSTTYPEOFSUPPLY>"
               "<GSTDETAILS.LIST><APPLICABLEFROM>20170701</APPLICABLEFROM><CALCULATIONTYPE>On Value</CALCULATIONTYPE>"
               + (f"<HSNCODE>{escape(d['hsn'])}</HSNCODE>" if d.get("hsn") else "")
               + (f"<TAXABILITY>{'Exempt' if d.get('gst') == 0 else 'Taxable'}</TAXABILITY>" if d.get("gst") is not None else "")
               + (f"<STATEWISEDETAILS.LIST><STATENAME>&#4; Any</STATENAME>{rates}</STATEWISEDETAILS.LIST>" if rates else "")
               + "</GSTDETAILS.LIST>")
    return (f'<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA>'
            f'<REQUESTDESC><REPORTNAME>All Masters</REPORTNAME><STATICVARIABLES><SVCURRENTCOMPANY>{co}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC>'
            f'<REQUESTDATA><TALLYMESSAGE xmlns:UDF="TallyUDF"><STOCKITEM NAME="{escape(d["name"])}" ACTION="Create">'
            f'<NAME.LIST>{names}</NAME.LIST><PARENT>{escape(d["group"]) if d["group"] != "Primary" else ""}</PARENT>'
            f'<BASEUNITS>{escape(d["unit"])}</BASEUNITS>{gst}</STOCKITEM></TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>')


def party_xml(e):
    """A new party ledger, created in Tally (never an existing one changed: Tally refuses a name it already has)."""
    d = e["data"]
    co = escape(e["company"])
    x = (f'<NAME.LIST><NAME>{escape(d["name"])}</NAME></NAME.LIST><PARENT>{escape(d["group"])}</PARENT>'
         f'<ISBILLWISEON>Yes</ISBILLWISEON><MAILINGNAME>{escape(d["name"])}</MAILINGNAME>')
    if d.get("address"):
        x += '<ADDRESS.LIST TYPE="String">' + "".join(f"<ADDRESS>{escape(a)}</ADDRESS>" for a in d["address"]) + "</ADDRESS.LIST>"
    if d.get("state"):
        x += f'<LEDSTATENAME>{escape(d["state"])}</LEDSTATENAME>'
    x += "<COUNTRYNAME>India</COUNTRYNAME>"
    if d.get("pincode"):
        x += f'<PINCODE>{escape(d["pincode"])}</PINCODE>'
    if d.get("mobile"):
        x += f'<LEDGERMOBILE>{escape(d["mobile"])}</LEDGERMOBILE>'
    if d.get("email"):
        x += f'<EMAIL>{escape(d["email"])}</EMAIL>'
    if d.get("gstin"):
        x += f'<GSTREGISTRATIONTYPE>Regular</GSTREGISTRATIONTYPE><PARTYGSTIN>{escape(d["gstin"])}</PARTYGSTIN>'
    if d.get("credit_days"):
        x += f'<BILLCREDITPERIOD>{d["credit_days"]} Days</BILLCREDITPERIOD>'
    return (f'<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA>'
            f'<REQUESTDESC><REPORTNAME>All Masters</REPORTNAME><STATICVARIABLES><SVCURRENTCOMPANY>{co}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC>'
            f'<REQUESTDATA><TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="{escape(d["name"])}" ACTION="Create">{x}</LEDGER>'
            f'</TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>')


def build_xml(e):
    if e["kind"] == "stockitem":
        return item_xml(e)
    if e["kind"] == "party":
        return party_xml(e)
    d = e["data"]
    co = escape(e["company"])
    vt = escape(d["vtype"])
    who = "owner" if e["by"] == "Owner" else e["by"]
    nar = escape((d.get("narration") + " " if d.get("narration") else "") + f"(entered on phone by {who}, Bahi #{e['id']})")
    inv = e["kind"] in ("order", "porder") or e["kind"] in invoice.INV
    sj = e["kind"] == "sjournal"
    view = "Consumption Voucher View" if sj else "Invoice Voucher View" if inv else "Accounting Voucher View"
    head = (f'<VOUCHER VCHTYPE="{vt}" ACTION="Create" OBJVIEW="{view}">'
            f'<DATE>{_d(d["date"])}</DATE><EFFECTIVEDATE>{_d(d["date"])}</EFFECTIVEDATE><VOUCHERTYPENAME>{vt}</VOUCHERTYPENAME>'
            + ("" if sj else f'<PARTYLEDGERNAME>{escape(d["party"])}</PARTYLEDGERNAME><PARTYNAME>{escape(d["party"])}</PARTYNAME>')
            + f'<NARRATION>{nar}</NARRATION>')
    if e["kind"] in NUMBERED and d.get("number"):
        head += f'<VOUCHERNUMBER>{escape(d["number"])}</VOUCHERNUMBER>'
    body = ""
    if e["kind"] in invoice.INV:
        h_, body = invoice.body_xml(e)
        head += h_
    def line(ledger, debit, amount, party=False):
        # Tally XML: a debit is a negative amount with ISDEEMEDPOSITIVE Yes
        return (f'<ALLLEDGERENTRIES.LIST><LEDGERNAME>{escape(ledger)}</LEDGERNAME>'
                f'<ISDEEMEDPOSITIVE>{"Yes" if debit else "No"}</ISDEEMEDPOSITIVE>'
                + ('<ISPARTYLEDGER>Yes</ISPARTYLEDGER>' if party else '')
                + f'<AMOUNT>{_amt(-amount if debit else amount)}</AMOUNT></ALLLEDGERENTRIES.LIST>')
    if e["kind"] in invoice.INV:
        pass                                   # built above
    elif sj:
        # items going out (source) are credited at their value, items coming in (destination) debited
        head += "<PERSISTEDVIEW>Consumption Voucher View</PERSISTEDVIEW>"
        for tag, rows, debit in (("INVENTORYENTRIESOUT.LIST", d["out"], False), ("INVENTORYENTRIESIN.LIST", d["in"], True)):
            for it in rows:
                q = f' {it["qty"]:g} {escape(it["unit"])}'
                a = _amt(-it["amount"] if debit else it["amount"])
                body += (f'<{tag}><STOCKITEMNAME>{escape(it["item"])}</STOCKITEMNAME><ISDEEMEDPOSITIVE>{"Yes" if debit else "No"}</ISDEEMEDPOSITIVE>'
                         f'<RATE>{it["rate"]:.2f}/{escape(it["unit"])}</RATE><AMOUNT>{a}</AMOUNT><ACTUALQTY>{q}</ACTUALQTY><BILLEDQTY>{q}</BILLEDQTY>'
                         f'<BATCHALLOCATIONS.LIST><GODOWNNAME>{escape(it["godown"])}</GODOWNNAME><BATCHNAME>Primary Batch</BATCHNAME>'
                         f'<AMOUNT>{a}</AMOUNT><ACTUALQTY>{q}</ACTUALQTY><BILLEDQTY>{q}</BILLEDQTY></BATCHALLOCATIONS.LIST></{tag}>')
    elif e["kind"] == "journal":
        for x in d["lines"]:
            body += line(x["ledger"], x["side"] == "dr", x["amount"])
    elif e["kind"] == "contra":
        body += line(d["to"], True, d["amount"]) + line(d["account"], False, d["amount"])
    elif e["kind"] in ("receipt", "payment"):
        rec = e["kind"] == "receipt"
        # Tally XML: a debit is a negative amount with ISDEEMEDPOSITIVE Yes
        p_amt, a_amt = (d["amount"], -d["amount"]) if rec else (-d["amount"], d["amount"])
        bills = ""
        if d["bills"]:
            sign = 1 if rec else -1
            for b in d["bills"]:
                bills += (f'<BILLALLOCATIONS.LIST><NAME>{escape(b["ref"])}</NAME><BILLTYPE>Agst Ref</BILLTYPE>'
                          f'<AMOUNT>{_amt(sign * b["amount"])}</AMOUNT></BILLALLOCATIONS.LIST>')
            rest = round(d["amount"] - sum(b["amount"] for b in d["bills"]), 2)
            if rest > 0.005:
                bills += (f'<BILLALLOCATIONS.LIST><NAME></NAME><BILLTYPE>On Account</BILLTYPE>'
                          f'<AMOUNT>{_amt(sign * rest)}</AMOUNT></BILLALLOCATIONS.LIST>')
        body += (f'<ALLLEDGERENTRIES.LIST><LEDGERNAME>{escape(d["party"])}</LEDGERNAME>'
                 f'<ISDEEMEDPOSITIVE>{"No" if rec else "Yes"}</ISDEEMEDPOSITIVE><ISPARTYLEDGER>Yes</ISPARTYLEDGER>'
                 f'<AMOUNT>{_amt(p_amt)}</AMOUNT>{bills}</ALLLEDGERENTRIES.LIST>'
                 f'<ALLLEDGERENTRIES.LIST><LEDGERNAME>{escape(d["account"])}</LEDGERNAME>'
                 f'<ISDEEMEDPOSITIVE>{"Yes" if rec else "No"}</ISDEEMEDPOSITIVE>'
                 f'<AMOUNT>{_amt(a_amt)}</AMOUNT></ALLLEDGERENTRIES.LIST>')
    else:
        order_no = f"PH-{e['id']}"
        head += f"<REFERENCE>{order_no}</REFERENCE><PERSISTEDVIEW>Invoice Voucher View</PERSISTEDVIEW><ISINVOICE>Yes</ISINVOICE>"
        due = d.get("due") or d["date"]
        due_t = date.fromisoformat(due).strftime("%-d-%b-%Y")
        so = e["kind"] == "order"             # a sales order debits the customer; a purchase order credits the supplier
        yes, no = ("Yes", "No") if so else ("No", "Yes")
        body += (f'<LEDGERENTRIES.LIST><LEDGERNAME>{escape(d["party"])}</LEDGERNAME><ISDEEMEDPOSITIVE>{yes}</ISDEEMEDPOSITIVE>'
                 f'<ISPARTYLEDGER>Yes</ISPARTYLEDGER><AMOUNT>{_amt(-d["amount"] if so else d["amount"])}</AMOUNT></LEDGERENTRIES.LIST>')
        for it in d["items"]:
            ia = _amt(it["amount"] if so else -it["amount"])
            q = f' {it["qty"]:g} {escape(it["unit"])}'
            body += (f'<ALLINVENTORYENTRIES.LIST><STOCKITEMNAME>{escape(it["item"])}</STOCKITEMNAME><ISDEEMEDPOSITIVE>{no}</ISDEEMEDPOSITIVE>'
                     f'<RATE>{it["rate"]:.2f}/{escape(it["unit"])}</RATE><AMOUNT>{ia}</AMOUNT>'
                     f'<ACTUALQTY>{q}</ACTUALQTY><BILLEDQTY>{q}</BILLEDQTY>'
                     f'<BATCHALLOCATIONS.LIST><GODOWNNAME>Main Location</GODOWNNAME><ORDERNO>{order_no}</ORDERNO>'
                     f'<ORDERDUEDATE P="{due_t}">{due_t}</ORDERDUEDATE><AMOUNT>{ia}</AMOUNT>'
                     f'<ACTUALQTY>{q}</ACTUALQTY><BILLEDQTY>{q}</BILLEDQTY></BATCHALLOCATIONS.LIST>'
                     f'<ACCOUNTINGALLOCATIONS.LIST><LEDGERNAME>{escape(d["sales_ledger"])}</LEDGERNAME><ISDEEMEDPOSITIVE>{no}</ISDEEMEDPOSITIVE>'
                     f'<AMOUNT>{ia}</AMOUNT></ACCOUNTINGALLOCATIONS.LIST></ALLINVENTORYENTRIES.LIST>')
    return ("<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC>"
            f"<REPORTNAME>Vouchers</REPORTNAME><STATICVARIABLES><SVCURRENTCOMPANY>{co}</SVCURRENTCOMPANY></STATICVARIABLES>"
            '</REQUESTDESC><REQUESTDATA><TALLYMESSAGE xmlns:UDF="TallyUDF">'
            + head + body + "</VOUCHER></TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>")


_UNSAFE = re.compile(r'<(GUID|REMOTEID|MASTERID|ALTERID|VOUCHERKEY|VCHKEY|ISDELETED|ISCANCELLED|IMPORTDUPS)[\s>]|REMOTEID\s*=|VCHKEY\s*='
                     r'|TAGNAME|TAGVALUE|<TDL|<DELETE|<ALTER|<CANCEL', re.I)


def safe_for_tally(xml):
    """Only new vouchers, new stock items or new party ledgers, never a change to or deletion of anything already in Tally
    (the Tally PC checks again)."""
    actions = re.findall(r'ACTION\s*=\s*"([^"]*)"', xml, re.I)
    objs = re.findall(r'<TALLYMESSAGE[^>]*>\s*<([A-Za-z.]+)', xml)
    if not (actions and all(a.lower() == "create" for a in actions) and objs) or _UNSAFE.search(xml):
        return False
    if "<REPORTNAME>Vouchers</REPORTNAME>" in xml:
        return all(o.upper() == "VOUCHER" for o in objs)
    if "<REPORTNAME>All Masters</REPORTNAME>" in xml:
        # new stock items, or new customer/supplier ledgers (a name Tally already has is refused by Tally itself)
        if re.search(r"<OPENINGBALANCE|<OPENINGVALUE", xml, re.I):
            return False
        return all(o.upper() in ("STOCKITEM", "LEDGER") for o in objs)
    return False


def outbox(company):
    """Entries ready for Tally. Marked as being sent, so two agent runs never both send one."""
    now = time.time()
    with conn() as c:
        rows = c.execute("""SELECT * FROM entry WHERE company=? AND (status='queued' OR (status='sending' AND sent < ?))
            ORDER BY id LIMIT 20""", (company, now - RESEND_AFTER)).fetchall()
        out = []
        for r in rows:
            e = _row(r)
            xml = build_xml(e)
            if not safe_for_tally(xml):
                c.execute("UPDATE entry SET status='failed', error=? WHERE id=?",
                          ("Not sent: it would have changed something already in Tally.", e["id"]))
                continue
            c.execute("UPDATE entry SET status='sending', sent=?, tries=tries+1 WHERE id=?", (now, e["id"]))
            out.append({"id": e["id"], "uid": e["uid"], "kind": e["kind"], "label": label(e), "xml": xml})
        return out


def result(eid, ok, error="", retry=False):
    with conn() as c:
        if ok:
            c.execute("UPDATE entry SET status='done', done=?, error='' WHERE id=?", (time.time(), eid))
        elif retry:     # Tally couldn't be reached: try again next run
            c.execute("UPDATE entry SET status='queued', error=? WHERE id=?", (error[:500], eid))
        else:
            c.execute("UPDATE entry SET status='failed', error=? WHERE id=?", (error[:500], eid))


def label(e):
    d = e["data"]
    if e["kind"] == "stockitem":
        return f"New stock item {d['name']}"
    if e["kind"] == "party":
        return f"New party {d['name']}"
    return f"{d['vtype']} {d['party']} {d['amount']:.2f}"
