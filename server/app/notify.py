"""Telegram: a daily summary each morning, and an alert when a large payment comes in."""
import json
import os
import threading
import time
import urllib.parse
import urllib.request
from datetime import date, timedelta

import store

DATA_DIR = os.environ.get("DATA_DIR", "/data")
SETTINGS = os.path.join(DATA_DIR, "telegram.json")
API = os.environ.get("TELEGRAM_API", "https://api.telegram.org")
_lock = threading.Lock()

DEFAULTS = {"token": "", "chat_id": "", "daily": True, "time": "09:00", "alert_min": 50000,
            "alerts": True, "last_daily": "", "alerted": [], "stock_alerts": True, "stock_state": {}, "questions": True,
            "change_alerts": True, "change_days": 1,
            "offset": 0}


def load():
    try:
        with open(SETTINGS) as f:
            return {**DEFAULTS, **json.load(f)}
    except (OSError, ValueError):
        return dict(DEFAULTS)


def save(s):
    tmp = SETTINGS + ".tmp"
    with open(tmp, "w") as f:
        json.dump(s, f)
    os.replace(tmp, SETTINGS)


def public(s):
    """Settings for the app screen - the bot token is never sent back, only whether one is set."""
    return {"configured": bool(s["token"] and s["chat_id"]), "has_token": bool(s["token"]),
            "chat_id": s["chat_id"], "daily": s["daily"], "time": s["time"],
            "alert_min": s["alert_min"], "alerts": s["alerts"], "stock_alerts": s["stock_alerts"],
            "questions": s.get("questions", True), "change_alerts": s.get("change_alerts", True),
            "change_days": s.get("change_days", 1)}


def _call(token, method, params, timeout=15):
    url = f"{API}/bot{token}/{method}"
    data = urllib.parse.urlencode(params).encode()
    with urllib.request.urlopen(urllib.request.Request(url, data=data), timeout=timeout) as r:
        return json.loads(r.read().decode())


def send(text, s=None):
    s = s or load()
    if not (s["token"] and s["chat_id"]):
        raise ValueError("Telegram isn't set up yet.")
    res = _call(s["token"], "sendMessage", {"chat_id": s["chat_id"], "text": text, "parse_mode": "HTML",
                                            "disable_web_page_preview": "true"})
    if not res.get("ok"):
        raise ValueError(res.get("description", "Telegram refused the message."))


def find_chat(token):
    """After you send any message to your bot, this finds the chat it came from."""
    res = _call(token, "getUpdates", {"limit": 20})
    if not res.get("ok"):
        raise ValueError(res.get("description", "That bot token was not accepted."))
    for u in reversed(res.get("result", [])):
        msg = u.get("message") or u.get("channel_post") or {}
        chat = msg.get("chat") or {}
        if chat.get("id"):
            return {"chat_id": str(chat["id"]), "name": chat.get("title") or chat.get("first_name") or chat.get("username") or ""}
    return None


def _inr(n):
    n = round(abs(n or 0))
    s = str(int(n))
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        s = ",".join(parts + [tail])
    return "₹" + s


def _esc(s):
    return (s or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def summary_text(cid, day=None):
    day = day or (date.today() - timedelta(days=1))
    d = day.isoformat()
    month_start = date.today().replace(day=1).isoformat()
    co = next((c for c in store.companies() if c["id"] == cid), None)
    if not co:
        return ""
    with store.conn() as c:
        def one(sql, args):
            r = c.execute(sql, args).fetchone()
            return (r[0] or 0, r[1] or 0)
        s_amt, s_n = one("SELECT SUM(amount), COUNT(*) FROM voucher WHERE company_id=? AND base='Sales' AND posting=1 AND date=?", (cid, d))
        r_amt, r_n = one("SELECT SUM(amount), COUNT(*) FROM voucher WHERE company_id=? AND base='Receipt' AND posting=1 AND date=?", (cid, d))
        p_amt, p_n = one("SELECT SUM(amount), COUNT(*) FROM voucher WHERE company_id=? AND base='Payment' AND posting=1 AND date=?", (cid, d))
        m_amt, m_n = one("SELECT SUM(amount), COUNT(*) FROM voucher WHERE company_id=? AND base='Sales' AND posting=1 AND date>=?",
                         (cid, month_start))
    dash = store.dashboard(cid)
    rec = store.outstanding(cid, "receivable")
    pay = store.outstanding(cid, "payable")
    worst = sorted([p for p in rec["parties"] if p["overdue_amount"] > 0], key=lambda p: -p["overdue_amount"])[:3]
    lines = [f"<b>{_esc(co['name'])}</b>", f"{day.strftime('%a %d %b %Y')}", "",
             f"Sales: <b>{_inr(s_amt)}</b> ({s_n} bills)",
             f"Received: <b>{_inr(r_amt)}</b> ({r_n} receipts)",
             f"Paid out: {_inr(p_amt)} ({p_n} payments)",
             f"Sales this month so far: {_inr(m_amt)} ({m_n} bills)", "",
             f"Cash {_inr(dash['cash'])}, bank {_inr(dash['bank_total'])}",
             f"To receive: <b>{_inr(rec['total'])}</b>, overdue {_inr(rec['overdue'])}",
             f"To pay: {_inr(pay['total'])}, overdue {_inr(pay['overdue'])}"]
    col = store.collections(cid, 7)
    if col["due_soon"] > 0.5:
        n = sum(1 for p in col["parties"] if p["due_soon"] > 0.5)
        lines += [f"Falling due this week: {_inr(col['due_soon'])} from {n} parties"]
    try:
        import insights
        due = insights.due_today_text(cid)
        if due:
            lines += ["", "Today: " + "; ".join(_esc(x) for x in due) + ". Open Bahi, Reminders to send them."]
    except Exception as e:
        print("due today line failed:", e, flush=True)
    if col["promised_today"]:
        lines += ["", "Promised to pay today: " + ", ".join(_esc(x) for x in col["promised_today"][:8])]
    missed = [p["name"] for p in col["parties"] if p["promise_missed"]]
    if missed:
        lines += ["Promise date passed, still unpaid: " + ", ".join(_esc(x) for x in missed[:8])]
    probs = store.stock_problems(cid)
    if probs:
        neg = [p for p in probs if p["state"] == "negative"]
        low = [p for p in probs if p["state"] == "low"]
        lines += ["", "Stock: " + ", ".join(x for x in [f"{len(low)} below minimum" if low else "", f"{len(neg)} negative" if neg else ""] if x)
                  + " - " + ", ".join(_esc(p["name"]) for p in probs[:6]) + (" ..." if len(probs) > 6 else "")]
    if worst:
        lines += ["", "Biggest overdue:"]
        lines += [f"  {_esc(p['name'])}: {_inr(p['overdue_amount'])}" for p in worst]
    if co.get("last_sync") and time.time() - co["last_sync"] > 36 * 3600:
        lines += ["", "Note: Tally hasn't synced for over a day, so these figures may be out of date."]
    return "\n".join(lines)


def alert_new_receipts():
    """Called after every sync: one message per large receipt dated today or yesterday."""
    s = load()
    if not (s["token"] and s["chat_id"] and s["alerts"]):
        return
    since = (date.today() - timedelta(days=1)).isoformat()
    sent = set(s["alerted"])
    new = []
    for co in store.companies():
        with store.conn() as c:
            for v in c.execute("""SELECT guid, date, number, party, amount FROM voucher WHERE company_id=? AND base='Receipt'
                    AND posting=1 AND date>=? AND amount>=? ORDER BY date, id""", (co["id"], since, float(s["alert_min"] or 0))):
                key = f"{co['id']}:{v['guid'] or v['number']}"
                if key not in sent:
                    new.append((key, co["name"], dict(v)))
    for key, cname, v in new[:20]:
        try:
            send(f"Payment received: <b>{_inr(v['amount'])}</b> from {_esc(v['party'])}\n"
                 f"Receipt {_esc(v['number'])}, {v['date']}\n{_esc(cname)}", s)
            sent.add(key)
        except Exception as e:
            print("telegram alert failed:", e)
            break
    with _lock:
        s2 = load()
        s2["alerted"] = list(sent)[-500:]
        save(s2)


def _qty(q, unit):
    return (f"{q:,.3f}".rstrip("0").rstrip(".") + f" {unit}").strip()


def alert_stock():
    """After a sync: one message listing items that have newly gone below their minimum or below zero."""
    s = load()
    if not (s["token"] and s["chat_id"] and s.get("stock_alerts", True)):
        return
    state = dict(s.get("stock_state") or {})
    new_state, msgs = {}, []
    for co in store.companies():
        for p in store.stock_problems(co["id"]):
            key = f"{co['name']}|{p['name']}"
            new_state[key] = p["state"]
            if state.get(key) != p["state"]:
                if p["state"] == "negative":
                    msgs.append((co["name"], f"{_esc(p['name'])}: <b>{_qty(p['qty'], p['unit'])}</b> (negative - an entry may be missing)"))
                else:
                    msgs.append((co["name"], f"{_esc(p['name'])}: <b>{_qty(p['qty'], p['unit'])}</b> left, minimum {_qty(p['min'], p['unit'])}"))
    if msgs:
        by_co = {}
        for cname, m in msgs:
            by_co.setdefault(cname, []).append(m)
        text = "\n\n".join(f"<b>Stock alert</b> - {_esc(cn)}\n" + "\n".join(ms[:25]) for cn, ms in by_co.items())
        try:
            send(text, s)
        except Exception as e:
            print("telegram stock alert failed:", e)
            return
    with _lock:
        s2 = load()
        s2["stock_state"] = new_state      # an item that recovers can alert again next time
        save(s2)


def alert_changes():
    """After a sync: vouchers edited, cancelled or deleted in Tally since the last sync. Only vouchers dated at least
    `change_days` days back (0: every voucher), so correcting a bill made a moment ago doesn't alert."""
    s = load()
    on = s["token"] and s["chat_id"] and s.get("change_alerts", True)
    cut = (date.today() - timedelta(days=int(s.get("change_days", 1) or 0))).isoformat()
    for co in store.companies():
        with store.conn() as c:
            rows = [dict(r) for r in c.execute("""SELECT id, kind, date, vtype, number, party, amount, diff FROM tchange
                WHERE company_id=? AND alerted=0 ORDER BY id""", (co["id"],))]
        if not rows:
            continue
        send_rows = [r for r in rows if r["kind"] == "bulk" or (r["date"] or "") <= cut]
        if on and send_rows:
            word = {"edited": "Edited", "deleted": "Deleted", "cancelled": "Cancelled", "bulk": "Removed"}
            parts = []
            for r in send_rows[:10]:
                head = f"<b>{word.get(r['kind'], r['kind'])}</b>: {_esc(r['vtype'])} {_esc(r['number'])}, {_esc(r['party'])}, {_inr(r['amount'])} ({r['date']})"
                lines = [f"  {_esc(a)}: {_esc(b)}" + (f" → {_esc(c_)}" if c_ else "") for a, b, c_ in json.loads(r["diff"] or "[]")[:4]]
                parts.append("\n".join([head] + lines))
            more = f"\n…and {len(send_rows) - 10} more" if len(send_rows) > 10 else ""
            try:
                send(f"<b>Changed in Tally</b> - {_esc(co['name'])}\n\n" + "\n\n".join(parts) + more
                     + "\n\nSee Reports → Changed in Tally.", s)
            except Exception as e:
                print("telegram change alert failed:", e)
                return
        with store._lock, store.conn() as c:
            c.executemany("UPDATE tchange SET alerted=1 WHERE id=?", [(r["id"],) for r in rows])


def _loop():
    while True:
        try:
            s = load()
            now = time.localtime()
            today = time.strftime("%Y-%m-%d", now)
            if s["token"] and s["chat_id"] and s["daily"] and s["last_daily"] != today \
                    and time.strftime("%H:%M", now) >= (s["time"] or "09:00"):
                for co in store.companies():
                    send(summary_text(co["id"]), s)
                with _lock:
                    s2 = load()
                    s2["last_daily"] = today
                    save(s2)
        except Exception as e:
            print("telegram daily summary failed, trying again in 15 minutes:", e)
            time.sleep(900)
        time.sleep(30)


def start():
    threading.Thread(target=_loop, daemon=True).start()
