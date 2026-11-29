"""Interest on party ledgers, worked out the way TallyPrime does, from the synced vouchers. Nothing is posted in Tally.

Two ways, as in Tally:
- on the balance ("Calculate interest transaction-by-transaction: No"): on the ledger's running balance, day by day;
- transaction by transaction: each bill (New Ref) earns interest on what is still outstanding against it, from the
  date chosen below, until it's settled (Agst Ref) or the "up to" date. Entries without a bill reference (On Account,
  Advance, or a voucher with no bill allocation) are each a transaction of their own. Settlements of bills from
  before the synced period reduce the opening balance.

Parameters (Tally's names): Rate; Per (30-day month, 365-day year, calendar month, calendar year); On (all balances,
debit balances only, credit balances only); Applicability (always, or past due date with grace days); Calculate from
(date of applicability, due date of invoice/ref, effective date of transaction); Include transaction date for amounts
added / deducted; Rounding.

Days: an amount added on day A counts from A (if its date is included) or from the next day; an amount deducted on
day D stops after D (if its date is included) or on D. With Tally's usual choice (added: no, deducted: yes) a bill of
1 Jan paid on 31 Jan earns 30 days. An amount still outstanding earns through the "up to" date.
Debit is positive: interest on a debit balance is receivable from the party (Dr), on a credit balance payable (Cr).
"""
import calendar
import json
import os
from datetime import date, timedelta

import store

FILE = os.path.join(os.environ.get("DATA_DIR", "/data"), "interest_parties.json")
PERS = ("365", "cyear", "30", "cmonth")          # 365-day year, calendar year, 30-day month, calendar month
ONS = ("all", "dr", "cr")
DEFAULT = {"on": False, "mode": "txn", "rate": 18.0, "per": "365", "bal": "dr", "applic": "past_due", "grace": 0,
           "calc_from": "due", "incl_added": False, "incl_deducted": True, "rounding": "none"}


# ---------------------------------------------------------------- settings
def _load():
    try:
        with open(FILE) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def _company(cid):
    return next((c["name"] for c in store.companies() if c["id"] == cid), "")


def general():
    """The setting for every customer that has none of its own (Settings → Interest)."""
    g = store.interest_settings()
    return {**DEFAULT, **{k: v for k, v in g.items() if k in DEFAULT}, "on": bool(g.get("on")),
            "rate": float(g.get("rate", 18)), "grace": int(g.get("grace", 0))}


def party_settings(cid, party, chain=""):
    """Settings for one ledger: its own if set, else the general ones (which apply to customers only)."""
    own = _load().get(_company(cid), {}).get(party)
    if own:
        return {**DEFAULT, **own, "own": True}
    g = general()
    if "|Sundry Debtors|" not in (chain or ""):
        g["on"] = False
    return {**g, "own": False}


def clean(d):
    out = dict(DEFAULT)
    out["on"] = bool(d.get("on"))
    out["mode"] = "balance" if d.get("mode") == "balance" else "txn"
    try:
        out["rate"] = round(float(d.get("rate", 18)), 4)
    except (TypeError, ValueError):
        raise ValueError("Enter the rate of interest.")
    if not 0 <= out["rate"] <= 100:
        raise ValueError("The rate is between 0 and 100%.")
    out["per"] = d.get("per") if d.get("per") in PERS else "365"
    out["bal"] = d.get("bal") if d.get("bal") in ONS else "dr"
    out["applic"] = "always" if d.get("applic") == "always" else "past_due"
    try:
        out["grace"] = max(0, min(3650, int(float(d.get("grace") or 0))))
    except (TypeError, ValueError):
        raise ValueError("Grace days is a number of days.")
    out["calc_from"] = d.get("calc_from") if d.get("calc_from") in ("applicability", "due", "txn") else "due"
    out["incl_added"] = bool(d.get("incl_added"))
    out["incl_deducted"] = bool(d.get("incl_deducted"))
    out["rounding"] = d.get("rounding") if d.get("rounding") in ("none", "normal", "up", "down") else "none"
    return out


def save_party(cid, party, data):
    """Keep (or with reset, drop) one ledger's own interest settings."""
    allp = _load()
    co = _company(cid)
    if data.get("reset"):
        allp.get(co, {}).pop(party, None)
    else:
        allp.setdefault(co, {})[party] = clean(data)
    tmp = FILE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(allp, f)
    os.replace(tmp, FILE)
    return True


# ---------------------------------------------------------------- arithmetic
def _d(s):
    return date.fromisoformat(s)


def _per_day(rate, per, day):
    """The interest on ₹1 for one day."""
    r = rate / 100
    if per == "365":
        return r / 365
    if per == "cyear":
        return r / (366 if calendar.isleap(day.year) else 365)
    if per == "30":
        return r / 30
    return r / calendar.monthrange(day.year, day.month)[1]


def _span_interest(amount, d1, d2, rate, per):
    """Interest on a fixed amount for every day from d1 to d2 (both included), split where the day rate changes."""
    total, d = 0.0, d1
    while d <= d2:
        if per in ("365", "30"):
            end = d2
        elif per == "cyear":
            end = min(d2, date(d.year, 12, 31))
        else:
            end = min(d2, date(d.year, d.month, calendar.monthrange(d.year, d.month)[1]))
        total += amount * _per_day(rate, per, d) * ((end - d).days + 1)
        d = end + timedelta(days=1)
    return total


def _round(x, how):
    import math
    if how == "normal":
        return float(round(x))
    if how == "up":
        return float(math.ceil(x)) if x > 0 else float(math.floor(x))
    if how == "down":
        return float(math.floor(x)) if x > 0 else float(math.ceil(x))
    return round(x, 2)


def _pieces(steps, d_from, d_to, s, allow):
    """steps: [(day, amount from that day on)] in date order. Interest pieces (from, to, days, amount, interest)
    over [d_from, d_to], for amounts whose sign `allow` accepts."""
    out = []
    for i, (day, amt) in enumerate(steps):
        end = steps[i + 1][0] - timedelta(days=1) if i + 1 < len(steps) else d_to
        a, b = max(day, d_from), min(end, d_to)
        if a > b or abs(amt) < 0.005 or not allow(amt):
            continue
        out.append({"from": a.isoformat(), "to": b.isoformat(), "days": (b - a).days + 1, "amount": round(amt, 2),
                    "interest": _span_interest(amt, a, b, s["rate"], s["per"])})
    return out


def _allow(s):
    return {"all": lambda a: True, "dr": lambda a: a > 0, "cr": lambda a: a < 0}[s["bal"]]


# ---------------------------------------------------------------- the ledger's entries
def _entries(c, cid, party):
    """Every entry of the ledger in date order, with its bill allocations."""
    rows = c.execute("""SELECT v.id, v.date, v.vtype, v.number, SUM(vl.amount) amount FROM vline vl
        JOIN voucher v ON v.id=vl.voucher_id WHERE v.company_id=? AND vl.ledger=? AND v.posting=1 AND v.status=''
        GROUP BY v.id ORDER BY v.date, v.id""", (cid, party)).fetchall()
    bills = {}
    for b in c.execute("""SELECT b.voucher_id, b.name, b.btype, b.amount, b.days FROM vbill b JOIN voucher v ON v.id=b.voucher_id
            WHERE v.company_id=? AND b.ledger=? AND v.posting=1 AND v.status=''""", (cid, party)):
        bills.setdefault(b["voucher_id"], []).append(dict(b))
    return [dict(r) | {"bills": bills.get(r["id"], [])} for r in rows]


def calculate(cid, party, d_from=None, d_to=None, s=None):
    """Interest for one ledger from d_from to d_to (default: the synced period up to today)."""
    with store.conn() as c:
        led = c.execute("SELECT name, chain, opening FROM ledger WHERE company_id=? AND name=?", (cid, party)).fetchone()
        if not led:
            return None
        comp = c.execute("SELECT from_date, to_date FROM company WHERE id=?", (cid,)).fetchone()
        s = s or party_settings(cid, party, led["chain"])
        books = comp["from_date"] or "2000-01-01"
        ents = _entries(c, cid, party)
    today = date.today().isoformat()
    f = _d(max(d_from or books, books))
    t = _d(min(d_to or today, today) if (d_to or today) >= books else books)
    base = {"party": party, "settings": s, "from": f.isoformat(), "to": t.isoformat(), "rows": [], "total": 0.0}
    if not s.get("on") or s["rate"] <= 0 or f > t:
        return base
    allow = _allow(s)
    add0 = 0 if s["incl_added"] else 1          # an amount added counts from its own day, or from the next
    ded0 = 1 if s["incl_deducted"] else 0       # an amount deducted stops after its day, or on it

    if s["mode"] == "balance":
        # the running balance; each entry changes it from the day its sign says
        changes = {}
        bal_open = led["opening"] or 0.0
        changes[_d(books)] = changes.get(_d(books), 0) + bal_open
        for e in ents:
            day = _d(e["date"]) + timedelta(days=add0 if e["amount"] > 0 else ded0)
            changes[day] = changes.get(day, 0) + e["amount"]
        steps, run = [], 0.0
        for day in sorted(changes):
            run += changes[day]
            steps.append((day, run))
        rows = []
        for p in _pieces(steps, f, t, s, allow):
            p["interest"] = round(p["interest"], 2)
            rows.append({"label": "Balance", **p})
        total = _round(sum(r["interest"] for r in rows), s["rounding"])
        return {**base, "rows": rows, "total": total}

    # transaction by transaction
    items, refs = [], {}
    opening = None
    if abs(led["opening"] or 0) > 0.005:
        opening = {"label": "Opening balance", "date": books, "due": books, "amount": led["opening"], "adj": [], "ref": ""}
        items.append(opening)

    def new_item(label, day, amount, days=0, ref=""):
        it = {"label": label, "date": day, "due": (_d(day) + timedelta(days=int(days or 0))).isoformat(),
              "amount": amount, "adj": [], "ref": ref}
        items.append(it)
        return it

    for e in ents:
        vname = f"{e['vtype']} {e['number']}".strip()
        used = 0.0
        for b in e["bills"]:
            used += b["amount"]
            if b["btype"] == "New Ref" and b["name"]:
                if b["name"] in refs:                    # the same reference added to again
                    refs[b["name"]]["adj"].append((e["date"], b["amount"]))
                else:
                    refs[b["name"]] = new_item(f"{vname} (ref {b['name']})", e["date"], b["amount"], b["days"], b["name"])
            elif b["btype"] == "Agst Ref" and b["name"]:
                target = refs.get(b["name"])
                if target is None and opening is not None:
                    target = opening                     # a bill from before the synced period
                if target is not None:
                    target["adj"].append((e["date"], b["amount"]))
                else:
                    new_item(f"{vname} (against {b['name']})", e["date"], b["amount"])
            else:                                        # On Account, Advance, or a bill with no name
                new_item(f"{vname} ({b['btype'] or 'on account'})", e["date"], b["amount"])
        rest = e["amount"] - used
        if abs(rest) > 0.005:
            new_item(vname or "Entry", e["date"], rest)

    rows = []
    for it in items:
        start = _d(it["date"])
        due = _d(it["due"])
        steps = [(start + timedelta(days=add0), it["amount"])]
        run = it["amount"]
        for day, a in sorted(it["adj"]):
            run += a
            steps.append((_d(day) + timedelta(days=ded0), run))
        # merge steps falling on the same day
        merged = {}
        for day, a in steps:
            merged[day] = a
        steps = sorted(merged.items())
        applies = due + timedelta(days=s["grace"]) if s["applic"] == "past_due" else start
        if s["applic"] == "past_due":
            # only if something is still outstanding once the due date (and grace days) have passed
            left = it["amount"] + sum(a for day, a in it["adj"] if _d(day) + timedelta(days=ded0) <= applies)
            if abs(left) < 0.005 or not allow(left):
                continue
        frm = {"applicability": applies, "due": due, "txn": start}[s["calc_from"]]
        frm = max(frm, start + timedelta(days=add0))
        ps = _pieces(steps, max(f, frm), t, s, allow)
        if not ps:
            continue
        interest = _round(sum(p["interest"] for p in ps), s["rounding"])
        for p in ps:
            p["interest"] = round(p["interest"], 2)
        rows.append({"label": it["label"], "ref": it["ref"], "date": it["date"], "due": it["due"],
                     "amount": round(it["amount"], 2), "from": ps[0]["from"], "to": ps[-1]["to"],
                     "days": sum(p["days"] for p in ps), "interest": interest, "pieces": ps})
    return {**base, "rows": rows, "total": round(sum(r["interest"] for r in rows), 2)}


def by_ref(cid, party, chain=""):
    """Interest up to today for a party (for dues, reminders and statements): {bill ref: row}, the total, settings.
    None when interest is off for this party."""
    s = party_settings(cid, party, chain)
    if not s.get("on"):
        return None
    r = calculate(cid, party, s=s)
    refs = {}
    for x in (r or {}).get("rows", []):
        if x.get("ref"):
            refs[x["ref"]] = x
    return refs, (r or {}).get("total", 0.0), s
