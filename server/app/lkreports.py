"""Reports in the style of Livekeeping: Trial Balance, Expenses, top items, sales overview (by month, bill, party,
item, voucher type, ledger group, stock group) and the Analysis dashboard. Everything is read from the synced
Tally data; nothing here changes it. Cancelled and optional vouchers never count."""
from datetime import date

import insights
import store

LIVE = "v.posting=1 AND v.status=''"


def trial_balance(cid):
    """Closing balance of each primary group (and the groups and ledgers inside it), Dr or Cr, as on the last sync."""
    with store.conn() as c:
        cl = {r["name"]: r["closing"] or 0 for r in c.execute("SELECT name, closing FROM ledger WHERE company_id=?", (cid,))}
        tot, kids, led = store._tree(c, cid, cl)
        prims = [r["name"] for r in c.execute("SELECT name FROM grp WHERE company_id=? AND parent=''", (cid,))]
        fs, fe = store.period(c, cid, None, None)
    order = store.BS_ORDER + ["Fixed Assets", "Investments", "Current Assets", "Misc. Expenses (ASSET)"] + \
        ["Sales Accounts", "Purchase Accounts", "Direct Incomes", "Direct Expenses", "Indirect Incomes", "Indirect Expenses"]
    prims.sort(key=lambda g: (order.index(g) if g in order else 50, g))
    rows = []
    for g in prims:
        v = round(tot.get(g, 0), 2)
        if abs(v) < 0.005:
            continue
        rows.append({"name": g, "dr": v if v > 0 else 0, "cr": -v if v < 0 else 0, "lines": store._lines(g, tot, kids, cl, 1)})
    known = set(tot)
    for l in led:              # ledgers outside every group (Tally's own Profit & Loss A/c)
        top = (l["chain"] or "").strip("|").split("|")[-1] if l["chain"] else ""
        v = round(cl.get(l["name"], 0), 2)
        if (not top or top not in known) and abs(v) > 0.005:
            rows.append({"name": l["name"], "dr": v if v > 0 else 0, "cr": -v if v < 0 else 0, "lines": [], "ledger": True})
    dr = round(sum(r["dr"] for r in rows), 2)
    cr = round(sum(r["cr"] for r in rows), 2)
    return {"as_at": min(date.today().isoformat(), fe), "rows": rows, "dr": dr, "cr": cr, "diff": round(dr - cr, 2)}


def expenses(cid, d_from=None, d_to=None):
    """Direct and indirect expenses in the period: each month, and each ledger."""
    with store.conn() as c:
        f, t = store.period(c, cid, d_from, d_to)
        rows = c.execute("""SELECT substr(v.date,1,7) m, vl.ledger, l.chain, SUM(vl.amount) s FROM vline vl
            JOIN voucher v ON v.id=vl.voucher_id JOIN ledger l ON l.company_id=v.company_id AND l.name=vl.ledger
            WHERE v.company_id=? AND v.date BETWEEN ? AND ? AND (l.chain LIKE '%|Direct Expenses|%' OR l.chain LIKE '%|Indirect Expenses|%')
            GROUP BY m, vl.ledger""", (cid, f, t)).fetchall()
    months, leds = {}, {}
    direct = indirect = 0.0
    for r in rows:
        d = "|Direct Expenses|" in r["chain"]
        mo = months.setdefault(r["m"], {"month": r["m"], "direct": 0.0, "indirect": 0.0})
        mo["direct" if d else "indirect"] += r["s"]
        lg = leds.setdefault(r["ledger"], {"ledger": r["ledger"], "amount": 0.0, "direct": d})
        lg["amount"] += r["s"]
        if d:
            direct += r["s"]
        else:
            indirect += r["s"]
    ms = [{"month": m, "direct": round(v["direct"], 2), "indirect": round(v["indirect"], 2)} for m, v in sorted(months.items())]
    ls = sorted(({**v, "amount": round(v["amount"], 2)} for v in leds.values() if abs(v["amount"]) > 0.005), key=lambda x: -x["amount"])
    return {"from": f, "to": t, "total": round(direct + indirect, 2), "direct": round(direct, 2), "indirect": round(indirect, 2),
            "months": ms, "ledgers": ls}


def top_items(cid, kind="sales", by="value", d_from=None, d_to=None):
    """Items sold (or bought) in the period, biggest first by value or by quantity."""
    base = "Sales" if kind == "sales" else "Purchase"
    with store.conn() as c:
        f, t = store.period(c, cid, d_from, d_to)
        rows = store._rows(c, f"""SELECT vi.item, SUM(ABS(vi.qty)) qty, SUM(ABS(vi.amount)) value, MAX(vi.unit) unit,
            COUNT(DISTINCT v.id) bills FROM vitem vi JOIN voucher v ON v.id=vi.voucher_id
            WHERE v.company_id=? AND v.base=? AND {LIVE} AND v.date BETWEEN ? AND ? GROUP BY vi.item""", (cid, base, f, t))
    key = "qty" if by == "qty" else "value"
    rows.sort(key=lambda r: -(r[key] or 0))
    top = max([r[key] or 0 for r in rows] or [1]) or 1
    for r in rows:
        r["qty"], r["value"] = round(r["qty"] or 0, 3), round(r["value"] or 0, 2)
        r["rate"] = round(r["value"] / r["qty"], 2) if r["qty"] else 0
        r["bar"] = round((r[key] or 0) / top * 100, 1)
    return {"kind": kind, "by": key, "from": f, "to": t, "total": round(sum(r["value"] for r in rows), 2), "items": rows}


OVERVIEW = {"month": "Month", "bill": "Bill", "ledger": "Party", "item": "Stock item", "vtype": "Voucher type",
            "lgroup": "Ledger group", "sgroup": "Stock group"}


def sales_overview(cid, by="month", d_from=None, d_to=None, kind="sales"):
    """Sales (or purchases) in the period, totalled one way: by month, bill, party, item, voucher type, the party's
    group, or the item's stock group. Bills and parties are with tax; items and stock groups before tax."""
    base = "Sales" if kind == "sales" else "Purchase"
    with store.conn() as c:
        f, t = store.period(c, cid, d_from, d_to)
        a = (cid, base, f, t)
        w = f"v.company_id=? AND v.base=? AND {LIVE} AND v.date BETWEEN ? AND ?"
        if by == "bill":
            rows = store._rows(c, f"""SELECT v.id, v.number name, v.party sub, v.date, ABS(v.amount) value, 1 n FROM voucher v
                WHERE {w} ORDER BY v.date DESC, v.id DESC LIMIT 1000""", a)
        elif by == "item":
            rows = store._rows(c, f"""SELECT vi.item name, SUM(ABS(vi.amount)) value, SUM(ABS(vi.qty)) qty, MAX(vi.unit) unit,
                COUNT(DISTINCT v.id) n FROM vitem vi JOIN voucher v ON v.id=vi.voucher_id WHERE {w} GROUP BY vi.item""", a)
        elif by == "sgroup":
            rows = store._rows(c, f"""SELECT COALESCE(NULLIF(s.parent,''),'Primary') k, SUM(ABS(vi.amount)) value, COUNT(DISTINCT v.id) n
                FROM vitem vi JOIN voucher v ON v.id=vi.voucher_id LEFT JOIN stock s ON s.company_id=v.company_id AND s.name=vi.item
                WHERE {w} GROUP BY k""", a)
        else:
            col = {"month": "substr(v.date,1,7)", "ledger": "v.party", "vtype": "v.vtype",
                   "lgroup": "COALESCE(NULLIF(l.parent,''),'(no group)')"}.get(by, "substr(v.date,1,7)")
            rows = store._rows(c, f"""SELECT {col} k, SUM(ABS(v.amount)) value, COUNT(*) n FROM voucher v
                LEFT JOIN ledger l ON l.company_id=v.company_id AND l.name=v.party WHERE {w} GROUP BY k""", a)
        for r in rows:
            if "k" in r:
                r["name"] = r.pop("k")
    if by == "month":
        rows.sort(key=lambda r: r["name"])
    elif by != "bill":
        rows.sort(key=lambda r: -(r["value"] or 0))
    top = max([r["value"] or 0 for r in rows] or [1]) or 1
    for r in rows:
        r["value"] = round(r["value"] or 0, 2)
        r["bar"] = round(r["value"] / top * 100, 1)
    return {"by": by if by in OVERVIEW else "month", "kind": kind, "from": f, "to": t,
            "total": round(sum(r["value"] for r in rows), 2), "rows": rows}


def dashboard(cid, d_from=None, d_to=None):
    """Everything on the Analysis screen in one go."""
    with store.conn() as c:
        f, t = store.period(c, cid, d_from, d_to)
        bills = c.execute(f"""SELECT v.party, ABS(v.amount) a FROM voucher v WHERE v.company_id=? AND v.base='Sales' AND {LIVE}
            AND v.date BETWEEN ? AND ?""", (cid, f, t)).fetchall()
        mine = store._rows(c, f"""SELECT v.base, COUNT(*) n FROM voucher v WHERE v.company_id=? AND v.date BETWEEN ? AND ?
            AND COALESCE(v.narration,'') LIKE ? GROUP BY v.base ORDER BY n DESC""", (cid, f, t, f"%{store.APP_MARK}%"))
        n_parties = c.execute("SELECT COUNT(*) FROM ledger WHERE company_id=? AND chain LIKE '%|Sundry Debtors|%'", (cid,)).fetchone()[0]
    total = sum(b["a"] for b in bills)
    per = {}
    for b in bills:
        per[b["party"]] = per.get(b["party"], 0) + 1
    repeat = round(sum(1 for n in per.values() if n > 1) / len(per) * 100) if per else 0
    months = sales_overview(cid, "month", f, t)["rows"]

    def dues(kind):
        o = store.outstanding(cid, kind)
        return {"total": o["total"], "overdue": o["overdue"], "bills": sum(len(p["bills"]) for p in o["parties"]),
                "buckets": o["buckets"]}
    pl = store.tally_pl(cid, f, t)
    revenue = sum(x["amount"] for x in pl["trading"]["cr"] if not x.get("stock") and not x.get("result"))
    ex = expenses(cid, f, t)
    st = store.stock(cid, "", f, t)
    items = st["items"]
    slow = store.slow_stock(cid)
    bs = store.tally_bs(cid)
    tops = store.analysis_parties(cid, "sales", f, t)["parties"][:5]
    titems = top_items(cid, "sales", "value", f, t)["items"][:5]
    return {
        "from": f, "to": t,
        "sales": {"total": round(total, 2), "bills": len(bills), "avg": round(total / len(bills), 2) if bills else 0,
                  "repeat": repeat, "months": [{"month": m["name"], "value": m["value"]} for m in months]},
        "receivable": dues("receivable"), "payable": dues("payable"),
        "pl": {"revenue": round(revenue, 2), "gross": pl["gross_profit"], "net": pl["net_profit"]},
        "expenses": {k: ex[k] for k in ("total", "direct", "indirect", "months")},
        "parties": {"total": n_parties, "top5": round(sum(p["total"] for p in tops), 2), "inactive": len(insights.lost_customers(cid)["customers"]),
                    "top": [{"name": p["party"], "value": p["total"]} for p in tops]},
        "stock": {"in": sum(1 for i in items if i["close_qty"] > 1e-9), "none": sum(1 for i in items if abs(i["close_qty"]) <= 1e-9),
                  "negative": sum(1 for i in items if i["close_qty"] < -1e-9), "inactive": len(slow["items"]),
                  "top": [{"name": i["item"], "value": i["value"]} for i in titems]},
        "bs": {"assets": [{"name": x["name"], "amount": x["amount"]} for x in bs["assets"]],
               "liabilities": [{"name": x["name"], "amount": x["amount"]} for x in bs["liabilities"]], "total": bs["total"]},
        "mine": mine,
    }
