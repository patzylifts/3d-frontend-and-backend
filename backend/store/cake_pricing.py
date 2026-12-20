from collections import Counter
from decimal import Decimal

from rest_framework.exceptions import ValidationError

from .cake_options import FLAVORS, GROUPS, OPTIONS, SIZES, SMALL_MEDIUM, STYLES, TEXTURES, TIERS, price_key
from .models import AddonPricing, CustomCakePricing

LEGACY = {"Vanilla Chiffon": "vanillaCustard", "Choco Moist": "chocolateMoistMousseStrawberry",
          "Ube Chiffon": "ubeCustard", **{label: key for key, label in FLAVORS.items()}}
PIECES = {key for group in GROUPS.values() for key in group} - {
    "candle_single", "candle_number", "chocolate", "balls", "cherry_small", "nuts", "sprinkles"}


def require(condition, message="Invalid cake selection."):
    if not condition:
        raise ValidationError({"error": message})


def decoration_keys(data, layout):
    single, number = layout.get("candle", {}), layout.get("numberCandle", {})
    legacy = "enabled" not in single and "enabled" not in number and data.get("has_candle")
    digits = single.get("mode", data.get("candle_mode")) == "number"
    for key, piece, default in (("candle_single", single, legacy and not digits),
                                ("candle_number", number, legacy and digits)):
        if piece.get("enabled", default):
            size = piece.get("size", "small")
            require(size in SIZES)
            if key == "candle_number":
                require(1 <= data.get("candle_number", 1) <= 100)
            yield price_key(key, size)
    if data.get("has_chocolate"):
        pieces = layout.get("chocolate", {})
        pieces = pieces if isinstance(pieces, list) else [pieces]
        require(1 <= len(pieces) <= 3)
        for piece in pieces:
            yield price_key("chocolate", piece.get("size", "small"))
    if data.get("has_balls"):
        for key in ("balls", "balls-1", "balls-2", "balls-3", "balls-4"):
            if key != "balls" and key not in layout:
                break
            yield price_key("balls", layout.get(key, {}).get("size", "small"))
    if data.get("has_cherry"):
        cherries = layout.get("cherry")
        count = len(cherries) if isinstance(cherries, list) else 1
        require(1 <= count <= 12)
        yield from ["cherry_small"] * count
    for key in ("nuts", "sprinkles"):
        if data.get("has_" + key):
            yield key
    decorations = layout.get("_decorations", {})
    selected = decorations.get("selected", [])
    require(isinstance(selected, list))
    transforms = decorations.get("transforms", {})
    for asset, count in Counter(selected).items():
        require(asset in PIECES, "Unknown decoration.")
        limit = 5 if asset in SMALL_MEDIUM or asset in ("giftbox", "mini_liquor", "oreo") else 1
        require(count <= (12 if asset == "hershey_kisses" else limit), "Invalid decoration quantity.")
        for i in range(count):
            size = None
            if asset in SMALL_MEDIUM:
                transform = transforms.get(f"{asset}-{i}" if i else asset, {})
                size = transform.get("size", "medium" if asset in ("ball1", "butterfly") else "small")
                require(size in ("small", "medium"))
            yield price_key(asset, size)


def calculate_custom_cake_price(data):
    """The builder, cart and checkout all quote this same serialized design."""
    try:
        shape = data.get("shape", "round")
        tier = data.get("tier")
        labels, sizes = TIERS[tier]
        require(data.get("size") in sizes and (shape != "heart" or len(labels) == 1))
        stack = CustomCakePricing.objects.get(shape=shape, tier=tier, size=data["size"], flavor="")
        require(stack.active, "This size is currently unavailable.")
        layout = data.get("topping_layout", {})
        design = layout.get("_design", {})
        style = design.get("style", "simple")
        texture = design.get("texture")
        require(style in STYLES and (texture is None or texture in TEXTURES))
        require(style in ("simple", "coquette") if shape == "heart" else style != "coquette")
        keys = ["shape_" + shape, "style_" + style]
        if texture:
            keys.append("texture_" + texture)
        flavors = data.get("tier_flavors", {})
        for label in labels:
            flavor = flavors.get(label, data.get("flavor", "Choco Moist"))
            keys.append("flavor_" + LEGACY.get(flavor, flavor))
        keys.extend(decoration_keys(data, layout))
        prices = AddonPricing.objects.in_bulk(keys, field_name="key")
        lines = []
        for key, count in Counter(keys).items():
            require(key in OPTIONS and key in prices, "A selected option has no configured price.")
            option = OPTIONS[key]
            require(prices[key].active, option["label"] + " is currently unavailable.")
            label = option["label"]
            if option.get("size"):
                label += " (" + option["size"].title() + ")"
            if key.startswith("candle_number"):
                label += f' (#{data.get("candle_number", 1)})'
            lines.append(dict(key=key, section=option["section"], label=label, quantity=count,
                              amount=str(prices[key].price * count)))
        lines.insert(1, dict(key="size", section="Sizes", label=stack.size, quantity=1, amount=str(stack.price)))
        if not texture:
            lines.insert(3, dict(key="texture", section="Texture", label="Default", quantity=1, amount="0.00"))
        total = sum(Decimal(line["amount"]) for line in lines)
        require(0 <= total <= Decimal("99999999.99"), "Total exceeds the supported price range.")
        return {"total": str(total), "items": lines}
    except (AttributeError, KeyError, TypeError, CustomCakePricing.DoesNotExist) as exc:
        raise ValidationError({"error": "Invalid cake configuration."}) from exc


def apply_quote(snapshot, quote):
    snapshot["price"] = quote["total"]
    snapshot["price_breakdown"] = quote["items"]
    candles = {line["key"].removesuffix("_medium").removesuffix("_large"): line["amount"] for line in quote["items"] if line["key"].startswith("candle_")}
    if candles:
        snapshot["candle_prices"] = candles


def refresh_custom_price(item):
    if not item.product_id and item.customization and not item.customization.get("uploaded_cake"):
        apply_quote(item.customization, calculate_custom_cake_price(item.customization))
