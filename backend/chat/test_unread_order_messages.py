from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from store.models import Order
from .models import Message


class PerOrderUnreadMessageTests(APITestCase):
    unread_url = "/api/chat/unread/orders/"

    def setUp(self):
        self.customer = User.objects.create_user(username="unread-customer", password="test-password")
        self.admin = User.objects.create_superuser(username="unread-admin", email="unread-admin@example.com", password="test-password")
        self.first_order = Order.objects.create(user=self.customer, total_amount="20.00")
        self.second_order = Order.objects.create(user=self.customer, total_amount="30.00")

    def add_message(self, order, *, sender, sender_type, read_by_customer=False, read_by_admin=False):
        return Message.objects.create(
            conversation=order.conversation,
            sender=sender,
            sender_type=sender_type,
            content="Message",
            read_by_customer=read_by_customer,
            read_by_admin=read_by_admin,
        )

    def counts(self):
        response = self.client.get(self.unread_url)
        self.assertEqual(response.status_code, 200)
        return {row["order"]: row["unread"] for row in response.data}

    def test_unread_counts_are_persistent_per_order_and_independent_by_recipient(self):
        self.add_message(self.first_order, sender=self.admin, sender_type="admin")
        self.add_message(self.second_order, sender=self.admin, sender_type="admin")
        self.client.force_authenticate(self.customer)
        self.assertEqual(self.counts(), {self.first_order.pk: 1, self.second_order.pk: 1})

        self.client.post(f"/api/chat/orders/{self.first_order.pk}/read/")
        self.assertEqual(self.counts(), {self.first_order.pk: 0, self.second_order.pk: 1})

        self.client.force_authenticate(self.admin)
        self.assertEqual(self.counts(), {self.first_order.pk: 0, self.second_order.pk: 0})

    def test_current_users_own_messages_do_not_count_as_unread(self):
        self.add_message(self.first_order, sender=self.customer, sender_type="customer")
        self.add_message(self.second_order, sender=self.admin, sender_type="admin")

        self.client.force_authenticate(self.customer)
        self.assertEqual(self.counts(), {self.first_order.pk: 0, self.second_order.pk: 1})

        self.client.force_authenticate(self.admin)
        self.assertEqual(self.counts(), {self.first_order.pk: 1, self.second_order.pk: 0})

    def test_read_receipt_clears_only_the_authenticated_roles_unread_flag(self):
        message = self.add_message(self.first_order, sender=self.admin, sender_type="admin")
        self.client.force_authenticate(self.customer)
        self.client.post(f"/api/chat/orders/{self.first_order.pk}/read/")
        message.refresh_from_db()
        self.assertTrue(message.read_by_customer)
        self.assertFalse(message.read_by_admin)

