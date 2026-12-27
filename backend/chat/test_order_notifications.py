from unittest.mock import patch

from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator
from django.contrib.auth.models import User
from django.db import transaction
from django.test import TransactionTestCase, override_settings
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from backend.asgi import application
from orders.models import OrderDeliveryChangeRequest
from payments.models import Payment
from store.models import Order
from .models import OrderNotification, Quotation


@override_settings(CHANNEL_LAYERS={"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}})
class OrderNotificationTests(TransactionTestCase):
    inbox = "/api/chat/notifications/"

    def device(self, user):
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {AccessToken.for_user(user)}")
        return client

    def test_offline_history_and_reads_are_scoped_to_each_recipient(self):
        colleague = User.objects.create(username="colleague", is_staff=True)
        order = Order.objects.create(user=self.customer, total_amount=100)
        order.status = "rejected"
        order.rejection_reason = "Date unavailable"
        order.save()

        for user, count in [(self.admin, 2), (self.customer, 1)]:
            first, second = self.device(user), self.device(user)
            history = first.get(self.inbox).json()
            self.assertEqual(history["unreadCount"], count)
            self.assertEqual(history, second.get(self.inbox).json())
            item = history["items"][0]
            self.assertEqual(item["reason"], "Date unavailable")
            self.assertEqual(item["key"], "status-rejected")
            self.assertEqual(self.device(self.other).post(
                self.inbox + "read/", {"id": item["id"]}, format="json"
            ).status_code, 404)
            for _ in range(2):
                self.assertEqual(first.post(
                    self.inbox + "read/", {"id": item["id"]}, format="json"
                ).status_code, 204)
            updated = second.get(self.inbox).json()
            self.assertTrue(updated["items"][0]["read"])
            self.assertEqual(updated["unreadCount"], count - 1)

        self.assertEqual(self.device(colleague).get(self.inbox).json()["unreadCount"], 2)
        self.assertEqual(self.device(self.other).get(self.inbox).json()["items"], [])
        self.assertIn(APIClient().get(self.inbox).status_code, (401, 403))

    def test_mark_all_does_not_swallow_a_later_event(self):
        admin = self.device(self.admin)
        order = Order.objects.create(user=self.customer, total_amount=100)
        with transaction.atomic():
            Quotation.objects.create(order=order, status="pending", amount=120)
            order.status = "awaiting_customer_response"
            order.save()
        history = admin.get(self.inbox).json()
        self.assertEqual(history["unreadCount"], 2)
        self.assertEqual(history["items"][-1]["key"], "new")
        Quotation.objects.create(order=order, status="pending", amount=140, revision_number=2)
        response = admin.post(self.inbox + "read/", {"through": history["items"][0]["id"]}, format="json")
        self.assertEqual(response.status_code, 204)
        updated = admin.get(self.inbox).json()
        self.assertEqual(updated["unreadCount"], 1)
        self.assertEqual(updated["items"][0]["status"], "revised")
        self.assertEqual(self.device(self.customer).get(self.inbox).json()["unreadCount"], 2)

    def test_polling_and_read_receipts_work_without_a_channel_layer(self):
        with patch("chat.services.get_channel_layer", return_value=None):
            with self.assertLogs("chat.services", level="WARNING"):
                order = Order.objects.create(user=self.customer, total_amount=100)
                order.status = "cancelled"
                order.payment_status = "cancelled"
                order.save()
            for user, expected in [(self.admin, 2), (self.customer, 1)]:
                first, second = self.device(user), self.device(user)
                history = first.get(self.inbox).json()
                self.assertEqual(history["unreadCount"], expected)
                self.assertEqual(history["items"][0]["key"], "status-cancelled")
                response = first.post(self.inbox + "read/", {"through": history["items"][0]["id"]}, format="json")
                self.assertEqual(response.status_code, 204)
                self.assertEqual(second.get(self.inbox).json()["unreadCount"], 0)

    def test_related_saves_produce_one_entry_per_committed_change(self):
        order = Order.objects.create(user=self.customer, total_amount=100)
        quote = Quotation.objects.create(order=order, status="draft", amount=120)
        self.assertFalse(OrderNotification.objects.filter(recipient=self.customer).exists())
        with transaction.atomic():
            order.status = "awaiting_customer_response"
            order.save(update_fields=["status"])
            quote.status = "pending"
            quote.save(update_fields=["status"])
        with transaction.atomic():
            quote.status = "accepted"
            quote.save(update_fields=["status"])
            order.status = "awaiting_downpayment"
            order.save(update_fields=["status"])
        with transaction.atomic():
            Payment.objects.create(order=order, amount=40, status="partial")
            order.payment_status = "partial"
            order.status = "processing"
            order.save(update_fields=["payment_status", "status"])
        history = self.device(self.customer).get(self.inbox).json()
        self.assertEqual([row["status"] for row in history["items"]],
                         ["processing", "partial", "accepted", "published"])

    def setUp(self):
        self.customer = User.objects.create(username="customer")
        self.admin = User.objects.create(username="admin", is_staff=True)
        self.other = User.objects.create(username="other")

    async def connect(self, user):
        token = AccessToken.for_user(user)
        socket = WebsocketCommunicator(application, f"/ws/orders/status/?token={token}")
        connected, _ = await socket.connect()
        self.assertTrue(connected)
        return socket

    async def test_read_refreshes_only_the_readers_devices(self):
        order = await Order.objects.acreate(user=self.customer, total_amount=100)
        order.status = "processing"
        await order.asave(update_fields=["status"])
        for user, observer in [(self.admin, self.customer), (self.customer, self.admin)]:
            first = await self.connect(user)
            second = await self.connect(user)
            other = await self.connect(observer)
            try:
                latest = await OrderNotification.objects.filter(recipient=user).alatest("pk")
                client = self.device(user)
                response = await database_sync_to_async(client.post)(
                    self.inbox + "read/", {"through": latest.pk}, format="json"
                )
                self.assertEqual(response.status_code, 204)
                for socket in (first, second):
                    self.assertEqual(await socket.receive_json_from(), {"type": "notifications_read"})
                self.assertTrue(await other.receive_nothing())
                history = await database_sync_to_async(self.device(user).get)(self.inbox)
                self.assertEqual(history.json()["unreadCount"], 0)
            finally:
                for socket in (first, second, other):
                    await socket.disconnect()

    async def test_creation_and_updates_reach_only_their_recipients(self):
        admin = await self.connect(self.admin)
        customer = await self.connect(self.customer)
        other = await self.connect(self.other)
        try:
            order = await Order.objects.acreate(user=self.customer, total_amount=100)
            event = await admin.receive_json_from()
            self.assertEqual(event["type"], "order_created")
            self.assertEqual(event["order_id"], order.pk)
            self.assertTrue(await customer.receive_nothing())

            order.status = "ready_for_delivery"
            await order.asave(update_fields=["status"])
            for socket in (admin, customer):
                event = await socket.receive_json_from()
                self.assertEqual(event["type"], "order_status")
                self.assertEqual(event["status"], "ready_for_delivery")

            quote = await Quotation.objects.acreate(order=order, status="draft", amount=100)
            self.assertTrue(await customer.receive_nothing())
            quote.status = "pending"
            await quote.asave(update_fields=["status"])
            await Payment.objects.acreate(order=order, amount=40, status="partial")
            await OrderDeliveryChangeRequest.objects.acreate(
                order=order, requested_by=self.customer, original_details={}, requested_details={},
            )
            for socket in (admin, customer):
                for field, value in (("quote_status", "pending"), ("latest_payment_status", "partial"),
                                     ("change_status", "pending")):
                    event = await socket.receive_json_from()
                    self.assertEqual(event["snapshot"][field], value)
            self.assertTrue(await other.receive_nothing())
        finally:
            for socket in (admin, customer, other):
                await socket.disconnect()

    async def test_rolled_back_order_never_announced(self):
        @database_sync_to_async
        def cancel_write():
            with transaction.atomic():
                Order.objects.create(user=self.customer, total_amount=0, is_uploaded_cake=True)
                transaction.set_rollback(True)

        admin = await self.connect(self.admin)
        try:
            await cancel_write()
            self.assertTrue(await admin.receive_nothing())
            self.assertFalse(await OrderNotification.objects.aexists())
        finally:
            await admin.disconnect()
