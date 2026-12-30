from decimal import Decimal
from datetime import timedelta
from io import BytesIO
from threading import Barrier, Thread
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch
from unittest import skipUnless

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import close_old_connections, connection
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient, APITestCase

from store.models import Cart, CartItem, Category, Order, OrderItem, Product, UserProfile

from .models import (
    InventoryItem,
    InventoryTransaction,
    LowStockAlert,
    LowStockNotificationSettings,
    BuilderRecipePreset,
    BuilderRecipeRequirement,
    OrderItemInventoryStatus,
    OrderItemInventoryRequirement,
    ProductRequirement,
    CustomCakeRecipePreset,
)


User = get_user_model()


class InventoryApiTests(APITestCase):
    items_url = "/api/inventory/items/"
    transactions_url = "/api/inventory/transactions/"

    def setUp(self):
        self.admin = User.objects.create_user(
            username="inventory-admin",
            password="test-password",
            is_staff=True,
        )
        self.customer = User.objects.create_user(
            username="inventory-customer",
            password="test-password",
        )
        self.client.force_authenticate(user=self.admin)

    def create_item(self, **overrides):
        data = {
            "name": "Flour",
            "category": "ingredient",
            "unit": "g",
            "minimum_stock_level": "100.000",
        }
        data.update(overrides)
        response = self.client.post(self.items_url, data, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        return response, InventoryItem.objects.get(pk=response.data["id"])

    def test_admin_can_create_and_list_inventory_items(self):
        _, item = self.create_item()

        response = self.client.get(self.items_url)

        self.assertEqual(response.status_code, 200)
        self.assertEqual([row["id"] for row in response.data], [item.id])
        self.assertEqual(response.data[0]["quantity"], "0.000")
        self.assertEqual(response.data[0]["minimum_stock_level"], "100.000")

    def test_custom_cake_recipe_preset_saves_and_returns_selected_inventory_items(self):
        _, flour = self.create_item(name="Recipe flour")
        _, sugar = self.create_item(name="Recipe sugar")
        payload = {
            "name": "Vanilla reference cake",
            "requirements": [
                {"inventory_item": flour.pk, "required_quantity": "500.000"},
                {"inventory_item": sugar.pk, "required_quantity": "250.000"},
            ],
        }

        created = self.client.post("/api/inventory/custom-cake-recipes/", payload, format="json")

        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(len(created.data["requirements"]), 2)
        self.assertEqual(created.data["requirements"][0]["unit"], "g")
        listed = self.client.get("/api/inventory/custom-cake-recipes/")
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.data[0]["name"], "Vanilla reference cake")
        self.assertEqual(CustomCakeRecipePreset.objects.count(), 1)
        self.assertEqual(InventoryTransaction.objects.count(), 0)

    def test_custom_cake_recipe_preset_rejects_duplicate_items_and_names(self):
        _, flour = self.create_item(name="Recipe duplicate flour")
        base = {
            "name": "Custom recipe duplicate check",
            "requirements": [
                {"inventory_item": flour.pk, "required_quantity": "100.000"},
                {"inventory_item": flour.pk, "required_quantity": "200.000"},
            ],
        }
        duplicate_rows = self.client.post("/api/inventory/custom-cake-recipes/", base, format="json")
        self.assertEqual(duplicate_rows.status_code, 400)
        self.assertFalse(CustomCakeRecipePreset.objects.exists())

        base["requirements"] = [{"inventory_item": flour.pk, "required_quantity": "100.000"}]
        created = self.client.post("/api/inventory/custom-cake-recipes/", base, format="json")
        self.assertEqual(created.status_code, 201, created.data)
        duplicate_name = self.client.post("/api/inventory/custom-cake-recipes/", base, format="json")
        self.assertEqual(duplicate_name.status_code, 400)

    def test_custom_cake_recipe_preset_requires_active_inventory_item(self):
        _, flour = self.create_item(name="Inactive recipe flour")
        flour.is_active = False
        flour.save(update_fields=["is_active"])
        response = self.client.post("/api/inventory/custom-cake-recipes/", {
            "name": "Inactive ingredient recipe",
            "requirements": [{"inventory_item": flour.pk, "required_quantity": "100.000"}],
        }, format="json")
        self.assertEqual(response.status_code, 400)

    def test_admin_can_update_inventory_item_details_but_not_quantity(self):
        _, item = self.create_item()

        response = self.client.patch(
            f"{self.items_url}{item.pk}/",
            {"name": "Bread flour", "unit": "kg", "minimum_stock_level": "0.500"},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        item.refresh_from_db()
        self.assertEqual(item.name, "Bread flour")
        self.assertEqual(item.unit, "kg")
        self.assertEqual(item.minimum_stock_level, Decimal("0.500"))
        self.assertEqual(item.quantity, Decimal("0.000"))

        quantity_response = self.client.patch(
            f"{self.items_url}{item.pk}/", {"quantity": "1.000"}, format="json"
        )
        self.assertEqual(quantity_response.status_code, 400)

    def test_admin_can_delete_an_unused_inventory_item(self):
        _, item = self.create_item()

        response = self.client.delete(f"{self.items_url}{item.pk}/")

        self.assertEqual(response.status_code, 204)
        self.assertFalse(InventoryItem.objects.filter(pk=item.pk).exists())

    def test_unused_item_with_only_verified_opening_stock_can_be_deleted(self):
        _, item = self.create_item(initial_quantity="250.000")
        InventoryItem.objects.filter(pk=item.pk).update(is_active=False)

        listed = self.client.get(self.items_url)
        self.assertTrue(listed.data[0]["can_delete"])
        self.assertEqual(listed.data[0]["transaction_count"], 1)

        response = self.client.delete(f"{self.items_url}{item.pk}/")

        self.assertEqual(response.status_code, 204)
        self.assertFalse(InventoryItem.objects.filter(pk=item.pk).exists())
        self.assertFalse(InventoryTransaction.objects.filter(inventory_item=item).exists())

    def test_single_manual_transaction_cannot_be_deleted(self):
        _, item = self.create_item()
        item.quantity = Decimal("5.000")
        item.save(update_fields=["quantity"])
        history = InventoryTransaction.objects.create(
            inventory_item=item,
            transaction_type=InventoryTransaction.TransactionType.MANUAL_ADD,
            quantity_change=Decimal("5.000"),
            reason="Manual stock entry",
            actor=self.admin,
        )

        response = self.client.delete(f"{self.items_url}{item.pk}/")

        self.assertEqual(response.status_code, 409)
        self.assertIn("not a verified", response.data["error"])
        self.assertTrue(InventoryItem.objects.filter(pk=item.pk).exists())
        self.assertTrue(InventoryTransaction.objects.filter(pk=history.pk).exists())

    def test_opening_transaction_with_quantity_mismatch_cannot_be_deleted(self):
        _, item = self.create_item(initial_quantity="5.000")
        item.quantity = Decimal("4.000")
        item.save(update_fields=["quantity"])

        response = self.client.delete(f"{self.items_url}{item.pk}/")

        self.assertEqual(response.status_code, 409)
        self.assertIn("not a verified", response.data["error"])
        self.assertTrue(InventoryItem.objects.filter(pk=item.pk).exists())
        self.assertEqual(item.transactions.count(), 1)

    def test_delete_unused_item_with_zero_opening_stock_is_allowed(self):
        _, item = self.create_item(initial_quantity="0")

        response = self.client.delete(f"{self.items_url}{item.pk}/")

        self.assertEqual(response.status_code, 204)
        self.assertFalse(InventoryItem.objects.filter(pk=item.pk).exists())

    def test_inventory_units_are_validated_for_each_category(self):
        ingredient = self.client.post(
            self.items_url,
            {"name": "Oil", "category": "ingredient", "unit": "mL"},
            format="json",
        )
        material = self.client.post(
            self.items_url,
            {"name": "Ribbon", "category": "material", "unit": "meter"},
            format="json",
        )
        invalid_ingredient = self.client.post(
            self.items_url,
            {"name": "Invalid oil", "category": "ingredient", "unit": "box"},
            format="json",
        )
        invalid_material = self.client.post(
            self.items_url,
            {"name": "Invalid ribbon", "category": "material", "unit": "kg"},
            format="json",
        )

        self.assertEqual(ingredient.status_code, 201, ingredient.data)
        self.assertEqual(material.status_code, 201, material.data)
        self.assertEqual(invalid_ingredient.status_code, 400)
        self.assertEqual(invalid_material.status_code, 400)

    def test_existing_legacy_unit_can_be_edited_without_changing_unit(self):
        item = InventoryItem.objects.create(
            name="Legacy unit item", category="ingredient", unit="custom-unit"
        )

        response = self.client.patch(
            f"{self.items_url}{item.pk}/", {"name": "Renamed legacy item"}, format="json"
        )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["unit"], "custom-unit")

    def test_unit_cannot_change_after_stock_history_exists(self):
        _, item = self.create_item(initial_quantity="10")

        response = self.client.patch(
            f"{self.items_url}{item.pk}/", {"unit": "kg"}, format="json"
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("cannot be changed", response.data["unit"][0])
        item.refresh_from_db()
        self.assertEqual(item.unit, "g")

    def test_opening_quantity_is_recorded_in_transaction_history(self):
        response, item = self.create_item(
            initial_quantity="250.500",
            initial_stock_reason="Opening count",
        )

        self.assertEqual(response.data["quantity"], "250.500")
        history = InventoryTransaction.objects.get(inventory_item=item)
        self.assertEqual(history.transaction_type, "initial_stock")
        self.assertEqual(history.quantity_change, Decimal("250.500"))
        self.assertEqual(history.reason, "Opening count")
        self.assertEqual(history.actor, self.admin)

    def test_manual_add_updates_quantity_and_records_reason(self):
        _, item = self.create_item(initial_quantity="100.000")

        response = self.client.post(
            f"{self.items_url}{item.pk}/adjust/",
            {"direction": "add", "quantity": "25.500", "reason": "Supplier delivery"},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        item.refresh_from_db()
        self.assertEqual(item.quantity, Decimal("125.500"))
        self.assertEqual(response.data["transaction"]["quantity_change"], "25.500")
        self.assertEqual(response.data["transaction"]["reason"], "Supplier delivery")
        self.assertEqual(response.data["transaction"]["transaction_type"], "manual_add")

    def test_manual_deduct_updates_quantity_and_records_reason(self):
        _, item = self.create_item(initial_quantity="100.000")

        response = self.client.post(
            f"{self.items_url}{item.pk}/adjust/",
            {"direction": "deduct", "quantity": "30.250", "reason": "Preparation use"},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        item.refresh_from_db()
        self.assertEqual(item.quantity, Decimal("69.750"))
        self.assertEqual(response.data["transaction"]["quantity_change"], "-30.250")
        self.assertEqual(response.data["transaction"]["reason"], "Preparation use")
        self.assertEqual(response.data["transaction"]["transaction_type"], "manual_deduct")

    def test_manual_deduction_cannot_make_quantity_negative(self):
        _, item = self.create_item(initial_quantity="10.000")

        response = self.client.post(
            f"{self.items_url}{item.pk}/adjust/",
            {"direction": "deduct", "quantity": "10.001", "reason": "Too much"},
            format="json",
        )

        self.assertEqual(response.status_code, 409)
        item.refresh_from_db()
        self.assertEqual(item.quantity, Decimal("10.000"))
        self.assertEqual(item.transactions.count(), 1)

    def test_adjustment_requires_positive_quantity_and_nonblank_reason(self):
        _, item = self.create_item()

        for payload in [
            {"direction": "add", "quantity": "0", "reason": "Zero"},
            {"direction": "add", "quantity": "1", "reason": "   "},
            {"direction": "invalid", "quantity": "1", "reason": "Bad direction"},
        ]:
            with self.subTest(payload=payload):
                response = self.client.post(
                    f"{self.items_url}{item.pk}/adjust/", payload, format="json"
                )
                self.assertEqual(response.status_code, 400)

        self.assertEqual(item.transactions.count(), 0)

    def test_item_serializer_rejects_invalid_category_unit_and_negative_minimum(self):
        base = {"name": "Sugar", "category": "ingredient", "unit": "g"}
        invalid_payloads = [
            {**base, "category": "finished_product"},
            {**base, "unit": "   "},
            {**base, "minimum_stock_level": "-1"},
        ]

        for payload in invalid_payloads:
            with self.subTest(payload=payload):
                response = self.client.post(self.items_url, payload, format="json")
                self.assertEqual(response.status_code, 400)

        self.assertFalse(InventoryItem.objects.exists())

    def test_customer_cannot_access_inventory_or_transaction_history(self):
        self.client.force_authenticate(user=self.customer)

        self.assertEqual(self.client.get(self.items_url).status_code, 403)
        self.assertEqual(self.client.get(self.transactions_url).status_code, 403)

    def test_transaction_history_has_no_write_endpoint(self):
        self.create_item(initial_quantity="5.000")
        history = InventoryTransaction.objects.first()
        data = {
            "inventory_item": history.inventory_item_id,
            "transaction_type": "manual_add",
            "quantity_change": "999.000",
            "reason": "Attempted rewrite",
        }

        self.assertEqual(
            self.client.post(self.transactions_url, data, format="json").status_code,
            405,
        )
        self.assertEqual(
            self.client.patch(f"{self.transactions_url}{history.pk}/", data, format="json").status_code,
            404,
        )
        self.assertEqual(
            self.client.delete(f"{self.transactions_url}{history.pk}/").status_code,
            404,
        )
        history.refresh_from_db()
        self.assertEqual(history.quantity_change, Decimal("5.000"))
        self.assertEqual(history.reason, "Initial stock entry")


class ProductRequirementApiTests(APITestCase):
    products_url = "/api/admin/products/"

    def setUp(self):
        self.admin = User.objects.create_user(
            username="recipe-admin", password="test-password", is_staff=True
        )
        self.client.force_authenticate(user=self.admin)
        self.category = Category.objects.create(name="Cupcakes", slug="cupcakes")
        self.flour = InventoryItem.objects.create(
            name="Recipe flour", category="ingredient", unit="g", quantity=Decimal("500")
        )
        self.box = InventoryItem.objects.create(
            name="Recipe box", category="material", unit="pcs", quantity=Decimal("20")
        )

    def product_payload(self, **extra):
        payload = {
            "name": "Six-piece Cupcake Set",
            "description": "A sellable set of six cupcakes.",
            "price": "600.00",
            "category": self.category.pk,
            "requirements": [
                {"inventory_item": self.flour.pk, "required_quantity": "500.000"},
                {"inventory_item": self.box.pk, "required_quantity": "1.000"},
            ],
        }
        payload.update(extra)
        return payload

    def test_create_product_with_multiple_requirements(self):
        response = self.client.post(self.products_url + "create/", self.product_payload(), format="json")

        self.assertEqual(response.status_code, 201, response.data)
        product = Product.objects.get(pk=response.data["id"])
        self.assertEqual(product.requirements.count(), 2)
        self.assertEqual(len(response.data["requirements"]), 2)
        self.assertEqual(response.data["requirements"][0]["unit"], "g")

    def test_edit_and_remove_requirements_without_changing_product_fields(self):
        create = self.client.post(self.products_url + "create/", self.product_payload(), format="json")
        product_id = create.data["id"]
        update = self.client.patch(
            f"{self.products_url}{product_id}/update/",
            {"requirements": [{"inventory_item": self.box.pk, "required_quantity": "2.000"}]},
            format="json",
        )

        self.assertEqual(update.status_code, 200, update.data)
        product = Product.objects.get(pk=product_id)
        self.assertEqual(product.name, "Six-piece Cupcake Set")
        self.assertEqual(product.price, Decimal("600.00"))
        self.assertEqual(product.requirements.count(), 1)
        self.assertEqual(product.requirements.get().required_quantity, Decimal("2.000"))

        remove = self.client.patch(
            f"{self.products_url}{product_id}/update/", {"requirements": []}, format="json"
        )
        self.assertEqual(remove.status_code, 200, remove.data)
        self.assertFalse(product.requirements.exists())

    def test_reject_nonpositive_duplicate_and_inactive_requirements(self):
        for quantity in ["0", "-1"]:
            response = self.client.post(
                self.products_url + "create/",
                self.product_payload(requirements=[{"inventory_item": self.flour.pk, "required_quantity": quantity}]),
                format="json",
            )
            self.assertEqual(response.status_code, 400)

        duplicate = self.client.post(
            self.products_url + "create/",
            self.product_payload(requirements=[
                {"inventory_item": self.flour.pk, "required_quantity": "1"},
                {"inventory_item": self.flour.pk, "required_quantity": "2"},
            ]),
            format="json",
        )
        self.assertEqual(duplicate.status_code, 400)

        self.box.is_active = False
        self.box.save(update_fields=["is_active"])
        inactive = self.client.post(
            self.products_url + "create/",
            self.product_payload(requirements=[{"inventory_item": self.box.pk, "required_quantity": "1"}]),
            format="json",
        )
        self.assertEqual(inactive.status_code, 400)
        self.assertFalse(Product.objects.exists())

    def test_public_product_api_does_not_disclose_recipe(self):
        created = self.client.post(self.products_url + "create/", self.product_payload(), format="json")
        response = APIClient().get(f"/api/products/{created.data['id']}/")

        self.assertEqual(response.status_code, 200)
        self.assertNotIn("requirements", response.data)

    def test_multipart_product_request_accepts_json_encoded_requirements(self):
        import json

        payload = self.product_payload()
        payload["requirements"] = json.dumps(payload["requirements"])
        response = self.client.post(self.products_url + "create/", payload, format="multipart")

        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(ProductRequirement.objects.filter(product_id=response.data["id"]).count(), 2)

    def test_recipe_referenced_inventory_item_cannot_be_deleted_or_change_unit(self):
        created = self.client.post(self.products_url + "create/", self.product_payload(), format="json")

        delete_response = self.client.delete(f"/api/inventory/items/{self.flour.pk}/")
        unit_response = self.client.patch(
            f"/api/inventory/items/{self.flour.pk}/", {"unit": "kg"}, format="json"
        )

        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(delete_response.status_code, 409)
        self.assertEqual(delete_response.data["recipe_reference_count"], 1)
        self.assertEqual(unit_response.status_code, 400)
        self.assertIn("cannot be changed", unit_response.data["unit"][0])


class OrderRecipeSnapshotTests(APITestCase):
    def setUp(self):
        self.customer = User.objects.create_user(
            username="snapshot-customer", first_name="Cake", last_name="Customer"
        )
        UserProfile.objects.create(
            user=self.customer, phone="09123456789", street="123 Cake Street"
        )
        self.client.force_authenticate(user=self.customer)
        category = Category.objects.create(name="Snapshot cakes", slug="snapshot-cakes")
        self.product = Product.objects.create(
            category=category, name="Snapshot Cupcake Set", description="Set", price="600.00"
        )
        self.flour = InventoryItem.objects.create(
            name="Snapshot flour", category="ingredient", unit="kg", quantity="10"
        )
        ProductRequirement.objects.create(
            product=self.product, inventory_item=self.flour, required_quantity="0.500"
        )
        self.cart = Cart.objects.create(user=self.customer)
        self.delivery = {
            "delivery_date": (timezone.localdate() + timedelta(days=1)).isoformat(),
            "delivery_time": "10:00",
        }

    def submit_checkout(self):
        return self.client.post("/api/orders/create/", self.delivery, format="json")

    def test_checkout_snapshots_recipe_multiplied_by_order_quantity_and_is_immutable(self):
        CartItem.objects.create(cart=self.cart, product=self.product, quantity=2)

        response = self.submit_checkout()

        self.assertEqual(response.status_code, 200, response.data)
        order_item = OrderItem.objects.get(order_id=response.data["order_id"])
        snapshot = OrderItemInventoryRequirement.objects.get(order_item=order_item)
        self.assertEqual(snapshot.inventory_item, self.flour)
        self.assertEqual(snapshot.inventory_item_name, "Snapshot flour")
        self.assertEqual(snapshot.measurement_unit, "kg")
        self.assertEqual(snapshot.quantity_per_product_unit, Decimal("0.500"))
        self.assertEqual(snapshot.ordered_product_quantity, 2)
        self.assertEqual(snapshot.required_quantity_total, Decimal("1.000"))

        admin = User.objects.create_user(
            username="snapshot-admin", password="test-password", is_staff=True
        )
        admin_client = APIClient()
        admin_client.force_authenticate(user=admin)
        unit_response = admin_client.patch(
            f"/api/inventory/items/{self.flour.pk}/", {"unit": "g"}, format="json"
        )
        self.assertEqual(unit_response.status_code, 400)
        self.assertIn("cannot be changed", unit_response.data["unit"][0])

        ProductRequirement.objects.filter(product=self.product).update(required_quantity="0.700")
        self.flour.name = "Renamed flour"
        self.flour.unit = "g"
        self.flour.save(update_fields=["name", "unit"])
        snapshot.refresh_from_db()
        self.assertEqual(snapshot.inventory_item_name, "Snapshot flour")
        self.assertEqual(snapshot.measurement_unit, "kg")
        self.assertEqual(snapshot.quantity_per_product_unit, Decimal("0.500"))
        self.assertEqual(snapshot.required_quantity_total, Decimal("1.000"))

        ProductRequirement.objects.filter(product=self.product).delete()
        delete_response = admin_client.delete(f"/api/inventory/items/{self.flour.pk}/")
        self.assertEqual(delete_response.status_code, 409)
        self.assertEqual(delete_response.data["order_snapshot_count"], 1)
        self.assertTrue(InventoryItem.objects.filter(pk=self.flour.pk).exists())

    def test_used_recipe_item_with_snapshot_and_multiple_transactions_is_protected(self):
        InventoryTransaction.objects.create(
            inventory_item=self.flour,
            transaction_type=InventoryTransaction.TransactionType.INITIAL_STOCK,
            quantity_change=Decimal("10.000"),
            reason="Opening stock",
        )
        self.flour.quantity = Decimal("8.000")
        self.flour.save(update_fields=["quantity"])
        InventoryTransaction.objects.create(
            inventory_item=self.flour,
            transaction_type=InventoryTransaction.TransactionType.MANUAL_DEDUCT,
            quantity_change=Decimal("-2.000"),
            reason="Production usage",
        )
        CartItem.objects.create(cart=self.cart, product=self.product, quantity=1)
        checkout = self.submit_checkout()
        self.assertEqual(checkout.status_code, 200, checkout.data)
        order_item = OrderItem.objects.get(order_id=checkout.data["order_id"])
        snapshot = OrderItemInventoryRequirement.objects.get(order_item=order_item)

        admin = User.objects.create_user(
            username="sugar-admin", password="test-password", is_staff=True
        )
        admin_client = APIClient()
        admin_client.force_authenticate(user=admin)
        response = admin_client.delete(f"/api/inventory/items/{self.flour.pk}/")

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data["transaction_count"], 2)
        self.assertEqual(response.data["recipe_reference_count"], 1)
        self.assertEqual(response.data["order_snapshot_count"], 1)
        self.assertTrue(InventoryItem.objects.filter(pk=self.flour.pk).exists())
        self.assertTrue(InventoryTransaction.objects.filter(inventory_item=self.flour).exists())
        self.assertTrue(OrderItemInventoryRequirement.objects.filter(pk=snapshot.pk).exists())

    def test_custom_cake_checkout_has_no_standard_recipe_snapshot(self):
        CartItem.objects.create(
            cart=self.cart,
            customization={
                "shape": "round",
                "tier": "1 Tier Cake",
                "size": "Bento Cake",
                "flavor": "Vanilla Chiffon",
                "price": "500.00",
            },
            quantity=1,
        )

        response = self.submit_checkout()

        self.assertEqual(response.status_code, 200, response.data)
        order = Order.objects.get(pk=response.data["order_id"])
        order_item = order.items.get()
        self.assertIsNone(order_item.product)
        self.assertFalse(order_item.inventory_requirement_snapshots.exists())

    @patch("store.views.UploadedCakeRequestSerializer.save")
    def test_uploaded_cake_order_has_no_standard_recipe_snapshot(self, save_upload):
        save_upload.return_value = SimpleNamespace(
            id=101, image=SimpleNamespace(url="/mock/reference.png")
        )
        self.customer.userprofile.street = "123 Cake Street"
        self.customer.userprofile.save()
        image_bytes = BytesIO()
        Image.new("RGB", (2, 2), color="white").save(image_bytes, format="PNG")
        png = image_bytes.getvalue()
        with TemporaryDirectory() as media_root, override_settings(MEDIA_ROOT=media_root):
            response = self.client.post(
                "/api/upload-sample-cake/",
                {**self.delivery, "images": [SimpleUploadedFile("reference.png", png, content_type="image/png")]},
                format="multipart",
            )

        self.assertEqual(response.status_code, 200, response.data)
        order_item = OrderItem.objects.get(order_id=response.data["order_id"])
        self.assertIsNone(order_item.product)
        self.assertTrue(order_item.customization["uploaded_cake"])
        self.assertFalse(order_item.inventory_requirement_snapshots.exists())


class ReadyForDeliveryInventoryDeductionTests(APITestCase):
    endpoint = "/api/orders/admin/orders/{}/update-status/"

    def setUp(self):
        self.admin = User.objects.create_user(
            username="deduction-admin", password="test-password", is_staff=True
        )
        self.client.force_authenticate(user=self.admin)
        self.category = Category.objects.create(name="Deduction products", slug="deduction-products")
        self.flour = InventoryItem.objects.create(
            name="Deduction flour", category="ingredient", unit="g", quantity="2000"
        )
        self.sugar = InventoryItem.objects.create(
            name="Deduction sugar", category="ingredient", unit="g", quantity="1000"
        )
        LowStockNotificationSettings.objects.get_or_create(
            pk=1, defaults={"recipient_phone": "09349774197"}
        )

    def make_order(self, status="processing", *, uploaded=False):
        order = Order.objects.create(
            total_amount="100.00", status=status, payment_status="partial", is_uploaded_cake=uploaded
        )
        return order

    def make_product_item(self, order, name, quantity=1):
        product = Product.objects.create(
            category=self.category, name=name, description="", price="50.00"
        )
        return OrderItem.objects.create(order=order, product=product, quantity=quantity, price="50.00")

    def snapshot(self, order_item, item, *, total, per_unit="1.000", unit=None, name=None):
        return OrderItemInventoryRequirement.objects.create(
            order_item=order_item,
            inventory_item=item,
            inventory_item_name=name or item.name,
            measurement_unit=unit or item.unit,
            quantity_per_product_unit=per_unit,
            ordered_product_quantity=order_item.quantity,
            required_quantity_total=total,
        )

    def transition(self, order):
        return self.client.patch(
            self.endpoint.format(order.pk), {"status": "ready_for_delivery"}, format="json"
        )

    @patch("orders.admin_views.send_order_status_sms")
    def test_deducts_saved_totals_and_aggregates_same_item_across_order_lines(self, _sms):
        order = self.make_order()
        first = self.make_product_item(order, "Set A", quantity=2)
        second = self.make_product_item(order, "Set B", quantity=1)
        self.snapshot(first, self.flour, total="1000.000", per_unit="500.000")
        self.snapshot(second, self.flour, total="250.000", per_unit="250.000")
        self.snapshot(first, self.sugar, total="300.000", per_unit="150.000")

        response = self.transition(order)

        self.assertEqual(response.status_code, 200, response.data)
        order.refresh_from_db()
        self.flour.refresh_from_db()
        self.sugar.refresh_from_db()
        self.assertEqual(order.status, "ready_for_delivery")
        self.assertEqual(self.flour.quantity, Decimal("750.000"))
        self.assertEqual(self.sugar.quantity, Decimal("700.000"))
        transactions = InventoryTransaction.objects.filter(order=order)
        self.assertEqual(transactions.count(), 2)
        flour_tx = transactions.get(inventory_item=self.flour)
        self.assertEqual(flour_tx.quantity_change, Decimal("-1250.000"))
        self.assertIn("Order #", flour_tx.reason)
        self.assertIn("Deduction flour", flour_tx.reason)
        self.assertEqual(flour_tx.actor, self.admin)

    @patch("orders.admin_views.send_order_status_sms")
    def test_insufficient_item_rolls_back_all_deductions_and_status(self, _sms):
        self.sugar.quantity = Decimal("10.000")
        self.sugar.save(update_fields=["quantity"])
        order = self.make_order()
        line = self.make_product_item(order, "Short stock set")
        self.snapshot(line, self.flour, total="100.000")
        self.snapshot(line, self.sugar, total="11.000")

        response = self.transition(order)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data["inventory_item"], self.sugar.name)
        self.assertEqual(response.data["required_quantity"], "11.000")
        self.assertEqual(response.data["available_quantity"], "10.000")
        self.assertEqual(response.data["unit"], "g")
        order.refresh_from_db()
        self.flour.refresh_from_db()
        self.sugar.refresh_from_db()
        self.assertEqual(order.status, "processing")
        self.assertEqual(self.flour.quantity, Decimal("2000.000"))
        self.assertEqual(self.sugar.quantity, Decimal("10.000"))
        self.assertFalse(InventoryTransaction.objects.filter(order=order).exists())

    @patch("orders.admin_views.send_order_status_sms")
    def test_repeated_request_does_not_deduct_again(self, _sms):
        order = self.make_order()
        line = self.make_product_item(order, "Repeat set", quantity=2)
        self.snapshot(line, self.flour, total="20.000")

        first = self.transition(order)
        second = self.transition(order)

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 400)
        self.flour.refresh_from_db()
        self.assertEqual(self.flour.quantity, Decimal("1980.000"))
        self.assertEqual(InventoryTransaction.objects.filter(order=order).count(), 1)

    @patch("orders.admin_views.send_order_status_sms")
    def test_custom_orders_need_explicit_no_consumption_and_standard_legacy_orders_still_work(self, _sms):
        for uploaded in (False, True):
            with self.subTest(uploaded=uploaded):
                order = self.make_order(uploaded=uploaded)
                OrderItem.objects.create(
                    order=order,
                    product=None,
                    quantity=1,
                    price="0.00",
                    customization={"uploaded_cake": uploaded, "shape": "round"},
                )
                item = order.items.get()
                OrderItemInventoryStatus.objects.create(
                    order_item=item,
                    state=OrderItemInventoryStatus.State.NO_CONSUMPTION,
                    source="reference_image" if uploaded else "builder",
                    finalized_at=timezone.now(),
                )
                response = self.transition(order)
                self.assertEqual(response.status_code, 200, response.data)
                order.refresh_from_db()
                self.assertEqual(order.status, "ready_for_delivery")
                self.assertFalse(InventoryTransaction.objects.filter(order=order).exists())

        legacy = self.make_order()
        self.make_product_item(legacy, "Legacy recipe-free product")
        response = self.transition(legacy)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(InventoryTransaction.objects.filter(order=legacy).exists())

    @patch("inventory.services.send_sms", return_value={"success": True})
    @patch("orders.admin_views.send_order_status_sms")
    def test_deduction_crossing_threshold_sends_to_configured_recipient(self, _status_sms, sms):
        self.flour.quantity = Decimal("100.000")
        self.flour.minimum_stock_level = Decimal("30.000")
        self.flour.save(update_fields=["quantity", "minimum_stock_level"])
        LowStockNotificationSettings.objects.filter(pk=1).update(recipient_phone="09123456789")
        order = self.make_order()
        line = self.make_product_item(order, "Low flour set")
        self.snapshot(line, self.flour, total="80.000")

        with self.captureOnCommitCallbacks(execute=True):
            response = self.transition(order)

        self.assertEqual(response.status_code, 200, response.data)
        self.flour.refresh_from_db()
        order.refresh_from_db()
        alert = LowStockAlert.objects.get(inventory_item=self.flour)
        self.assertEqual(self.flour.quantity, Decimal("20.000"))
        self.assertEqual(order.status, "ready_for_delivery")
        self.assertEqual(alert.status, LowStockAlert.Status.SENT)
        self.assertEqual(alert.recipient_used, "09123456789")
        sms.assert_called_once()


    @patch("inventory.services.send_sms")
    @patch("orders.admin_views.send_order_status_sms")
    def test_deduction_remaining_above_threshold_does_not_send_alert(self, _status_sms, sms):
        self.flour.minimum_stock_level = Decimal("100.000")
        self.flour.save(update_fields=["minimum_stock_level"])
        order = self.make_order()
        line = self.make_product_item(order, "Above threshold set")
        self.snapshot(line, self.flour, total="50.000")

        with self.captureOnCommitCallbacks(execute=True):
            response = self.transition(order)

        self.assertEqual(response.status_code, 200, response.data)
        self.flour.refresh_from_db()
        self.assertEqual(self.flour.quantity, Decimal("1950.000"))
        self.assertFalse(LowStockAlert.objects.filter(inventory_item=self.flour).exists())
        sms.assert_not_called()

    @patch("inventory.services.send_sms", return_value={"success": False, "error": "mock failure"})
    @patch("orders.admin_views.send_order_status_sms")
    def test_sms_failure_does_not_rollback_order_deduction_or_status(self, _status_sms, _sms):
        self.flour.quantity = Decimal("100.000")
        self.flour.minimum_stock_level = Decimal("30.000")
        self.flour.save(update_fields=["quantity", "minimum_stock_level"])
        order = self.make_order()
        line = self.make_product_item(order, "SMS failure set")
        self.snapshot(line, self.flour, total="80.000")

        with self.captureOnCommitCallbacks(execute=True):
            response = self.transition(order)

        self.assertEqual(response.status_code, 200, response.data)
        self.flour.refresh_from_db()
        order.refresh_from_db()
        alert = LowStockAlert.objects.get(inventory_item=self.flour)
        self.assertEqual(self.flour.quantity, Decimal("20.000"))
        self.assertEqual(order.status, "ready_for_delivery")
        self.assertEqual(alert.status, LowStockAlert.Status.FAILED)
        self.assertEqual(alert.last_error, "mock failure")


class LowStockNotificationTests(APITestCase):
    settings_url = "/api/inventory/low-stock/settings/"
    alerts_url = "/api/inventory/low-stock/alerts/"

    def setUp(self):
        self.admin = User.objects.create_user(
            username="low-stock-admin", password="test-password", is_staff=True
        )
        self.customer = User.objects.create_user(username="low-stock-customer")
        self.client.force_authenticate(user=self.admin)
        self.settings, _ = LowStockNotificationSettings.objects.get_or_create(
            pk=1, defaults={"recipient_phone": "09349774197"}
        )
        self.item = InventoryItem.objects.create(
            name="Low stock flour",
            category=InventoryItem.Category.INGREDIENT,
            unit="g",
            quantity=Decimal("100.000"),
            minimum_stock_level=Decimal("30.000"),
        )

    def adjust(self, direction, quantity, reason="Test stock adjustment"):
        return self.client.post(
            f"/api/inventory/items/{self.item.pk}/adjust/",
            {"direction": direction, "quantity": quantity, "reason": reason},
            format="json",
        )

    def test_admin_can_retrieve_and_update_single_recipient(self):
        response = self.client.get(self.settings_url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["recipient_phone"], "09349774197")

        updated = self.client.patch(
            self.settings_url, {"recipient_phone": "09123456789"}, format="json"
        )
        self.assertEqual(updated.status_code, 200, updated.data)
        self.settings.refresh_from_db()
        self.assertEqual(self.settings.recipient_phone, "09123456789")

    def test_invalid_number_is_rejected_and_customer_cannot_view_or_update(self):
        invalid = self.client.patch(
            self.settings_url, {"recipient_phone": "12345"}, format="json"
        )
        self.assertEqual(invalid.status_code, 400)

        self.client.force_authenticate(user=self.customer)
        self.assertEqual(self.client.get(self.settings_url).status_code, 403)
        self.assertEqual(
            self.client.patch(
                self.settings_url, {"recipient_phone": "09123456789"}, format="json"
            ).status_code,
            403,
        )

    @patch("inventory.services.send_sms", return_value={"success": True})
    def test_manual_crossing_sends_using_currently_configured_number(self, sms):
        self.client.patch(
            self.settings_url, {"recipient_phone": "09123456789"}, format="json"
        )
        with self.captureOnCommitCallbacks(execute=True):
            response = self.adjust("deduct", "80.000")

        self.assertEqual(response.status_code, 200, response.data)
        alert = LowStockAlert.objects.get(inventory_item=self.item)
        self.assertEqual(alert.status, LowStockAlert.Status.SENT)
        self.assertEqual(alert.recipient_used, "09123456789")
        sms.assert_called_once()
        self.assertEqual(sms.call_args.args[0], "09123456789")
        self.assertIn("Smiley Page Corner", sms.call_args.args[1])
        self.assertIn("20.000 g", sms.call_args.args[1])
        self.assertIn("30.000 g", sms.call_args.args[1])

    @patch("inventory.services.send_sms", return_value={"success": True})
    def test_only_crossings_alert_restock_rearms_and_later_crossing_alerts_again(self, sms):
        with self.captureOnCommitCallbacks(execute=True):
            above = self.adjust("deduct", "20.000")
        self.assertEqual(above.status_code, 200)
        sms.assert_not_called()

        with self.captureOnCommitCallbacks(execute=True):
            first_crossing = self.adjust("deduct", "60.000")
        self.assertEqual(first_crossing.status_code, 200)
        self.assertEqual(LowStockAlert.objects.filter(inventory_item=self.item).count(), 1)
        sms.assert_called_once()

        with self.captureOnCommitCallbacks(execute=True):
            still_low = self.adjust("deduct", "5.000")
        self.assertEqual(still_low.status_code, 200)
        self.assertEqual(LowStockAlert.objects.filter(inventory_item=self.item).count(), 1)
        sms.assert_called_once()

        with self.captureOnCommitCallbacks(execute=True):
            restock = self.adjust("add", "50.000")
        self.assertEqual(restock.status_code, 200)
        self.item.refresh_from_db()
        self.assertFalse(self.item.low_stock_alert_active)
        recovery = LowStockAlert.objects.get(alert_type=LowStockAlert.AlertType.RECOVERY)
        self.assertEqual(recovery.status, LowStockAlert.Status.SENT)
        self.assertIn("back above its minimum", recovery.message)

        with self.captureOnCommitCallbacks(execute=True):
            later_crossing = self.adjust("deduct", "36.000")
        self.assertEqual(later_crossing.status_code, 200)
        self.assertEqual(LowStockAlert.objects.filter(inventory_item=self.item).count(), 3)
        self.assertEqual(sms.call_count, 3)

    @patch("inventory.services.send_sms", return_value={"success": True})
    def test_items_have_independent_crossing_states(self, sms):
        other = InventoryItem.objects.create(
            name="Low stock sugar", category="ingredient", unit="g",
            quantity=Decimal("50.000"), minimum_stock_level=Decimal("20.000"),
        )
        with self.captureOnCommitCallbacks(execute=True):
            self.adjust("deduct", "80.000")
            self.client.post(
                f"/api/inventory/items/{other.pk}/adjust/",
                {"direction": "deduct", "quantity": "40.000", "reason": "Independent test"},
                format="json",
            )
        self.assertEqual(LowStockAlert.objects.count(), 2)
        self.assertEqual(sms.call_count, 2)

    @patch("inventory.services.send_sms", return_value={"success": False, "error": "test provider failure"})
    def test_sms_failure_records_retryable_error_without_rolling_back_adjustment(self, _sms):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.adjust("deduct", "80.000")

        self.assertEqual(response.status_code, 200, response.data)
        self.item.refresh_from_db()
        self.assertEqual(self.item.quantity, Decimal("20.000"))
        alert = LowStockAlert.objects.get(inventory_item=self.item)
        self.assertEqual(alert.status, LowStockAlert.Status.FAILED)
        self.assertEqual(alert.last_error, "test provider failure")
        self.assertEqual(alert.attempts, 1)

    @patch(
        "inventory.services.send_sms",
        side_effect=[{"success": False, "error": "first attempt failed"}, {"success": True}],
    )
    def test_failed_alert_retry_uses_latest_saved_recipient(self, sms):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.adjust("deduct", "80.000")
        self.assertEqual(response.status_code, 200)
        alert = LowStockAlert.objects.get(inventory_item=self.item)
        self.assertEqual(alert.status, LowStockAlert.Status.FAILED)

        self.client.patch(
            self.settings_url, {"recipient_phone": "09123456789"}, format="json"
        )
        with self.captureOnCommitCallbacks(execute=True):
            retried = self.client.post(
                f"/api/inventory/low-stock/alerts/{alert.pk}/retry/", format="json"
            )

        self.assertEqual(retried.status_code, 200, retried.data)
        alert.refresh_from_db()
        self.assertEqual(alert.status, LowStockAlert.Status.SENT)
        self.assertEqual(alert.attempts, 2)
        self.assertEqual(alert.recipient_used, "09123456789")
        self.assertEqual([call.args[0] for call in sms.call_args_list], ["09349774197", "09123456789"])

    def make_sending_alert(self, *, attempted_at):
        history = InventoryTransaction.objects.create(
            inventory_item=self.item,
            transaction_type=InventoryTransaction.TransactionType.MANUAL_DEDUCT,
            quantity_change=Decimal("-1.000"),
            reason="Existing SMS attempt fixture",
        )
        return LowStockAlert.objects.create(
            inventory_item=self.item,
            inventory_transaction=history,
            cycle=1,
            item_name=self.item.name,
            remaining_quantity=Decimal("20.000"),
            minimum_stock_level=Decimal("30.000"),
            unit=self.item.unit,
            message="Smiley Page Corner low stock test",
            status=LowStockAlert.Status.SENDING,
            attempts=1,
            recipient_used="09349774197",
            attempted_at=attempted_at,
        )

    @patch("inventory.services.send_sms", return_value={"success": True})
    def test_stale_sending_alert_is_identified_recovered_and_retried(self, sms):
        alert = self.make_sending_alert(
            attempted_at=timezone.now() - timedelta(minutes=6)
        )
        listed = self.client.get(self.alerts_url)
        self.assertEqual(listed.status_code, 200)
        self.assertTrue(listed.data[0]["is_stale"])

        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(
                f"{self.alerts_url}{alert.pk}/retry/", format="json"
            )

        self.assertEqual(response.status_code, 200, response.data)
        alert.refresh_from_db()
        self.assertEqual(alert.status, LowStockAlert.Status.SENT)
        self.assertEqual(alert.attempts, 2)
        self.assertIn("Recovered a stale SMS send attempt", alert.recovery_note)
        self.assertIn("provider result is unknown", alert.recovery_note)
        sms.assert_called_once()

    @patch("inventory.services.send_sms")
    def test_active_sending_alert_is_not_retried_concurrently(self, sms):
        alert = self.make_sending_alert(attempted_at=timezone.now())
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            response = self.client.post(
                f"{self.alerts_url}{alert.pk}/retry/", format="json"
            )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(response.data["is_stale"])
        self.assertEqual(response.data["status"], LowStockAlert.Status.SENDING)
        self.assertEqual(callbacks, [])
        sms.assert_not_called()

    @patch("inventory.services.send_sms", return_value={"success": True})
    def test_multiple_retry_callbacks_only_send_one_attempt(self, sms):
        alert = LowStockAlert.objects.create(
            inventory_item=self.item,
            inventory_transaction=InventoryTransaction.objects.create(
                inventory_item=self.item,
                transaction_type=InventoryTransaction.TransactionType.MANUAL_DEDUCT,
                quantity_change=Decimal("-1.000"),
                reason="Retry callback fixture",
            ),
            cycle=1,
            item_name=self.item.name,
            remaining_quantity=Decimal("20.000"),
            minimum_stock_level=Decimal("30.000"),
            unit=self.item.unit,
            message="Smiley Page Corner low stock test",
            status=LowStockAlert.Status.FAILED,
            attempts=1,
            last_error="Previous attempt failed",
        )

        with self.captureOnCommitCallbacks(execute=True):
            self.client.post(f"{self.alerts_url}{alert.pk}/retry/", format="json")
            self.client.post(f"{self.alerts_url}{alert.pk}/retry/", format="json")

        alert.refresh_from_db()
        self.assertEqual(alert.status, LowStockAlert.Status.SENT)
        self.assertEqual(alert.attempts, 2)
        sms.assert_called_once()


@skipUnless(connection.vendor == "postgresql", "PostgreSQL row locking is required for this concurrency test.")
class LowStockConcurrentRetryTests(TransactionTestCase):
    reset_sequences = True

    @patch("inventory.services.send_sms", return_value={"success": True})
    def test_two_concurrent_retries_send_only_once(self, sms):
        LowStockNotificationSettings.objects.update_or_create(
            pk=1, defaults={"recipient_phone": "09349774197"}
        )
        item = InventoryItem.objects.create(
            name="Concurrent retry flour",
            category=InventoryItem.Category.INGREDIENT,
            unit="g",
            quantity=Decimal("20.000"),
            minimum_stock_level=Decimal("30.000"),
        )
        history = InventoryTransaction.objects.create(
            inventory_item=item,
            transaction_type=InventoryTransaction.TransactionType.MANUAL_DEDUCT,
            quantity_change=Decimal("-1.000"),
            reason="Concurrent retry fixture",
        )
        alert = LowStockAlert.objects.create(
            inventory_item=item,
            inventory_transaction=history,
            cycle=1,
            item_name=item.name,
            remaining_quantity=item.quantity,
            minimum_stock_level=item.minimum_stock_level,
            unit=item.unit,
            message="Smiley Page Corner low stock test",
            status=LowStockAlert.Status.FAILED,
            attempts=1,
            last_error="Previous attempt failed",
        )
        gate = Barrier(2)
        errors = []

        def retry():
            close_old_connections()
            try:
                gate.wait(timeout=10)
                from .services import retry_low_stock_alert
                retry_low_stock_alert(alert.pk)
            except Exception as exc:  # surfaced in the main test thread
                errors.append(exc)
            finally:
                close_old_connections()

        threads = [Thread(target=retry), Thread(target=retry)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=20)

        self.assertFalse(any(thread.is_alive() for thread in threads))
        self.assertEqual(errors, [])
        alert.refresh_from_db()
        self.assertEqual(alert.status, LowStockAlert.Status.SENT)
        self.assertEqual(alert.attempts, 2)
        sms.assert_called_once()


class BuilderRecipeAndCustomSnapshotTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(
            username="builder-admin", email="builder@example.com", password="test-password"
        )
        self.customer = User.objects.create_user(username="builder-customer", password="test-password")
        self.client.force_authenticate(self.admin)
        self.item = InventoryItem.objects.create(name="Cake flour", category="ingredient", unit="g")
        self.size = BuilderRecipePreset.objects.get(key="size:tier1:standard")
        self.flavor = BuilderRecipePreset.objects.get(key="flavor:vanillaCustard")
        self.design = BuilderRecipePreset.objects.get(key="design:simple")

    def test_migrated_builder_catalog_matches_frontend_option_definitions(self):
        from .builder_catalog import default_builder_presets

        expected = {row["key"]: row for row in default_builder_presets()}
        seeded = {row.key: row for row in BuilderRecipePreset.objects.all()}
        self.assertEqual(set(seeded), set(expected))
        for key, data in expected.items():
            self.assertEqual(seeded[key].label, data["label"])
            self.assertEqual(seeded[key].setup_status, data["setup_status"])
            self.assertEqual(seeded[key].asset_description, data.get("asset_description", ""))

    def test_admin_configures_builder_recipe_and_checkout_snapshots_order_quantity(self):
        response = self.client.patch(
            f"/api/inventory/builder-presets/{self.size.pk}/",
            {"setup_status": "configured", "requirements": [{"inventory_item": self.item.pk, "required_quantity": "0.500"}]},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.client.patch(
            f"/api/inventory/builder-presets/{self.flavor.pk}/",
            {"setup_status": "configured", "requirements": [{"inventory_item": self.item.pk, "required_quantity": "0.200"}]},
            format="json",
        )

        from .custom_orders import create_builder_order_inventory_status
        order = Order.objects.create(total_amount=Decimal("100.00"))
        order_item = OrderItem.objects.create(
            order=order, quantity=2, price=Decimal("50.00"),
            customization={
                "tier": "1 Tier Cake", "size": "Standard",
                "tier_flavors": {"Cake": "Vanilla with Custard Filling"},
                "topping_layout": {"_design": {"style": "simple"}},
            },
        )
        status_row = create_builder_order_inventory_status(order_item)

        self.assertEqual(status_row.state, OrderItemInventoryStatus.State.READY_FOR_REVIEW)
        snapshot = order_item.inventory_requirement_snapshots.get(inventory_item=self.item)
        self.assertEqual(snapshot.quantity_per_product_unit, Decimal("0.700"))
        self.assertEqual(snapshot.ordered_product_quantity, 2)
        self.assertEqual(snapshot.required_quantity_total, Decimal("1.400"))
        self.assertEqual(snapshot.inventory_item_name, "Cake flour")
        self.assertEqual(snapshot.measurement_unit, "g")

        BuilderRecipeRequirement.objects.filter(preset=self.flavor).update(required_quantity=Decimal("1.000"))
        snapshot.refresh_from_db()
        self.assertEqual(snapshot.required_quantity_total, Decimal("1.400"))

    def test_builder_recipe_rejects_duplicate_and_inactive_inventory_references(self):
        duplicate = self.client.patch(
            f"/api/inventory/builder-presets/{self.size.pk}/",
            {"setup_status": "configured", "requirements": [
                {"inventory_item": self.item.pk, "required_quantity": "1"},
                {"inventory_item": self.item.pk, "required_quantity": "2"},
            ]},
            format="json",
        )
        self.assertEqual(duplicate.status_code, 400)
        self.item.is_active = False
        self.item.save(update_fields=["is_active"])
        inactive = self.client.patch(
            f"/api/inventory/builder-presets/{self.size.pk}/",
            {"setup_status": "configured", "requirements": [{"inventory_item": self.item.pk, "required_quantity": "1"}]},
            format="json",
        )
        self.assertEqual(inactive.status_code, 400)

    def test_existing_inactive_builder_requirement_can_be_preserved(self):
        self.size.requirements.create(inventory_item=self.item, required_quantity=Decimal("1.000"))
        self.item.is_active = False
        self.item.save(update_fields=["is_active"])
        response = self.client.patch(
            f"/api/inventory/builder-presets/{self.size.pk}/",
            {"setup_status": "configured", "requirements": [{"inventory_item": self.item.pk, "required_quantity": "1.000"}]},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)

    def test_ball_layout_count_scales_recipe_and_ignores_stale_or_duplicate_entries(self):
        from .builder_recipes import calculate_builder_inventory_requirements

        balls = InventoryItem.objects.create(name="Builder balls", category="material", unit="pcs")
        preset = BuilderRecipePreset.objects.get(key="decoration:balls")
        preset.setup_status = BuilderRecipePreset.SetupStatus.CONFIGURED
        preset.save(update_fields=["setup_status"])
        preset.requirements.create(inventory_item=balls, required_quantity=Decimal("2.000"))

        for count in (1, 3, 5):
            with self.subTest(count=count):
                layout = {"balls": {"x": 1, "y": 1}}
                for index in range(1, count):
                    layout[f"balls-{index}"] = {"x": index, "y": index}
                result = calculate_builder_inventory_requirements({
                    "has_balls": True,
                    "topping_layout": {
                        **layout,
                        "_decorations": {"selected": ["balls"] * count},
                    },
                })
                requirement = next(row for row in result["requirements"] if row["inventory_item_id"] == balls.pk)
                self.assertEqual(requirement["required_quantity_total"], Decimal(count * 2))

        disabled = calculate_builder_inventory_requirements({
            "has_balls": False,
            "topping_layout": {"balls": {}, "balls-1": {}, "balls-2": {},
                               "_decorations": {"selected": ["balls", "balls-1", "balls-2"]}},
        })
        self.assertFalse(any(row["inventory_item_id"] == balls.pk for row in disabled["requirements"]))

        legacy = calculate_builder_inventory_requirements({"has_balls": True, "topping_layout": {}})
        legacy_requirement = next(row for row in legacy["requirements"] if row["inventory_item_id"] == balls.pk)
        self.assertEqual(legacy_requirement["required_quantity_total"], Decimal("2.000"))

    def test_custom_order_requirements_multiply_by_order_item_quantity_and_block_processing_until_finalized(self):
        order = Order.objects.create(total_amount=Decimal("100.00"), status="awaiting_downpayment", payment_status="paid")
        item = OrderItem.objects.create(
            order=order, product=None, quantity=3, price=Decimal("30.00"), customization={"tier": "Custom"}
        )
        endpoint = f"/api/orders/admin/orders/{order.pk}/items/{item.pk}/inventory-requirements/"
        draft = self.client.put(endpoint, {
            "requirements": [{"inventory_item": self.item.pk, "quantity_per_product_unit": "0.250"}],
            "finalize": False,
        }, format="json")
        self.assertEqual(draft.status_code, 200, draft.data)
        snapshot = item.inventory_requirement_snapshots.get()
        self.assertEqual(snapshot.required_quantity_total, Decimal("0.750"))
        blocked = self.client.patch(f"/api/orders/admin/orders/{order.pk}/update-status/", {"status": "processing"}, format="json")
        self.assertEqual(blocked.status_code, 409)
        finalized = self.client.put(endpoint, {
            "requirements": [{"inventory_item": self.item.pk, "quantity_per_product_unit": "0.250"}],
            "finalize": True,
        }, format="json")
        self.assertEqual(finalized.status_code, 200, finalized.data)
        allowed = self.client.patch(f"/api/orders/admin/orders/{order.pk}/update-status/", {"status": "processing"}, format="json")
        self.assertEqual(allowed.status_code, 200, allowed.data)

    def test_custom_order_inventory_endpoint_is_admin_only(self):
        order = Order.objects.create(total_amount=Decimal("10.00"))
        item = OrderItem.objects.create(order=order, price=Decimal("10.00"), customization={"shape": "round"})
        self.client.force_authenticate(self.customer)
        response = self.client.get(f"/api/orders/admin/orders/{order.pk}/items/{item.pk}/inventory-requirements/")
        self.assertEqual(response.status_code, 403)
