from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator
from django.contrib.auth.models import User
from django.db import transaction
from django.test import TransactionTestCase, override_settings
from rest_framework_simplejwt.tokens import AccessToken

from backend.asgi import application
from orders.models import OrderDeliveryChangeRequest
from payments.models import Payment
from store.models import Order
from .models import Quotation


@override_settings(CHANNEL_LAYERS={"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}})
class OrderNotificationTests(TransactionTestCase):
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
        finally:
            await admin.disconnect()
