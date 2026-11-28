"""GST helpers for GSTR-1 and the e-invoice / e-way bill check: which ledgers are GST ledgers and
their side (input or output), and a month's dates. (GSTR-3B and the GST summary were removed, to be built again from
scratch; GSTR-2B matching was removed.)"""
import json
import os
import re
from datetime import date

import store

def _month_range(month):
    y, m = int(month[:4]), int(month[5:7])
    end = date(y + (m == 12), m % 12 + 1, 1).toordinal() - 1
    return f"{y:04d}-{m:02d}-01", date.fromordinal(end).isoformat()


OTHER_DUES = re.compile(r"interest|late\s*fee|penalty|other charges", re.I)   # GST ledgers that aren't tax (table 6.1)


RET_SQL = "(date BETWEEN ? AND ? OR extra LIKE '%\"ret_moved\"%' OR extra LIKE '%\"gst_excluded\"%')"


def in_return(x, vdate, f, t):
    """Is this voucher in the GST return for f..t? Its own date, unless Tally has it moved to another month's return
    (then that month's), or excluded from the returns. Moved with the new month unknown: in no month's return."""
    if x.get("gst_excluded"):
        return False
    if x.get("ret_moved"):
        d = x.get("ret_date")
        return bool(d) and f <= d <= t
    return f <= vdate <= t


def moved(cid, f, t, bases=None):
    """The vouchers moved into or out of this period's return in Tally (of these voucher kinds, or all)."""
    out, inn = [], []
    with store.conn() as c:
        for v in c.execute("""SELECT id, date, vtype, base, number, party, amount, extra FROM voucher WHERE company_id=? AND posting=1 AND status=''
                AND (extra LIKE '%"ret_moved"%' OR extra LIKE '%"gst_excluded"%') ORDER BY date, id""", (cid,)):
            if bases and v["base"] not in bases:
                continue
            x = json.loads(v["extra"] or "{}")
            r = {"id": v["id"], "date": v["date"], "vtype": v["vtype"], "number": v["number"], "party": v["party"] or "",
                 "value": round(abs(v["amount"] or 0), 2), "ret_date": x.get("ret_date") or "", "excluded": bool(x.get("gst_excluded"))}
            here = in_return(x, v["date"], f, t)
            if f <= v["date"] <= t and not here:
                out.append(r)
            elif here and not f <= v["date"] <= t:
                inn.append(r)
    return {"out": out, "in": inn}


def _tax_side(c, cid):
    """{ledger: (head, side)} for every GST ledger (the same rules as the GST summary)."""
    led = {r["name"]: r for r in c.execute("SELECT name, chain, taxtype, gst_head, closing, gstin FROM ledger WHERE company_id=?", (cid,))}
    tax = {n: l for n, l in led.items() if store._is_tax(l) and not OTHER_DUES.search(n + " " + (l["gst_head"] or ""))}
    use = {r["ledger"]: (r["s"], r["p"]) for r in c.execute("""SELECT vl.ledger,
        SUM(CASE WHEN v.base IN ('Sales','Debit Note') THEN 1 ELSE 0 END) s,
        SUM(CASE WHEN v.base IN ('Purchase','Credit Note') THEN 1 ELSE 0 END) p
        FROM vline vl JOIN voucher v ON v.id=vl.voucher_id WHERE v.company_id=? GROUP BY vl.ledger""", (cid,))}
    out = {}
    for n, l in tax.items():
        low = n.lower()
        if "input" in low or "itc" in low:
            sd = "input"
        elif "output" in low:
            sd = "output"
        else:
            s_, p_ = use.get(n, (0, 0))
            sd = "output" if s_ > p_ else "input" if p_ > s_ else ("output" if l["closing"] < 0 else "input")
        out[n] = (store._gst_head(l), sd)
    return out, led


# ---------------------------------------------------------------- e-invoice and e-way bill: needed or not
# E-way bill (CGST rule 138): needed when the consignment value is over the limit: ₹50,000 between states; within a
# state, the state's own limit (Rajasthan ₹1,00,000 between cities, ₹2,00,000 within a city). The consignment value is
# the goods' value with tax, leaving out exempt goods on an invoice that has both (Explanation 2). Not needed at all for
# nil-rated goods (notification 2/2017, rule 138(14)(e)), exempt goods (notification 7/2017, (j)) or goods outside GST
# such as petrol, diesel and liquor ((f)). Services move no goods.
# E-invoice: for a business over ₹5 crore turnover, on tax invoices, credit and debit notes to registered buyers and
# exports. A bill of supply (only exempt goods) has no IRN.
EWB_INTER = 50000
STATE_EWB = {"rajasthan": 100000}            # within the state, where the state has its own limit
SET_FILE = os.path.join(os.environ.get("DATA_DIR", "/data"), "einvoice.json")


def _load_set():
    try:
        with open(SET_FILE) as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


def einv_settings(cid):
    """The limits and e-invoice choice for one company (kept by company name)."""
    with store.conn() as c:
        co = c.execute("SELECT name, info FROM company WHERE id=?", (cid,)).fetchone()
    name = co["name"] if co else ""
    state = (json.loads((co["info"] if co else None) or "{}")).get("state") or ""
    d = _load_set().get(name, {})
    default = STATE_EWB.get(re.sub(r"[^a-z]", "", state.lower()), EWB_INTER)
    return {"company": name, "state": state, "inter": EWB_INTER, "intra_default": default,
            "intra": d.get("intra") or default, "einvoice": d.get("einvoice", "auto")}


def set_einv(cid, intra=None, einvoice=None):
    cur = einv_settings(cid)
    allset = _load_set()
    d = allset.setdefault(cur["company"], {})
    if intra is not None:
        v = int(float(intra or 0))
        if v and not 1000 <= v <= 10000000:
            raise ValueError("Enter a limit between ₹1,000 and ₹1,00,00,000, or leave it empty for the usual one.")
        d["intra"] = v or None
    if einvoice is not None:
        if einvoice not in ("auto", "yes", "no"):
            raise ValueError("Pick automatic, yes or no.")
        d["einvoice"] = einvoice
    os.makedirs(os.path.dirname(SET_FILE), exist_ok=True)
    with open(SET_FILE + ".tmp", "w") as fh:
        json.dump(allset, fh)
    os.replace(SET_FILE + ".tmp", SET_FILE)
    return einv_settings(cid)


def _needs(a, x, st, uses, tracked_all, has_items):
    """Does this voucher (as gstr1 reads it) need an e-way bill and an e-invoice? With the reason, in words."""
    taxable = sum(v for v in a["by_rate"].values() if v > 0)
    tax = max(0.0, a["tax"])
    exempt = sum(a["nil"].values())
    # go by the tax actually charged: goods billed without tax are exempt or nil-rated here, whatever rate the item
    # has in Tally (an export under LUT is the exception: no tax, yet goods that need both)
    rates = [r for r, v in a["by_rate"].items() if r and r >= 0.01 and v > 0]
    if not a["export"] and taxable > 0.5 and a["base"] != "Delivery Note":
        cap = tax * 100 / min(rates) if rates else 0
        if cap < taxable - 0.5:
            exempt += taxable - cap
            taxable = cap
    goods_value = round(taxable + tax, 2)
    limit = st["inter"] if a["inter"] else st["intra"]
    ewb, ewb_why = False, ""
    if a["base"] in ("Sales", "Delivery Note"):
        if not has_items:
            ewb_why = "No goods on it (services), so no e-way bill."
        elif taxable < 0.5:
            ewb_why = "Only nil-rated, exempt or non-GST goods: no e-way bill is needed, whatever the value."
        elif a["base"] == "Sales" and tracked_all:
            ewb_why = "The goods went on a delivery note: its e-way bill covers them."
        elif goods_value > limit:
            ewb = True
            ewb_why = (f"Goods worth ₹{goods_value:,.0f} with tax" + (f" (₹{exempt:,.0f} of exempt goods left out)" if exempt > 0.5 else "")
                       + f", over the {'inter-state' if a['inter'] else 'within-state'} limit of ₹{limit:,.0f}.")
        else:
            ewb_why = (f"Goods worth ₹{goods_value:,.0f} with tax" + (f" (exempt goods left out)" if exempt > 0.5 else "")
                       + f": under the {'inter-state' if a['inter'] else 'within-state'} limit of ₹{limit:,.0f}.")
    on = st["einvoice"] == "yes" or (st["einvoice"] == "auto" and uses)
    irn, irn_why = False, ""
    if a["base"] == "Delivery Note":
        irn_why = "A delivery note isn't an invoice: the e-invoice is made on the invoice."
    elif not on:
        irn_why = "Your business doesn't issue e-invoices (needed above ₹5 crore turnover)."
    elif not (a["registered"] or a["export"]):
        irn_why = "Sold to an unregistered buyer (B2C): no e-invoice."
    elif taxable < 0.5 and not a["export"]:
        irn_why = "A bill of supply (only nil-rated, exempt or non-GST goods): no e-invoice."
    else:
        irn = True
        irn_why = "A tax invoice to a registered buyer: an e-invoice (IRN) is needed." if not a["export"] else "An export: an e-invoice (IRN) is needed."
    return {"ewb": ewb, "ewb_why": ewb_why, "irn": irn, "irn_why": irn_why, "goods_value": goods_value,
            "taxable": round(taxable, 2), "exempt": round(exempt, 2), "inter": a["inter"], "limit": limit}


def _context(c, cid):
    tax, led_rows = _tax_side(c, cid)
    led = {n: dict(l) for n, l in led_rows.items()}
    co = c.execute("SELECT info FROM company WHERE id=?", (cid,)).fetchone()
    state = (json.loads((co["info"] if co else None) or "{}")).get("state") or ""
    stock = {r["name"]: dict(r) for r in c.execute("SELECT name, unit, hsn, gst FROM stock WHERE company_id=?", (cid,))}
    uses = c.execute("""SELECT COUNT(*) FROM voucher WHERE company_id=? AND extra LIKE '%"irn"%'""", (cid,)).fetchone()[0] > 0
    return tax, led, state, stock, uses


def _dn_fix(a, stock):
    """A delivery note often has no tax lines in Tally: value its goods at each item's own GST rate instead
    (an item whose rate isn't known counts as taxable)."""
    if a["base"] != "Delivery Note" or abs(a["tax"]) > 0.5:
        return a
    by_rate, nil, tax = {}, {"nil": 0.0, "exempt": 0.0, "nongst": 0.0}, 0.0
    for it in a["items"]:
        g = (stock.get(it["item"]) or {}).get("gst")
        if g is not None and g == 0:
            nil["nil"] += it["amount"]
        else:
            by_rate[g or 0.0001] = by_rate.get(g or 0.0001, 0) + it["amount"]
            tax += it["amount"] * (g or 0) / 100
    return {**a, "by_rate": by_rate, "nil": nil, "tax": tax}


def voucher_need(cid, vid):
    """For one sales voucher (or note): is an e-way bill / e-invoice needed, has it one, and why."""
    import gstr1
    st = einv_settings(cid)
    with store.conn() as c:
        v = c.execute("""SELECT id, date, vtype, base, number, party, party_gstin, amount, extra FROM voucher
            WHERE company_id=? AND id=?""", (cid, vid)).fetchone()
        if not v or v["base"] not in ("Sales", "Credit Note", "Debit Note", "Delivery Note"):
            return None
        v = dict(v)
        tax, led, state, stock, uses = _context(c, cid)
        if v["base"] != "Sales" and v["base"] != "Delivery Note" and "|Sundry Debtors|" not in ((led.get(v["party"]) or {}).get("chain") or ""):
            return None
        it = c.execute("SELECT COUNT(*) n, SUM(tracked) t FROM vitem WHERE voucher_id=?", (vid,)).fetchone()
        a = _dn_fix(gstr1._analyse(c, v, tax, led, state, stock), stock)
    x = json.loads(v["extra"] or "{}")
    n = _needs(a, x, st, uses, bool(it["n"]) and (it["t"] or 0) >= it["n"], bool(it["n"]))
    n["has_irn"] = bool(x.get("irn")) and str(x.get("irn_cancelled", "")).lower() not in ("yes", "true", "1")
    n["has_ewb"] = bool(x.get("ewb_no"))
    return n


def einvoice_status(cid, month, ewb_limit=None):
    """Sales of the month that need an e-invoice (IRN) or an e-way bill but have none in Tally, by the rules above,
    and the ones over the limit that don't need one (only exempt goods, or on a delivery note). A guide, not a ruling."""
    import gstr1
    f, t = _month_range(month)
    today = date.today()
    st = einv_settings(cid)
    with store.conn() as c:
        tax, led, state, stock, uses = _context(c, cid)
        vs = store._rows(c, """SELECT v.id, v.date, v.vtype, v.base, v.number, v.party, v.party_gstin, v.amount, v.extra,
            (SELECT COUNT(*) FROM vitem WHERE voucher_id=v.id) items, (SELECT SUM(tracked) FROM vitem WHERE voucher_id=v.id) tracked
            FROM voucher v WHERE v.company_id=? AND v.date BETWEEN ? AND ? AND v.posting=1 AND v.status=''
            AND v.base IN ('Sales','Credit Note','Debit Note','Delivery Note') ORDER BY v.date, v.id""", (cid, f, t))
        rows = []
        for v in vs:
            pl = led.get(v["party"]) or {}
            if v["base"] in ("Credit Note", "Debit Note") and "|Sundry Debtors|" not in (pl.get("chain") or ""):
                continue
            x = json.loads(v["extra"] or "{}")
            a = _dn_fix(gstr1._analyse(c, v, tax, led, state, stock), stock)
            n = _needs(a, x, st, uses, v["items"] > 0 and (v["tracked"] or 0) >= v["items"], v["items"] > 0)
            has_irn = bool(x.get("irn")) and str(x.get("irn_cancelled", "")).lower() not in ("yes", "true", "1")
            gstin = (v["party_gstin"] or pl.get("gstin") or "").strip()
            rows.append({"id": v["id"], "date": v["date"], "vtype": v["vtype"], "number": v["number"], "party": v["party"] or "",
                         "gstin": gstin, "value": round(abs(v["amount"] or 0), 2), "irn": has_irn, "ewb": bool(x.get("ewb_no")),
                         "ewb_no": x.get("ewb_no", ""), "need_irn": n["irn"] and not has_irn, "need_ewb": n["ewb"] and not x.get("ewb_no"),
                         "ewb_why": n["ewb_why"], "irn_why": n["irn_why"], "goods_value": n["goods_value"], "exempt": n["exempt"],
                         "skip_ewb": not n["ewb"] and v["base"] == "Sales" and abs(v["amount"] or 0) > n["limit"],
                         "skip_irn": not n["irn"] and bool(gstin) and (st["einvoice"] == "yes" or (st["einvoice"] == "auto" and uses)),
                         "age": today.toordinal() - date.fromisoformat(v["date"]).toordinal()})
    b2b = [r for r in rows if r["gstin"]]
    on = st["einvoice"] == "yes" or (st["einvoice"] == "auto" and uses)
    return {"month": month, "from": f, "to": t, "uses_einvoice": on, "found_irn": uses, "settings": st, "ewb_limit": st["intra"],
            "count": len(rows), "b2b": len(b2b), "with_irn": sum(1 for r in rows if r["irn"]),
            "with_ewb": sum(1 for r in rows if r["ewb"]),
            "need_irn": [r for r in rows if r["need_irn"]], "need_ewb": [r for r in rows if r["need_ewb"]],
            "skip": [r for r in rows if r["skip_ewb"] or r["skip_irn"]]}
