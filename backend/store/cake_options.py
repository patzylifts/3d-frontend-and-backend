"""Catalog keys shared by the pricing API and seed migration 0037."""
TIERS = {
    "1 Tier Cake": (["Cake"], ["Bento Cake", "Tall Bento Cake", "Standard", "Tall Cake"]),
    "Mini 2 Tier": (["Bottom Tier", "Top Tier"], ["6x4 & 4x4", "6x6 Cake", "6x8 Cake", "8x5 Cake"]),
    "3 Tier Cake": (["Bottom Tier", "Middle Tier", "Top Tier"], ["4x5, 6x6 & 8x5"]),
    "4 Tier Cake": (["Bottom Tier", "Second Tier", "Third Tier", "Top Tier"], ["4x4 & 6x6, 8x5 & 10x4"]),
}
SHAPES = {"round": "Round", "rectangle": "Rectangle", "heart": "Heart"}
STYLES = {"simple": "Simple", "drip": "Drip", "wafer_paper": "Wafer Paper", "coquette": "Coquette"}
TEXTURES = {"buttercream": "Combed Buttercream", "drip": "Drip", "fondant": "Fondant", "cream": "Cream"}
FLAVORS = {
    "chocolateMoistMousseStrawberry": "Chocolate Moist with Mousse Filling and Strawberry",
    "vanillaCustard": "Vanilla with Custard Filling",
    "vanillaStrawberry": "Vanilla with Strawberry Filling",
    "mochaMousse": "Mocha with Mousse Filling",
    "ubeCustard": "Ube with Custard Filling",
}
GROUPS = {
    "Celebration Toppers": {
        "birthday_topper1": "Birthday Topper 1", "birthday_topper2": "Birthday Topper 2",
        "wedding_topper": "Wedding Topper", "happy_anniv_topper": "Happy Anniversary Topper",
        "love_topper": "Love Topper", "congrats_topper": "Congrats Topper", "figurine": "Figurine",
    },
    "Flowers & Nature": {"flower1": "Rose 1", "flower2": "Rose 2", "cute_flower": "White Flower",
                         "ginko_leaf": "Ginkgo Leaf", "butterfly": "Butterfly", "floral": "Floral"},
    "Accents & Decorations": {
        "candle_single": "Single Candle", "candle_number": "Number Candle", "giftbox": "Gift Box",
        "heart_topper": "Heart Topper", "star_topper": "Star Topper", "ribbon": "Bow Ribbon",
        "mini_liquor": "Small Bottle", "ball1": "Gold Ball", "balls": "Balls",
    },
    "Sweets & Toppings": {"chocolate": "Chocolate", "hershey_kisses": "Chocolate Kiss",
                          "oreo": "Oreo Cookie", "cherry_small": "Cherry", "nuts": "Nuts",
                          "sprinkles": "Sprinkles", "strawberry_cream": "Strawberry and Cream"},
}
SMALL_MEDIUM = {"flower1", "flower2", "butterfly", "ball1", "heart_topper", "star_topper"}
THREE_SIZES = {"candle_single", "candle_number", "chocolate", "balls"}
SIZES = ("small", "medium", "large")


def price_key(asset, size):
    # Preserve existing single-price identifiers as the first size.
    if size and (asset in ("balls", "chocolate") or size != "small"):
        return f"{asset}_{size}"
    return asset


def options():
    for prefix, section, entries in (("shape", "Shape", SHAPES), ("style", "Style", STYLES),
                                     ("texture", "Texture", TEXTURES), ("flavor", "Flavors", FLAVORS)):
        for key, label in entries.items():
            yield f"{prefix}_{key}", dict(section=section, label=label)
    for group, entries in GROUPS.items():
        for asset, label in entries.items():
            sizes = SIZES if asset in THREE_SIZES else SIZES[:2] if asset in SMALL_MEDIUM else (None,)
            for size in sizes:
                yield price_key(asset, size), dict(section="Decorations", group=group, label=label, size=size)


OPTIONS = dict(options())
