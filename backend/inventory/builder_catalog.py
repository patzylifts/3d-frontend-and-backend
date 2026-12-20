"""Default recipe option definitions mirrored from the existing cake builder."""

SIZE_CONFIGURATIONS = [
    ("tier1", "1 Tier Cake", ["Bento Cake", "Tall Bento Cake", "Standard", "Tall Cake"], 1),
    ("tier2", "Mini 2 Tier", ["6x4 & 4x4", "6x6 Cake", "6x8 Cake", "8x5 Cake"], 2),
    ("tier3", "3 Tier Cake", ["4x5, 6x6 & 8x5"], 3),
    ("tier4", "4 Tier Cake", ["4x4 & 6x6, 8x5 & 10x4"], 4),
]

FLAVOR_OPTIONS = [
    ("chocolateMoistMousseStrawberry", "Chocolate Moist with Mousse Filling and Strawberry"),
    ("vanillaCustard", "Vanilla with Custard Filling"),
    ("vanillaStrawberry", "Vanilla with Strawberry Filling"),
    ("mochaMousse", "Mocha with Mousse Filling"),
    ("ubeCustard", "Ube with Custard Filling"),
]

DESIGN_OPTIONS = [
    ("simple", "Simple", "no_consumption", "Visual design style; no additional consumption."),
    ("drip", "Drip", "needs_setup", "Configure actual drip ingredients when used."),
    ("wafer_paper", "Wafer Paper", "needs_setup", "Configure actual wafer paper and any other supplies."),
    ("coquette", "Coquette", "no_consumption", "Visual design style; no additional consumption."),
]

DECORATION_OPTIONS = [
    ("candle_single", "Single candle", "Physical candle supplied with the cake."),
    ("candle_number", "Number candle", "Physical number candle supplied with the cake."),
    ("birthday_topper1", "Birthday topper 1", "Physical topper, if supplied with the cake."),
    ("birthday_topper2", "Birthday topper 2", "Physical topper, if supplied with the cake."),
    ("flower1", "Rose 1", "Rose decoration; map to the actual shared supply."),
    ("flower2", "Rose 2", "Rose decoration; map to the actual shared supply."),
    ("cute_flower", "White flower", "Flower decoration; map to the actual shared supply."),
    ("ginko_leaf", "Ginkgo leaf", "Leaf decoration; map to the actual shared supply."),
    ("butterfly", "Butterfly", "Butterfly decoration; map to the actual shared supply."),
    ("giftbox", "Gift box", "Physical gift box supplied with the cake."),
    ("ribbon", "Bow ribbon", "Physical ribbon supplied with the cake."),
    ("mini_liquor", "Small bottle", "Physical bottle supplied with the cake."),
    ("ball1", "Gold ball", "Gold ball decoration; map to the actual shared supply."),
    ("balls", "Balls", "Ball decoration topping."),
    ("heart_topper", "Heart topper", "Physical topper, if supplied with the cake."),
    ("star_topper", "Star topper", "Physical topper, if supplied with the cake."),
    ("chocolate", "Chocolate", "Chocolate decoration topping."),
    ("hershey_kisses", "Chocolate kiss", "Physical chocolate kiss decoration."),
    ("oreo", "Oreo cookie", "Physical cookie decoration."),
    ("cherry", "Cherry", "Cherry topping; quantity follows selected cherry count."),
    ("nuts", "Nuts", "Nut topping."),
    ("sprinkles", "Sprinkles", "Sprinkle topping."),
    (
        "strawberry_cream",
        "Strawberry and cream",
        "The 3D asset depicts 10 whole strawberries and 1 large strawberry cut vertically in half. Configure strawberries and cream as separate inventory requirements; no quantities are assumed.",
    ),
    ("wedding_topper", "Wedding topper", "Physical topper, if supplied with the cake."),
    ("happy_anniv_topper", "Anniversary topper", "Physical topper, if supplied with the cake."),
    ("love_topper", "Love topper", "Physical topper, if supplied with the cake."),
    ("congrats_topper", "Congratulations topper", "Physical topper, if supplied with the cake."),
    ("congrats_topper_rect", "Congratulations topper (rectangle)", "Physical topper, if supplied with the cake."),
    ("figurine", "Figurine", "Physical figurine, if supplied with the cake."),
]


def default_builder_presets():
    presets = []
    for tier_key, tier_label, sizes, tier_count in SIZE_CONFIGURATIONS:
        for size in sizes:
            size_key = "-".join(size.lower().replace("&", "and").replace(",", "").split())
            presets.append({
                "key": f"size:{tier_key}:{size_key}",
                "group": "size",
                "option_key": tier_key,
                "label": f"{tier_label} · {size}",
                "config": {
                    "tier": tier_label,
                    "tier_key": tier_key,
                    "size": size,
                    "tier_count": tier_count,
                    "dimension_label": size,
                },
                "setup_status": "needs_setup",
            })
    for flavor_key, label in FLAVOR_OPTIONS:
        presets.append({
            "key": f"flavor:{flavor_key}",
            "group": "flavor",
            "option_key": flavor_key,
            "label": label,
            "config": {"flavor_key": flavor_key},
            "setup_status": "needs_setup",
        })
    for option_key, label, setup_status, description in DESIGN_OPTIONS:
        presets.append({
            "key": f"design:{option_key}",
            "group": "design",
            "option_key": option_key,
            "label": label,
            "config": {"design_style": option_key},
            "setup_status": setup_status,
            "asset_description": description,
        })
    for option_key, label, description in DECORATION_OPTIONS:
        presets.append({
            "key": f"decoration:{option_key}",
            "group": "decoration",
            "option_key": option_key,
            "label": label,
            "config": {"decoration_key": option_key},
            "setup_status": "needs_setup",
            "asset_description": description,
        })
    return presets
