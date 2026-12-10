"""The company's logo and the authorised signatory's signature, printed on Bahi's PDFs. One of each per company,
kept in the data folder (never sent to Tally)."""
import hashlib
import io
import json
import os

DIR = os.path.join(os.environ.get("DATA_DIR", "/data"), "brand")
KINDS = ("logo", "sign")
MAX_BYTES = 8 * 1024 * 1024
_cache = {}


def path(company, kind):
    if kind not in KINDS:
        raise ValueError("unknown")
    return os.path.join(DIR, hashlib.sha1(company.encode()).hexdigest()[:16] + "_" + kind + ".png")


def has(company, kind):
    return os.path.exists(path(company, kind))


def info(company):
    out = {}
    for k in KINDS:
        p = path(company, k)
        out[k] = int(os.path.getmtime(p)) if os.path.exists(p) else 0
    out["opts"] = opts(company)
    return out


# how invoices are printed, per company: the Consignee (Ship to) block always (like Tally), only when it differs from
# the buyer, or never
OPTS_FILE = os.path.join(DIR, "print.json")
CONSIGNEE = ("always", "different", "never")


def opts(company):
    try:
        with open(OPTS_FILE) as f:
            o = json.load(f).get(company, {})
    except (OSError, ValueError):
        o = {}
    return {"consignee": o.get("consignee") if o.get("consignee") in CONSIGNEE else "always"}


def save_opts(company, data):
    try:
        with open(OPTS_FILE) as f:
            allo = json.load(f)
    except (OSError, ValueError):
        allo = {}
    o = allo.setdefault(company, {})
    if data.get("consignee") in CONSIGNEE:
        o["consignee"] = data["consignee"]
    os.makedirs(DIR, exist_ok=True)
    tmp = OPTS_FILE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(allo, f)
    os.replace(tmp, OPTS_FILE)
    return info(company)


def save(company, kind, raw):
    """A photo or scan (JPEG, PNG, WebP…) becomes a trimmed PNG. A signature on white paper gets a see-through
    background, so it sits on the PDF like ink."""
    from PIL import Image, ImageOps
    if not raw or len(raw) > MAX_BYTES:
        raise ValueError("Pick a picture smaller than 8 MB.")
    try:
        im = Image.open(io.BytesIO(raw))
        im.load()
    except Exception:
        raise ValueError("That isn't a picture Bahi can read. Use a JPEG or PNG.")
    im = ImageOps.exif_transpose(im).convert("RGBA")
    im.thumbnail((1600, 1600))
    if kind == "sign":
        # paper (light and plain) becomes see-through; the ink is kept, a little darker
        from PIL import ImageChops
        lum = im.convert("L")
        ink = lum.point(lambda v: 0 if v > 185 else 255 if v <= 120 else min(255, (200 - v) * 3))
        alpha = ImageChops.multiply(ink, im.getchannel("A"))
        im = im.convert("RGB").point(lambda v: int(v * .6))
        im.putalpha(alpha)
    # trim empty edges (see-through, or white around a logo)
    bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
    flat = Image.alpha_composite(bg, im).convert("L")
    box = ImageOps.invert(flat).point(lambda v: 255 if v > 12 else 0).getbbox()
    if box:
        im = im.crop(box)
    im.thumbnail((900, 900) if kind == "logo" else (1000, 360))
    os.makedirs(DIR, exist_ok=True)
    tmp = path(company, kind) + ".tmp"
    im.save(tmp, "PNG", optimize=True)
    os.replace(tmp, path(company, kind))
    _cache.pop((company, kind), None)
    return info(company)


def remove(company, kind):
    try:
        os.remove(path(company, kind))
    except FileNotFoundError:
        pass
    _cache.pop((company, kind), None)
    return info(company)


def for_pdf(company, kind):
    """(width, height, RGB bytes, alpha bytes) for the PDF, or None."""
    p = path(company, kind)
    if not company or not os.path.exists(p):
        return None
    m = os.path.getmtime(p)
    hit = _cache.get((company, kind))
    if hit and hit[0] == m:
        return hit[1]
    from PIL import Image
    im = Image.open(p).convert("RGBA")
    im.thumbnail((600, 600) if kind == "logo" else (700, 250))
    rgb = im.convert("RGB").tobytes()
    alpha = im.getchannel("A").tobytes()
    val = (im.width, im.height, rgb, alpha)
    _cache[(company, kind)] = (m, val)
    return val
