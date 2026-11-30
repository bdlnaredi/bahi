"""CRM: notes and calls on parties, follow-ups (tasks), leads (enquiries not yet in Tally), and the WhatsApp
inbox (every message to and from the linked WhatsApp number). Kept in its own database in the data folder;
nothing here goes to Tally (a won lead becomes a party through the normal "new party" entry).
"""
import json
import os
import re
import sqlite3
import threading
import time
from datetime import date, timedelta

import store

DB = os.path.join(os.environ.get("DATA_DIR", "/data"), "crm.db")
_lock = threading.Lock()
NOTE_KINDS = ("note", "call", "visit", "meeting", "whatsapp")
STAGES = ("new", "contacted", "quoted", "won", "lost")
SOURCES = ("walk-in", "phone", "whatsapp", "referral", "online", "other")
WINDOW = 24 * 3600            # WhatsApp lets a business write freely for 24 hours after the customer's last message

SCHEMA = """
CREATE TABLE IF NOT EXISTS note(id INTEGER PRIMARY KEY, company TEXT, party TEXT, lead INT, kind TEXT, text TEXT,
  by TEXT, at REAL);
CREATE INDEX IF NOT EXISTS ix_note ON note(company, party);
CREATE TABLE IF NOT EXISTS task(id INTEGER PRIMARY KEY, company TEXT, party TEXT, lead INT, title TEXT, due TEXT,
  assigned TEXT, status TEXT DEFAULT 'open', by TEXT, at REAL, done_at REAL, done_by TEXT);
CREATE INDEX IF NOT EXISTS ix_task ON task(company, status, due);
CREATE TABLE IF NOT EXISTS lead(id INTEGER PRIMARY KEY, company TEXT, name TEXT, mobile TEXT, place TEXT, source TEXT,
  interest TEXT, value REAL, stage TEXT, assigned TEXT, lost_reason TEXT, party TEXT, by TEXT, at REAL, updated REAL);
CREATE TABLE IF NOT EXISTS wamsg(id INTEGER PRIMARY KEY, wamid TEXT, number TEXT, dir TEXT, kind TEXT, text TEXT,
  media TEXT, by TEXT, at REAL, status TEXT, seen INT DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_wamsg ON wamsg(number, at);
CREATE UNIQUE INDEX IF NOT EXISTS ux_wamid ON wamsg(wamid) WHERE wamid<>'';
"""


def conn():
    os.makedirs(os.path.dirname(DB), exist_ok=True)
    c = sqlite3.connect(DB, timeout=30)
    c.row_factory = sqlite3.Row
    c.executescript(SCHEMA)
    return c


def _rows(c, sql, args=()):
    return [dict(r) for r in c.execute(sql, args)]


def _co(cid):
    return next((c["name"] for c in store.companies() if c["id"] == cid), "")


def _digits(s):
    return re.sub(r"\D", "", s or "")[-10:]


def _clean_text(s, n=2000):
    return str(s or "").strip()[:n]


# ---------------------------------------------------------------- who a number belongs to
def party_numbers(cid, party):
    """The party's mobile numbers in Tally (10 digits each)."""
    with store.conn() as c:
        r = c.execute("SELECT mobile, phone FROM ledger WHERE company_id=? AND name=?", (cid, party)).fetchone()
    if not r:
        return []
    out = []
    for x in re.split(r"[,/;]", f"{r['mobile'] or ''},{r['phone'] or ''}"):
        d = _digits(x)
        if len(d) == 10 and d not in out:
            out.append(d)
    return out


def who(number):
    """[(cid, company, party)] whose ledger has this mobile number, and [lead ids] with it."""
    d = _digits(number)
    found = []
    if len(d) == 10:
        for co in store.companies():
            with store.conn() as c:
                for r in c.execute("""SELECT name, mobile, phone FROM ledger WHERE company_id=? AND
                        (mobile LIKE ? OR phone LIKE ?)""", (co["id"], f"%{d[-4:]}%", f"%{d[-4:]}%")):
                    nums = [_digits(x) for x in re.split(r"[,/;]", f"{r['mobile'] or ''},{r['phone'] or ''}")]
                    if d in nums:
                        found.append((co["id"], co["name"], r["name"]))
    with conn() as c:
        leads = [dict(r) for r in c.execute("SELECT id, name, company, stage FROM lead WHERE mobile LIKE ?", (f"%{d}",))] if len(d) == 10 else []
    return found, leads


# ---------------------------------------------------------------- notes and calls
def add_note(cid, party, kind, text, by, lead=None):
    kind = kind if kind in NOTE_KINDS else "note"
    text = _clean_text(text)
    if not text:
        raise ValueError("Write something first.")
    with _lock, conn() as c:
        c.execute("INSERT INTO note(company, party, lead, kind, text, by, at) VALUES(?,?,?,?,?,?,?)",
                  (_co(cid), party or "", lead, kind, text, by, time.time()))
    return {"ok": True}


def delete_note(nid, user):
    with _lock, conn() as c:
        r = c.execute("SELECT by FROM note WHERE id=?", (nid,)).fetchone()
        if not r:
            return False
        if not user.get("owner") and r["by"] != user.get("name"):
            raise PermissionError("Only the owner, or whoever wrote it, can delete a note.")
        c.execute("DELETE FROM note WHERE id=?", (nid,))
    return True


# ---------------------------------------------------------------- follow-ups
def add_task(cid, data, by):
    title = _clean_text(data.get("title"), 300)
    if not title:
        raise ValueError("Write what to follow up.")
    due = str(data.get("due") or date.today().isoformat())
    date.fromisoformat(due)
    with _lock, conn() as c:
        cur = c.execute("""INSERT INTO task(company, party, lead, title, due, assigned, by, at) VALUES(?,?,?,?,?,?,?,?)""",
                        (_co(cid), _clean_text(data.get("party"), 200), data.get("lead") or None, title, due,
                         _clean_text(data.get("assigned"), 60), by, time.time()))
        return {"id": cur.lastrowid}


def update_task(tid, data, user):
    with _lock, conn() as c:
        t = c.execute("SELECT * FROM task WHERE id=?", (tid,)).fetchone()
        if not t:
            raise ValueError("That follow-up isn't there any more.")
        if "status" in data:
            done = data["status"] == "done"
            c.execute("UPDATE task SET status=?, done_at=?, done_by=? WHERE id=?",
                      ("done" if done else "open", time.time() if done else None, (user.get("name") or "Owner") if done else None, tid))
        if "due" in data:
            date.fromisoformat(str(data["due"]))
            c.execute("UPDATE task SET due=? WHERE id=?", (str(data["due"]), tid))
        if "assigned" in data:
            c.execute("UPDATE task SET assigned=? WHERE id=?", (_clean_text(data["assigned"], 60), tid))
        if "title" in data and _clean_text(data["title"], 300):
            c.execute("UPDATE task SET title=? WHERE id=?", (_clean_text(data["title"], 300), tid))
        if data.get("delete"):
            if not user.get("owner") and t["by"] != user.get("name"):
                raise PermissionError("Only the owner, or whoever made it, can delete a follow-up.")
            c.execute("DELETE FROM task WHERE id=?", (tid,))
    return {"ok": True}


def tasks(cid, view="open", mine=None, party=None, lead=None):
    """view: open (overdue, today, upcoming) or done (last 60 days)."""
    co = _co(cid)
    q, a = "SELECT * FROM task WHERE company=?", [co]
    if party:
        q += " AND party=?"
        a.append(party)
    if lead:
        q += " AND lead=?"
        a.append(lead)
    if mine:
        q += " AND (assigned=? OR (assigned='' AND by=?))"
        a += [mine, mine]
    if view == "done":
        q += " AND status='done' AND done_at>? ORDER BY done_at DESC"
        a.append(time.time() - 60 * 86400)
    else:
        q += " AND status='open' ORDER BY due, id"
    with conn() as c:
        rows = _rows(c, q, a)
        names = {r["id"]: r["name"] for r in c.execute("SELECT id, name FROM lead WHERE company=?", (co,))}
    today = date.today().isoformat()
    for r in rows:
        r["lead_name"] = names.get(r["lead"], "") if r["lead"] else ""
        r["when"] = "done" if r["status"] == "done" else "overdue" if r["due"] < today else "today" if r["due"] == today else "later"
    return rows


def task_counts(cid, user=None):
    today = date.today().isoformat()
    mine = None if not user or user.get("owner") else user.get("name")
    rows = tasks(cid, "open", mine)
    return {"overdue": sum(1 for r in rows if r["due"] < today), "today": sum(1 for r in rows if r["due"] == today),
            "open": len(rows)}


# ---------------------------------------------------------------- leads
def save_lead(cid, data, by, lid=None):
    name = _clean_text(data.get("name"), 120)
    if not name:
        raise ValueError("Enter the name.")
    mobile = re.sub(r"[^\d+]", "", str(data.get("mobile") or ""))[:16]
    if mobile and len(_digits(mobile)) != 10:
        raise ValueError("Enter a 10-digit mobile number.")
    stage = data.get("stage") if data.get("stage") in STAGES else "new"
    source = data.get("source") if data.get("source") in SOURCES else "other"
    try:
        value = round(float(data.get("value") or 0), 2)
    except (TypeError, ValueError):
        raise ValueError("The value is a number.")
    vals = (name, mobile, _clean_text(data.get("place"), 120), source, _clean_text(data.get("interest"), 1000), value, stage,
            _clean_text(data.get("assigned"), 60), _clean_text(data.get("lost_reason"), 300), _clean_text(data.get("party"), 200))
    with _lock, conn() as c:
        if lid:
            if not c.execute("SELECT 1 FROM lead WHERE id=?", (lid,)).fetchone():
                raise ValueError("That enquiry isn't there any more.")
            c.execute("""UPDATE lead SET name=?, mobile=?, place=?, source=?, interest=?, value=?, stage=?, assigned=?,
                lost_reason=?, party=?, updated=? WHERE id=?""", vals + (time.time(), lid))
            return {"id": lid}
        cur = c.execute("""INSERT INTO lead(name, mobile, place, source, interest, value, stage, assigned, lost_reason, party,
            company, by, at, updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)""", vals + (_co(cid), by, time.time(), time.time()))
        return {"id": cur.lastrowid}


def leads(cid, stage="", q=""):
    co = _co(cid)
    with conn() as c:
        rows = _rows(c, """SELECT l.*, (SELECT MIN(due) FROM task t WHERE t.lead=l.id AND t.status='open') next_due,
            (SELECT MAX(at) FROM note n WHERE n.lead=l.id) last_note FROM lead l WHERE company=?
            AND (?='' OR stage=?) AND (?='' OR name LIKE ? OR mobile LIKE ? OR place LIKE ? OR interest LIKE ?)
            ORDER BY CASE stage WHEN 'won' THEN 1 WHEN 'lost' THEN 2 ELSE 0 END, updated DESC""",
                     (co, stage, stage, q, f"%{q}%", f"%{q}%", f"%{q}%", f"%{q}%"))
        counts = {r["stage"]: r["n"] for r in c.execute("SELECT stage, COUNT(*) n FROM lead WHERE company=? GROUP BY stage", (co,))}
        value = {r["stage"]: r["v"] for r in c.execute("SELECT stage, SUM(value) v FROM lead WHERE company=? GROUP BY stage", (co,))}
    return {"leads": rows, "counts": counts, "value": value}


def lead(cid, lid):
    with conn() as c:
        r = c.execute("SELECT * FROM lead WHERE id=? AND company=?", (lid, _co(cid))).fetchone()
        if not r:
            return None
        notes = _rows(c, "SELECT * FROM note WHERE lead=? ORDER BY at DESC", (lid,))
    out = dict(r)
    out["notes"] = notes
    out["tasks"] = tasks(cid, "open", lead=lid) + tasks(cid, "done", lead=lid)
    out["chat"] = chat_summary(out["mobile"]) if out["mobile"] else None
    return out


# ---------------------------------------------------------------- WhatsApp messages
def wa_store(wamid, number, direction, kind, text, media="", by="", at=None, status=""):
    """Keep one WhatsApp message (in: from the customer; out: sent by Bahi or staff in Bahi; echo: sent from the
    phone's WhatsApp Business app)."""
    number = re.sub(r"\D", "", number or "")
    if not number:
        return
    with _lock, conn() as c:
        try:
            c.execute("""INSERT INTO wamsg(wamid, number, dir, kind, text, media, by, at, status, seen) VALUES(?,?,?,?,?,?,?,?,?,?)""",
                      (wamid or "", number, direction, kind or "text", (text or "")[:4000], media or "", by or "",
                       at or time.time(), status, 0 if direction == "in" else 1))
        except sqlite3.IntegrityError:
            pass                                     # Meta sent the same message twice


def wa_status(wamid, status):
    with _lock, conn() as c:
        c.execute("UPDATE wamsg SET status=? WHERE wamid=?", (status, wamid))


def chats(q=""):
    """Every conversation, newest first, with who it is and how many messages are unread."""
    with conn() as c:
        rows = _rows(c, """SELECT number, MAX(at) last, SUM(CASE WHEN dir='in' AND seen=0 THEN 1 ELSE 0 END) unread,
            MAX(CASE WHEN dir='in' THEN at END) last_in FROM wamsg GROUP BY number ORDER BY last DESC LIMIT 300""")
        lastmsg = {}
        for r in rows:
            m = c.execute("SELECT dir, kind, text FROM wamsg WHERE number=? ORDER BY at DESC, id DESC LIMIT 1", (r["number"],)).fetchone()
            lastmsg[r["number"]] = dict(m) if m else {}
    out = []
    for r in rows:
        parties, ls = who(r["number"])
        name = parties[0][2] if parties else ls[0]["name"] if ls else ""
        if q and q.lower() not in (name + r["number"]).lower():
            continue
        r.update(name=name, parties=[{"cid": p[0], "company": p[1], "party": p[2]} for p in parties],
                 leads=ls, preview=lastmsg.get(r["number"], {}),
                 open=bool(r["last_in"] and time.time() - r["last_in"] < WINDOW))
        out.append(r)
    return out


def full_number(number):
    """The number as WhatsApp writes it (with country code). A 10-digit number from a Tally ledger is matched to a
    chat already there, or taken as an Indian number."""
    number = re.sub(r"\D", "", number or "")
    if len(number) == 10:
        with conn() as c:
            r = c.execute("SELECT number FROM wamsg WHERE number LIKE ? ORDER BY at DESC LIMIT 1", (f"%{number}",)).fetchone()
        number = r["number"] if r else "91" + number
    return number


def chat(number, mark_seen=True):
    number = full_number(number)
    with conn() as c:
        msgs = _rows(c, "SELECT * FROM wamsg WHERE number=? ORDER BY at, id", (number,))
    if mark_seen:
        with _lock, conn() as c:
            c.execute("UPDATE wamsg SET seen=1 WHERE number=? AND seen=0", (number,))
    last_in = max([m["at"] for m in msgs if m["dir"] == "in"] or [0])
    parties, ls = who(number)
    return {"number": number, "messages": msgs[-500:], "open": bool(last_in and time.time() - last_in < WINDOW),
            "closes": last_in + WINDOW if last_in else 0,
            "parties": [{"cid": p[0], "company": p[1], "party": p[2]} for p in parties], "leads": ls}


def chat_summary(number):
    d = _digits(number)
    if len(d) != 10:
        return None
    with conn() as c:
        r = c.execute("""SELECT number, COUNT(*) n, MAX(at) last FROM wamsg WHERE number LIKE ? GROUP BY number
            ORDER BY last DESC LIMIT 1""", (f"%{d}",)).fetchone()
    return dict(r) if r else None


def unread():
    with conn() as c:
        return c.execute("SELECT COUNT(DISTINCT number) FROM wamsg WHERE dir='in' AND seen=0").fetchone()[0]


# ---------------------------------------------------------------- a party's timeline
def timeline(cid, party, days=120):
    """Everything about one party, newest first: Tally vouchers, notes and calls, follow-ups, WhatsApp messages,
    payment reminders sent."""
    since = (date.today() - timedelta(days=days)).isoformat()
    co = _co(cid)
    items = []
    with store.conn() as c:
        for v in c.execute("""SELECT v.id, v.date, v.vtype, v.base, v.number, SUM(vl.amount) amt FROM vline vl
                JOIN voucher v ON v.id=vl.voucher_id WHERE v.company_id=? AND vl.ledger=? AND v.date>=? AND v.status=''
                GROUP BY v.id ORDER BY v.date DESC LIMIT 400""", (cid, party, since)):
            items.append({"type": "voucher", "at": v["date"], "vid": v["id"], "title": f"{v['vtype']} {v['number']}".strip(),
                          "amount": round(v["amt"] or 0, 2), "base": v["base"]})
    with conn() as c:
        for n in c.execute("SELECT * FROM note WHERE company=? AND party=? ORDER BY at DESC LIMIT 300", (co, party)):
            items.append({"type": "note", "at": time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(n["at"])), "id": n["id"],
                          "kind": n["kind"], "text": n["text"], "by": n["by"]})
    for t in tasks(cid, "open", party=party) + tasks(cid, "done", party=party):
        items.append({**t, "type": "task", "created": t["at"],
                      "at": t["due"] if t["status"] == "open" else time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(t["done_at"] or 0))})
    nums = party_numbers(cid, party)
    if nums:
        with conn() as c:
            q = " OR ".join("number LIKE ?" for _ in nums)
            for m in c.execute(f"SELECT * FROM wamsg WHERE ({q}) AND at>? ORDER BY at DESC LIMIT 200",
                               [f"%{n}" for n in nums] + [time.mktime(date.fromisoformat(since).timetuple())]):
                items.append({"type": "wa", "at": time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(m["at"])), "dir": m["dir"],
                              "text": m["text"], "kind": m["kind"], "number": m["number"], "by": m["by"]})
    try:
        import insights
        r = insights._load(insights.SENT_FILE, {}).get(str(cid), {}).get(party)
        if r:
            items.append({"type": "reminder", "at": time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(r["t"])), "by": r.get("by", "")})
    except Exception:
        pass
    items.sort(key=lambda x: x["at"], reverse=True)
    open_tasks = [t for t in tasks(cid, "open", party=party)]
    return {"party": party, "since": since, "items": items, "numbers": nums, "open_tasks": open_tasks}


def wa_forget(number):
    """What's kept of a WhatsApp number, deleted on the customer's request: its messages, and enquiries from it that
    never became a party (with their notes and follow-ups)."""
    number = re.sub(r"\D", "", number or "")
    with conn() as c:
        n = c.execute("DELETE FROM wamsg WHERE number=? OR number=?", (number, number[-10:])).rowcount
        ids = [r[0] for r in c.execute("SELECT id FROM lead WHERE (party IS NULL OR party='') AND mobile<>'' AND "
                                       "substr(replace(replace(mobile,' ',''),'-',''), -10)=?", (number[-10:],))]
        for i in ids:
            c.execute("DELETE FROM note WHERE lead=?", (i,))
            c.execute("DELETE FROM task WHERE lead=?", (i,))
            c.execute("DELETE FROM lead WHERE id=?", (i,))
    return n + len(ids)
