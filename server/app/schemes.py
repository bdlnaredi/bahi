"""Supplier schemes: targets a supplier or company offers for buying from them in a period, such as "buy 500 bags
of cement between April and June, get Rs 10 a bag back" or "purchases over Rs 10 lakh this quarter earn 1%".
The owner writes the scheme once; Bahi works out how far the purchases in Tally have got, what is left to buy,
and the reward earned. Kept in schemes.json next to the database. Tally is only read, never changed."""
import json
import os
import threading
import time
import uuid
from datetime import date

import store

PATH = os.path.join(os.path.dirname(store.DB_PATH), "schemes.json")
LIVE = "v.posting=1 AND v.status=''"
PER = ("unit", "pct", "flat")          # reward: per unit bought, % of the purchase value, or a fixed amount
CLAIM = ("", "claimed", "received")
_lock = threading.Lock()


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


def _num(v, what, minimum=0.0):
    try:
        n = float(str(v).replace(",", "").strip())
    except ValueError:
        raise ValueError(f"Type a number for {what}.")
    if n < minimum:
        raise ValueError(f"{what[0].upper() + what[1:]} can't be below {minimum:g}.")
    return n


def clean(d):
    name = str(d.get("name") or "").strip()[:80]
    if not name:
        raise ValueError("Give the scheme a name, for example \"Cement Q1 bag scheme\".")
    try:
        f, t = date.fromisoformat(str(d.get("from"))), date.fromisoformat(str(d.get("to")))
    except ValueError:
        raise ValueError("Pick the scheme's start and end dates.")
    if t < f:
        raise ValueError("The end date is before the start date.")
    measure = "value" if d.get("measure") == "value" else "qty"
    slabs = []
    for s in d.get("slabs") or []:
        if not str(s.get("target") or "").strip():
            continue
        per = s.get("per") if s.get("per") in PER else ("unit" if measure == "qty" else "pct")
        if measure == "value" and per == "unit":
            per = "pct"
        slabs.append({"target": _num(s.get("target"), "the target", 0.001), "reward": _num(s.get("reward") or 0, "the reward"), "per": per})
    if not slabs:
        raise ValueError("Add at least one target, for example 500 bags.")
    slabs.sort(key=lambda s: s["target"])
    claim = d.get("claim") or {}
    return {"name": name, "supplier": str(d.get("supplier") or "").strip()[:120],
            "items": [str(x)[:120] for x in (d.get("items") or []) if str(x).strip()][:200],
            "groups": [str(x)[:120] for x in (d.get("groups") or []) if str(x).strip()][:50],
            "measure": measure, "from": f.isoformat(), "to": t.isoformat(), "slabs": slabs,
            "returns": d.get("returns", True) is not False, "note": str(d.get("note") or "").strip()[:500],
            "claim": {"status": claim.get("status") if claim.get("status") in CLAIM else "",
                      "amount": round(_num(claim.get("amount") or 0, "the amount received"), 2),
                      "note": str(claim.get("note") or "").strip()[:200], "date": str(claim.get("date") or "")[:10]}}


def all_for(company):
    return _load().get(company, [])


def save(company, d, sid=""):
    s = clean(d)
    with _lock:
        allx = _load()
        lst = allx.setdefault(company, [])
        if sid:
            old = next((x for x in lst if x["id"] == sid), None)
            if not old:
                raise ValueError("That scheme isn't here any more.")
            old.update(s, updated=time.time())
            s = old
        else:
            s.update(id=uuid.uuid4().hex[:10], created=time.time())
            lst.append(s)
        _save(allx)
    return s


def remove(company, sid):
    with _lock:
        allx = _load()
        allx[company] = [x for x in allx.get(company, []) if x["id"] != sid]
        _save(allx)


def _reward(slab, qty, value):
    if not slab:
        return 0.0
    if slab["per"] == "unit":
        return slab["reward"] * qty
    if slab["per"] == "pct":
        return slab["reward"] / 100 * value
    return slab["reward"]


def progress(cid, s, bills=False):
    """How far a scheme has got: quantity and value bought (returns taken off), the slab reached and the next one,
    what is left to buy, the reward so far, and the pace needed to reach the next slab in the days left."""
    q = [cid, s["from"], s["to"]]
    bases = ("'Purchase','Debit Note'" if s.get("returns", True) else "'Purchase'")
    where = f"v.company_id=? AND {LIVE} AND v.date BETWEEN ? AND ? AND v.base IN ({bases})"
    if s.get("supplier"):
        where += " AND v.party=?"
        q.append(s["supplier"])
    with store.conn() as c:
        group_of = {r["name"]: r["parent"] or "" for r in c.execute("SELECT name, parent FROM stock WHERE company_id=?", (cid,))}
        rows = c.execute(f"""SELECT v.id, v.date, v.vtype, v.base, v.number, v.party, vi.item, vi.qty, vi.unit, vi.amount
            FROM vitem vi JOIN voucher v ON v.id=vi.voucher_id WHERE {where} ORDER BY v.date, v.id""", q).fetchall()
    items, groups = set(s.get("items") or []), set(s.get("groups") or [])
    units, value, per_bill = {}, 0.0, {}
    for r in rows:
        if (items or groups) and r["item"] not in items and group_of.get(r["item"], "") not in groups:
            continue
        sign = -1 if r["base"] == "Debit Note" else 1
        qq, vv = abs(r["qty"] or 0) * sign, abs(r["amount"] or 0) * sign
        u = (r["unit"] or "").strip()
        units[u] = units.get(u, 0) + qq
        value += vv
        if bills:
            b = per_bill.setdefault(r["id"], {"id": r["id"], "date": r["date"], "vtype": r["vtype"], "number": r["number"],
                                              "party": r["party"], "qty": 0.0, "value": 0.0, "return": sign < 0})
            b["qty"] += qq
            b["value"] += vv
    unit = max(units, key=lambda k: abs(units[k])) if units else ""
    qty = units.get(unit, 0.0)
    got = qty if s["measure"] == "qty" else value
    slabs = s["slabs"]
    reached = max((x for x in slabs if got >= x["target"] - 1e-9), key=lambda x: x["target"], default=None)
    nxt = min((x for x in slabs if got < x["target"] - 1e-9), key=lambda x: x["target"], default=None)
    today = date.today()
    f, t = date.fromisoformat(s["from"]), date.fromisoformat(s["to"])
    total_days = (t - f).days + 1
    gone = min(max((today - f).days + 1, 0), total_days)
    left_days = max((t - today).days + 1, 0) if today >= f else total_days
    state = "upcoming" if today < f else "ended" if today > t else "running"
    projected = got / gone * total_days if gone and state == "running" else got
    likely = max((x for x in slabs if projected >= x["target"] - 1e-9), key=lambda x: x["target"], default=None)
    need = (nxt["target"] - got) if nxt else 0.0
    out = {**s, "unit": unit, "units": {k: round(v, 3) for k, v in units.items() if abs(v) > 1e-9},
           "mixed_units": s["measure"] == "qty" and len([k for k, v in units.items() if abs(v) > 1e-9]) > 1,
           "qty": round(qty, 3), "value": round(value, 2), "got": round(got, 3),
           "reached": reached, "next": nxt, "need": round(need, 3),
           "per_day": round(need / left_days, 3) if nxt and left_days else None,
           "earned": round(_reward(reached, qty, value), 2), "next_reward": round(_reward(nxt, max(qty, nxt["target"]) if nxt and s["measure"] == "qty" else qty,
                                                                                            max(value, nxt["target"]) if nxt and s["measure"] == "value" else value), 2) if nxt else None,
           "projected": round(projected, 3), "likely": likely, "state": state, "days_left": left_days, "days_total": total_days,
           "top": slabs[-1]["target"], "pct": round(min(got / slabs[-1]["target"] * 100, 100), 1) if slabs[-1]["target"] else 0}
    if bills:
        out["bills"] = sorted(({**b, "qty": round(b["qty"], 3), "value": round(b["value"], 2)} for b in per_bill.values()),
                              key=lambda b: (b["date"], b["id"]), reverse=True)[:300]
    return out


def overview(cid, company):
    """Every scheme of the company with its progress: running ones first (ending soonest), then upcoming, then ended."""
    order = {"running": 0, "upcoming": 1, "ended": 2}
    lst = [progress(cid, s) for s in all_for(company)]
    lst.sort(key=lambda x: (order[x["state"]], x["to"] if x["state"] != "ended" else "", x["from"]))
    if lst:
        lst_ended = [x for x in lst if x["state"] == "ended"]
        lst_ended.sort(key=lambda x: x["to"], reverse=True)
        lst = [x for x in lst if x["state"] != "ended"] + lst_ended
    return {"schemes": lst}


def nudges(cid, company, within=15):
    """Running schemes ending within `within` days whose next slab isn't reached: for the Home screen."""
    out = []
    for s in all_for(company):
        p = progress(cid, s)
        if p["state"] == "running" and p["next"] and p["days_left"] <= within:
            out.append({"id": p["id"], "name": p["name"], "need": p["need"], "unit": p["unit"], "measure": p["measure"],
                        "days_left": p["days_left"], "next_reward": p["next_reward"]})
    return out
