"""Server-side calculation of physical inventory for saved 3D cake designs."""

from collections import Counter, defaultdict
from decimal import Decimal

from .models import BuilderRecipePreset

TIER_POSITIONS = {
    1: [("cake", "Cake")],
    2: [("bottom", "Bottom Tier"), ("top", "Top Tier")],
    3: [("bottom", "Bottom Tier"), ("middle", "Middle Tier"), ("top", "Top Tier")],
    4: [
        ("bottom", "Bottom Tier"), ("second", "Second Tier"),
        ("third", "Third Tier"), ("top", "Top Tier"),
    ],
}

FLAVOR_LABEL_TO_KEY = {
    "Chocolate Moist with Mousse Filling and Strawberry": "chocolateMoistMousseStrawberry",
    "Vanilla with Custard Filling": "vanillaCustard",
    "Vanilla with Strawberry Filling": "vanillaStrawberry",
    "Mocha with Mousse Filling": "mochaMousse",
    "Ube with Custard Filling": "ubeCustard",
}

DECORATION_LABELS = {
    "candle": "candle_single",
    "numberCandle": "candle_number",
    "chocolate": "chocolate",
    "balls": "balls",
    "nuts": "nuts",
    "cherry": "cherry",
    "sprinkles": "sprinkles",
}
BALL_LAYOUT_IDS = ("balls", "balls-1", "balls-2", "balls-3", "balls-4")


def _preset_status(preset, missing, used):
    if preset is None:
        missing.append(used)
        return []
    if preset.setup_status == BuilderRecipePreset.SetupStatus.NEEDS_SETUP:
        missing.append(f"{preset.label} needs recipe setup")
    if preset.setup_status == BuilderRecipePreset.SetupStatus.NO_CONSUMPTION:
        return []
    return list(preset.requirements.select_related("inventory_item").all())


def _flavor_key(value):
    if value in FLAVOR_LABEL_TO_KEY:
        return FLAVOR_LABEL_TO_KEY[value]
    return value if value in set(FLAVOR_LABEL_TO_KEY.values()) else None


def _selected_decorations(customization):
    layout = customization.get("topping_layout") or {}
    decoration_data = layout.get("_decorations") or {}
    counts = Counter(
        value for value in decoration_data.get("selected", [])
        if isinstance(value, str) and value and value not in BALL_LAYOUT_IDS
    )

    candle = layout.get("candle") or {}
    number_candle = layout.get("numberCandle") or {}
    has_candle = bool(customization.get("has_candle") or candle.get("enabled") or number_candle.get("enabled"))
    if has_candle:
        candle_mode = customization.get("candle_mode") or candle.get("mode") or "gold"
        key = "candle_number" if candle_mode == "number" or number_candle.get("enabled") else "candle_single"
        counts[key] = max(1, counts[key])

    for flag, key in (
        ("has_chocolate", "chocolate"),
        ("has_nuts", "nuts"),
        ("has_sprinkles", "sprinkles"),
    ):
        if customization.get(flag):
            counts[key] = max(1, counts[key])

    # `has_balls` is the authoritative enabled switch. The frontend stores
    # each enabled copy as a layout object and may also list it in selected;
    # count the layout once and ignore duplicate decoration-list entries.
    if customization.get("has_balls"):
        ball_count = sum(1 for key in BALL_LAYOUT_IDS if isinstance(layout.get(key), dict))
        counts["balls"] = max(1, ball_count)

    if customization.get("has_cherry"):
        layouts = layout.get("cherry")
        counts["cherry"] = max(counts["cherry"], max(1, len(layouts)) if isinstance(layouts, list) else 1)

    if customization.get("has_chocolate"):
        layouts = layout.get("chocolate")
        counts["chocolate"] = max(counts["chocolate"], len(layouts) if isinstance(layouts, list) else 1)

    return counts


def calculate_builder_inventory_requirements(customization):
    """Return per-order-unit requirements and every selected mapping needing setup."""
    customization = customization if isinstance(customization, dict) else {}
    tier = customization.get("tier")
    size = customization.get("size")
    size_preset = BuilderRecipePreset.objects.filter(
        group=BuilderRecipePreset.Group.SIZE,
        config__tier=tier,
        config__size=size,
    ).prefetch_related("requirements__inventory_item").first()

    missing = []
    requirements = defaultdict(lambda: {"quantity": Decimal("0"), "name": "", "unit": ""})

    def add_preset(preset, description):
        for requirement in _preset_status(preset, missing, description):
            item = requirement.inventory_item
            entry = requirements[item.pk]
            if entry["unit"] and entry["unit"] != item.unit:
                missing.append(f"{item.name} has inconsistent recipe units")
                continue
            entry["quantity"] += requirement.required_quantity
            entry["name"] = item.name
            entry["unit"] = item.unit

    add_preset(size_preset, f"Cake size recipe needs setup: {tier} / {size}")

    try:
        tier_count = int((size_preset.config if size_preset else {}).get("tier_count", 0))
    except (TypeError, ValueError):
        tier_count = 0
    positions = TIER_POSITIONS.get(tier_count, [])
    flavors = customization.get("tier_flavors") or {}
    for position, label in positions:
        flavor_value = flavors.get(label)
        if not flavor_value and len(positions) == 1:
            flavor_value = customization.get("flavor")
        flavor_key = _flavor_key(flavor_value)
        if not flavor_key:
            missing.append(f"Select a recognized flavor for {label}")
            continue
        preset = None
        if size_preset:
            preset = BuilderRecipePreset.objects.filter(
                group=BuilderRecipePreset.Group.FLAVOR,
                option_key=flavor_key,
                size_preset=size_preset,
                tier_position=position,
            ).prefetch_related("requirements__inventory_item").first()
        if preset is None:
            preset = BuilderRecipePreset.objects.filter(
                group=BuilderRecipePreset.Group.FLAVOR,
                option_key=flavor_key,
                size_preset__isnull=True,
            ).prefetch_related("requirements__inventory_item").first()
        add_preset(preset, f"Tier flavor recipe needs setup: {label} · {flavor_value}")

    design_style = ((customization.get("topping_layout") or {}).get("_design") or {}).get("style") or "simple"
    design_preset = BuilderRecipePreset.objects.filter(
        group=BuilderRecipePreset.Group.DESIGN,
        option_key=design_style,
    ).prefetch_related("requirements__inventory_item").first()
    add_preset(design_preset, f"Design style recipe needs setup: {design_style}")

    for decoration_key, count in _selected_decorations(customization).items():
        # A drip style is represented once by the design selection, even if a
        # legacy payload also stores the same key in its decoration array.
        if decoration_key == design_style:
            continue
        preset = BuilderRecipePreset.objects.filter(
            group=BuilderRecipePreset.Group.DECORATION,
            option_key=decoration_key,
        ).prefetch_related("requirements__inventory_item").first()
        for _ in range(count):
            add_preset(preset, f"Decoration recipe needs setup: {decoration_key}")

    return {
        "complete": not missing,
        "missing_presets": list(dict.fromkeys(missing)),
        "requirements": [
            {
                "inventory_item_id": item_id,
                "inventory_item_name": values["name"],
                "measurement_unit": values["unit"],
                "required_quantity_total": values["quantity"],
            }
            for item_id, values in sorted(requirements.items())
        ],
        "size_preset": size_preset,
    }
