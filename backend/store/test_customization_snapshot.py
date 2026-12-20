from copy import deepcopy
from datetime import timedelta

from django.contrib.auth.models import User
from django.utils import timezone
from rest_framework.test import APITestCase

from .models import AddonPricing, CakeCustomization, CartItem, CustomCakePricing, UserProfile


class CustomizationSnapshotTests(APITestCase):
    def setUp(self):
        self.customer = User.objects.create_user(username="design-customer", first_name="Cake", last_name="Customer")
        self.admin = User.objects.create_superuser(username="design-admin", email="baker@example.com", password="test-password")
        UserProfile.objects.create(user=self.customer, phone="09123456789", street="123 Cake Street")
        self.client.force_authenticate(self.customer)

    def design(self, shape="round", message="Happy Birthday Ana!"):
        return {
            "shape": shape,
            "tier": "Mini 2 Tier",
            "size": "6x4 & 4x4",
            "flavor": "Ube Chiffon",
            "tier_flavors": {"Bottom Tier": "Ube Chiffon", "Top Tier": "Vanilla Chiffon"},
            "cake_color": "#52e7d4",
            "icing_color": "#F7A8C8",
            "inscription_text": message,
            "text_font": "playful",
            "inscription_color": "#FFFFFF",
            "candle_number": 27,
            "candle_mode": "number",
            "candle_color": "white",
            "has_candle": True,
            "has_chocolate": True,
            "has_balls": False,
            "has_nuts": True,
            "has_cherry": True,
            "has_sprinkles": False,
            "topping_layout": {
                "_design": {"version": 1, "tier_flavor_overrides": [False, True]},
                "_preview": {"version": 1, "image": "data:image/png;base64,Y2FrZQ=="},
                "candle": {"x": 50, "y": 50, "mode": "number", "color": "white", "position": [0, 2.85, 0]},
                "chocolate": [
                    {"x": 25, "y": 35, "size": "small", "position": [-0.4, 2.8, 0.2], "rotation": {"x": 30, "y": 45}},
                    {"x": 65, "y": 35, "size": "large", "position": [0.3, 2.8, -0.2]},
                ],
                "cherry": [{"x": 70, "y": 60, "size": "medium", "position": [0.3, 2.9, 0.2]}],
            },
        }

    def test_live_pricing_and_webp_survive_cart_and_checkout_revalidation(self):
        design = self.design("rectangle")
        design.update(price="0.01", has_candle=False, has_chocolate=False, has_nuts=False,
                      has_cherry=False, has_balls=True)
        layout = design["topping_layout"]
        layout.update({
            "_design": {"theme": "wedding", "style": "wafer_paper", "texture": "cream"},
            "_preview": {"image": "data:image/webp;base64,Y2FrZQ=="},
            "inscription": {"face": "back", "surface": "side", "tier": 1, "sideY": 0.85},
            "balls": {"size": "small"}, "balls-1": {"size": "large"},
            "_decorations": {"selected": ["flower1", "flower1", "figurine"],
                             "transforms": {"flower1-1": {"size": "medium", "contact": [1, 2, 3]}}},
        })
        design["tier_flavors"]["Top Tier"] = "Vanilla with Strawberry Filling"
        for key, price in {"shape_rectangle": 20, "style_wafer_paper": 30, "texture_cream": 40,
                           "flavor_vanillaStrawberry": 12, "flavor_ubeCustard": 10, "balls_small": 5,
                           "balls_large": 15, "flower1": 25, "flower1_medium": 35, "figurine": 8}.items():
            self.assertEqual(AddonPricing.objects.filter(key=key).update(price=price), 1)
        stack = CustomCakePricing.objects.get(shape="rectangle", tier=design["tier"], size=design["size"], flavor="")
        stack.price = 1800
        stack.save()
        quote = self.client.post("/api/custom-pricing/", design, format="json")
        self.assertEqual(quote.status_code, 200, quote.data)
        self.assertEqual(quote.data["total"], "2000.00")
        result = self.client.post("/api/cake-customization/", design, format="json")
        self.assertEqual(result.status_code, 201, result.data)
        item = CartItem.objects.get()
        self.assertEqual(item.customization["price_breakdown"], quote.data["items"])
        self.assertEqual(item.customization["topping_layout"]["inscription"]["face"], "front")
        AddonPricing.objects.filter(key="texture_cream").update(price=50)
        cart = self.client.get("/api/cart/").data
        self.assertEqual(cart["items"][0]["item_unit_price"], "2010.00")
        self.assertEqual(float(cart["total"]), 2010)
        update = self.client.post("/api/cart/update/", {"item_id": item.id, "quantity": 2}, format="json")
        self.assertEqual(update.data["item_unit_price"], "2010.00")
        AddonPricing.objects.filter(key="texture_cream").update(price=60)
        order = self.checkout()
        saved = self.client.get(f"/api/orders/customer/orders/{order}/").data["items"][0]["customization"]
        self.assertEqual(saved["price"], "2020.00")
        self.assertEqual(saved["topping_layout"], item.customization["topping_layout"])

    def test_invalid_quotes_and_discontinued_designs_cannot_be_ordered(self):
        design = self.design()
        layout = design["topping_layout"]
        layout["candle"]["enabled"] = "false"
        self.assertEqual(self.client.post("/api/custom-pricing/", design, format="json").status_code, 400)
        layout["candle"]["enabled"] = True
        layout["numberCandle"] = {"enabled": True, "size": "medium"}
        layout["_decorations"] = {"selected": ["flower1"] * 6}
        self.assertEqual(self.client.post("/api/cake-customization/", design, format="json").status_code, 400)
        layout["_decorations"]["selected"].pop()
        self.add_design(design)
        item = CartItem.objects.get()
        self.assertEqual(set(item.customization["candle_prices"]), {"candle_single", "candle_number"})
        AddonPricing.objects.filter(key="shape_round").update(active=False)
        self.assertEqual(self.client.get("/api/cart/").status_code, 200)
        order = self.client.post("/api/orders/create/", {
            "delivery_date": (timezone.localdate() + timedelta(days=2)).isoformat(),
            "delivery_time": "10:00",
        }, format="json")
        self.assertEqual(order.status_code, 400, order.data)
        self.assertTrue(CartItem.objects.filter(pk=item.pk).exists())

    def test_admin_changes_are_atomic_and_inactive_heart_size_blocks_purchase(self):
        url = "/api/admin/custom-pricing/"
        self.assertIn(self.client.get(url).status_code, (401, 403))
        self.client.force_authenticate(self.admin)
        entries = self.client.get(url).data
        self.assertEqual({r["section"] for r in entries},
                         {"Shape", "Sizes (Selected Sizes)", "Style", "Texture", "Flavors", "Decorations"})
        heart = next(r for r in entries if r.get("group", "").startswith("Heart"))
        design = dict(shape="heart", tier="1 Tier Cake", size=heart["label"])
        for price in ["-1", "NaN", "abc", "1.005"]:
            self.assertEqual(self.client.patch(url, [dict(heart, price=price)], format="json").status_code, 400)
        row = dict(heart, price="800.50", active=False)
        self.assertEqual(self.client.patch(url, [row, dict(row, id=999999)], format="json").status_code, 400)
        self.assertTrue(CustomCakePricing.objects.get(pk=row["id"]).active)
        self.assertEqual(self.client.post("/api/custom-pricing/", design, format="json").status_code, 200)
        self.assertEqual(self.client.patch(url, [row], format="json").status_code, 200)
        self.assertEqual(self.client.post("/api/cake-customization/", design, format="json").status_code, 400)

    def add_design(self, design):
        CustomCakePricing.objects.update_or_create(
            shape=design["shape"], tier=design["tier"], size=design["size"], flavor=design["flavor"],
            defaults={"price": "1600.00"},
        )
        response = self.client.post("/api/cake-customization/", design, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        snapshot = CartItem.objects.latest("pk").customization
        for key, value in design.items():
            self.assertEqual(snapshot[key], value, key)
        record = CakeCustomization.objects.get(pk=snapshot["id"])
        self.assertEqual(record.topping_layout, design["topping_layout"])
        self.assertEqual(record.tier_flavors, design["tier_flavors"])
        return snapshot

    def checkout(self):
        response = self.client.post("/api/orders/create/", {
            "delivery_date": (timezone.localdate() + timedelta(days=2)).isoformat(),
            "delivery_time": "10:00",
        }, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        return response.data["order_id"]

    def assert_order_designs(self, endpoint, expected):
        response = self.client.get(endpoint)
        self.assertEqual(response.status_code, 200, response.data)
        actual = {item["customization"]["id"]: item["customization"] for item in response.data["items"]}
        self.assertEqual(actual, {snapshot["id"]: snapshot for snapshot in expected})

    def test_candles_are_priced_independently_in_cart_and_order(self):
        prices = {"candle_single": "45.50", "candle_number": "110.00"}
        for key, price in prices.items():
            AddonPricing.objects.update_or_create(key=key, defaults={"name": key, "price": price})
        design = self.design()
        design.update(has_chocolate=False, has_cherry=False, has_nuts=False)
        snapshots = []
        for single, number, total in [
            (True, True, "1755.50"), (False, True, "1710.00"),
            (True, False, "1645.50"), (False, False, "1600.00"),
        ]:
            with self.subTest(single=single, number=number):
                design["has_candle"] = single or number
                design["candle_mode"] = "number" if number else "gold"
                design["topping_layout"]["candle"].update(enabled=single, mode=design["candle_mode"])
                design["topping_layout"]["numberCandle"] = {"enabled": number, "color": "gold"}
                snapshot = self.add_design(design)
                snapshots.append(snapshot)
                self.assertEqual(snapshot["price"], total)
                self.assertEqual(snapshot.get("candle_prices", {}), {
                    **({"candle_single": "45.50"} if single else {}),
                    **({"candle_number": "110.00"} if number else {}),
                })
        order = self.checkout()
        self.assert_order_designs(f"/api/orders/customer/orders/{order}/", snapshots)

    def test_each_cart_and_order_item_keeps_its_complete_immutable_design(self):
        first = self.add_design(self.design())
        second_design = self.design(shape="rectangle", message="Congratulations Bea!")
        second_design["tier_flavors"]["Top Tier"] = "Choco Moist"
        second_design["topping_layout"]["_design"]["tier_flavor_overrides"] = [True, False]
        second = self.add_design(second_design)
        first_order = self.checkout()
        third = self.add_design(self.design(message="A different order"))
        second_order = self.checkout()

        # Orders are snapshots, even if a customization record is later edited.
        CakeCustomization.objects.filter(pk=first["id"]).update(inscription_text="Later edit", tier_flavors={})
        preserved = deepcopy([first, second])
        self.assert_order_designs(f"/api/orders/customer/orders/{first_order}/", preserved)
        self.assert_order_designs(f"/api/orders/customer/orders/{second_order}/", [third])
        self.client.force_authenticate(self.admin)
        self.assert_order_designs(f"/api/orders/admin/orders/{first_order}/", preserved)
        self.assert_order_designs(f"/api/orders/admin/orders/{second_order}/", [third])
