"""Figures for the computer screens laid out like Livekeeping's web app: the dashboard cards (summary, need
attention, sales and receipts, receivables by age, top 10, day book), the parties table and the receivables /
payables tables with credit days and average payment days. Read-only: everything comes from the synced Tally
data; cancelled and optional vouchers never count."""
import json
from datetime import date, timedelta

import insights
import lkreports
import store

LIVE = "v.posting=1 AND v.status=''"
AGES = [(0, 45, "0-45 days"), (45, 90, "45-90 days"), (90, 135, "90-135 days"), (135, 180, "135-180 days"),
        (180, 225, "180-225 days"), (225, 10 ** 6, "Over 225 days")]


def _month(d, back=0):
    y, m = d.year, d.month - back
    while m < 1:
        m += 12
        y -= 1
    return f"{y}-{m:02d}"


def pay_days(c, cid, kind="receivable"):
    """Average days a party takes to pay, from their ledger: bills (debits for a customer, credits for a supplier)
    are settled oldest first by the payments, returns and adjustments that follow; the days are weighted by the
    amount settled. Bills still open don't count. {party: days}"""
    debtors = kind == "receivable"
    grp = "|Sundry Debtors|" if debtors else "|Sundry Creditors|"
    rows = c.execute(f"""SELECT vl.ledger, v.date, vl.amount FROM vline vl JOIN voucher v ON v.id=vl.voucher_id
        JOIN ledger l ON l.company_id=v.company_id AND l.name=vl.ledger
        WHERE v.company_id=? AND {LIVE} AND l.chain LIKE ? ORDER BY vl.ledger, v.date, v.id""", (cid, f"%{grp}%")).fetchall()
    out, cur, queue, num, den = {}, None, [], 0.0, 0.0

    def close():
        if cur is not None and den > 0.5:
            out[cur] = round(num / den)
    for r in rows:
        if r["ledger"] != cur:
            close()
            cur, queue, num, den = r["ledger"], [], 0.0, 0.0
        amt = (r["amount"] or 0) * (1 if debtors else -1)
        d = date.fromisoformat(r["date"]).toordinal()
        if amt > 0:
            queue.append([d, amt])
            continue
        pay = -amt
        while pay > 0.005 and queue:
            b = queue[0]
            take = min(b[1], pay)
            num += take * max(0, d - b[0])
            den += take
            b[1] -= take
            pay -= take
            if b[1] <= 0.005:
                queue.pop(0)
    close()
    return out


def dues(cid, kind="receivable"):
    """Each party that owes (or is owed): outstanding, overdue, credit days from Tally, average payment days, and
    whether a mobile and email are on the ledger."""
    o = store.outstanding(cid, kind)
    with store.conn() as c:
        led = {r["name"]: dict(r) for r in c.execute("SELECT name, mobile, phone, email, extra FROM ledger WHERE company_id=?", (cid,))}
        avg = pay_days(c, cid, kind)
    today = date.today().isoformat()
    rows = []
    for p in o["parties"]:
        l = led.get(p["name"], {})
        x = json.loads(l.get("extra") or "{}")
        bills = p.get("bills") or []
        overdue = sum(b["amount"] for b in bills if (b.get("overdue") or 0) > 0 and b["amount"] > 0)
        overdue = min(overdue, max(p["amount"], 0))          # money paid on account reduces what is overdue
        due_today = sum(b["amount"] for b in bills if b.get("due") == today and b["amount"] > 0)
        rows.append({"name": p["name"], "amount": round(p["amount"], 2), "overdue": round(overdue, 2), "due_today": round(due_today, 2),
                     "credit_days": x.get("credit_days"), "credit_limit": x.get("credit_limit"), "avg_days": avg.get(p["name"]),
                     "bills": len(bills), "mobile": l.get("mobile") or l.get("phone") or "", "email": l.get("email") or "",
                     "last_txn": p.get("last_txn")})
    rows.sort(key=lambda r: -r["amount"])
    return {"kind": kind, "total": o["total"], "overdue": o["overdue"], "parties": rows,
            "due_today": round(sum(r["due_today"] for r in rows), 2),
            "not_due": round(sum(max(0, r["amount"] - r["overdue"]) for r in rows), 2)}


def parties(cid):
    """Customers and suppliers: group, closing balance, last sale (or purchase) date, credit limit and days."""
    with store.conn() as c:
        rows = c.execute("""SELECT name, parent, chain, closing, mobile, phone, email, gstin, extra FROM ledger
            WHERE company_id=? AND (chain LIKE '%|Sundry Debtors|%' OR chain LIKE '%|Sundry Creditors|%')""", (cid,)).fetchall()
        last = {}
        for r in c.execute(f"""SELECT v.party, v.base, MAX(v.date) d FROM voucher v WHERE v.company_id=? AND {LIVE}
                AND v.base IN ('Sales','Purchase') GROUP BY v.party, v.base""", (cid,)):
            last[(r["party"], r["base"])] = r["d"]
        active = {r["party"] for r in c.execute(f"""SELECT DISTINCT v.party FROM voucher v WHERE v.company_id=? AND {LIVE}
                AND v.date>=?""", (cid, (date.today() - timedelta(days=30)).isoformat()))}
    out = []
    for r in rows:
        x = json.loads(r["extra"] or "{}")
        debtor = "|Sundry Debtors|" in (r["chain"] or "")
        out.append({"name": r["name"], "group": r["parent"], "debtor": debtor, "closing": round(r["closing"] or 0, 2),
                    "last": last.get((r["name"], "Sales" if debtor else "Purchase")), "credit_limit": x.get("credit_limit"),
                    "credit_days": x.get("credit_days"), "mobile": r["mobile"] or r["phone"] or "", "email": r["email"] or "",
                    "gstin": r["gstin"] or "", "active": r["name"] in active})
    out.sort(key=lambda p: p["name"].lower())
    rec = sum(p["closing"] for p in out if p["closing"] > 0)
    pay = -sum(p["closing"] for p in out if p["closing"] < 0)
    return {"parties": out, "receivable": round(rec, 2), "payable": round(pay, 2)}


def home(cid):
    """The dashboard cards."""
    today = date.today()
    with store.conn() as c:
        f, t = store.period(c, cid, None, None)
        led = c.execute("SELECT name, chain, closing, mobile, phone, email FROM ledger WHERE company_id=?", (cid,)).fetchall()
        inv = c.execute("SELECT SUM(closing_value) s FROM stock WHERE company_id=? AND closing_value>0", (cid,)).fetchone()["s"] or 0
        bills = store._party_bills(c, cid, "receivable", insights._source(c, cid))
        mon = c.execute(f"""SELECT substr(v.date,1,7) m, v.base, SUM(ABS(v.amount)) s, COUNT(*) n FROM voucher v
            WHERE v.company_id=? AND {LIVE} AND v.base IN ('Sales','Receipt','Credit Note') AND v.date BETWEEN ? AND ?
            GROUP BY m, v.base""", (cid, _month(today, 13) + "-01", today.isoformat())).fetchall()
        days = {}
        for d in (today, today - timedelta(days=1)):
            rs = c.execute(f"""SELECT v.base, COUNT(*) n, SUM(ABS(v.amount)) s FROM voucher v
                WHERE v.company_id=? AND {LIVE} AND v.date=? GROUP BY v.base ORDER BY s DESC""", (cid, d.isoformat())).fetchall()
            days[d.isoformat()] = [{"base": r["base"], "count": r["n"], "amount": round(r["s"] or 0, 2)} for r in rs]
        tops = {}
        for kind in ("Sales", "Purchase"):
            tops[kind] = [{"name": r["party"], "value": round(r["s"], 2), "bills": r["n"]} for r in c.execute(
                f"""SELECT v.party, SUM(ABS(v.amount)) s, COUNT(*) n FROM voucher v WHERE v.company_id=? AND {LIVE}
                AND v.base=? AND v.date BETWEEN ? AND ? AND v.party!='' GROUP BY v.party ORDER BY s DESC LIMIT 10""", (cid, kind, f, t))]
        items = c.execute("""SELECT name, closing_qty, closing_value FROM stock WHERE company_id=?""", (cid,)).fetchall()
        moved = {r["item"]: r["d"] for r in c.execute(f"""SELECT vi.item, MAX(v.date) d FROM vitem vi JOIN voucher v ON v.id=vi.voucher_id
            WHERE v.company_id=? AND {LIVE} GROUP BY vi.item""", (cid,))}

    def kind_of(ch):
        ch = ch or ""
        return "cash" if "|Cash-in-Hand|" in ch else "bank" if ("|Bank Accounts|" in ch or "|Bank OD A/c|" in ch) else \
            "debtor" if "|Sundry Debtors|" in ch else "creditor" if "|Sundry Creditors|" in ch else ""
    tot = {"cash": 0.0, "bank": 0.0, "debtor": 0.0, "creditor": 0.0}
    no_mob = no_mail = 0
    for l in led:
        k = kind_of(l["chain"])
        if k:
            tot[k] += l["closing"] or 0
        if k == "debtor" and (l["closing"] or 0) > 0.5:
            no_mob += not (l["mobile"] or l["phone"])
            no_mail += not l["email"]
    # receivables by the age of each unpaid bill, and what falls due soon
    ages = [0.0] * len(AGES)
    over = due15 = due60 = 0.0
    t0 = today.isoformat()
    d15, d60 = (today + timedelta(days=15)).isoformat(), (today + timedelta(days=60)).isoformat()
    for p in bills:
        for b in p["bills"]:
            a = b["amount"]
            if a <= 0.005:
                continue
            age = b.get("age")
            if age is None:
                age = 0
            for i, (lo, hi, _) in enumerate(AGES):
                if lo <= age < hi:
                    ages[i] += a
                    break
            due = b.get("due") or b.get("date")
            if due and due < t0:
                over += a
            elif due and due <= d15:
                due15 += a
            elif due and due <= d60:
                due60 += a
    # sales and receipts a month at a time, the last 12 months
    months = [_month(today, i) for i in range(11, -1, -1)]
    sm = {m: {"month": m, "sales": 0.0, "receipt": 0.0} for m in months}
    for r in mon:
        if r["m"] in sm:
            if r["base"] == "Sales":
                sm[r["m"]]["sales"] += r["s"] or 0
            elif r["base"] == "Credit Note":
                sm[r["m"]]["sales"] -= r["s"] or 0
            else:
                sm[r["m"]]["receipt"] += r["s"] or 0
    this_m, last_m = sm[months[-1]], sm.get(months[-2], {"sales": 0, "receipt": 0})

    def pct(a, b):
        return None if not b else round((a - b) / abs(b) * 100)
    stale = (today - timedelta(days=90)).isoformat()
    idle = [i for i in items if (i["closing_qty"] or 0) > 0 and (moved.get(i["name"]) or "") < stale]
    lost = insights.lost_customers(cid)["customers"]
    q = lkreports.top_items(cid, "sales", "qty", f, t)["items"][:10]
    v = lkreports.top_items(cid, "sales", "value", f, t)["items"][:10]
    return {
        "from": f, "to": t, "today": t0,
        "summary": {"cash": round(tot["cash"], 2), "bank": round(tot["bank"], 2), "inventory": round(inv, 2),
                    "receivable": round(tot["debtor"], 2), "payable": round(-tot["creditor"], 2)},
        "attention": {"inactive_customers": len(lost), "inactive_stock": len(idle), "idle_value": round(sum(i["closing_value"] or 0 for i in idle), 2),
                      "no_mobile": no_mob, "no_email": no_mail},
        "months": [{**x, "sales": round(x["sales"], 2), "receipt": round(x["receipt"], 2)} for x in sm.values()],
        "sales_month": round(this_m["sales"], 2), "receipt_month": round(this_m["receipt"], 2),
        "sales_pct": pct(this_m["sales"], last_m["sales"]), "receipt_pct": pct(this_m["receipt"], last_m["receipt"]),
        "ages": [{"label": AGES[i][2], "amount": round(a, 2)} for i, a in enumerate(ages)],
        "overdue": round(over, 2), "due15": round(due15, 2), "due60": round(due60, 2),
        "top": {"customers": tops["Sales"], "suppliers": tops["Purchase"],
                "items_qty": [{"name": x["item"], "qty": x["qty"], "unit": x["unit"], "value": x["value"]} for x in q],
                "items_value": [{"name": x["item"], "qty": x["qty"], "unit": x["unit"], "value": x["value"]} for x in v]},
        "days": days,
    }
