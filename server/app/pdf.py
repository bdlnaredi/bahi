"""PDF output laid out like TallyPrime's printed Tax Invoice, voucher and Ledger Account.

Uses the built-in Helvetica fonts for English text; the rupee sign is drawn as a small vector glyph.
Text with Hindi (Devanagari) in it is laid out with Noto Sans Devanagari (letters joined properly by
Pillow's text layout) and placed as a sharp high-resolution stencil, so it prints like normal text.
"""
import os
import re
import zlib
from datetime import date, datetime
from functools import lru_cache

FONT_DIR = os.path.join(os.path.dirname(__file__), "fonts")
SCALE = 8          # stencil pixels per point (576 dpi)


def _cp1252_ok(s):
    try:
        str(s).encode("cp1252")
        return True
    except UnicodeEncodeError:
        return False


@lru_cache(maxsize=32)
def _ufont(bold, px):
    try:
        from PIL import ImageFont
        path = os.path.join(FONT_DIR, "NotoSansDevanagari-%s.ttf" % ("Bold" if bold else "Regular"))
        try:
            return ImageFont.truetype(path, px, layout_engine=ImageFont.Layout.RAQM)
        except Exception:
            return ImageFont.truetype(path, px)
    except Exception:
        return None


def _is_dev(ch):
    o = ord(ch)
    return 0x0900 <= o <= 0x097F or 0xA8E0 <= o <= 0xA8FF or 0x1CD0 <= o <= 0x1CFF or o in (0x200C, 0x200D)


def _runs(s):
    """Splits text into (is_hindi, part). Hindi parts use Noto Sans Devanagari, the rest Helvetica.
    Characters neither font has (emoji and other scripts) are left out."""
    out = []
    for ch in str(s):
        if _is_dev(ch):
            kind = True
        elif _cp1252_ok(ch):
            kind = False
        else:
            continue
        if out and (out[-1][0] == kind or (ch == " " and out[-1][0])):
            out[-1][1].append(ch)
        else:
            out.append((kind, [ch]))
    return [(k, "".join(c)) for k, c in out]


def _unicode_text(s):
    """True when the text needs the Unicode font (Hindi etc.) and it is available."""
    return not _cp1252_ok(s) and _ufont(False, 80) is not None

_W = {32: 278, 33: 278, 34: 355, 35: 556, 36: 556, 37: 889, 38: 667, 39: 191, 40: 333, 41: 333, 42: 389,
      43: 584, 44: 278, 45: 333, 46: 278, 47: 278, 58: 278, 59: 278, 60: 584, 61: 584, 62: 584, 63: 556,
      64: 1015, 65: 667, 66: 667, 67: 722, 68: 722, 69: 667, 70: 611, 71: 778, 72: 722, 73: 278, 74: 500,
      75: 667, 76: 556, 77: 833, 78: 722, 79: 778, 80: 667, 81: 778, 82: 722, 83: 667, 84: 611, 85: 722,
      86: 667, 87: 944, 88: 667, 89: 667, 90: 611, 91: 278, 92: 278, 93: 278, 94: 469, 95: 556, 96: 333,
      97: 556, 98: 556, 99: 500, 100: 556, 101: 556, 102: 278, 103: 556, 104: 556, 105: 222, 106: 222,
      107: 500, 108: 222, 109: 833, 110: 556, 111: 556, 112: 556, 113: 556, 114: 333, 115: 500, 116: 278,
      117: 556, 118: 500, 119: 722, 120: 500, 121: 500, 122: 500, 123: 334, 124: 260, 125: 334, 126: 584}
for _d in range(48, 58):
    _W[_d] = 556

BLACK = (0, 0, 0)
GREY = (0.35, 0.35, 0.35)
STATE_CODES = {}


def width(s, size, bold=False):
    s = str(s)
    if _unicode_text(s):
        return sum(_ufont(bold, int(size * SCALE)).getlength(t) / SCALE if dev else width(t, size, bold) for dev, t in _runs(s))
    return sum(_W.get(ord(ch), 556) for ch in s) * size / 1000 * (1.07 if bold else 1)


def fit(s, size, maxw, bold=False):
    s = str(s or "")
    if width(s, size, bold) <= maxw:
        return s
    while s and width(s + "...", size, bold) > maxw:
        s = s[:-1]
    return s + "..."


def whole(s, size, maxw, bold=False, floor=4.5):
    """The font size at which s fits maxw whole - for numbers that must never be cut short."""
    s = str(s or "")
    w = width(s, size, bold)
    return size if w <= maxw or not w else max(floor, size * maxw / w)


def wrap(s, size, maxw, bold=False):
    out = []
    for para in str(s or "").replace("\r", "").split("\n"):
        cur = ""
        for w in para.split(" "):
            t = (cur + " " + w).strip()
            if width(t, size, bold) <= maxw or not cur:
                cur = t
            else:
                out.append(cur)
                cur = w
        out.append(cur)
    return [x for x in out if x != ""] or [""]


def inr(n, dp=2):
    neg = n < 0
    whole, frac = f"{abs(n):.{dp}f}".split(".")
    if len(whole) > 3:
        head, tail, parts = whole[:-3], whole[-3:], []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        whole = ",".join(parts + [tail])
    return ("-" if neg else "") + whole + "." + frac


def tdate(iso):
    """Tally's printed date style: 7-Apr-26"""
    if not iso:
        return ""
    d = date.fromisoformat(iso)
    return f"{d.day}-{d.strftime('%b')}-{d.strftime('%y')}"


_ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve",
         "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"]
_TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]


def _two(n):
    return _ONES[n] if n < 20 else (_TENS[n // 10] + (" " + _ONES[n % 10] if n % 10 else ""))


def _three(n):
    h, r = divmod(n, 100)
    return ((_ONES[h] + " Hundred" + (" " if r else "")) if h else "") + (_two(r) if r else "")


def words(n):
    """INR One Lakh Fourteen Thousand Six Hundred Forty Five and Eighty Four paise Only"""
    n = round(abs(n), 2)
    rupees, paise = int(n), int(round((n - int(n)) * 100))
    parts = []
    crore, rupees = divmod(rupees, 10 ** 7)
    lakh, rupees = divmod(rupees, 10 ** 5)
    thousand, rupees = divmod(rupees, 1000)
    if crore:
        parts.append((_three(crore) if crore < 1000 else words(crore).replace("INR ", "").replace(" Only", "")) + " Crore")
    if lakh:
        parts.append(_two(lakh) + " Lakh")
    if thousand:
        parts.append(_two(thousand) + " Thousand")
    if rupees:
        parts.append(_three(rupees))
    s = "INR " + (" ".join(parts) if parts else "Zero")
    if paise:
        s += " and " + _two(paise) + " paise"
    return s + " Only"


class PDF:
    W, H = 595.28, 841.89

    def __init__(self):
        self.pages = []
        self.images = []          # (width px, height px, 1-bit stencil bytes)
        self.page_imgs = []
        self.photos = []          # (width px, height px, RGB bytes, alpha bytes): the logo and signature
        self.page_photos = []
        self.new_page()

    def new_page(self):
        self.cur = []
        self.pages.append(self.cur)
        self.page_imgs.append([])
        self.page_photos.append([])

    def _stencil(self, x, y, s, size, bold, color):
        """Draws Unicode text (e.g. Hindi) with its baseline at y, as an image mask painted in `color`."""
        from PIL import Image, ImageDraw
        f = _ufont(bold, int(size * SCALE))
        x0, y0, x1, y1 = f.getbbox(s, anchor="ls")
        w, h = max(1, x1 - x0 + 2), max(1, y1 - y0 + 2)
        im = Image.new("1", (w, h), 1)
        ImageDraw.Draw(im).text((1 - x0, 1 - y0), s, font=f, fill=0, anchor="ls")
        n = len(self.images)
        self.images.append((w, h, im.tobytes()))
        self.page_imgs[-1].append(n)
        self.cur.append(b"q %.3f %.3f %.3f rg %.3f 0 0 %.3f %.3f %.3f cm /Im%d Do Q" % (
            *color, w / SCALE, h / SCALE, x + (x0 - 1) / SCALE, y - (y1 + 1) / SCALE, n))

    @staticmethod
    def _esc(s):
        b = str(s).encode("cp1252", errors="replace")
        return b.replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")

    def text(self, x, y, s, size=8, font="R", align="left", color=BLACK):
        s = str(s)
        bold = font in ("B", "BI")
        if align == "right":
            x -= width(s, size, bold)
        elif align == "center":
            x -= width(s, size, bold) / 2
        if _unicode_text(s):
            for dev, t in _runs(s):      # Hindi parts as stencils, English parts as normal text
                if dev:
                    self._stencil(x, y, t, size, bold, color)
                else:
                    self.text(x, y, t, size, font, "left", color)
                x += width(t, size, bold)
            return
        f = {"R": b"F1", "B": b"F2", "I": b"F3", "BI": b"F4"}[font]
        self.cur.append(b"BT %.3f %.3f %.3f rg /%s %.2f Tf %.2f %.2f Td (" % (*color, f, size, x, y)
                        + self._esc(s) + b") Tj ET")

    def line(self, x1, y1, x2, y2, w=0.5, color=BLACK):
        self.cur.append(b"%.3f %.3f %.3f RG %.2f w %.2f %.2f m %.2f %.2f l S" % (*color, w, x1, y1, x2, y2))

    def box(self, x, y, w, h, lw=0.6):
        self.cur.append(b"0 0 0 RG %.2f w %.2f %.2f %.2f %.2f re S" % (lw, x, y, w, h))

    def rupee(self, x, y, size, bold=False):
        """Draws the rupee sign with its baseline at y; returns its advance width."""
        k = size / 1000
        lw = (85 if bold else 62) * k
        def P(px, py):
            return b"%.2f %.2f" % (x + px * k, y + py * k)
        self.cur.append(b"q 0 0 0 RG 1 J 1 j %.2f w " % lw +
                        P(60, 700) + b" m " + P(500, 700) + b" l " +
                        P(60, 590) + b" m " + P(500, 590) + b" l " +
                        P(60, 700) + b" m " + P(260, 700) + b" l " +
                        P(420, 700) + b" " + P(420, 450) + b" " + P(220, 450) + b" c " +
                        P(90, 450) + b" l " + P(400, 0) + b" l S Q")
        return 560 * k

    def qr(self, x, y, size, data):
        """A QR code with its bottom-left corner at (x, y), `size` points square. Returns False if it can't be made."""
        try:
            import segno
            q = segno.make(data, error="m", micro=False)
        except Exception:
            try:
                import segno
                q = segno.make(data, error="l", micro=False)
            except Exception:
                return False
        rows = list(q.matrix_iter(border=0))
        n = len(rows)
        # one bitmap, one bit per module, scaled without smoothing: crisp edges and no seams for scanners
        data = bytearray()
        for row in rows:
            byte, bits = 0, 0
            for dark in row:
                byte = (byte << 1) | (0 if dark else 1)      # 0 = paint (image mask)
                bits += 1
                if bits == 8:
                    data.append(byte); byte, bits = 0, 0
            if bits:
                data.append((byte << (8 - bits)) | ((1 << (8 - bits)) - 1))
        k = len(self.images)
        self.images.append((n, n, bytes(data)))
        self.page_imgs[-1].append(k)
        self.cur.append(b"q 0 0 0 rg %.3f 0 0 %.3f %.3f %.3f cm /Im%d Do Q" % (size, size, x, y, k))
        return True

    def barcode(self, x, y, w, h, data):
        """A Code 128 barcode (the kind on e-way bills) with its bottom-left corner at (x, y), at most w wide."""
        mods = code128(data)
        if not mods:
            return False
        unit = w / sum(mods)
        ops, pos = [], x
        for i, m in enumerate(mods):
            if i % 2 == 0:                                   # bars and spaces alternate, starting with a bar
                ops.append(b"%.3f %.2f %.3f %.2f re" % (pos, y, m * unit, h))
            pos += m * unit
        self.cur.append(b"q 0 0 0 rg " + b" ".join(ops) + b" f Q")
        return True

    def photo(self, img, x, y, max_w, max_h, align="left"):
        """A colour picture (brand.for_pdf) fitted in max_w × max_h points, bottom at y; x is its left edge, or its
        right edge with align="right". Returns (width, height) drawn, or (0, 0)."""
        if not img:
            return 0, 0
        w, h = img[0], img[1]
        k = min(max_w / w, max_h / h)
        dw, dh = w * k, h * k
        if align == "right":
            x -= dw
        n = len(self.photos)
        self.photos.append(img)
        self.page_photos[-1].append(n)
        self.cur.append(b"q %.3f 0 0 %.3f %.3f %.3f cm /Ph%d Do Q" % (dw, dh, x, y, n))
        return dw, dh

    def money(self, x, y, n, size=8, bold=False, sign=True):
        """Right-aligned amount at x, optionally with the rupee sign in front."""
        s = inr(n)
        self.text(x, y, s, size, "B" if bold else "R", "right")
        if sign:
            self.rupee(x - width(s, size, bold) - 0.62 * size, y, size, bold)

    def output(self, footer=""):
        objs = []

        def add(b):
            objs.append(b)
            return len(objs)

        cat, pages_id = add(None), add(None)
        fonts = [add(b"<< /Type /Font /Subtype /Type1 /BaseFont /%s /Encoding /WinAnsiEncoding >>" % n)
                 for n in (b"Helvetica", b"Helvetica-Bold", b"Helvetica-Oblique", b"Helvetica-BoldOblique")]
        imgs = [add(b"<< /Type /XObject /Subtype /Image /Width %d /Height %d /ImageMask true /Decode [0 1] /Interpolate false "
                    b"/Filter /FlateDecode /Length %d >>\nstream\n" % (w, h, len(z)) + z + b"\nendstream")
                for w, h, z in ((w, h, zlib.compress(data, 9)) for w, h, data in self.images)]
        phs = []
        for w, h, rgb, alpha in self.photos:
            za = zlib.compress(alpha, 9)
            sm = add(b"<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceGray /BitsPerComponent 8 "
                     b"/Filter /FlateDecode /Length %d >>\nstream\n" % (w, h, len(za)) + za + b"\nendstream")
            zr = zlib.compress(rgb, 9)
            phs.append(add(b"<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceRGB /BitsPerComponent 8 "
                           b"/SMask %d 0 R /Interpolate true /Filter /FlateDecode /Length %d >>\nstream\n" % (w, h, sm, len(zr))
                           + zr + b"\nendstream"))
        kids, total = [], len(self.pages)
        for i, ops in enumerate(self.pages, 1):
            extra = []
            if footer:
                extra.append(b"BT 0 0 0 rg /F1 7.5 Tf %.2f 18 Td (" % (self.W / 2 - width(footer, 7.5) / 2)
                             + self._esc(footer) + b") Tj ET")
            if total > 1 and not getattr(self, "no_page_numbers", False):
                pg = f"Page {i} of {total}"
                extra.append(b"BT 0 0 0 rg /F1 7.5 Tf %.2f 18 Td (" % (self.W - 28 - width(pg, 7.5)) + self._esc(pg) + b") Tj ET")
            stream = b"\n".join(ops + extra)
            cid = add(b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream")
            xo = b"".join(b"/Im%d %d 0 R " % (n, imgs[n]) for n in self.page_imgs[i - 1]) + \
                b"".join(b"/Ph%d %d 0 R " % (n, phs[n]) for n in self.page_photos[i - 1])
            kids.append(add(b"<< /Type /Page /Parent %d 0 R /MediaBox [0 0 %.2f %.2f] /Contents %d 0 R "
                            b"/Resources << /Font << /F1 %d 0 R /F2 %d 0 R /F3 %d 0 R /F4 %d 0 R >> /XObject << %s>> >> >>"
                            % (pages_id, self.W, self.H, cid, *fonts, xo)))
        objs[cat - 1] = b"<< /Type /Catalog /Pages %d 0 R >>" % pages_id
        objs[pages_id - 1] = b"<< /Type /Pages /Kids [%s] /Count %d >>" % (
            b" ".join(b"%d 0 R" % k for k in kids), len(kids))
        out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offs = []
        for i, o in enumerate(objs, 1):
            offs.append(len(out))
            out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
        xref = len(out)
        out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
        for o in offs:
            out += b"%010d 00000 n \n" % o
        out += b"trailer\n<< /Size %d /Root %d 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, cat, xref)
        return bytes(out)


def _state_line(state, gstin):
    code = gstin[:2] if gstin and gstin[:2].isdigit() else ""
    if state and code:
        return f"State Name : {state}, Code : {code}"
    return f"State Name : {state}" if state else ""


def _with_pin(addr, pin):
    """Address lines with "Pin: ..." added when Tally keeps the pincode apart and the address doesn't show it."""
    addr = list(addr or [])
    if pin and not any(pin in a for a in addr):
        addr.append(f"Pin: {pin}")
    return addr


def _party_lines(name, addr, gstin, state, extra=()):
    lines = [(name, "B")] + [(a, "R") for a in addr]
    if gstin:
        lines.append((f"GSTIN/UIN : {gstin}", "R"))
    if state or gstin:
        sl = _state_line(state, gstin)
        if sl:
            lines.append((sl, "R"))
    lines += [(e, "R") for e in extra if e]
    return lines


# ---------------------------------------------------------------- GST rates
SLABS = (0.1, 0.25, 1, 1.5, 3, 5, 6, 12, 18, 28, 40)       # GST rates; CGST/SGST are half of these


def _head(name):
    nm = name.upper()
    return "Integrated Tax" if "IGST" in nm else "Central Tax" if "CGST" in nm else \
        "State Tax" if ("SGST" in nm or "UTGST" in nm) else "Cess"


def _named_rate(name):
    """The rate in a tax ledger's name ("CGST OUTPUT 2.5%", "Input IGST @18 %"), or None."""
    m = re.search(r"(\d+(?:\.\d+)?)\s*%", name or "")
    return float(m.group(1)) if m else None


def _snap(rate, head):
    """A worked-out rate snapped to the GST slab it is meant to be (rounding in Tally makes 2.49 of 2.5)."""
    slabs = [x / 2 for x in SLABS] if head in ("Central Tax", "State Tax") else list(SLABS)
    best = min(slabs, key=lambda x: abs(x - rate))
    return best if abs(best - rate) <= max(0.02, rate * 0.004) else round(rate, 2)


def _gst_parts(items, tax_lines):
    heads, named = {}, {}
    for l in tax_lines:
        h = _head(l["ledger"])
        heads[h] = heads.get(h, 0) + abs(l["amount"])
        named.setdefault(h, set()).add(_named_rate(l["ledger"]))
    order = [h for h in ("Integrated Tax", "Central Tax", "State Tax", "Cess") if h in heads]
    groups = {}
    for i in items:
        groups[i.get("hsn") or ""] = groups.get(i.get("hsn") or "", 0.0) + i["amount"]
    return heads, named, order, groups


def _half(h):
    return h in ("Central Tax", "State Tax")


def _rows_for(groups, order, rates):
    """Rows for {key: GST rate}: each head's rate and the tax on that value, as Tally works it out."""
    rows = []
    for k, v in groups.items():
        g = rates[k]
        cells = {}
        for h in order:
            r = None if g is None else (g / 2 if _half(h) else g) if h != "Cess" else None
            cells[h] = (r, None if r is None else round(v * r / 100, 2))
        rows.append((k, v, cells))
    return rows


def gst_summary(items, tax_lines):
    """The HSN-wise tax table: ([heads in order], [(hsn, taxable, {head: (rate, amount)})], how).
    The rate is the one Tally applied to each stock line of the voucher. Without that (an older Tally), the rate
    in the tax ledger's name, or the stock item's rate in Tally when it matches the tax; with one HSN, the tax
    over the value. Otherwise the rate is left blank rather than guessed."""
    heads, named, order, groups = _gst_parts(items, tax_lines)
    if not order:
        return order, [], "none"
    # 1. Tally's own rate on every stock line
    if items and all(i.get("gst") is not None for i in items):
        g2 = {}
        for i in items:
            k = (i.get("hsn") or "", float(i["gst"]))
            g2[k] = g2.get(k, 0.0) + i["amount"]
        rows = _rows_for(g2, order, {k: k[1] for k in g2})
        for (k, v, cells) in rows:
            if "Cess" in cells:          # cess has no rate here: its share of the voucher's cess
                total = sum(g2.values())
                cells["Cess"] = (None, round(heads["Cess"] * v / total, 2) if total else 0)
        return order, [(k[0], v, c) for k, v, c in rows], "tally"
    taxable = sum(i["amount"] for i in items)
    # 2. one rate per head in the tax ledgers' names (all lines at that rate)
    if all(len(named.get(h, ())) == 1 and None not in named[h] for h in order):
        rate = {h: next(iter(named[h])) for h in order}
        rows = [(k, v, {h: (rate[h], round(heads[h] * v / taxable, 2) if taxable else 0) for h in order}) for k, v in groups.items()]
        return order, rows, "named"
    # 3. the stock items' rates in Tally, when they give exactly the tax on the voucher
    if items and all(i.get("gst_master") is not None for i in items) and "Cess" not in heads:
        g2 = {}
        for i in items:
            k = (i.get("hsn") or "", float(i["gst_master"]))
            g2[k] = g2.get(k, 0.0) + i["amount"]
        rows = _rows_for(g2, order, {k: k[1] for k in g2})
        if all(abs(sum(c[h][1] for _, _, c in rows) - heads[h]) <= 1.0 for h in order):
            return order, [(k[0], v, c) for k, v, c in rows], "items"
    # 4. a single HSN: the tax over its value
    if len(groups) == 1:
        k, v = next(iter(groups.items()))
        return order, [(k, v, {h: (_snap(heads[h] / v * 100, h) if v else None, heads[h]) for h in order})], "single"
    # 5. not known: the values per HSN, the tax only in total
    return order, [(k, v, {h: (None, None) for h in order}) for k, v in groups.items()], "unknown"


# ---------------------------------------------------------------- Tax Invoice

def invoice_pdf(d):
    V, X = d["voucher"], d["voucher"].get("extra") or {}
    C = d.get("company_info") or {}
    P = d.get("party") or {}
    base = V.get("base") or V["vtype"]
    tax_lines = [l for l in d["lines"] if l["kind"] == "tax"]
    title = _sales_title(d, tax_lines) or (_print_opts(d).get("headers") or {}).get(base) or V.get("title") or {"Credit Note": "Credit Note", "Debit Note": "Debit Note", "Purchase": "Purchase Invoice"}.get(
        base, "Tax Invoice" if tax_lines else "Invoice")
    p = PDF()
    L, R = 28, PDF.W - 28
    y = PDF.H - 34
    einv = bool(X.get("irn") or X.get("ack_no")) and not X.get("irn_cancelled")
    if einv:
        # like Tally's e-invoice print: title, IRN / Ack No. / Ack Date on the left, signed QR code on the right
        # compact, so a full invoice still fits on one page: the QR (scannable at this size) beside the IRN lines,
        # which start right under the title
        qs = 92
        p.text(L + (R - L - qs) / 2, y, title, 12, "B", "center")
        p.text(R - qs / 2, y, "e-Invoice", 8.5, "B", "center")
        qr_ok = bool(X.get("qr")) and p.qr(R - qs, y - 6 - qs, qs, X["qr"])
        yy = y - 30
        irn = X.get("irn", "")
        for lab, val in (("IRN", irn), ("Ack No.", X.get("ack_no", "")), ("Ack Date", tdate(X.get("ack_date", "")) if X.get("ack_date") else "")):
            if not val:
                continue
            p.text(L, yy, lab, 8.5)
            p.text(L + 50, yy, ":", 8.5)
            for i, ln in enumerate(wrap(val, 8.5, R - qs - L - 70, True) if lab != "IRN" else [val[:len(val) // 2 + 1] + "-", val[len(val) // 2 + 1:]] if len(val) > 40 else [val]):
                p.text(L + 58, yy, ln, 8.5, "B")
                yy -= 11
            yy -= 1
        y = min(y - 6 - qs, yy + 4) - 6
    else:
        p.text(PDF.W / 2, y, title, 12, "B", "center")
    top = y - 8

    # left column: seller, consignee, buyer
    mid = L + (R - L) * 0.52
    lw = mid - L - 8
    # like Tally: the company's address, its registrations (UDYAM, FSSAI, licences), GSTIN, state, e-mail
    seller = _party_lines(C.get("mailing_name") or d["company"], _with_pin(C.get("address", []), C.get("pincode", "")) + list(C.get("regs", [])),
                          C.get("gstin", ""), C.get("state", ""),
                          [f"E-Mail : {C['email']}" if C.get("email") else "",
                           f"Contact : {C['phone']}" if C.get("phone") else ""])
    if base == "Purchase":
        # in a purchase, Tally's "buyer" details on the voucher are this company; the supplier is the party ledger
        pname = P.get("mailing_name") or V.get("party") or ""
        paddr = _with_pin(P.get("address", []), P.get("pincode", ""))
        pgst = V.get("party_gstin") or P.get("gstin", "")
        pstate = P.get("state", "") or X.get("place_of_supply", "")
    else:
        pname = X.get("buyer_name") or P.get("mailing_name") or V.get("party") or ""
        paddr = X.get("buyer_address") or _with_pin(P.get("address", []), P.get("pincode", ""))
        pgst = X.get("buyer_gstin") or V.get("party_gstin") or P.get("gstin", "")
        pstate = X.get("buyer_state") or P.get("state", "")
    buyer = _party_lines(pname, paddr, pgst, pstate,
                         [f"Place of Supply : {X['place_of_supply']}" if X.get("place_of_supply") else ""])
    cname = X.get("consignee_name") or pname
    consignee = _party_lines(cname, X.get("consignee_address") or paddr, X.get("consignee_gstin") or pgst,
                             X.get("consignee_state") or pstate)
    who = ("", "Supplier (Bill from)") if base == "Purchase" else ("Consignee (Ship to)", "Buyer (Bill to)")

    def block_h(lines, label):
        return (10 if label else 0) + sum(10.5 for _ in lines) + 8

    logo = _brand(d, "logo")
    lgw = 0.0
    if logo:                     # the logo at the left of the company's block, its text beside it
        lgw = min(70.0, 52.0 * logo[0] / logo[1]) + 8

    def draw_block(y, lines, label, off=0.0):
        y -= 10
        if label:
            p.text(L + 4, y, label, 7)
            y -= 10
        for t, f in lines:
            for i, ln in enumerate(wrap(t, 8 if f == "R" else 9, lw - off, f == "B")):
                p.text(L + 4 + off, y, ln, 8 if f == "R" else 9, f)
                y -= 10.5
        return y

    h1 = block_h(seller, None) + sum(10.5 * (len(wrap(t, 8, lw - lgw)) - 1) for t, f in seller)
    if logo:
        h1 = max(h1, 66)
    h2 = block_h(consignee, who[0]) + sum(10.5 * (len(wrap(t, 8, lw)) - 1) for t, f in consignee)
    h3 = block_h(buyer, who[1]) + sum(10.5 * (len(wrap(t, 8, lw)) - 1) for t, f in buyer)
    # Settings, Logo and signature: Consignee (Ship to) always (like Tally), only when it isn't the buyer, or never
    mode = _print_opts(d).get("consignee", "always")
    norm = lambda x: re.sub(r"[^a-z0-9]", "", (" ".join(map(str, x)) if isinstance(x, (list, tuple)) else str(x or "")).lower())
    same = (norm(cname) == norm(pname) and norm(X.get("consignee_address") or paddr) == norm(paddr)
            and norm(X.get("consignee_gstin") or pgst) == norm(pgst))
    show_consignee = base != "Purchase" and mode != "never" and not (mode == "different" and same)
    left_h = h1 + (h2 if show_consignee else 0) + h3

    # right column cells (label / value), two per row like Tally
    cells = [
        (V.get("no_label") or ("Invoice No." if base != "Purchase" else "Supplier Invoice No."), V["number"] if base != "Purchase" else (V.get("reference") or V["number"])),
        ("Dated", tdate(V["date"])),
        ("Delivery Note", X.get("delivery_note", "")), ("Mode/Terms of Payment", X.get("terms_payment", "")),
        ("Reference No. & Date.", " ".join(x for x in (V.get("reference", ""), tdate(X.get("reference_date", ""))) if x)),
        ("Other References", X.get("other_refs", "")),
        ("Buyer's Order No.", X.get("order_no", "")), ("Dated", tdate(X.get("order_date", ""))),
        ("Dispatch Doc No.", X.get("dispatch_doc", "")), ("Delivery Note Date", tdate(X.get("delivery_note_date", ""))),
        ("Dispatched through", X.get("dispatched_through", "")), ("Destination", X.get("destination", "")),
    ]
    row_h = 22
    grid_h = row_h * 6
    right_h = max(grid_h + 26, left_h)
    left_h = right_h
    bottom = top - right_h
    p.box(L, bottom, R - L, right_h)
    p.line(mid, top, mid, bottom)
    # left blocks
    y = draw_block(top, seller, None, lgw)
    if logo:
        p.photo(logo, L + 4, top - 6 - min(52, (lgw - 8) * logo[1] / logo[0]), lgw - 8, 52)
    yb = top - h1
    if show_consignee:
        p.line(L, yb, mid, yb)
        draw_block(yb, consignee, who[0])
        yb -= h2
    p.line(L, yb, mid, yb)
    draw_block(yb, buyer, who[1])
    # right grid
    cw = (R - mid) / 2
    for i, (lab, val) in enumerate(cells):
        r, ccol = divmod(i, 2)
        x0 = mid + ccol * cw
        y0 = top - r * row_h
        p.text(x0 + 3, y0 - 8, lab, 7)
        if i == 0 and X.get("ewb_no") and not X.get("ewb_cancelled"):        # Tally prints the e-Way Bill No. beside the invoice number
            # both numbers are printed in full: the invoice number takes the room it needs, and both get
            # smaller only when together they don't fit the cell
            ewb, avail = str(X["ewb_no"]), cw - 6 - 6
            wi, we = width(val or "", 8, True), max(width(ewb, 8, True), width("e-Way Bill No.", 7) * 8 / 7)
            sz = 8 if wi + we <= avail else max(4.5, 8 * avail / (wi + we))
            xe = x0 + 3 + max(cw * 0.52 - 3, width(val or "", sz, True) + 6)
            xe = min(xe, x0 + cw - 3 - we * sz / 8)
            p.text(xe, y0 - 8, "e-Way Bill No.", max(6, min(7, sz * 7 / 8)))
            p.text(xe, y0 - 18, ewb, sz, "B")
            if val:
                p.text(x0 + 3, y0 - 18, val, sz, "B")
        elif val:
            p.text(x0 + 3, y0 - 18, val if i == 0 else fit(val, 8, cw - 6, True), whole(val, 8, cw - 6, True) if i == 0 else 8, "B")
        p.line(mid, y0 - row_h, R, y0 - row_h)
    for r in range(6):
        p.line(mid + cw, top - r * row_h, mid + cw, top - (r + 1) * row_h)
    p.text(mid + 3, top - grid_h - 8, "Terms of Delivery", 7)
    if X.get("terms_delivery"):
        yy = top - grid_h - 18
        for ln in wrap(X["terms_delivery"], 8, R - mid - 6)[:4]:
            p.text(mid + 3, yy, ln, 8)
            yy -= 10

    # ---- items table
    has_disc = any(i.get("disc") for i in d["items"])
    cols = [("Sl\nNo.", 20, "center"), ("Description of Goods", 0, "left"), ("HSN/SAC", 50, "center"),
            ("Quantity", 62, "right"), ("Rate", 56, "right"), ("per", 26, "center")]
    if has_disc:
        cols.append(("Disc. %", 30, "right"))
    cols.append(("Amount", 76, "right"))
    fixed = sum(c[1] for c in cols)
    cols[1] = (cols[1][0], (R - L) - fixed, "left")
    xs = [L]
    for c in cols:
        xs.append(xs[-1] + c[1])
    ci = {c[0]: i for i, c in enumerate(cols)}

    taxable = sum(i["amount"] for i in d["items"])
    sales_lines = [l for l in d["lines"] if l["kind"] == "sales"]
    if not d["items"]:
        taxable = sum(abs(l["amount"]) for l in sales_lines)
    extra_lines = [l for l in d["lines"] if l["kind"] in ("tax", "other")]
    party_amt = next((abs(l["amount"]) for l in d["lines"] if l["kind"] == "party"), V["amount"])

    def table_header(y):
        p.box(L, y - 22, R - L, 22)
        for i, (lab, w, al) in enumerate(cols):
            parts = lab.split("\n")
            for j, part in enumerate(parts):
                yy = y - (9 if len(parts) > 1 else 13) - j * 8
                p.text((xs[i] + xs[i + 1]) / 2, yy, part, 7.5, "R", "center")
            if i:
                p.line(xs[i], y, xs[i], y - 22)
        return y - 22

    def col_lines(y_from, y_to):
        p.line(L, y_from, L, y_to)
        p.line(R, y_from, R, y_to)
        for x in xs[1:-1]:
            p.line(x, y_from, x, y_to)

    y = table_header(bottom)
    body_top = y
    y -= 4

    def need(h, y):
        nonlocal body_top
        if y - h < 40:
            col_lines(body_top, y - 4)
            p.line(L, y - 4, R, y - 4)
            p.text(R, y - 14, "continued ...", 7.5, "I", "right")
            p.new_page()
            yy = table_header(PDF.H - 34)
            body_top = yy
            return yy - 4
        return y

    def cell(y, name, s, font="R", size=8):
        i = ci[name]
        al = cols[i][2]
        x = xs[i] + 3 if al == "left" else xs[i + 1] - 3 if al == "right" else (xs[i] + xs[i + 1]) / 2
        p.text(x, y, s, size, font, al)

    qty_unit, qty_total = set(), 0.0
    items = d["items"] or [{"item": l["ledger"], "qty": 0, "unit": "", "rate": 0, "amount": abs(l["amount"]),
                            "hsn": "", "disc": 0, "descr": ""} for l in sales_lines]
    for n, it in enumerate(items, 1):
        desc_w = cols[1][1] - 6
        dl = wrap(it.get("descr", ""), 7.5, desc_w - 8) if it.get("descr") else []
        y = need(12 + 9 * len(dl), y)
        y -= 9
        cell(y, "Sl\nNo.", str(n))
        p.text(xs[1] + 3, y, fit(it["item"], 8.5, desc_w, True), 8.5, "B")
        cell(y, "HSN/SAC", it.get("hsn") or "")
        if it["qty"]:
            q = abs(it["qty"])
            cell(y, "Quantity", f"{q:g} {it['unit']}".strip(), "B")
            qty_total += q
            qty_unit.add(it["unit"])
        if it["rate"]:
            cell(y, "Rate", inr(it["rate"]))
            cell(y, "per", it["unit"] or "")
        if has_disc and it.get("disc"):
            cell(y, "Disc. %", f"{it['disc']:g} %")
        cell(y, "Amount", inr(it["amount"]), "B")
        for ln in dl:
            y -= 9
            p.text(xs[1] + 11, y, ln, 7.5, "I")
        y -= 3

    if extra_lines:
        y = need(14, y)
        p.line(xs[-2], y, R, y, 0.4)
        y -= 9
        cell(y, "Amount", inr(taxable))
        for l in extra_lines:
            y = need(12, y)
            y -= 11
            amt = -l["amount"] if base in ("Sales", "Debit Note") else l["amount"]
            p.text(xs[2] - 6, y, fit(l["ledger"], 8.5, cols[1][1] - 12, True), 8.5, "BI", "right")
            if l["kind"] == "tax" and taxable:
                rate = _named_rate(l["ledger"])
                if rate is None:
                    rate = round(abs(amt) / taxable * 100, 2)
                    ok = abs(rate - _snap(rate, _head(l["ledger"]))) < 1e-9
                    if not ok and len(tax_lines) > 2:
                        rate = None                         # several slabs on one voucher: no single rate to show
                    elif not ok:
                        rate = None
                if rate is not None:
                    cell(y, "Rate", f"{rate:g} %")
                    cell(y, "per", "%")
            cell(y, "Amount", ("(-)" if amt < 0 else "") + inr(abs(amt)), "B")

    # stretch the table so the footer sits at the page bottom, like Tally
    n_hsn = len({(i.get("hsn") or "") for i in items}) if tax_lines else 0
    foot_h = 18 + 30 + 11 * len(wrap(words(party_amt), 9, R - L - 8, True)) + \
        ((24 + 11 * (n_hsn + 1) + 24) if tax_lines else 0) + 96 + (50 if d.get("upi") else 0) + (40 if _brand(d, "sign") else 0)
    end = 34 + foot_h if y - 6 > 34 + foot_h else y - 6
    col_lines(body_top, end)
    p.line(L, end, R, end)
    y = end - 13
    p.text(xs[2] - 6, y, "Total", 9, "B", "right")
    if len(qty_unit) == 1 and qty_total:
        cell(y, "Quantity", f"{qty_total:g} {next(iter(qty_unit))}".strip(), "B")
    p.money(R - 3, y, party_amt, 9, True)
    col_lines(end, y - 5)
    p.line(L, y - 5, R, y - 5)
    y -= 5

    # ---- amount in words + tax summary + declaration (new page if needed)
    def ensure(h, y):
        if y - h < 34:
            p.new_page()
            return PDF.H - 34
        return y

    y = ensure(34, y)
    top2 = y
    p.text(L + 4, y - 9, "Amount Chargeable (in words)", 7)
    p.text(R - 4, y - 9, "E. & O.E", 7, "I", "right")
    for ln in wrap(words(party_amt), 9, R - L - 8, True):
        y -= 11
        p.text(L + 4, y - 9, ln, 9, "B")
    y -= 16

    if tax_lines:
        order, grows, _ = gst_summary(items if d["items"] else [], tax_lines)
        if not grows:            # no stock lines (an accounting invoice): one row for the whole voucher
            heads = {}
            for l in tax_lines:
                heads[_head(l["ledger"])] = heads.get(_head(l["ledger"]), 0) + abs(l["amount"])
            grows = [("", taxable, {h: (_snap(heads[h] / taxable * 100, h) if taxable else None, heads[h]) for h in order})]
        tw = [0.0]
        hx = [L, L + 120, L + 200]
        rest = (R - L - 200 - 70) / max(1, len(order))
        for _ in order:
            hx.append(hx[-1] + rest)
        hx.append(R)
        nrows = len(grows) + 1
        th = 24 + 11 * nrows + 4
        y = ensure(th + 20, y)
        p.line(L, y, R, y)
        p.text((hx[0] + hx[1]) / 2, y - 14, "HSN/SAC", 7.5, "R", "center")
        p.text((hx[1] + hx[2]) / 2, y - 10, "Taxable", 7.5, "R", "center")
        p.text((hx[1] + hx[2]) / 2, y - 18, "Value", 7.5, "R", "center")
        for k, hname in enumerate(order):
            a, b = hx[2 + k], hx[3 + k]
            p.text((a + b) / 2, y - 8, hname, 7.5, "R", "center")
            p.line(a, y - 11, b, y - 11)
            p.line((a + b) / 2 - 10, y - 11, (a + b) / 2 - 10, y - 24)
            p.text((a + (a + b) / 2 - 10) / 2, y - 20, "Rate", 7, "R", "center")
            p.text(((a + b) / 2 - 10 + b) / 2, y - 20, "Amount", 7, "R", "center")
        p.text((hx[-2] + hx[-1]) / 2, y - 10, "Total", 7.5, "R", "center")
        p.text((hx[-2] + hx[-1]) / 2, y - 18, "Tax Amount", 7.5, "R", "center")
        p.line(L, y - 24, R, y - 24)
        yy = y - 24
        tot_tax = 0.0
        heads_t = {}
        for l in tax_lines:
            heads_t[_head(l["ledger"])] = heads_t.get(_head(l["ledger"]), 0) + abs(l["amount"])
        # the total row adds up the rows; when a head's rows aren't known, it is the voucher's own tax
        totals = {h: (sum(r[2][h][1] for r in grows) if all(r[2][h][1] is not None for r in grows) else heads_t.get(h, 0))
                  for h in order}
        for k, (hsn, val, cells_) in enumerate(grows + [("Total", sum(r[1] for r in grows), {h: (None, totals[h]) for h in order})]):
            yy -= 11
            bold = hsn == "Total"
            p.text(hx[0] + 3, yy + 2, hsn, 8, "B" if bold else "R")
            p.text(hx[2] - 3, yy + 2, inr(val), 8, "B" if bold else "R", "right")
            row_tax = 0.0
            for j, hname in enumerate(order):
                a, b = hx[2 + j], hx[3 + j]
                rt, amt = cells_[hname]
                if amt is None:
                    row_tax = None
                elif row_tax is not None:
                    row_tax += amt
                if not bold and rt is not None:
                    p.text((a + b) / 2 - 13, yy + 2, f"{rt:g}%", 8, "R", "right")
                if amt is not None:
                    p.text(b - 3, yy + 2, inr(amt), 8, "B" if bold else "R", "right")
            if row_tax is not None:
                p.text(R - 3, yy + 2, inr(row_tax), 8, "B" if bold else "R", "right")
            if bold:
                tot_tax = row_tax
            p.line(L, yy - 2, R, yy - 2, 0.3)
        for x in hx[1:-1]:
            p.line(x, y, x, yy - 2)
        for j in range(len(order)):
            a, b = hx[2 + j], hx[3 + j]
            p.line((a + b) / 2 - 10, y - 24, (a + b) / 2 - 10, yy - 2)
        y = yy - 2
        p.text(L + 4, y - 11, "Tax Amount (in words) :", 8)
        p.text(L + 4 + width("Tax Amount (in words) : ", 8), y - 11, fit(words(tot_tax), 8.5, R - L - 110, True), 8.5, "B")
        y -= 18

    # declaration, bank, signature (and a UPI "scan to pay" code, when the company has a UPI ID)
    U = d.get("upi")
    sg = _brand(d, "sign")
    tall = 40 if sg else 0                 # room for the signature above "Authorised Signatory"
    y = ensure(96 + tall + (50 if U else 0), y)
    if y < top2:
        p.line(L, y, R, y, 0.3)
    half = L + (R - L) / 2
    yy = y - 12
    if C.get("pan"):
        p.text(L + 4, yy, "Company's PAN", 8)
        p.text(L + 70, yy, f":  {C['pan']}", 8, "B")
        yy -= 14
    bank = d.get("bank") or {}
    by = y - 12
    if bank.get("bank_account"):
        p.text(half + 4, by, "Company's Bank Details", 8)
        by -= 11
        rows = ([("A/c Holder's Name", bank["holder"])] if bank.get("holder") else []) + [
            ("Bank Name", bank.get("bank_name") or bank.get("name", "")), ("A/c No.", bank.get("bank_account", "")),
            ("Branch & IFS Code", " & ".join(x for x in (bank.get("branch", ""), bank.get("ifsc", "")) if x))]
        for lab, val in rows:
            p.text(half + 4, by, lab, 8)
            p.text(half + 82, by, ":", 8)
            p.text(half + 90, by, fit(val, 8, R - half - 96, True), 8, "B")
            by -= 10
    p.text(L + 4, yy, "Declaration", 8)
    p.line(L + 4, yy - 1.5, L + 4 + width("Declaration", 8), yy - 1.5, 0.4)
    yy -= 10
    for ln in wrap("We declare that this invoice shows the actual price of the goods described and that all "
                   "particulars are true and correct.", 8, half - L - 10):
        p.text(L + 4, yy, ln, 8)
        yy -= 10
    sig_top = min(by, y - 12) - 2
    bottom_y = y - 92 - tall if not U else min(y - 92 - tall, sig_top - 86)
    p.line(half, sig_top, R, sig_top, 0.6)
    p.line(half, sig_top, half, bottom_y, 0.6)
    p.text(R - 4, sig_top - 11, f"for {d['company']}", 8.5, "B", "right")
    if U and p.qr(half + 6, bottom_y + 6, 74, U["uri"]):
        p.text(half + 86, bottom_y + 40, "Scan to pay with UPI", 8, "B")
        p.text(half + 86, bottom_y + 30, "₹" + inr(abs(V.get("amount") or 0)), 8)
        p.text(half + 86, bottom_y + 20, fit(U["vpa"], 7.5, R - half - 170), 7.5)
    room = (sig_top - 16) - (bottom_y + 16)
    if sg and room > 14:
        p.photo(sg, R - 6, bottom_y + 16, min(160, R - half - (190 if U else 12)), min(room, 56), "right")
    p.text(R - 4, bottom_y + 6, "Authorised Signatory", 8, "R", "right")
    p.line(L, top2, L, bottom_y, 0.6)
    p.line(R, top2, R, bottom_y, 0.6)
    p.line(L, bottom_y, R, bottom_y, 0.6)
    if X.get("ewb_no") and not X.get("ewb_cancelled"):
        _eway_page(p, d, X, pname, pgst, pstate, paddr if base == "Purchase" else (X.get("consignee_address") or paddr))
    return p.output(V.get("footer") or "This is a Computer Generated Invoice")


_C128 = ("212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 "
         "113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 "
         "212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 "
         "113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 "
         "314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 "
         "241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 "
         "214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 "
         "211232 2331112").split()


def code128(data):
    """Bar and space widths (in modules, quiet zones included) for Code 128: set C for an even run of digits
    (an e-way bill number), set B otherwise."""
    data = str(data or "")
    if not data:
        return []
    if data.isdigit() and len(data) % 2 == 0:
        codes = [105] + [int(data[i:i + 2]) for i in range(0, len(data), 2)]
    elif data.isdigit() and len(data) >= 5:          # odd run of digits (an EAN-13 code): set C, then the last digit in set B
        codes = [105] + [int(data[i:i + 2]) for i in range(0, len(data) - 1, 2)] + [100, ord(data[-1]) - 32]
    elif all(32 <= ord(c) < 127 for c in data):
        codes = [104] + [ord(c) - 32 for c in data]
    else:
        return []
    check = (codes[0] + sum(i * c for i, c in enumerate(codes[1:], 1))) % 103
    out = []
    for c in codes + [check, 106]:
        out += [int(ch) for ch in _C128[c]]
    return out


def ewb_qr_text(X, gstin):
    """What the official e-way bill print's QR code holds: e-way bill no./generator's GSTIN/generated date and time."""
    gen = str(X.get("ewb_generated") or "").strip()
    when = gen
    for fmt in ("%d-%b-%Y %I:%M:%S %p", "%d-%b-%Y %I:%M %p", "%d-%b-%Y %H:%M:%S", "%d-%b-%Y %H:%M", "%Y-%m-%d %H:%M:%S",
                "%d/%m/%Y %I:%M:%S %p", "%d-%b-%y %I:%M %p", "%d-%b-%y %I:%M:%S %p"):
        try:
            when = datetime.strptime(gen, fmt).strftime("%d/%m/%Y %I:%M:%S %p")
            break
        except ValueError:
            pass
    if not gen and X.get("ewb_date"):
        try:
            when = datetime.strptime(X["ewb_date"], "%Y-%m-%d").strftime("%d/%m/%Y")
        except ValueError:
            when = X["ewb_date"]
    return "/".join(x for x in (str(X.get("ewb_no", "")).strip(), gstin, when) if x)


def _eway_page(p, d, X, pname, pgst, pstate, ship_addr):
    """A second page laid out like the e-Way Bill Tally prints with the invoice."""
    V, C = d["voucher"], d.get("company_info") or {}
    L, R = 40, PDF.W - 40
    p.new_page()
    y = PDF.H - 48
    p.text(PDF.W / 2, y, "e-Way Bill", 13, "B", "center")
    p.line(PDF.W / 2 - 36, y - 3, PDF.W / 2 + 36, y - 3, 0.8)
    # inward (a purchase, or goods coming back on a credit note): the party sends the goods to this company
    inward = V.get("base") in ("Purchase", "Credit Note")
    # the QR code officers scan, top right, as on the official print
    gen_by = (pgst or C.get("gstin", "")) if inward else C.get("gstin", "")
    top_y = y
    has_qr = bool(X.get("ewb_no")) and p.qr(R - 78, y - 84, 78, ewb_qr_text(X, gen_by))
    y -= 26
    doc = X.get("ewb_doc_type") or {"Sales": "Tax Invoice", "Credit Note": "Credit Note", "Debit Note": "Debit Note",
                                     "Purchase": "Tax Invoice"}.get(V.get("base"), V.get("vtype") or "Tax Invoice")
    num = (V.get("reference") or V["number"]) if V.get("base") == "Purchase" else V["number"]
    ref_date = X.get("reference_date") if V.get("base") == "Purchase" else ""
    head = [("Doc No.", f"{doc} - {num}"), ("Date", tdate(ref_date or V["date"]))]
    if X.get("irn"):
        head += [("IRN", X["irn"]), ("Ack No.", X.get("ack_no", "")), ("Ack Date", tdate(X["ack_date"]) if X.get("ack_date") else "")]
    for lab, val in head:
        if not val:
            continue
        p.text(L, y, lab, 8.5)
        p.text(L + 44, y, ":", 8.5)
        p.text(L + 52, y, val, whole(val, 8.5, R - L - 52 - (90 if has_qr else 0), True), "B")
        y -= 13
    y -= 8
    if has_qr:
        y = min(y, top_y - 94)

    def section(y, title):
        p.line(L, y, R, y, 0.6)
        y -= 13
        p.text(L, y, title, 9, "B")
        return y - 15

    def kv(x, y, lab, val, lw=80):
        p.text(x, y, lab, 8.5)
        p.text(x + lw, y, ":", 8.5)
        p.text(x + lw + 8, y, fit(val or "", 8.5, 160, True), 8.5, "B")

    y = section(y, "1. e-Way Bill Details")
    c2, c3 = L + 180, L + 350
    kv(L, y, "e-Way Bill No.", X.get("ewb_no", ""))
    kv(c2, y, "Mode", X.get("ewb_mode", ""), 78)
    kv(c3, y, "Generated Date", X.get("ewb_generated") or (tdate(X["ewb_date"]) if X.get("ewb_date") else ""), 72)
    y -= 13
    kv(L, y, "Generated By", (pgst or C.get("gstin", "")) if inward else C.get("gstin", ""))
    kv(c2, y, "Approx Distance", (str(X["ewb_distance"]).strip() + " KM") if X.get("ewb_distance") else "", 78)
    kv(c3, y, "Valid Upto", X.get("ewb_valid", ""), 72)
    y -= 13
    kv(L, y, "Supply Type", "Inward-Supply" if (V.get("base") in ("Purchase", "Credit Note")) else "Outward-Supply")
    kv(c2, y, "Transaction Type", "Regular", 78)
    y -= 18

    y = section(y, "2. Address Details")
    h2 = (R - L) / 2
    p.text(L, y, "From", 8.5, "B")
    p.text(L + h2, y, "To", 8.5, "B")
    y -= 14
    us = [d["company"], f"GSTIN : {C.get('gstin', '')}" if C.get("gstin") else "", C.get("state", "")]
    them = [pname, f"GSTIN : {pgst}" if pgst else "", pstate]
    frm, to = (them, us) if inward else (us, them)
    for a, b in zip(frm, to):
        if a:
            p.text(L, y, fit(a, 8.5, h2 - 10), 8.5)
        if b:
            p.text(L + h2, y, fit(b, 8.5, h2 - 10), 8.5)
        y -= 11
    y -= 6
    p.text(L, y, "Dispatch From", 8.5, "B")
    p.text(L + h2, y, "Ship To", 8.5, "B")
    y -= 13
    our_addr = ", ".join(_with_pin(C.get("address", []), C.get("pincode", "")))
    if inward:      # Tally's consignor is the supplier and its consignee this company
        fa_txt = X.get("ewb_from_addr") or ", ".join(ship_addr or [])
        ta_txt = X.get("ewb_to_addr") or our_addr
    else:
        fa_txt = X.get("ewb_from_addr") or our_addr
        ta_txt = X.get("ewb_to_addr") or ", ".join(ship_addr or [])
    # place, state and PIN after the address, as Tally prints them, without repeating what's already there
    fa_tail = " ".join(x for x in (X.get("ewb_from_place", ""), X.get("ewb_from_state", ""), X.get("ewb_from_pin", "")) if x and x.lower() not in fa_txt.lower())
    ta_tail = " ".join(x for x in (X.get("ewb_to_place", ""), X.get("ewb_to_state", ""), X.get("ewb_to_pin", "")) if x and x.lower() not in ta_txt.lower())
    fa = wrap(fa_txt + (" " + fa_tail if fa_tail else ""), 8.5, h2 - 10)[:3]
    ta = wrap(ta_txt + (" " + ta_tail if ta_tail else ""), 8.5, h2 - 10)[:3]
    for i in range(max(len(fa), len(ta))):
        if i < len(fa):
            p.text(L, y, fa[i], 8.5)
        if i < len(ta):
            p.text(L + h2, y, ta[i], 8.5)
        y -= 11
    y -= 8

    y = section(y, "3. Goods Details")
    cx = [L, L + 52, R - 190, R - 90, R]
    for x, lab, al in ((cx[0], "HSN Code", "left"), (cx[1], "Product Name & Desc", "left"), (cx[2] + 40, "Quantity", "right"),
                       (cx[3] + 20, "Taxable Amt", "right"), (cx[4], "Tax Rate", "right")):
        p.text(x, y, lab, 8.5, "B", al)
    y -= 15
    taxes = [l for l in d["lines"] if l["kind"] == "tax"]
    taxable = sum(abs(i["amount"]) for i in d["items"]) or 0.0
    tax_total = sum(abs(l["amount"]) for l in taxes)
    order, grows, how = gst_summary([dict(i, amount=abs(i["amount"])) for i in d["items"]], taxes) if taxes else ([], [], "")
    by_item = how in ("tally", "items")
    by_hsn = {r[0]: r[2] for r in grows}

    def item_rate(it):
        if by_item:
            g = float(it["gst"] if how == "tally" else it["gst_master"])
            return "+".join(f"{(g / 2 if h in ('Central Tax', 'State Tax') else g):g}" for h in order if h != "Cess")
        cells_ = by_hsn.get(it.get("hsn") or "", {})
        return "+".join(f"{cells_[h][0]:g}" for h in order if h in cells_ and cells_[h][0] is not None)
    for it in d["items"][:18]:
        rate = item_rate(it)
        p.text(cx[0], y, it.get("hsn", ""), 8, "B")
        p.text(cx[1], y, fit(it["item"], 8.5, cx[2] - cx[1] - 50), 8.5)
        p.text(cx[2] + 40, y, f"{abs(it['qty']):g} {it.get('unit', '')}", 8.5, "R", "right")
        p.text(cx[3] + 20, y, inr(abs(it["amount"])), 8.5, "B", "right")
        p.text(cx[4], y, rate, 8.5, "R", "right")
        y -= 12
    y = min(y, 300) - 10
    p.line(L, y, R, y, 0.6)
    y -= 14
    heads = {}
    for l in taxes:
        n = l["ledger"].upper()
        k = "IGST" if "IGST" in n or "INTEGRATED" in n else "CGST" if "CGST" in n or "CENTRAL" in n else "SGST" if "SGST" in n or "STATE" in n or "UTGST" in n else "CESS"
        heads[k] = heads.get(k, 0) + abs(l["amount"])
    total = abs(V.get("amount") or 0)
    other = round(total - taxable - tax_total, 2)
    kv(L, y, "Tot.Taxable Amt", inr(taxable), 80)
    kv(L + 190, y, "Other Amt", inr(other), 58)
    kv(L + 345, y, "Total Inv Amt", inr(total), 72)
    y -= 13
    xs = [L, L + 190, L + 345]
    for i, (k, v) in enumerate(heads.items()):
        kv(xs[i % 3], y, f"{k} Amt", inr(v), 80 if i % 3 == 0 else 58 if i % 3 == 1 else 72)
        if i % 3 == 2:
            y -= 13
    y -= 18
    y = section(y, "4. Transportation Details")
    kv(L, y, "Transporter ID", X.get("ewb_transporter_id", ""))
    kv(c3, y, "Doc No.", X.get("ewb_doc_no", ""), 50)
    y -= 13
    kv(L, y, "Name", X.get("ewb_transporter", ""))
    kv(c3, y, "Date", tdate(X["ewb_doc_date"]) if X.get("ewb_doc_date") else "", 50)
    y -= 18
    y = section(y, "5. Vehicle Details")
    kv(L, y, "Vehicle No.", X.get("ewb_vehicle", ""), 50)
    kv(c2, y, "From", X.get("ewb_from_place", "") or ((ship_addr or [""])[-1] if inward else (C.get("address") or [""])[-1]), 30)
    y -= 10
    p.line(L, y, R, y, 0.6)
    # the e-way bill number as a barcode, under the details, as on the official print
    if X.get("ewb_no") and y > 120:
        ewb = str(X["ewb_no"]).strip()
        if p.barcode(PDF.W / 2 - 90, y - 52, 180, 38, ewb):
            p.text(PDF.W / 2, y - 64, ewb, 9, "B", "center")


# ---------------------------------------------------------------- Receipt / Payment / Journal

def _sales_title(d, tax_lines):
    """A sales bill's title when the company lets Bahi choose it: "Tax Invoice" when it charges GST, "Bill of Supply"
    when it charges none (exempt or nil-rated goods, or a composition dealer). None: not decided here."""
    V, o = d["voucher"], _print_opts(d)
    if (V.get("base") or V["vtype"]) != "Sales" or V.get("title") or not o.get("auto_title", True):
        return None
    heads = o.get("headers") or {}
    if any(abs(l.get("amount") or 0) > 0.005 for l in tax_lines):
        return heads.get("Sales") or "Tax Invoice"
    return heads.get("Bill of Supply") or "Bill of Supply"


def _print_opts(d):
    try:
        import brand
        return brand.opts(d.get("company") or "")
    except Exception:
        return {}


def _brand(d, kind):
    try:
        import brand
        return brand.for_pdf(d.get("company") or "", kind)
    except Exception:
        return None


def _company_header(p, d, y, contact=False, email=True):
    C = d.get("company_info") or {}
    p.photo(_brand(d, "logo"), 36, y - 46, 110, 56)
    p.text(PDF.W / 2, y, d["company"], 12, "B", "center")
    for a in _with_pin(C.get("address", [])[:4], C.get("pincode", "")) + list(C.get("regs", [])):
        y -= 10
        p.text(PDF.W / 2, y, a, 8, "R", "center")
    extra = [x for x in (C.get("state") and f"State Name : {C['state']}" + (f", Code : {C['gstin'][:2]}" if C.get("gstin") else ""),
                         C.get("gstin") and f"GSTIN/UIN: {C['gstin']}", email and C.get("email") and f"E-Mail : {C['email']}",
                         contact and C.get("phone") and f"Contact : {C['phone']}") if x]
    for e in extra:
        y -= 10
        p.text(PDF.W / 2, y, e, 8, "R", "center")
    return y


def accounting_pdf(d):
    V = d["voucher"]
    base = V.get("base") or V["vtype"]
    p = PDF()
    L, R = 48, PDF.W - 48
    y = _company_header(p, d, PDF.H - 48)
    y -= 26
    title = (_print_opts(d).get("headers") or {}).get(base) or (f"{base} Voucher" if base in ("Receipt", "Payment", "Contra", "Journal") else V["vtype"])
    p.text(PDF.W / 2, y, title, 11, "B", "center")
    y -= 22
    p.text(L, y, "No. :", 8.5)
    p.text(L + 26, y, V["number"], 8.5, "B")
    p.text(R - 70, y, "Dated :", 8.5, "R", "right")
    p.text(R, y, tdate(V["date"]), 8.5, "B", "right")
    y -= 10
    p.line(L, y, R, y, 0.8)
    two_col = base not in ("Receipt", "Payment", "Contra")
    y -= 12
    p.text(L + 4, y, "Particulars", 8.5, "B")
    if two_col:
        p.text(R - 90, y, "Debit", 8.5, "B", "right")
        p.text(R, y, "Credit", 8.5, "B", "right")
    else:
        p.text(R, y, "Amount", 8.5, "B", "right")
    y -= 6
    p.line(L, y, R, y, 0.5)
    y -= 14
    lines = d["lines"]
    if two_col:
        for l in sorted(lines, key=lambda l: -l["amount"]):
            p.text(L + 4, y, "To" if l["amount"] > 0 else "By", 8.5, "R")
            p.text(L + 24, y, fit(l["ledger"], 9, R - L - 200, True), 9, "B")
            p.text(R - 90 if l["amount"] > 0 else R, y, inr(abs(l["amount"])), 8.5, "R", "right")
            y -= 14
        total = sum(l["amount"] for l in lines if l["amount"] > 0)
    else:
        main = [l for l in lines if not l.get("cashbank")] if base != "Contra" else [l for l in lines if l["amount"] > 0]
        through = [l for l in lines if l not in main]
        p.text(L + 4, y, "Account :", 8)
        y -= 13
        for l in main:
            p.text(L + 20, y, fit(l["ledger"], 9, R - L - 140, True), 9, "B")
            p.text(R, y, inr(abs(l["amount"])), 8.5, "R", "right")
            y -= 13
            for b in [b for b in d.get("bills", []) if b["ledger"] == l["ledger"]]:
                p.text(L + 32, y, f"{b['btype']}  {b['name']}".strip(), 8, "I")
                p.text(R - 100, y, f"{inr(abs(b['amount']))} {'Dr' if b['amount'] > 0 else 'Cr'}", 8, "I", "right")
                y -= 11
        if through:
            y -= 4
            p.text(L + 4, y, "Through :", 8)
            y -= 13
            for l in through:
                p.text(L + 20, y, fit(l["ledger"], 9, R - L - 140, True), 9, "B")
                y -= 13
        total = V["amount"]
    if V.get("narration"):
        y -= 4
        p.text(L + 4, y, "On Account of :", 8)
        y -= 12
        for ln in wrap(V["narration"], 8.5, R - L - 140):
            p.text(L + 20, y, ln, 8.5, "I")
            y -= 11
    y -= 6
    p.text(L + 4, y, "Amount (in words) :", 8)
    y -= 12
    for ln in wrap(words(total), 9, R - L - 140, True):
        p.text(L + 20, y, ln, 9, "B")
        y -= 11
    y -= 2
    p.line(L, y, R, y, 0.5)
    y -= 13
    if two_col:
        p.money(R - 90, y, total, 9, True)
        p.money(R, y, total, 9, True)
    else:
        p.money(R, y, total, 9, True)
    y -= 6
    p.line(L, y, R, y, 0.8)
    y -= 60
    left_sig = {"Receipt": "Receiver's Signature :", "Payment": "Receiver's Signature :"}.get(base, "")
    if left_sig:
        p.text(L, y, left_sig, 8.5)
    p.photo(_brand(d, "sign"), R, y + 11, 150, 44, "right")
    p.text(R, y, "Authorised Signatory", 8.5, "R", "right")
    return p.output()


def voucher_pdf(d, fmt=None):
    base = d["voucher"].get("base") or d["voucher"]["vtype"]
    X = d["voucher"].get("extra") or {}
    fmt = fmt or _print_opts(d).get("template") or "a4"
    # a receipt-printer roll for sales-side bills; an e-invoice always prints on A4 with its signed QR
    if fmt in ("80", "58") and base in THERMAL_BASES and not (X.get("irn") and not X.get("irn_cancelled")):
        return thermal_pdf(d, fmt)
    if d["items"] or base in ("Sales", "Purchase", "Credit Note", "Debit Note", "Quotation"):
        return invoice_pdf(d)
    return accounting_pdf(d)


# ---------------------------------------------------------------- Ledger Account

# the statement in Hindi (customer links): labels, Dr/Cr as नामे/जमा and the usual voucher types; names stay as in Tally
HI_LABELS = {"Ledger Account": "खाता विवरण", "Date": "दिनांक", "Particulars": "विवरण", "Vch Type": "प्रकार",
             "Vch No.": "संख्या", "Debit": "नामे", "Credit": "जमा", "Opening Balance": "प्रारंभिक शेष",
             "Closing Balance": "अंतिम शेष", "Continued...": "आगे जारी...", "to": "से"}
HI_VTYPE = [("Credit Note", "क्रेडिट नोट"), ("Debit Note", "डेबिट नोट"), ("Sales Order", "बिक्री ऑर्डर"),
            ("Purchase Order", "खरीद ऑर्डर"), ("Sales", "बिक्री"), ("Sale", "बिक्री"), ("Purchase", "खरीद"),
            ("Receipt", "प्राप्ति"), ("Payment", "भुगतान"), ("Journal", "जर्नल"), ("Contra", "कॉन्ट्रा"),
            ("Delivery Note", "डिलीवरी नोट"), ("Receipt Note", "माल प्राप्ति"), ("Tax Invoice", "कर बीजक"), ("Bill of Supply", "आपूर्ति बिल"), ("Invoice", "बीजक")]


def hi_vtype(v):
    """Voucher type names in Hindi, word for word ("GST Sales" becomes "GST बिक्री")."""
    out = str(v or "")
    for en, hi in HI_VTYPE:
        out = re.sub(r"\b" + re.escape(en) + r"\b", hi, out)
    return out


def _ledger_detail(d, ids, items, bills):
    """Items and bill references of the vouchers on a statement, for the "Show inventory" and "Bill-wise details"
    switches: {voucher id: [lines]}."""
    out = {}
    if not ids or not (items or bills):
        return out
    try:
        import store
        led = d["ledger"]["name"]
        with store.conn() as c:
            for i in range(0, len(ids), 500):
                chunk = ids[i:i + 500]
                qm = ",".join("?" * len(chunk))
                if items:
                    for r in c.execute(f"SELECT voucher_id, item, qty, unit, rate, amount FROM vitem WHERE voucher_id IN ({qm}) ORDER BY rowid", chunk):
                        q = abs(r["qty"] or 0)
                        out.setdefault(r["voucher_id"], []).append(
                            f"{r['item']}  {q:g} {r['unit'] or ''} x {inr(r['rate'] or 0)} = {inr(abs(r['amount'] or 0))}")
                if bills:
                    for r in c.execute(f"SELECT voucher_id, name, btype, amount FROM vbill WHERE voucher_id IN ({qm}) AND ledger=? ORDER BY rowid",
                                       chunk + [led]):
                        if r["name"]:
                            out.setdefault(r["voucher_id"], []).append(f"{r['btype'] or 'Ref'} {r['name']}  {inr(abs(r['amount'] or 0))}")
    except Exception:
        pass
    return out


def ledger_pdf(d, lang="en"):
    T = (lambda k: HI_LABELS.get(k, k)) if lang == "hi" else (lambda k: k)
    VT = hi_vtype if lang == "hi" else (lambda v: v)
    O = {"narration": True, "opening": True, "closing": True, "vno": True, "vtype": True, "balance": False,
         "items": False, "bills": False, "contact": True, "email": True, **(_print_opts(d).get("ledger") or {})}
    Lg = d["ledger"]
    X = Lg.get("extra") or {}
    p = PDF()
    L, R = 36, PDF.W - 36
    # columns from the right: running balance (if shown), credit, debit; then voucher no. and type (if shown)
    bal_x = R if O["balance"] else None
    cr_x = R - 84 if O["balance"] else R
    dr_x = cr_x - 80
    no_x = dr_x - 98 if O["vno"] else None
    type_x = ((no_x if O["vno"] else dr_x - 76) - 64) if O["vtype"] else None
    part_end = type_x or no_x or (dr_x - 70)
    cx = {"date": L, "part": L + 52, "type": type_x, "no": no_x, "dr": dr_x, "cr": cr_x, "bal": bal_x}
    detail = _ledger_detail(d, [e["id"] for e in d["entries"] if e.get("id")], O["items"], O["bills"])

    def header(first):
        y = _company_header(p, d, PDF.H - 40, O["contact"], O["email"])
        y -= 22
        p.text(PDF.W / 2, y, Lg["name"], 11, "B", "center")
        y -= 11
        p.text(PDF.W / 2, y, T("Ledger Account"), 8.5, "R", "center")
        for a in X.get("address", [])[:3]:
            y -= 10
            p.text(PDF.W / 2, y, a, 8, "R", "center")
        y -= 14
        p.text(R, y, f"{tdate(d['from'])} {T('to')} {tdate(d['to'])}", 8.5, "B", "right")
        y -= 6
        p.line(L, y, R, y, 0.6)
        y -= 11
        for k, lab, al in (("date", "Date", "left"), ("part", "Particulars", "left"), ("type", "Vch Type", "left"),
                           ("no", "Vch No.", "left"), ("dr", "Debit", "right"), ("cr", "Credit", "right"), ("bal", "Balance", "right")):
            if cx[k] is not None:
                p.text(cx[k], y, T(lab), 8.5, "I" if k in ("dr", "cr", "bal") and lang != "hi" else "R", al)
        y -= 5
        p.line(L, y, R, y, 0.6)
        return y - 13

    y = header(True)
    dr_tot = cr_tot = 0.0

    def dc(n):
        return f"{inr(abs(n))} {'Dr' if n > 0.005 else 'Cr' if n < -0.005 else ''}".strip()

    def row(y, dt, toby, part, vtype, vno, amt, narr="", bold=False, bal=None, extra=()):
        nonlocal dr_tot, cr_tot
        if dt:
            p.text(cx["date"], y, dt, 8.5)
        if toby:
            p.text(cx["part"], y, toby, 8.5)
        p.text(cx["part"] + 16, y, fit(part, 9, part_end - cx["part"] - 22, True), 9, "B")
        if cx["type"] is not None:
            p.text(cx["type"], y, fit(vtype, 8.5, (cx["no"] or cx["dr"] - 76) - cx["type"] - 4), 8.5)
        if cx["no"] is not None:
            p.text(cx["no"], y, vno, whole(vno, 8.5, cx["dr"] - cx["no"] - 60), "R")
        if amt > 0:
            p.text(cx["dr"], y, inr(amt), 8.5, "B" if bold else "R", "right")
            dr_tot += amt
        elif amt < 0:
            p.text(cx["cr"], y, inr(-amt), 8.5, "B" if bold else "R", "right")
            cr_tot -= amt
        if cx["bal"] is not None and bal is not None:
            p.text(cx["bal"], y, dc(bal), 8, "R", "right")
        y -= 12
        lines = list(extra)
        if narr:
            lines += wrap(narr.replace("\r", " ").replace("\n", " "), 7.5, part_end - cx["part"] - 22)[:3]
        for ln in lines:
            p.text(cx["part"] + 16, y + 2, fit(ln, 7.5, (cx["dr"] - 70) - cx["part"] - 16), 7.5, "I", color=GREY)
            y -= 9
        if lines:
            y -= 2
        return y

    opening = d["opening"] if abs(d["opening"]) > 0.005 else 0
    if opening and O["opening"]:
        y = row(y, tdate(d["from"]), "", T("Opening Balance"), "", "", opening, bold=True, bal=opening)
    for e in d["entries"]:
        ex = detail.get(e.get("id"), [])
        need = 12 + 9 * (len(ex) + (3 if O["narration"] and e.get("narration") else 0))
        if y < 60 + need:
            p.text(R, y - 4, T("Continued..."), 7.5, "R" if lang == "hi" else "I", "right")
            p.new_page()
            y = header(False)
        a = e["amount"]
        y = row(y, tdate(e["date"]), ("To" if a > 0 else "By") if lang != "hi" else "", e.get("against") or VT(e["vtype"]), VT(e["vtype"]),
                e["number"], a, (e.get("narration") or "") if O["narration"] else "", bal=e.get("balance"), extra=ex)
    if y < 110:
        p.new_page()
        y = header(False)
    y += 4
    p.line(cx["dr"] - 70, y, cx["cr"], y, 0.5)
    y -= 11
    p.text(cx["dr"], y, inr(dr_tot), 8.5, "R", "right")
    p.text(cx["cr"], y, inr(cr_tot), 8.5, "R", "right")
    y -= 14
    true_close = round(opening + sum(e["amount"] for e in d["entries"]), 2)
    if O["closing"] and opening and not O["opening"]:
        # the opening balance isn't printed, so the columns don't balance: show the closing balance on its own
        p.text(cx["part"] + 16, y, T("Closing Balance"), 9, "B")
        p.text(cx["cr"], y, dc(true_close), 8.5, "B", "right")
    elif O["closing"]:
        closing = round(dr_tot - cr_tot, 2)
        if abs(closing) > 0.005:
            if lang != "hi":
                p.text(cx["part"], y, "By" if closing > 0 else "To", 8.5)
            p.text(cx["part"] + 16, y, T("Closing Balance"), 9, "B")
            p.text(cx["cr"] if closing > 0 else cx["dr"], y, inr(abs(closing)), 8.5, "B", "right")
            y -= 6
        p.line(cx["dr"] - 70, y, cx["cr"], y, 0.5)
        y -= 11
        grand = max(dr_tot, cr_tot)
        p.money(cx["dr"], y, grand, 8.5, True)
        p.money(cx["cr"], y, grand, 8.5, True)
        y -= 5
        p.line(cx["dr"] - 70, y, cx["cr"], y, 0.5)
        p.line(cx["dr"] - 70, y - 2, cx["cr"], y - 2, 0.5)
    ic_ = d.get("interest_calc") or {}
    rows = ic_.get("rows") or []
    st = ic_.get("settings") or {}
    if st.get("on") and rows:
        y -= 26
        if y < 140:
            p.new_page()
            y = PDF.H - 60
        per = {"365": "365-day year", "cyear": "calendar year", "30": "30-day month", "cmonth": "calendar month"}.get(st.get("per"), "year")
        p.text(L, y, f"Interest @ {st['rate']:g}% per {per}, {tdate(ic_['from'])} to {tdate(ic_['to'])}"
               + (" (on the balance)" if st.get("mode") == "balance" else " (transaction by transaction)"), 9, "B")
        y -= 6
        p.line(L, y, R, y, 0.5)
        y -= 11
        cols = [(L, "Particulars", "left"), (L + 215, "Amount", "right"), (L + 228, "From", "left"), (L + 288, "To", "left"),
                (L + 372, "Days", "right"), (R, "Interest", "right")]

        def ihead(y):
            for x, lab, al in cols:
                p.text(x, y, lab, 8, "I", al)
            y -= 5
            p.line(L, y, R, y, 0.5)
            return y - 11
        y = ihead(y)
        dc = lambda n: f"{inr(abs(n))} {'Dr' if n > 0 else 'Cr' if n < 0 else ''}".strip()
        for r in rows:
            if y < 60:
                p.text(R, y - 4, "Continued...", 7.5, "I", "right")
                p.new_page()
                y = ihead(PDF.H - 50)
            label = "Balance" if st.get("mode") == "balance" else r["label"]
            p.text(L, y, label, whole(label, 8, 150), "R")
            p.text(L + 215, y, dc(r["amount"]), 8, "R", "right")
            p.text(L + 228, y, tdate(r["from"]), 8)
            p.text(L + 288, y, tdate(r["to"]), 8)
            p.text(L + 372, y, str(r["days"]), 8, "R", "right")
            p.text(R, y, dc(r["interest"]), 8, "R", "right")
            y -= 11
        y += 4
        p.line(L + 330, y, R, y, 0.5)
        y -= 11
        p.text(L + 330, y, "Total interest", 8.5, "B")
        p.text(R, y, dc(ic_["total"]), 8.5, "B", "right")
    return p.output()


def price_list_pdf(d):
    """Items with their rates, grouped by stock group: d = {company, company_info, date, gst (rates with GST),
    groups: [{name, items: [{name, unit, hsn, gst, rate}]}], note}"""
    p = PDF()
    L, R = 36, PDF.W - 36
    gst = d.get("gst")
    cx = {"no": L, "item": L + 22, "hsn": 330, "gst": 395, "unit": 420, "rate": R}

    def header():
        y = _company_header(p, d, PDF.H - 40) - 22
        p.text(PDF.W / 2, y, "Price List", 11, "B", "center")
        y -= 11
        p.text(PDF.W / 2, y, f"as on {tdate(d['date'])}" + (", rates include GST" if gst else ", rates before GST"), 8.5, "R", "center")
        y -= 14
        p.line(L, y, R, y, 0.6)
        y -= 11
        for k, lab, al in (("no", "Sl", "left"), ("item", "Item", "left"), ("hsn", "HSN/SAC", "left"), ("gst", "GST", "right"),
                           ("unit", "Unit", "left"), ("rate", "Rate", "right")):
            p.text(cx[k], y, lab, 8.5, "I", al)
        y -= 5
        p.line(L, y, R, y, 0.6)
        return y - 13

    y = header()
    n = 0
    for g in d["groups"]:
        if y < 90:
            p.text(R, y - 4, "Continued...", 7.5, "I", "right")
            p.new_page()
            y = header()
        if len(d["groups"]) > 1:
            p.text(L, y, g["name"] or "Other items", 9, "B")
            y -= 13
        for it in g["items"]:
            if y < 70:
                p.text(R, y - 4, "Continued...", 7.5, "I", "right")
                p.new_page()
                y = header()
            n += 1
            p.text(cx["no"], y, str(n), 8.5)
            p.text(cx["item"], y, fit(it["name"], 9, cx["hsn"] - cx["item"] - 8), 9)
            p.text(cx["hsn"], y, fit(it.get("hsn") or "", 8, cx["gst"] - cx["hsn"] - 26), 8)
            if it.get("gst") is not None:
                p.text(cx["gst"], y, f"{it['gst']:g}%", 8, "R", "right")
            p.text(cx["unit"], y, fit(it.get("unit") or "", 8, 50), 8)
            p.text(cx["rate"], y, inr(it["rate"]), 9, "B", "right")
            y -= 13
        y -= 4
    if d.get("note"):
        y -= 6
        for ln in wrap(d["note"], 8, R - L)[:6]:
            if y < 50:
                p.new_page()
                y = PDF.H - 60
            p.text(L, y, ln, 8, "I", color=GREY)
            y -= 10
    return p.output(footer="Rates are subject to change without notice.")


# ---------------------------------------------------------------- receipt-printer (thermal) invoice
THERMAL_BASES = ("Sales", "Credit Note", "Quotation", "Sales Order", "Delivery Note")


def thermal_pdf(d, fmt="80"):
    """The bill on a 3-inch (80 mm) or 2-inch (58 mm) receipt-printer roll: one long page as tall as the bill."""
    V, C = d["voucher"], d.get("company_info") or {}
    base = V.get("base") or V["vtype"]
    Wd = 226.77 if fmt == "80" else 164.41
    m = 8 if fmt == "80" else 5
    fs = 7.5 if fmt == "80" else 6.6
    tax_lines = [l for l in d["lines"] if l["kind"] == "tax"]
    title = _sales_title(d, tax_lines) or (_print_opts(d).get("headers") or {}).get(base) or V.get("title") or \
        {"Credit Note": "Credit Note", "Sales Order": "Sales Order", "Delivery Note": "Delivery Note"}.get(base, "Tax Invoice" if tax_lines else "Bill")
    P = d.get("party") or {}
    X = V.get("extra") or {}

    def draw(p, H):
        L, R, cxm = m, Wd - m, Wd / 2
        y = H - m - 10

        def center(t, size, font="R"):
            nonlocal y
            for ln in wrap(t, size, R - L, font == "B"):
                p.text(cxm, y, ln, size, font, "center")
                y -= size + 2.5

        def dash():
            nonlocal y
            y += 3
            xx = L
            while xx < R:
                p.line(xx, y, min(xx + 3, R), y, 0.5)
                xx += 5
            y -= 9

        def lr(left, right, size=fs, font="R"):
            nonlocal y
            rw = width(right, size, font == "B") if right else 0
            for i, ln in enumerate(wrap(left, size, R - L - rw - 6, font == "B") or [""]):
                p.text(L, y, ln, size, font)
                if i == 0 and right:
                    p.text(R, y, right, size, font, "right")
                y -= size + 2.5
        center(C.get("mailing_name") or d["company"], fs + 3, "B")
        for a in _with_pin(C.get("address", []), C.get("pincode", ""))[:3]:
            center(a, fs - .5)
        if C.get("gstin"):
            center(f"GSTIN: {C['gstin']}", fs - .5)
        if C.get("phone"):
            center(f"Ph: {C['phone']}", fs - .5)
        y -= 3
        center(title, fs + 1.5, "B")
        lr(f"No: {V['number']}", tdate(V["date"]))
        pname = X.get("buyer_name") or P.get("mailing_name") or V.get("party") or ""
        if pname:
            lr(f"To: {pname}", "")
        pg = X.get("buyer_gstin") or V.get("party_gstin") or P.get("gstin")
        if pg:
            lr(f"GSTIN: {pg}", "")
        if P.get("mobile"):
            lr(f"Mobile: {P['mobile']}", "")
        dash()
        lr("Item", "Amount", fs, "B")
        dash()
        sub = 0.0
        for it in d["items"]:
            q = abs(it.get("qty") or 0)
            amt = abs(it.get("amount") or 0)
            sub += amt
            lr(it["item"], "", fs, "B")
            lr(f"  {q:g} {it.get('unit') or ''} x {inr(it.get('rate') or 0)}" + (f" (-{it['disc']:g}%)" if it.get("disc") else ""), inr(amt))
        dash()
        if d["items"]:
            lr("Sub total", inr(sub))
        for l in d["lines"]:
            if l["kind"] in ("party", "sales") or l.get("cashbank"):
                continue
            nm = l["ledger"]
            lr(nm, ("-" if l["amount"] > 0 else "") + inr(abs(l["amount"])))
        total = abs(V.get("amount") or 0)
        y -= 2
        lr("TOTAL", "Rs " + inr(total), fs + 2, "B")
        for ln in wrap(words(total), fs - 1, R - L):
            p.text(L, y, ln, fs - 1, "I")
            y -= fs + 1.5
        dash()
        U = d.get("upi")
        if U:
            qs = 84 if fmt == "80" else 70
            p.qr(cxm - qs / 2, y - qs + 6, qs, U["uri"])
            y -= qs + 2
            center(f"Scan to pay: {U['vpa']}", fs - .5)
        if V.get("narration"):
            for ln in wrap(re.sub(r"\s*\(entered on phone by [^)]*\)", "", V["narration"]), fs - .5, R - L)[:3]:
                center(ln, fs - .5)
        center("Thank you!", fs + .5, "B")
        return y

    probe = PDF()
    probe.W, probe.H = Wd, 6000
    end = draw(probe, 6000)
    p = PDF()
    p.W, p.H = Wd, max(200, 6000 - end + m + 4)
    draw(p, p.H)
    return p.output()


# ---------------------------------------------------------------- outstanding statement
def outstanding_pdf(d):
    """Pending bills of one party (or every party's totals), in the columns chosen under Settings → PDF settings."""
    O = {"date": True, "ref": True, "due": True, "overdue": True, "mode": "overdue", **(_print_opts(d).get("outstanding") or {})}
    p = PDF()
    L, R = 36, PDF.W - 36
    rec = d["kind"] == "receivable"
    head = {"overdue": "Overdue by (days)", "age": "Bill age (days)", "left": "Days left till due"}[O["mode"]]

    def days(b):
        if O["mode"] == "age":
            return b.get("age")
        if O["mode"] == "left":
            o = b.get("overdue")
            return None if o is None else (-o if o < 0 else 0)
        o = b.get("overdue")
        return o if o and o > 0 else 0

    def top():
        y = _company_header(p, d, PDF.H - 40)
        y -= 22
        p.text(PDF.W / 2, y, d.get("party") or ("Receivables" if rec else "Payables"), 11, "B", "center")
        y -= 11
        p.text(PDF.W / 2, y, ("Pending bills" if d.get("party") else "Outstanding by party") + f" as on {tdate(d['as_on'])}", 8.5, "R", "center")
        y -= 14
        p.line(L, y, R, y, 0.6)
        return y - 11

    y = top()
    if d.get("party"):
        cols = [("date", "Date", L, "left"), ("ref", "Ref. No.", L + 66, "left"), ("due", "Due on", L + 200, "left"),
                ("overdue", head, L + 360, "right"), ("amt", "Pending amount", R, "right")]
        cols = [c for c in cols if c[0] == "amt" or O.get(c[0])]

        def chead(y):
            for k, lab, x, al in cols:
                p.text(x, y, lab, 8.5, "B", al)
            y -= 5
            p.line(L, y, R, y, 0.5)
            return y - 12
        y = chead(y)
        tot = 0.0
        for b in d["bills"]:
            if y < 70:
                p.text(R, y - 4, "Continued...", 7.5, "I", "right")
                p.new_page()
                y = chead(PDF.H - 50)
            vals = {"date": tdate(b.get("date")) if b.get("date") else "", "ref": b.get("ref") or "On account",
                    "due": tdate(b.get("due")) if b.get("due") else "", "overdue": "" if days(b) is None else str(days(b)),
                    "amt": f"{inr(abs(b['amount']))} {'Dr' if (b['amount'] > 0) == rec else 'Cr'}"}
            for k, lab, x, al in cols:
                p.text(x, y, fit(vals[k], 8.5, 130) if k == "ref" else vals[k], 8.5, "R", al)
            tot += b["amount"]
            y -= 12
    else:
        def chead(y):
            for lab, x, al in (("Party", L, "left"), ("Bills", L + 300, "right"), ("Overdue", L + 400, "right"), ("Outstanding", R, "right")):
                p.text(x, y, lab, 8.5, "B", al)
            y -= 5
            p.line(L, y, R, y, 0.5)
            return y - 12
        y = chead(y)
        tot = 0.0
        for r in d["parties"]:
            if y < 70:
                p.new_page()
                y = chead(PDF.H - 50)
            p.text(L, y, fit(r["name"], 8.5, 250), 8.5)
            p.text(L + 300, y, str(r["bills"]), 8.5, "R", "right")
            p.text(L + 400, y, inr(r["overdue"]) if r["overdue"] > 0.5 else "-", 8.5, "R", "right")
            p.text(R, y, inr(r["amount"]), 8.5, "R", "right")
            tot += r["amount"]
            y -= 12
    y += 4
    p.line(R - 120, y, R, y, 0.5)
    y -= 12
    p.text(R - 130, y, "Total", 9, "B", "right")
    p.text(R, y, inr(abs(tot)), 9, "B", "right")
    return p.output()


# ---------------------------------------------------------------- barcode and price labels
def _amt(n):
    """120 or 120.50: whole rupees without the paise."""
    s = inr(n)
    return s[:-3] if s.endswith(".00") else s


def labels_pdf(d):
    """Labels for stock items on a roll (one page a label) or an A4 sheet: d = {size, show, shop, items: [{name, code,
    unit, mrp, price, copies}], skip (labels already used on the first sheet), packed_on}."""
    import labels as L_
    z = L_.SIZES[d["size"]]
    mm = L_.MM
    show = d["show"]
    p = PDF()
    p.W, p.H = z["page"][0] * mm, z["page"][1] * mm
    p.no_page_numbers = True
    lw, lh = z["label"][0] * mm, z["label"][1] * mm
    per_page = z["cols"] * z["rows"]
    seq = [None] * d.get("skip", 0) if per_page > 1 else []
    for it in d["items"]:
        seq += [it] * it["copies"]
    sheet = per_page > 1

    def money(x, y, n, size, bold, align="left"):
        """₹ and the amount with its baseline at y; returns the width."""
        s = _amt(n)
        w = 560 * size / 1000 + width(s, size, bold) + size * .08
        x0 = x - w if align == "right" else x - w / 2 if align == "center" else x
        adv = p.rupee(x0, y, size, bold)
        p.text(x0 + adv + size * .08, y, s, size, "B" if bold else "R")
        return w

    def one(x, y, it):
        """One label with its bottom-left corner at (x, y)."""
        pad = 1.6 * mm if lh > 22 * mm else 1.2 * mm
        L, R, T, B = x + pad, x + lw - pad, y + lh - pad, y + pad
        inner = R - L
        price, mrp = it.get("price") if show["price"] else None, it.get("mrp") if show["mrp"] else None
        mrp_line = mrp
        save = round(mrp - price, 2) if (show["save"] and mrp and price and mrp - price >= 0.5) else 0
        code = it.get("code") if show["barcode"] else ""
        mods = code128(code) if code else []
        k = min(lh / (25 * mm), lw / (38 * mm) * 1.15, 1.7)

        def plan(k):
            rows = []
            if show["shop"] and d.get("shop"):
                rows.append(("shop", 5.2 * k))
            if show["name"]:
                nm = wrap(it["name"], 7.4 * k, inner, True)
                if len(nm) > 2:
                    nm = nm[:2]
                    nm[1] = fit(nm[1] + " …", 7.4 * k, inner, True)
                rows += [("name", 7.4 * k, ln) for ln in nm]
            unit_txt = (it.get("unit") or "").strip()
            unit_txt = "" if unit_txt.lower().rstrip(".") in ("nos", "no", "pcs", "pc", "piece", "pieces", "units", "unit") else unit_txt
            extra = " · ".join(x_ for x_ in ((unit_txt and show["unit"]) and f"Price per {unit_txt}" or "",
                                             (show["packed"] and d.get("packed_on")) and f"Packed {tdate(d['packed_on'])}" or "") if x_)
            if extra:
                rows.append(("extra", 5 * k, extra))
            if price or mrp_line:
                rows.append(("price", (9.5 if price else 7.5) * k))
            if save:
                rows.append(("save", 5.4 * k))
            bh = 0
            if mods:
                bh = max(lh * .26, 5.5 * mm) * (1 if k >= .8 else .9)
            used = sum(r[1] * 1.18 for r in rows) + (bh + (5 * k * 1.15 if show["code"] else 0) + 1.2 if mods else 0)
            return rows, bh, used
        rows, bh, used = plan(k)
        while used > T - B and k > .45:
            k *= .93
            rows, bh, used = plan(k)
        yy = T
        for r in rows:
            kind, size = r[0], r[1]
            yy -= size * 1.0
            if kind == "shop":
                p.text((L + R) / 2, yy, fit(d["shop"], size, inner, True), size, "B", "center", GREY)
            elif kind == "name":
                p.text((L + R) / 2, yy, r[2], size, "B", "center")
            elif kind == "extra":
                p.text((L + R) / 2, yy, fit(r[2], size, inner), size, "R", "center", GREY)
            elif kind == "price":
                if price and mrp_line and mrp_line > price:
                    ms = size * .62
                    lab_w = width("MRP ", ms)
                    p.text(L, yy, "MRP ", ms, "R", "left", GREY)
                    mw = money(L + lab_w, yy, mrp_line, ms, False)
                    p.line(L + lab_w - .5, yy + ms * .32, L + lab_w + mw + .5, yy + ms * .32, .6)
                    money(R, yy, price, size, True, "right")
                elif price:
                    if mrp_line:
                        ms = size * .6
                        p.text(L, yy, "MRP", ms, "R", "left", GREY)
                    money((L + R) / 2 + (width("MRP", size * .6) / 2 if mrp_line else 0), yy, price, size, True, "center")
                else:
                    tw = width("MRP ", size, True) + 560 * size / 1000 + width(_amt(mrp_line), size, True)
                    x0 = (L + R) / 2 - tw / 2
                    p.text(x0, yy, "MRP ", size, "B")
                    money(x0 + width("MRP ", size, True), yy, mrp_line, size, True)
            elif kind == "save":
                s1 = "You save "
                tw = width(s1, size, True) + 560 * size / 1000 + width(_amt(save), size, True)
                x0 = (L + R) / 2 - tw / 2
                p.text(x0, yy, s1, size, "B")
                money(x0 + width(s1, size, True), yy, save, size, True)
            yy -= size * .18
        if mods:
            ts = 5 * k
            by = B + (ts * 1.15 if show["code"] else 0)
            quiet = 10                                        # modules of white each side, so scanners find the edges
            unit = min(inner / (sum(mods) + 2 * quiet), .5 * mm)
            bw = unit * sum(mods)
            p.barcode((L + R) / 2 - bw / 2, by, bw + .01, min(bh, (yy - by) - .8) if yy - by > 3 * mm else bh, code)
            if show["code"]:
                p.text((L + R) / 2, B + .4, code, ts, "R", "center")

    for i, it in enumerate(seq):
        slot = i % per_page
        if i and slot == 0:
            p.new_page()
        if it is None:
            continue
        col, row = slot % z["cols"], slot // z["cols"]
        x = (z["left"] + col * z["px"]) * mm
        y = p.H - (z["top"] + row * z["py"]) * mm - lh
        one(x, y, it)
    return p.output()
