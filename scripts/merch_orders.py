"""Mini shop in Mission Control (tab "ISR Shop", resident/merch.js; Dragan 26.12.2026).

Articles with the resident's own DJ name (clothes, hats, bags, mugs, things for home and desk) in several colours, printed on demand and shipped by
Printful straight to the DJ. ISR is the seller: the DJ pays ISR by card (Stripe, Dragan 01.01.2027: cheaper) or with PayPal, Printful charges ISR.

merchOrders/{id} is written by Mission Control with the PayPal order (custom_id "merch:" + id), before the payment. run(), in the calendar sync loop:
1. publishes prices, sizes and shipping in public/merchShop,
2. works out the price of each new order itself, checks the payment with PayPal -> status "paid". An order can be paid with credit
   (order.credit in cents, all or part of it): one shop voucher won on the prize wheel (order.voucher = its spins/ id, one per order, Dragan 27.12.2026), the rest from the Fast-Track credit (referrals.py).
3. emails the DJ in their language (portal/merch-mail.js): the confirmation once the order is paid, the tracking links once
   Printful has shipped, each once (order.mailed, order.mailedTrack).
print_run(), on the Mac mini every 5 minutes (repo isr-server, merch/run_merch.py), the only place with the Printful key:
4. renders the print files (resident/merch/print.html in headless Chrome, same artwork as the preview), stores them in
   Firebase Storage (merch/<order>/<kind>-<colour>.png, "-logo" without the DJ name) and creates the order at Printful as a draft (external_id = order id, so
   never twice). Costs more than the DJ paid? Then it stays a draft and ISR gets a mail. Otherwise it is confirmed
   -> status "production",
5. follows the order at Printful -> status "shipped" with the tracking links, or "canceled",
6. leaves a sign of life in config/merchPrinter. Without one from the last three hours the shop takes no payments.
card_run(), on the Mac mini all the time (isr-server: merch/run_merch.py card), the only place with the Stripe key:
7. sees a new order with card: true at once, works out the price and makes a Stripe payment link for exactly this amount (order.payUrl,
   one payment only). Mission Control waits for it and sends the DJ there. Apple Pay and Google Pay come with Stripe's page,
8. writes the payment it finds to order.stripe; run() then treats the order like one paid with PayPal. Never paid within a day: link
   closed, order deleted,
9. leaves a sign of life in public/merchCard.seen every two minutes. Without one the shop offers PayPal only.
Anything that needs a person goes to merchOrders/{id}.problem and once by mail to ISR.
The log of the sync job is public: never print names or addresses.

The Printful key (private token of the store "ISR Mission Control", scopes orders and files, expires after two years) is in
1Password, vault "ISR Server", never on GitHub.
OPEN = False: only the test login can order (Dragan 01.01.2027). PREVIEW = True: all residents already see the shop and can try everything, without ordering (Dragan 29.12.2026)."""
import datetime as dt, functools, html, http.server, io, json, math, os, secrets, shutil, subprocess, tempfile, threading, time
from urllib.parse import quote, urlencode
import requests
import paypal_donations as pp

OPEN = True
PREVIEW = True
PF = os.environ.get("PRINTFUL_API", "https://api.printful.com")
ISR = "info@ibizastardustradio.com"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUCKET = os.environ.get("STORAGE_BUCKET", "isr-chat.firebasestorage.app")
GCS = os.environ.get("GCS_BASE", "https://storage.googleapis.com")
VAT = 19  # percent on goods and shipping inside the EU; deliveries outside the EU are exports without VAT
EU = "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE".split()
# no delivery: Printful does not ship there
BLOCKED = "RU BY EC CU IR SY KP".split()

# Net prices in cents. pack: pieces per unit; files: Printful's print area -> print file of resident/merch-art.js;
# colors (resident/merch/catalog.json): colour -> size -> Printful variant id, only what Printful also makes in Europe. PLUS: surcharge for large sizes in cents.
NAME_PART = 499  # the DJ name is included in the prices; with only the logo an article costs exactly this much less (Dragan 01.01.2027), see price()
# opening offer (Dragan 01.01.2027): this many percent off the articles until Sunday 3 January, midnight on Ibiza; either the offer or a prize wheel
# voucher, never both. Shown by resident/merch.js, which ends it by the clock. None: no offer
PROMO = {"pct": 10, "until": 1799017200000}
PLUS = {"2XL": 200, "3XL": 400, "4XL": 600, "5XL": 800}
PRODUCTS = {
    "sticker": {"price": 4190, "pack": 10, "files": {"default": "sticker"}},  # kiss-cut 4x4 in, the background is part of the print
    "mug": {"price": 2490, "pack": 1, "files": {"default": "mug"}},           # glossy 11 oz: black, white, white with a coloured inside
    # Yupoong 6245CM. Printed (DTFlex), the logo is too fine for embroidery; a printed cap can't have anything on the back.
    "cap": {"price": 3990, "pack": 1, "files": {"front_dtf_hat": "cap"}},
    "shirt": {"price": 3990, "pack": 1, "files": {"front": "shirt", "back": "shirtback"}},  # Bella + Canvas 3001
    "hoodie": {"price": 6490, "pack": 1, "files": {"front": "hoodie", "back": "hoodieback"}},  # Gildan 18500
    "tote": {"price": 3690, "pack": 1, "files": {"front": "tote", "back": "toteback"}},  # Econscious EC8000
    "bucket": {"price": 4490, "pack": 1, "files": {"front_dtf_hat": "bucket"}},          # Stanley/Stella STAU893
    # Tough Case, matte (601 iPhone, 686 Samsung). The size is the phone model, the colour is part of the print. Printful does not deliver it everywhere.
    "case": {"price": 3490, "pack": 1, "files": {"default": "case"}, "noship": "KR HK TW JP SG".split()},
}


def add(k, price, area, kind, **more):
    PRODUCTS[k] = {"price": price, "pack": 1, "files": area if isinstance(area, dict) else {area: kind}, **more}


# Everything else at Printful that takes the logo and is made in Europe (Dragan, 27.12.2026). Most clothes are printed on the front only.
# bysize: print file by size; plus: surcharges in cents instead of PLUS; options: what Printful wants to know about sewn articles.
SEWN = {"options": [{"id": "stitch_color", "value": "white"}]}
add("sweatshirt", 4490, "front", "chest")        # Gildan 18000
add("longsleeve", 4190, "front", "chest")        # Bella + Canvas 3501
add("oversized", 3990, {"front": "shirt", "back": "shirtback"}, None)         # Stanley/Stella SATU020
add("polo", 4190, "chest_left_dtf", "polo")      # SOL'S 11362
add("tank", 3490, "front", "chestw")             # Bella + Canvas 3480
add("womentee", 3490, {"front": "women", "back": "womenback"}, None)         # Stanley/Stella SATW002
add("croptop", 3490, "front", "crop")            # AS Colour 4062
add("crophoodie", 6490, "front", "crop")         # Bella + Canvas 7502
add("trunks", 6990, {"front": "trunks", "back": "plain", "pocket": "plain"}, None, **SEWN, plus={"2XL": 200, "3XL": 400, "4XL": 600, "5XL": 800, "6XL": 1000})
add("socks", 2190, "default", "socks", plus={})
add("kidstee", 2990, "front", "kids")            # Stanley/Stella STTK909
add("kidshoodie", 4190, "front", "kidshood")     # Gildan 18500B
add("baby", 2990, "front", "baby")               # Babybugz BZ10
add("trucker", 3490, "front_dtf_hat", "trucker")  # Yupoong 6006
add("beanie", 3190, "default", "beanie", **SEWN)
add("bandana", 1990, "front", "bandana", **SEWN)
add("backpack", 5990, {"front": "backpack", "top": "plain", "bottom": "plain", "pocket": "plain"}, None, **SEWN)
add("duffle", 9990, {"front": "duffle", "back": "duffle", "sides": "plain", "top": "plain", "bottom": "plain", "pocket": "plain"}, None, **SEWN)
add("drawstring", 3190, "default", "drawstring", **SEWN)
add("fanny", 4290, {"front": "fanny", "top": "plain", "back": "plain", "pocket": "plain"}, None, **SEWN)
add("enamel", 2490, "default", "enamel")
add("travel", 3490, "default", "travel", plus={"1.2 l": 200}, bysize={"1.2 l": {"default": "travel2"}})
add("bottle", 3290, "default", "bottle")
add("tumbler", 3690, "default", "tumbler")
add("wine", 2990, "default", "wine")
add("pint", 2690, "default", "pint")
add("coaster", 1290, "default", "coaster")
add("poster", 2490, "default", "poster1", plus={"50 × 70 cm": 400, "61 × 91 cm": 900}, bysize={"50 × 70 cm": {"default": "poster2"}, "61 × 91 cm": {"default": "poster3"}})
add("framed", 3890, "default", "framed1", plus={"30 × 40 cm": 1400, "50 × 70 cm": 5300}, bysize={"30 × 40 cm": {"default": "framed2"}, "50 × 70 cm": {"default": "framed3"}})
add("canvas", 3990, "default", "canvas1", plus={"45 × 60 cm": 1300, "60 × 90 cm": 3900}, bysize={"45 × 60 cm": {"default": "canvas2"}, "60 × 90 cm": {"default": "canvas3"}})
add("pillow", 3190, {"front": "pillow", "back": "pillow"}, None, **SEWN, plus={"55 × 55 cm": 300})
add("blanket", 3990, "default", "blanket1", plus={"125 × 150 cm": 200}, bysize={"125 × 150 cm": {"default": "blanket2"}})
add("towel", 3990, "default", "towel")
add("flag", 3190, "front", "flag", **SEWN)
add("apron", 3990, "front", "apron")             # SOL'S 03569
add("bowl", 4190, "default", "bowl", plus={"950 ml": 600})
add("airpods", 2990, {"front": "airpods", "back": "airpodsback"}, None)
add("laptop", 3290, "default", "laptop", plus={"15″": 300}, bysize={"15″": {"default": "laptop2"}})
add("mousepad", 1990, "default", "mousepad")
add("notebook", 2390, {"front": "notebook", "back": "notebookback"}, None)
# Bulky articles only go where shipping doesn't cost more than ISR earns with them (up to 115 dollars for a canvas to Japan).
for names, zones in {"canvas": "eu uk us efta", "backpack duffle pillow bowl": "eu uk us efta ca", "travel": "eu uk us efta", "framed": "eu uk us", "bottle tumbler pint": "eu uk us efta ca au"}.items():
    for k in names.split():
        PRODUCTS[k]["zones"] = zones.split()
with open(os.path.join(ROOT, "resident", "merch", "catalog.json"), encoding="utf-8") as f:
    for k, v in json.load(f)["products"].items():
        PRODUCTS[k]["colors"] = v if "" not in v else {c: v[""] for c in PRODUCTS["sticker"]["colors"]}  # printed all over: every size in the colours of the stickers
        PRODUCTS[k]["same"] = "" in v
MAX_QTY = 20


def logo_only(item):
    """Ordered with "Only the logo": printed without DJ name and RESIDENT."""
    return str(item.get("logo") or "").lower() == "true"


def files(item):
    """Printful's print area -> print file; the cases for Samsung and some sizes have their own proportions."""
    p = PRODUCTS[item["p"]]
    if item["p"] == "case" and str(item.get("size")).startswith("Samsung"):
        return {"default": "cases"}
    if logo_only(item):  # nothing on the back
        return {a: f for a, f in p["files"].items() if f not in ("shirtback", "hoodieback", "womenback", "toteback")} if "bysize" not in p else p["bysize"].get(item.get("size") or "", p["files"])
    return p.get("bysize", {}).get(item.get("size") or "", p["files"])


def plus(k, size):
    """Surcharge for a size in cents."""
    return PRODUCTS[k].get("plus", PLUS).get(size, 0)


# Printful's flat rates in US cents: first piece, each further piece (printful.com/shipping, 27.10.2026; checked with the account on 27.12.2026)
RATES = {
    "eu": {"sticker": (449, 10), "mug": (539, 205), "cap": (499, 145), "shirt": (499, 145), "hoodie": (729, 240)},
    "uk": {"sticker": (429, 10), "mug": (529, 125), "cap": (459, 150), "shirt": (479, 150), "hoodie": (729, 240)},
    "us": {"sticker": (489, 5), "mug": (709, 350), "cap": (509, 200), "shirt": (535, 220), "hoodie": (919, 250)},  # incl. $0.40 season surcharge
    "efta": {"sticker": (1039, 5), "mug": (1079, 175), "cap": (1039, 110), "shirt": (1039, 110), "hoodie": (1139, 220)},
    "ca": {"sticker": (519, 10), "mug": (809, 470), "cap": (789, 195), "shirt": (859, 195), "hoodie": (1059, 235)},
    "au": {"sticker": (589, 10), "mug": (869, 365), "cap": (809, 140), "shirt": (799, 140), "hoodie": (1249, 225)},
    "jp": {"sticker": (299, 8), "mug": (499, 160), "cap": (489, 200), "shirt": (495, 200), "hoodie": (789, 260)},
    "world": {"sticker": (829, 25), "mug": (1249, 650), "cap": (1249, 600), "shirt": (1249, 600), "hoodie": (1769, 800)},
}
for r in RATES.values():  # Printful ships both at the price of a cap (27.12.2026; bags to Canada even cheaper)
    r["tote"] = r["bucket"] = r["cap"]
for z, r in {"eu": (790, 325), "uk": (289, 110), "us": (509, 105), "efta": (790, 325), "ca": (909, 95), "au": (869, 200), "jp": (709, 300), "world": (849, 410)}.items():
    RATES[z]["case"] = r
# The articles of 27.12.2026, asked with the account: eu, uk, us, efta, ca, au, jp, world. "|size": a size with rates of its own.
for names, *zones in [
    ("sweatshirt crophoodie".split(),
     (733, 223), (690, 223), (934, 245), (1156, 223), (1101, 228), (1201, 222), (745, 244), (1736, 784)),
    ("longsleeve tank womentee croptop oversized polo".split(),
     (500, 138), (489, 139), (522, 234), (1034, 111), (889, 189), (756, 132), (500, 188), (1223, 591)),
    ("trunks socks kidstee baby beanie bandana drawstring fanny enamel flag apron mousepad notebook".split(),
     (500, 138), (433, 139), (466, 201), (1034, 111), (711, 189), (756, 132), (489, 188), (1223, 591)),
    ("kidshoodie blanket towel laptop".split(),
     (690, 223), (690, 223), (823, 245), (1156, 223), (945, 228), (1201, 222), (745, 244), (1736, 784)),
    ("trucker".split(),
     (500, 138), (433, 139), (466, 201), (1034, 111), (768, 188), (768, 132), (489, 188), (1223, 591)),
    ("backpack pillow".split(),
     (1324, 555), (1223, 523), (1068, 445), (1613, 668), (1223, 656), (3606, 701), (5854, 735), (5087, 1959)),
    ("duffle".split(),
     (1268, 501), (1758, 785), (1369, 395), (1502, 613), (1524, 633), (2559, 846), (4685, 1881), (4074, 1958)),
    ("travel".split(),
     (600, 210), (633, 266), (1034, 110), (756, 206), (1135, 1034), (1892, 1502), (1346, 985), (1791, 1502)),
    ("bottle tumbler pint framed".split(),
     (745, 473), (690, 445), (1068, 445), (1156, 445), (1135, 606), (922, 395), (2247, 818), (1624, 784)),
    ("wine".split(),
     (522, 194), (544, 134), (667, 345), (1034, 167), (789, 457), (844, 352), (522, 167), (1223, 641)),
    ("coaster".split(),
     (411, 111), (411, 83), (411, 78), (1000, 84), (678, 106), (801, 145), (711, 295), (723, 294)),
    ("poster".split(),
     (555, 28), (568, 28), (489, 45), (1057, 28), (555, 28), (633, 28), (645, 128), (1179, 100)),
    ("canvas".split(),
     (1179, 1134), (1179, 1134), (1078, 1035), (1179, 1134), (1824, 1759), (1925, 1857), (12011, 11543), (12011, 11543)),
    ("bowl".split(),
     (1156, 423), (778, 317), (1156, 423), (1334, 423), (1980, 1698), (778, 317), (1713, 641), (1658, 640)),
    ("airpods".split(),
     (801, 328), (288, 106), (511, 101), (801, 328), (922, 89), (879, 200), (711, 295), (856, 418)),
    (["poster|61 × 91 cm"],
     (667, 56), (618, 45), (789, 45), (1101, 44), (678, 28), (690, 27), (711, 145), (1379, 101)),
    (["framed|50 × 70 cm"],
     (2437, 1225), (2437, 1225), (3049, 1470), (5208, 2517), (5186, 2499), (3061, 1475), (5198, 2549), (5198, 2549)),
    (["bowl|950 ml"],
     (1156, 691), (778, 535), (1156, 796), (1334, 691), (1980, 1909), (934, 217), (1713, 1431), (1713, 1431)),
]:
    for z, r in zip(("eu", "uk", "us", "efta", "ca", "au", "jp", "world"), zones):
        RATES[z].update(dict.fromkeys(names, r))
# These come in parcels of their own, each with a first piece; everything else ("") shares one.
PARCEL = {"mug": "mug", "enamel": "mug", **{k: k for k in ("cap case trucker backpack pillow duffle travel bottle tumbler pint framed wine coaster poster canvas bowl airpods "
                                                           "laptop blanket mousepad notebook").split()}}
ZONE = {**{c: "eu" for c in EU}, "GB": "uk", "US": "us", "CA": "ca", "AU": "au", "NZ": "au", "JP": "jp",
        "CH": "efta", "NO": "efta", "IS": "efta", "LI": "efta",
        **{c: "eu" for c in "RS BA ME MK AL UA MD AD MC GE".split()}}  # same shipping price as the EU, but no VAT; every other country: "world"
# No shipping costs from this value of goods on, net like all prices (Dragan, 27.12.2026): 100 € where shipping is cheapest for
# the DJs' usual countries (EU, UK), elsewhere as much higher as it takes for ISR to keep about the same per order.
FREE = {"eu": 10000, "uk": 10000, "us": 11000, "jp": 11000, "efta": 12000, "ca": 12000, "au": 12000, "world": 16000}
USD = 1.05  # dollars per euro, a little below the real rate so that shipping never costs ISR more than the DJ pays


def cents(usd):
    return math.ceil(usd / USD / 10) * 10


SHIP = {z: {k: [cents(a), cents(b) if b >= 100 else math.ceil(b / USD)] for k, (a, b) in r.items()} for z, r in RATES.items()}


def shop_doc(client, ready):
    """public/merchShop, read by resident/merch.js (which works out the same total, see total())."""
    return {"open": OPEN, "promo": PROMO, "preview": PREVIEW, "ready": bool(ready), "clientId": client, "namePart": NAME_PART, "vat": VAT, "eu": EU, "blocked": BLOCKED, "zone": ZONE, "ship": SHIP, "parcel": PARCEL, "maxQty": MAX_QTY, "free": FREE,
            "products": {k: {"price": p["price"], "pack": p["pack"], **{x: p[x] for x in ("noship", "zones") if p.get(x)},
                             # printed all over: the sizes are the same for every colour
                             **({"colors": [{"c": c} for c in p["colors"]], "sizes": sizes(k, next(iter(p["colors"].values())))} if p["same"] else
                                {"colors": [{"c": c, "sizes": sizes(k, v)} for c, v in p["colors"].items()]})} for k, p in PRODUCTS.items()}}


def price(item):
    """Net price of one unit in cents. PRODUCTS has the price with the DJ name; with only the logo NAME_PART less.
    resident/merch.js priceOf() works out the same."""
    c = PRODUCTS[item["p"]]["price"] + plus(item["p"], item.get("size") or "")
    return c - NAME_PART if logo_only(item) else c


def sizes(k, v):
    return [{"s": z, "plus": plus(k, z)} for z in v]


def total(items, country, pct=0):
    """{goods, off, ship, vat, total} in cents, or None when the order is not valid. pct: percent off the articles (off)."""
    if not items or not isinstance(items, list) or len(items) > 20 or country in BLOCKED or len(str(country or "")) != 2:
        return None
    goods, pieces = 0, []
    for it in items:
        p = PRODUCTS.get(it.get("p"))
        size = it.get("size") or ""
        v = p and p["colors"].get(it.get("color"), {}).get(size)
        q = it.get("qty")
        if not v or not isinstance(q, (int, float, str)) or isinstance(q, bool) or float(q) != int(float(q)) or not 1 <= int(float(q)) <= MAX_QTY \
                or country in p.get("noship", ()) or ZONE.get(country, "world") not in p.get("zones", SHIP):
            return None
        q = int(float(q))
        goods += price(it) * q
        pieces.append((it["p"], q * p["pack"], size))
    rate = SHIP[ZONE.get(country, "world")]
    pieces = [(PARCEL.get(k, ""), rate.get(f"{k}|{size}") or rate[k], n) for k, n, size in pieces]
    # per parcel the dearest first piece, every other piece at its own rate for further pieces
    first = {}
    for box, (a, b), _ in pieces:
        first[box] = max(first.get(box, 0), a - b)
    ship = sum(first.values()) + sum(b * n for _, (_, b), n in pieces)
    if goods >= FREE[ZONE.get(country, "world")]:
        ship = 0
    off = (goods * pct + 50) // 100
    vat = (((goods - off + ship) * VAT + 50) // 100) if country in EU else 0
    return {"goods": goods, "off": off, "ship": ship, "vat": vat, "total": goods - off + ship + vat}


def order_total(o):
    """total() of an order, with the opening offer if it was placed in time (an hour more for pages and clocks that run late)."""
    pct = 0
    if o.get("promo"):
        t = when(o.get("t"))
        if not PROMO or o.get("voucher") or not t or t.timestamp() * 1000 > PROMO["until"] + 3600000:
            return None
        pct = PROMO["pct"]
    return total(o.get("items"), (o.get("ship") or {}).get("country"), pct)


SPENT = ("paid", "production", "shipped")  # a cancelled order gives its credit back


def num(x):
    return int(float(x or 0))


def used_vouchers(orders):
    """Vouchers (spins/ ids) an order was paid with."""
    return {o["voucher"] for _, o in orders if o.get("status") in SPENT and o.get("voucher") and num(o.get("creditShop"))}


def vouchers_left(fs, uid, orders):
    """Shop vouchers won on the prize wheel and not used yet, {spins/ id: cents}. One refunded the old way (claim) doesn't count."""
    from shop_voucher import VALUE
    used = used_vouchers(orders)
    return {i: round(VALUE[x["prize"]] * 100) for i, x in fs.query("spins", "uid", uid) if x.get("prize") in VALUE and x.get("spun") and not x.get("test")
            and not x.get("claim") and not x.get("payout") and i not in used}


def wallet_left(fs, uid, orders):
    import referrals
    earned, _ = referrals.earned_of(fs)
    return round((earned.get(uid, 0) - referrals.spent_of(fs, merch=orders).get(uid, 0)) * 100)


class Printful:
    def __init__(self, key):
        self.h = {"Authorization": "Bearer " + key, "Content-Type": "application/json"}
        if os.environ.get("PRINTFUL_STORE_ID"):
            self.h["X-PF-Store-Id"] = os.environ["PRINTFUL_STORE_ID"]

    def call(self, method, path, body=None):
        """(result, error text). Raises on network trouble and server errors, so the next round tries again."""
        r = requests.request(method, PF + path, headers=self.h, json=body, timeout=60)
        if r.status_code == 429 or r.status_code >= 500 or r.status_code == 401:
            raise RuntimeError(f"Printful answers {r.status_code}")
        j = r.json()
        if r.ok:
            return j.get("result"), ""
        return None, f"{r.status_code} {(j.get('error') or {}).get('message') or j.get('result')}"


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):  # the address holds the DJ name, this log is public
        pass


def render(kind, color, name):
    """The print file as PNG bytes."""
    from PIL import Image
    import re
    src = open(os.path.join(ROOT, "resident", "merch-art.js"), encoding="utf-8").read()
    w, h = map(int, re.search(rf"\b{kind}: \[(\d+), (\d+)\]", src).groups())
    chrome = os.environ.get("CHROME") or shutil.which("google-chrome") or shutil.which("chromium") \
        or "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        with tempfile.TemporaryDirectory() as tmp:
            out = os.path.join(tmp, "p.png")
            url = f"http://127.0.0.1:{srv.server_address[1]}/resident/merch/print.html?" + urlencode({"kind": kind, "color": color, "name": name}, quote_via=quote)
            subprocess.run([chrome, "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
                            # nobody sits at the Mac mini: no window for the keychain, first start or default browser
                            "--use-mock-keychain", "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
                            f"--user-data-dir={tmp}/u", "--default-background-color=00000000", f"--window-size={w},{h}",
                            "--virtual-time-budget=15000", f"--screenshot={out}", url], check=True, timeout=120,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            im = Image.open(out).convert("RGBA")
    finally:
        srv.shutdown(); srv.server_close()
    if im.size != (w, h) or not im.getchannel("A").getbbox():
        raise RuntimeError(f"print file {kind} is empty or has the wrong size")
    b = io.BytesIO(); im.save(b, "PNG", dpi=(300, 300))
    return b.getvalue()


def store(s, path, data):
    """Uploads the file to Firebase Storage and returns an address only Printful gets to know (random token)."""
    token = secrets.token_urlsafe(24)
    # file and token in one request, as in show_covers.py: changing the token afterwards (PATCH) is not allowed with devstorage.read_write
    s.post(f"{GCS}/upload/storage/v1/b/{BUCKET}/o", params={"uploadType": "multipart"}, timeout=120, files={
        "meta": (None, json.dumps({"name": path, "contentType": "image/png", "metadata": {"firebaseStorageDownloadTokens": token}}), "application/json"),
        "file": (None, data, "image/png")}).raise_for_status()
    obj = quote(path, safe="")
    return f"https://firebasestorage.googleapis.com/v0/b/{BUCKET}/o/{obj}?alt=media&token={token}"


def problem(fs, oid, o, text, now, **more):
    """Keeps the problem with the order and mails ISR once per text."""
    if o.get("problem") == text:
        return
    fs.set(f"merchOrders/{oid}", {"problem": text, "checked": now, **more})
    body = (f"Eine Bestellung im Mini-Shop braucht einen Blick.\n\nDJ: {o.get('name')}\nBestellung: {oid}\n{'Stripe: ' + str((o.get('stripe') or {}).get('pi') or o.get('payLink')) if o.get('card') else 'PayPal-Order: ' + str(o.get('order'))}\n"
            f"Problem: {text}\n\nPrintful: https://www.printful.com/dashboard\n")
    fs.add("mail", {"to": ISR, "kind": "merch-problem", "t": now, "message": {
        "subject": f"SHOP: Bestellung von {o.get('name')} hängt", "text": body, "html": "<p>" + html.escape(body).replace("\n", "<br>") + "</p>"}})


def printful_order(s, oid, o, pay):
    need = {(f, i["color"], logo_only(i)) for i in o["items"] for f in files(i).values()}
    urls = {(k, c, l): store(s, f"merch/{oid}/{k}-{c}{'-logo' if l else ''}.png", render(k, c, "" if l else o["name"])) for k, c, l in sorted(need)}
    items = []
    for i in o["items"]:
        p = PRODUCTS[i["p"]]; size = i.get("size") or ""; vid = p["colors"][i["color"]][size]
        items.append({"variant_id": vid, "quantity": int(float(i["qty"])) * p["pack"], "retail_price": f"{price(i) / p['pack'] / 100:.2f}",
                      "files": [{"type": area, "url": urls[f, i["color"], logo_only(i)]} for area, f in files(i).items()], **({"options": p["options"]} if p.get("options") else {})})
    a = o["ship"]
    to = {"name": a.get("name"), "address1": a.get("address1"), "address2": a.get("address2") or "", "city": a.get("city"),
          "state_code": a.get("state") or "", "country_code": a.get("country"), "zip": a.get("zip"), "phone": a.get("phone") or "", "email": a.get("email") or ""}
    return {"external_id": oid, "recipient": {k: v for k, v in to.items() if v}, "items": items,
            "retail_costs": {"currency": "EUR", "discount": f"{pay.get('off', 0) / 100:.2f}", "shipping": f"{pay['ship'] / 100:.2f}", "tax": f"{pay['vat'] / 100:.2f}"}}


def cost(j):
    """What Printful charges without VAT, in cents (dollars count like euros, so a little too high), or None while it is being worked out."""
    c = j.get("costs") or {}
    if c.get("total") in (None, ""):
        return None
    return round((float(c["total"]) - float(c.get("tax") or 0) - float(c.get("vat") or 0)) * 100)


def produce(fs, pf, oid, o, pay, now):
    j, err = pf.call("GET", f"/orders/@{oid}")
    if not j:
        j, err = pf.call("POST", "/orders", printful_order(fs.s, oid, o, pay))
        if not j:
            return problem(fs, oid, o, f"Printful nimmt die Bestellung nicht an: {err}", now)
    if j.get("status") in ("draft", "failed"):
        c = cost(j)
        if c is None:
            return None  # costs not ready yet, next round
        net = pay["goods"] - pay.get("off", 0) + pay["ship"]
        if c > net:
            return problem(fs, oid, o, f"Printful verlangt {c / 100:.2f}, bezahlt sind netto {net / 100:.2f} €. Liegt bei Printful als Entwurf.", now)
        j, err = pf.call("POST", f"/orders/@{oid}/confirm")
        if not j:
            return problem(fs, oid, o, f"Printful startet den Druck nicht: {err}", now)
    fs.set(f"merchOrders/{oid}", {"status": "production", "printful": str(j.get("id") or ""), "orderedAt": now, "checked": now, "problem": ""})
    return True


def follow(fs, pf, oid, o, now):
    j, err = pf.call("GET", f"/orders/@{oid}")
    if not j:
        return problem(fs, oid, o, f"Bestellung bei Printful nicht gefunden: {err}", now)
    st = j.get("status")
    track = [{"url": x.get("tracking_url") or "", "nr": str(x.get("tracking_number") or "")} for x in j.get("shipments") or [] if x.get("tracking_url")]
    if st in ("fulfilled", "archived"):
        fs.set(f"merchOrders/{oid}", {"status": "shipped", "track": track, "shippedAt": now, "checked": now, "problem": ""})
    elif st == "canceled":
        problem(fs, oid, o, f"Printful hat die Bestellung storniert. Bitte dem DJ das Geld über {'Stripe' if o.get('card') else 'PayPal'} erstatten (benutztes Guthaben kommt von selbst zurück).", now, status="canceled")
    elif st in ("failed", "onhold"):
        problem(fs, oid, o, f"Printful meldet Status „{st}“. Bitte im Printful-Konto nachsehen.", now)
    else:
        fs.set(f"merchOrders/{oid}", {"checked": now, "problem": "", **({"track": track} if track else {})})


def mails(fs, oid, o, now):
    """The DJ's emails about an order, each once. Returns how many went out."""
    links = [x["url"] for x in o.get("track") or [] if str(x.get("url")).startswith("https://")]
    done, shipped = num(o.get("mailedTrack")), o.get("status") == "shipped"
    todo = [] if o.get("mailed") else ["merch-paid"]
    if len(links) > done or (shipped and not done):
        todo.append("merch-sent")
    if not todo:
        return 0
    acc = fs.get(f"access/{o['uid']}") or {}
    to = acc.get("email") or o["ship"].get("email")
    if not to:
        return 0
    a = {"name": o.get("name"), "nr": oid[:8].upper(), "lang": acc.get("lang") or "en", "site": pp.SITE,
         "items": [{"p": i["p"], "color": i["color"], "size": i.get("size") or "", "qty": num(i["qty"]), "logo": logo_only(i),
                    "sum": price(i) * num(i["qty"])} for i in o["items"]]}
    for kind in todo:
        if kind == "merch-paid":
            m = pp.render(kind, **a, pay={k: num(v) for k, v in o["pay"].items()}, pct=VAT, credit=num(o.get("credit")), ship=o["ship"])
            mark = {"mailed": True}
        else:
            m, mark = pp.render(kind, **a, track=links[done:], more=not shipped), {"mailedTrack": max(1, len(links))}
        fs.set(f"merchOrders/{oid}", mark); o.update(mark)  # mark first: never two
        fs.add("mail", {"to": to, "kind": kind, "t": now, "message": m})
    return len(todo)


def when(x):
    return dt.datetime.fromisoformat(str(x).replace("Z", "+00:00")) if x else None


def printer_ready(fs, now):
    """The Mac mini reached Printful within the last hours (heartbeat of print_run). Without it the shop takes no payments."""
    seen = when((fs.get("config/merchPrinter") or {}).get("seen"))
    return bool(seen and now - seen < dt.timedelta(hours=3))


def run(s, project):
    """Calendar sync loop: publishes the shop and checks payments with PayPal. Printing is print_run() on the Mac mini."""
    client = os.environ.get("PAYPAL_CLIENT_ID", "").strip()
    if not client or not os.environ.get("PAYPAL_SECRET"):
        return "merch: no PayPal access"
    from paypal_push import all_docs, check_order, token
    fs, now, h = pp.FS(s, project), dt.datetime.now(dt.timezone.utc), None
    doc = shop_doc(client, printer_ready(fs, now))
    if (fs.get("public/merchShop") or {}).get("rev") != (rev := _rev(doc)):
        fs.set("public/merchShop", {**doc, "rev": rev}, merge=False)
    paid = failed = 0
    orders = sorted(all_docs(fs, "merchOrders"), key=lambda x: str(x[1].get("t") or ""))
    for oid, o in orders:
        try:
            if o.get("status") == "paid" and now - (when(o.get("paidAt")) or now) > dt.timedelta(hours=2):
                problem(fs, oid, o, o.get("problem") or "Seit zwei Stunden bezahlt, aber noch nicht bei Printful. Läuft der Bestell-Lauf auf dem Mac mini?", now)
            if o.get("status") != "new":
                continue
            if not OPEN and not (fs.get(f"access/{o.get('uid')}") or {}).get("test"):  # firestore.rules refuses these already
                problem(fs, oid, o, "Bestellung, obwohl der Shop noch nicht offen ist. Bitte prüfen, ob etwas bezahlt wurde.", now); continue
            pay = order_total(o)
            t = when(o.get("t")) or now
            credit = num(o.get("credit"))
            if not pay or not 0 <= credit <= pay["total"]:
                res = "order not valid"
            elif credit == pay["total"]:
                res = "ok"  # nothing left to pay
            elif o.get("card"):
                p = o.get("stripe")  # from card_run(), which also deletes orders nobody paid
                if not p:
                    continue
                res = "ok" if num(p.get("amount")) == pay["total"] - credit and p.get("currency") == "eur" else f"wrong amount {num(p.get('amount')) / 100:.2f} {p.get('currency')}"
            else:
                h = h or token()
                res = check_order(h, o.get("order"), oid, "merch:", f"{(pay['total'] - credit) / 100:.2f}")
            if res == "wait" or res == "unknown order" or res.startswith("not paid"):
                if now - t > dt.timedelta(days=3):  # never paid: forget the address
                    fs.s.delete(f"{fs.base}/merchOrders/{oid}", timeout=30).raise_for_status()
                continue
            if res != "ok":
                problem(fs, oid, o, f"Zahlung passt nicht zur Bestellung: {res}", now); continue
            used = {}
            if credit:
                v = vouchers_left(fs, o.get("uid"), orders).get(o.get("voucher"), 0); used["creditShop"] = min(credit, v); used["creditWallet"] = credit - used["creditShop"]
                if used["creditWallet"] and used["creditWallet"] > wallet_left(fs, o.get("uid"), orders):
                    if credit == pay["total"]:  # no money was paid
                        fs.set(f"merchOrders/{oid}", {"status": "canceled", "checked": now}); o["status"] = "canceled"
                    else:
                        problem(fs, oid, o, f"Das Guthaben ({credit / 100:.2f} €) reicht nicht mehr, der Rest ist per {'Karte' if o.get('card') else 'PayPal'} bezahlt. Bitte entscheiden: trotzdem drucken oder erstatten.", now)
                    continue
            new = {"status": "paid", "paidAt": now, "pay": pay, "problem": "", **used}
            fs.set(f"merchOrders/{oid}", new); o.update(new)
            if used.get("creditWallet"):
                import referrals
                referrals.write_wallets(fs)
            from activity_log import log as act
            act(fs, "merch", f"Mini-Shop: Bestellung über {pay['total'] / 100:.2f} € bezahlt", uid=o.get("uid"), slug=o.get("slug"),
                name=o.get("name"), ref=f"merchOrders/{oid}")
            paid += 1
        except Exception as e:  # one order must not hold up the others; type only, this log is public
            failed += 1
            print("merch order failed:", type(e).__name__)
    sent = 0
    for oid, o in orders:
        try:
            if o.get("status") in SPENT:
                sent += mails(fs, oid, o, now)
        except Exception as e:
            failed += 1
            print("merch mail failed:", type(e).__name__)
    return f"merch: {paid} paid, {sent} mails" + (f", {failed} to try again" if failed else "")


def print_run(s, project, key):
    """Mac mini, every 5 minutes: orders paid items at Printful and follows them until they are shipped."""
    from paypal_push import all_docs
    fs, pf, now = pp.FS(s, project), Printful(key), dt.datetime.now(dt.timezone.utc)
    seen = when((fs.get("config/merchPrinter") or {}).get("seen"))
    if not seen or now - seen > dt.timedelta(minutes=30):
        ok, err = pf.call("GET", "/orders?limit=1")
        if ok is None:
            return f"merch: Printful refuses the key: {err}"
        fs.set("config/merchPrinter", {"seen": now})
    sent = failed = 0
    for oid, o in all_docs(fs, "merchOrders"):
        try:
            if o.get("status") == "paid":
                if produce(fs, pf, oid, o, {k: int(float(v)) for k, v in o["pay"].items()}, now):
                    sent += 1
            elif o.get("status") == "production" and now - (when(o.get("checked")) or now - dt.timedelta(days=1)) > dt.timedelta(minutes=30):
                follow(fs, pf, oid, o, now)
        except Exception as e:
            failed += 1
            r = getattr(e, "response", None)  # which service said no (no order number in the log)
            print("merch order failed:", type(e).__name__, *([r.status_code, r.request.method, r.url.split("/")[2]] if r is not None else []))
    return f"merch: {sent} sent to Printful" + (f", {failed} to try again" if failed else "")


def card_link(fs, key, oid, o):
    """A Stripe payment link for exactly what is left to pay. The order carries it back to Mission Control."""
    from gifts import stripe
    pay, credit = order_total(o), num(o.get("credit"))
    if not pay or credit < 0 or pay["total"] - credit < 50:  # Stripe takes no less than 50 cents
        return fs.set(f"merchOrders/{oid}", {"payError": True})
    product = "isr-merch"
    try:
        stripe(key, "GET", f"products/{product}")
    except RuntimeError:
        stripe(key, "POST", "products", id=product, name="ISR Shop")
    price = stripe(key, "POST", "prices", f"merch-price-{oid}", product=product, currency="eur", unit_amount=pay["total"] - credit, tax_behavior="inclusive")
    link = stripe(key, "POST", "payment_links", f"merch-link-{oid}", **{
        "line_items[0][price]": price["id"], "line_items[0][quantity]": 1, "payment_method_types[0]": "card", "metadata[kind]": "merch", "metadata[order]": oid,
        "restrictions[completed_sessions][limit]": 1, "after_completion[type]": "redirect", "after_completion[redirect][url]": f"{pp.SITE}resident/paid.html"})
    fs.set(f"merchOrders/{oid}", {"payUrl": link["url"], "payLink": link["id"]})


def card_paid(fs, key, oid, o, now):
    """Looks for the payment of an order and keeps it there. True once it is paid."""
    from gifts import stripe
    for x in stripe(key, "GET", "checkout/sessions", payment_link=o["payLink"], limit=10)["data"]:
        if x.get("payment_status") == "paid" and (x.get("metadata") or {}).get("order") == oid:
            fs.set(f"merchOrders/{oid}", {"stripe": {"session": x["id"], "pi": x["payment_intent"], "amount": x["amount_total"], "currency": x["currency"], "at": now}})
            return True
    return False


def card_round(fs, key, orders, looked, now):
    """One look at the open card orders {id: order}; looked: when each was last checked with Stripe. Returns how many were paid."""
    paid = 0
    for oid, o in list(orders.items()):
        if o.get("stripe") or o.get("payError"):
            continue
        try:
            age = now - (when(o.get("t")) or now)
            if not o.get("payLink"):
                card_link(fs, key, oid, o)
            # somebody is paying right now: every few seconds, later now and then
            elif now - looked.get(oid, now - dt.timedelta(days=1)) >= dt.timedelta(seconds=4 if age < dt.timedelta(minutes=20) else 300):
                looked[oid] = now
                old = age > dt.timedelta(days=1)
                if old:  # closed first, so nobody can pay an order that is gone
                    from gifts import stripe
                    stripe(key, "POST", f"payment_links/{o['payLink']}", active="false")
                if card_paid(fs, key, oid, o, now):
                    paid += 1
                elif old:
                    fs.s.delete(f"{fs.base}/merchOrders/{oid}", timeout=30).raise_for_status()
        except Exception as e:
            print("merch card order failed:", type(e).__name__, e if isinstance(e, RuntimeError) else "")
    return paid


def new_prices(fs):
    """The shop shows other prices than this program knows: it is from before the last change."""
    live, own = fs.get("public/merchShop") or {}, shop_doc("", True)
    return bool(live) and any(live.get(k) != own[k] for k in ("promo", "products", "namePart", "ship", "free", "parcel", "zone", "eu", "vat"))


def card_run(s, project, key, cr, hours=6):
    """Mac mini, all the time: launchd starts it again within a minute after it ends (new code comes with the start)."""
    from google.cloud import firestore
    from google.cloud.firestore_v1.base_query import FieldFilter
    fs, db, wake, orders, looked = pp.FS(s, project), firestore.Client(project=project, credentials=cr), threading.Event(), {}, {}
    query = db.collection("merchOrders").where(filter=FieldFilter("card", "==", True)).where(filter=FieldFilter("status", "==", "new"))

    def news(docs, changes, at):
        now_open = {d.id: d.to_dict() for d in docs}
        for k in set(orders) - set(now_open):
            orders.pop(k, None)
        orders.update(now_open); wake.set()

    watch, paid = query.on_snapshot(news), 0
    start = renewed = time.monotonic(); beat = -1e9
    try:
        while time.monotonic() - start < hours * 3600:
            wake.wait(4 if any(not o.get("stripe") and not o.get("payError") for o in list(orders.values())) else 30); wake.clear()
            paid += card_round(fs, key, orders, looked, dt.datetime.now(dt.timezone.utc))
            if time.monotonic() - renewed > 600:  # a listener can go quiet without an error
                fresh = query.on_snapshot(news); watch.unsubscribe(); watch, renewed = fresh, time.monotonic()
            if not watch.is_active:
                raise RuntimeError("listener stopped")
            if time.monotonic() - beat > 120:
                fs.set("public/merchCard", {"seen": dt.datetime.now(dt.timezone.utc)}); beat = time.monotonic()
                if beat - start > 300 and new_prices(fs):
                    return f"merch by card: {paid} paid, starting again with the new prices"
    finally:
        watch.unsubscribe()
    return f"merch by card: {paid} paid"


def _rev(doc):
    import hashlib, json
    return hashlib.sha256(json.dumps(doc, sort_keys=True).encode()).hexdigest()[:16]


if __name__ == "__main__":
    import json, sys
    if sys.argv[1:] == ["card"]:  # Mac mini (isr-server: merch/run_merch.py card), keys from 1Password
        from google.auth.transport.requests import AuthorizedSession
        from google.oauth2 import service_account
        info = json.loads(os.environ["GCP_SA_KEY"])
        cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
        print(card_run(AuthorizedSession(cr), info["project_id"], "".join(os.environ["STRIPE_API_KEY"].split()), cr))
    elif sys.argv[1:] == ["print"]:  # Mac mini (isr-server: merch/run_merch.py), keys from 1Password
        from google.auth.transport.requests import AuthorizedSession
        from google.oauth2 import service_account
        info = json.loads(os.environ["GCP_SA_KEY"])
        cr = service_account.Credentials.from_service_account_info(info, scopes=[
            "https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/devstorage.read_write"])
        print(print_run(AuthorizedSession(cr), info["project_id"], "".join(os.environ["PRINTFUL_API_KEY"].split())))
    else:  # python scripts/merch_orders.py shirt black "DJ Name" out.png: look at a print file
        open(sys.argv[4], "wb").write(render(*sys.argv[1:4]))
