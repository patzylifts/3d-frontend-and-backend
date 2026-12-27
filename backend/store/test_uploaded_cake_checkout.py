from datetime import timedelta
from io import BytesIO
from unittest.mock import patch

from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient, APITransactionTestCase

from chat.models import OrderNotification
from .models import Order, UploadedCakeRequest, UserProfile


@override_settings(
    MEDIA_URL="/media/",
    CHANNEL_LAYERS={"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}},
    STORAGES={"default": {"BACKEND": "django.core.files.storage.InMemoryStorage"}},
)
class UploadedCakeCheckoutTests(APITransactionTestCase):
    endpoint = "/api/upload-sample-cake/"
    inbox = "/api/chat/notifications/"
    orders = "/api/orders/admin/orders/"

    def setUp(self):
        customer = User.objects.create(username="customer", first_name="Cake", last_name="Buyer")
        UserProfile.objects.create(user=customer, phone="09123456789", street="Profile street")
        self.client.force_authenticate(customer)
        self.admin = APIClient()
        self.admin.force_authenticate(User.objects.create(username="baker", is_staff=True))
        self.delivery = {
            "delivery_date": (timezone.localdate() + timedelta(days=1)).isoformat(),
            "delivery_time": "10:00",
            "street": "Checkout street",
            "notes": "Use the second photo for the border.",
        }
        image = BytesIO()
        Image.new("RGB", (2, 2), color="pink").save(image, format="PNG")
        self.png = image.getvalue()

    def photo(self, name="cake.png"):
        return SimpleUploadedFile(name, self.png, content_type="image/png")

    def assert_no_order(self):
        self.assertFalse(UploadedCakeRequest.objects.exists())
        self.assertFalse(Order.objects.exists())
        self.assertFalse(OrderNotification.objects.exists())
        self.assertEqual(self.admin.get(self.orders).data, [])
        for client in (self.admin, self.client):
            self.assertEqual(client.get(self.inbox).data, {"items": [], "unreadCount": 0})

    def test_photo_without_checkout_never_creates_an_order(self):
        response = self.client.post(self.endpoint, {"images": [self.photo()]}, format="multipart")
        self.assertEqual(response.status_code, 400, response.data)
        self.assert_no_order()

    def test_invalid_second_image_leaves_no_upload_or_order(self):
        bad = SimpleUploadedFile("bad.png", b"invalid", content_type="image/png")
        response = self.client.post(self.endpoint, {**self.delivery, "images": [self.photo(), bad]}, format="multipart")
        self.assertEqual(response.status_code, 400, response.data)
        self.assert_no_order()

    @patch("store.views.create_reference_order_inventory_status", side_effect=RuntimeError("test failure"))
    def test_failed_checkout_never_announces_an_incomplete_order(self, _inventory):
        with self.assertLogs(level="ERROR"):
            response = self.client.post(self.endpoint, {**self.delivery, "images": [self.photo()]}, format="multipart")
        self.assertEqual(response.status_code, 500)
        self.assert_no_order()

    def test_final_submission_preserves_photos_and_only_alerts_admin_until_quotation(self):
        photos = [self.photo(), self.photo("border.png")]
        response = self.client.post(self.endpoint, {**self.delivery, "images": photos}, format="multipart")
        self.assertEqual(response.status_code, 200, response.data)
        order = Order.objects.get()
        self.assertEqual(order.pk, response.data["order_id"])
        self.assertEqual(order.street, self.delivery["street"])
        self.assertEqual(order.delivery_date.isoformat(), self.delivery["delivery_date"])
        self.assertEqual(order.delivery_time.strftime("%H:%M"), self.delivery["delivery_time"])
        self.assertEqual(order.order_notes, self.delivery["notes"])
        self.assertTrue(order.is_uploaded_cake)
        self.assertEqual(order.status, "pending_review")
        item = order.items.get()
        self.assertEqual(item.inventory_status.source, "reference_image")
        self.assertTrue(item.customization["price_pending"])
        images = self.admin.get(self.orders).data[0]["items"][0]["customization"]["images"]
        self.assertEqual(images, response.data["images"])
        self.assertEqual(len(images), 2)
        for photo in images:
            upload = UploadedCakeRequest.objects.get(pk=photo["upload_id"])
            self.assertEqual(upload.image.url, photo["image"])
            self.assertEqual(upload.image.read(), self.png)
        alerts = self.admin.get(self.inbox).data["items"]
        self.assertEqual([(row["orderId"], row["key"]) for row in alerts], [(order.pk, "new")])
        self.assertEqual(self.client.get(self.inbox).data["items"], [])

        quote = self.admin.post(f"{self.orders}{order.pk}/quotation/", {"amount": "900.00"}, format="json")
        self.assertEqual(quote.status_code, 200, quote.data)
        accepted = self.client.post(f"/api/orders/{order.pk}/accept-quotation/")
        self.assertEqual(accepted.status_code, 200, accepted.data)
        for client in (self.admin, self.client):
            updates = client.get(self.inbox).data["items"][:2]
            self.assertEqual([(row["orderId"], row["status"]) for row in updates],
                             [(order.pk, "accepted"), (order.pk, "published")])
