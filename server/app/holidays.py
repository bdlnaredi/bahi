"""The business's days off, for its public page: weekly (every Sunday), every other week (alternate Tuesdays from a
date), monthly (2nd and 4th Saturday, or the 1st of every month), Amavasya and Purnima, and one-off dates.

Amavasya and Purnima are taken as the day (Indian time) of the astronomical new and full moon, worked out with
Meeus's method (Astronomical Algorithms, ch. 49, accurate to a few minutes). A panchang that counts the tithi at
sunrise can put it a day later when the moon turns near midnight; the owner can then add that day as a one-off."""
import math
import re
from datetime import date, datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))
DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
NTH = {1: "1st", 2: "2nd", 3: "3rd", 4: "4th", 5: "5th", -1: "last"}


# ---------------------------------------------------------------- the moon
def _phase_jde(k):
    """Julian Ephemeris Day of the new moon (k whole) or full moon (k + 0.5), Meeus 49.1 with the main corrections."""
    T = k / 1236.85
    jde = (2451550.09766 + 29.530588861 * k + 0.00015437 * T ** 2 - 0.000000150 * T ** 3 + 0.00000000073 * T ** 4)
    E = 1 - 0.002516 * T - 0.0000074 * T ** 2
    r = math.radians
    M = r(2.5534 + 29.10535670 * k - 0.0000014 * T ** 2 - 0.00000011 * T ** 3)
    Mp = r(201.5643 + 385.81693528 * k + 0.0107582 * T ** 2 + 0.00001238 * T ** 3 - 0.000000058 * T ** 4)
    F = r(160.7108 + 390.67050284 * k - 0.0016118 * T ** 2 - 0.00000227 * T ** 3 + 0.000000011 * T ** 4)
    Om = r(124.7746 - 1.56375588 * k + 0.0020672 * T ** 2 + 0.00000215 * T ** 3)
    sin = math.sin
    if k % 1 == 0:      # new moon
        c = (-0.40720 * sin(Mp) + 0.17241 * E * sin(M) + 0.01608 * sin(2 * Mp) + 0.01039 * sin(2 * F)
             + 0.00739 * E * sin(Mp - M) - 0.00514 * E * sin(Mp + M) + 0.00208 * E * E * sin(2 * M)
             - 0.00111 * sin(Mp - 2 * F) - 0.00057 * sin(Mp + 2 * F) + 0.00056 * E * sin(2 * Mp + M)
             - 0.00042 * sin(3 * Mp) + 0.00042 * E * sin(M + 2 * F) + 0.00038 * E * sin(M - 2 * F)
             - 0.00024 * E * sin(2 * Mp - M) - 0.00017 * sin(Om) - 0.00007 * sin(Mp + 2 * M)
             + 0.00004 * sin(2 * Mp - 2 * F) + 0.00004 * sin(3 * M) + 0.00003 * sin(Mp + M - 2 * F)
             + 0.00003 * sin(2 * Mp + 2 * F) - 0.00003 * sin(Mp + M + 2 * F) + 0.00003 * sin(Mp - M + 2 * F)
             - 0.00002 * sin(Mp - M - 2 * F) - 0.00002 * sin(3 * Mp + M) + 0.00002 * sin(4 * Mp))
    else:               # full moon
        c = (-0.40614 * sin(Mp) + 0.17302 * E * sin(M) + 0.01614 * sin(2 * Mp) + 0.01043 * sin(2 * F)
             + 0.00734 * E * sin(Mp - M) - 0.00515 * E * sin(Mp + M) + 0.00209 * E * E * sin(2 * M)
             - 0.00111 * sin(Mp - 2 * F) - 0.00057 * sin(Mp + 2 * F) + 0.00056 * E * sin(2 * Mp + M)
             - 0.00042 * sin(3 * Mp) + 0.00042 * E * sin(M + 2 * F) + 0.00038 * E * sin(M - 2 * F)
             - 0.00024 * E * sin(2 * Mp - M) - 0.00017 * sin(Om) - 0.00007 * sin(Mp + 2 * M)
             + 0.00004 * sin(2 * Mp - 2 * F) + 0.00004 * sin(3 * M) + 0.00003 * sin(Mp + M - 2 * F)
             + 0.00003 * sin(2 * Mp + 2 * F) - 0.00003 * sin(Mp + M + 2 * F) + 0.00003 * sin(Mp - M + 2 * F)
             - 0.00002 * sin(Mp - M - 2 * F) - 0.00002 * sin(3 * Mp + M) + 0.00002 * sin(4 * Mp))
    return jde + c


def _ist_date(jde):
    # TT to UT: about 69 seconds these years
    secs = (jde - 2440587.5) * 86400 - 69
    return datetime.fromtimestamp(secs, timezone.utc).astimezone(IST).date()


def moons(start, end):
    """{date: "amavasya" | "purnima"} for new and full moons from start to end (dates, Indian time)."""
    out = {}
    k0 = math.floor((start.year + (start.timetuple().tm_yday - 1) / 365.25 - 2000) * 12.3685) - 1
    k = k0
    while True:
        for kk, name in ((k, "amavasya"), (k + 0.5, "purnima")):
            d = _ist_date(_phase_jde(kk))
            if start <= d <= end:
                out[d] = name
        if _ist_date(_phase_jde(k)) > end:
            return out
        k += 1


# ---------------------------------------------------------------- the rules
def clean(h):
    """The owner's holiday settings, checked."""
    h = h if isinstance(h, dict) else {}
    weekly = sorted({int(x) for x in h.get("weekly", []) if str(x).isdigit() and 0 <= int(x) <= 6})
    biweekly = []
    for b in h.get("biweekly", [])[:7]:
        try:
            d = date.fromisoformat(str(b.get("from")))
            biweekly.append({"from": d.isoformat()})      # the weekday is the start date's
        except (ValueError, AttributeError):
            pass
    monthly = []
    for m in h.get("monthly", [])[:12]:
        if not isinstance(m, dict):
            continue
        if m.get("date"):
            dd = int(m["date"]) if str(m["date"]).isdigit() else 0
            if 1 <= dd <= 31:
                monthly.append({"date": dd})
        elif str(m.get("nth")) in ("1", "2", "3", "4", "5", "-1") and str(m.get("day", "")).isdigit() and 0 <= int(m["day"]) <= 6:
            monthly.append({"nth": int(m["nth"]), "day": int(m["day"])})
    dates = []
    for x in h.get("dates", [])[:100]:
        try:
            dates.append({"date": date.fromisoformat(str(x.get("date"))).isoformat(), "name": re.sub(r"[<>]", "", str(x.get("name") or ""))[:60]})
        except (ValueError, AttributeError):
            pass
    dates.sort(key=lambda x: x["date"])
    return {"weekly": weekly, "biweekly": biweekly, "monthly": monthly, "amavasya": bool(h.get("amavasya")),
            "purnima": bool(h.get("purnima")), "dates": dates}


def _nth_of(d):
    """Which weekday of the month d is (1st..5th), and whether it's the last one."""
    return (d.day - 1) // 7 + 1, (d + timedelta(days=7)).month != d.month


def why_closed(h, d, moon=None):
    """The reason the business is closed on d, or ''."""
    for x in h["dates"]:
        if x["date"] == d.isoformat():
            return x["name"] or "Holiday"
    if d.weekday() in h["weekly"]:
        return "Weekly off"
    for b in h["biweekly"]:
        f = date.fromisoformat(b["from"])
        if d >= f and (d - f).days % 14 == 0:
            return "Every other " + DAYS[f.weekday()]
    n, last = _nth_of(d)
    for m in h["monthly"]:
        if m.get("date") == d.day:
            return "Monthly off"
        if m.get("day") == d.weekday() and (m.get("nth") == n or (m.get("nth") == -1 and last)):
            return f"{NTH[m['nth']].capitalize()} {DAYS[d.weekday()]}"
    if moon is None:
        moon = moons(d - timedelta(days=1), d + timedelta(days=1)).get(d)
    if moon == "amavasya" and h["amavasya"]:
        return "Amavasya"
    if moon == "purnima" and h["purnima"]:
        return "Purnima"
    return ""


def describe(h):
    """The rules in words, for the page: ["Every Sunday", "2nd and 4th Saturday", "Amavasya"…]."""
    out = []
    if h["weekly"]:
        out.append("Every " + _join([DAYS[i] for i in h["weekly"]]))
    for b in h["biweekly"]:
        f = date.fromisoformat(b["from"])
        out.append(f"Every other {DAYS[f.weekday()]}")
    by_day = {}
    for m in h["monthly"]:
        if m.get("day") is not None and m.get("nth"):
            by_day.setdefault(m["day"], []).append(m["nth"])
    for day, ns in by_day.items():
        ns = sorted(ns, key=lambda n: 9 if n == -1 else n)
        out.append(_join([NTH[n] for n in ns]) + " " + DAYS[day] + " of the month")
    dts = sorted(m["date"] for m in h["monthly"] if m.get("date"))
    if dts:
        out.append(_join([_ord(x) for x in dts]) + " of every month")
    if h["amavasya"]:
        out.append("Amavasya (new moon)")
    if h["purnima"]:
        out.append("Purnima (full moon)")
    return [x for x in out if x]


def upcoming(h, days=60, limit=6, today=None):
    """The next closed days: [(date, reason)], today first if closed."""
    today = today or datetime.now(IST).date()
    mn = moons(today - timedelta(days=1), today + timedelta(days=days + 1))
    out = []
    for i in range(days + 1):
        d = today + timedelta(days=i)
        r = why_closed(h, d, mn.get(d) or "")
        if r:
            out.append((d, r))
            if len(out) >= limit:
                break
    return out


def any_set(h):
    return bool(h["weekly"] or h["biweekly"] or h["monthly"] or h["amavasya"] or h["purnima"] or h["dates"])


def _ord(n):
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def _join(xs):
    return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " and " + xs[-1]
