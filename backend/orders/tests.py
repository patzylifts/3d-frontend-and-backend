from decimal import Decimal
from datetime import date, time, timedelta

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from store.models import Order
from store.models import OrderItem
from chat.models import Quotation, QuotationLine, Message
from orders.serializers import OrderSerializer


class AdminPaidOrderCancellationTests(APITestCase):
    def setUp(self):
        admin = User.objects.create_superuser(
            username="order-admin",
            email="order-admin@example.com",
            password="password123",
        )
        self.client.force_authenticate(user=admin)

    def test_processing_orders_with_confirmed_payment_cannot_be_cancelled(self):
        for payment_status in ["partial", "paid"]:
            with self.subTest(payment_status=payment_status):
                order = Order.objects.create(
                    total_amount=Decimal("100.00"),
                    status="processing",
                    payment_status=payment_status,
                )

                response = self.client.patch(
                    f"/api/orders/admin/orders/{order.id}/update-status/",
                    {"status": "cancelled"},
                    format="json",
                )

                self.assertEqual(response.status_code, 409)
                order.refresh_from_db()
                self.assertEqual(order.status, "processing")
                self.assertEqual(order.payment_status, payment_status)


class StructuredQuotationTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(username="quote-admin", email="quote-admin@example.com", password="test-password")
        self.customer = User.objects.create_user(username="quote-customer", password="test-password")
        self.order = Order.objects.create(user=self.customer, is_uploaded_cake=True, total_amount=Decimal("0.00"), status="pending_review")
        self.order_item = OrderItem.objects.create(order=self.order, quantity=1, price=Decimal("0.00"), customization={"uploaded_cake": True})
        self.endpoint = f"/api/orders/admin/orders/{self.order.pk}/quotation/"
        self.client.force_authenticate(self.admin)

    def test_draft_is_admin_only_and_publish_preserves_itemized_lines_without_quote_chat(self):
        draft_response = self.client.post(self.endpoint, {
            "action": "save_draft",
            "lines": [{"description": "Cake base", "reason": "Size and layers", "quantity": "1", "unit_price": "1200.00"}],
        }, format="json")
        self.assertEqual(draft_response.status_code, 200, draft_response.data)
        draft = Quotation.objects.get(order=self.order)
        self.assertEqual(draft.status, "draft")
        customer_view = OrderSerializer(self.order, context={"request": type("Request", (), {"user": self.customer})()}).data
        self.assertEqual(customer_view["quotations"], [])

        published_response = self.client.post(self.endpoint, {
            "action": "publish", "quotation_id": draft.pk,
            "lines": [
                {"description": "Cake base", "reason": "Size and layers", "quantity": "1", "unit_price": "1200.00"},
                {"description": "Decoration", "reason": "Handmade finishing", "quantity": "2", "unit_price": "150.00"},
            ],
        }, format="json")
        self.assertEqual(published_response.status_code, 200, published_response.data)
        draft.refresh_from_db()
        self.order.refresh_from_db()
        self.assertEqual(draft.status, "pending")
        self.assertEqual(draft.amount, Decimal("1500.00"))
        self.assertEqual(self.order.quoted_price, Decimal("1500.00"))
        self.assertEqual(Message.objects.filter(conversation__order=self.order, content__icontains="Cake base").count(), 0)
        customer_view = OrderSerializer(self.order, context={"request": type("Request", (), {"user": self.customer})()}).data
        self.assertEqual(len(customer_view["quotations"]), 1)
        self.assertEqual(len(customer_view["quotations"][0]["lines"]), 2)

    def test_customer_acceptance_uses_published_total_and_existing_downpayment_flow(self):
        quote = Quotation.objects.create(order=self.order, created_by=self.admin, amount=Decimal("975.00"), status="pending")
        QuotationLine.objects.create(quotation=quote, description="Cake and finish", quantity=1, unit_price=Decimal("975.00"))
        self.order.status = "awaiting_customer_response"
        self.order.quoted_price = quote.amount
        self.order.save(update_fields=["status", "quoted_price"])
        self.client.force_authenticate(self.customer)
        response = self.client.post(f"/api/orders/{self.order.pk}/accept-quotation/")
        self.assertEqual(response.status_code, 200, response.data)
        self.order.refresh_from_db()
        self.assertEqual(self.order.status, "awaiting_downpayment")
        self.assertEqual(self.order.total_amount, Decimal("975.00"))
        self.order_item.refresh_from_db()
        self.assertEqual(self.order_item.price, Decimal("975.00"))

    def test_acceptance_selects_latest_revision_when_multiple_pending_rows_exist(self):
        older = Quotation.objects.create(order=self.order, created_by=self.admin, amount=Decimal("700.00"), status="pending", revision_number=1)
        latest = Quotation.objects.create(order=self.order, created_by=self.admin, amount=Decimal("975.00"), status="pending", revision_number=2)
        self.order.status = "awaiting_customer_response"
        self.order.save(update_fields=["status"])
        self.client.force_authenticate(self.customer)

        response = self.client.post(f"/api/orders/{self.order.pk}/accept-quotation/")

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["quotation"]["id"], latest.pk)
        older.refresh_from_db()
        self.assertEqual(older.status, "replaced")
        self.order.refresh_from_db()
        self.assertEqual(self.order.total_amount, Decimal("975.00"))

    def test_customer_can_decline_current_quotation_and_order_returns_to_admin_review(self):
        quote = Quotation.objects.create(order=self.order, created_by=self.admin, amount=Decimal("975.00"), status="pending", revision_number=1)
        self.order.status = "awaiting_customer_response"
        self.order.save(update_fields=["status"])
        self.client.force_authenticate(self.customer)

        response = self.client.post(f"/api/orders/{self.order.pk}/reject-quotation/", {"quotation_id": quote.pk}, format="json")

        self.assertEqual(response.status_code, 200, response.data)
        quote.refresh_from_db()
        self.order.refresh_from_db()
        self.assertEqual(quote.status, "rejected")
        self.assertEqual(self.order.status, "pending_review")
        system_message = Message.objects.get(conversation__order=self.order, metadata__event="quotation_rejected")
        self.assertTrue(system_message.read_by_customer)
        self.assertFalse(system_message.read_by_admin)

    def test_customer_cannot_decline_an_outdated_revision(self):
        older = Quotation.objects.create(order=self.order, created_by=self.admin, amount=Decimal("700.00"), status="pending", revision_number=1)
        newer = Quotation.objects.create(order=self.order, created_by=self.admin, amount=Decimal("975.00"), status="pending", revision_number=2)
        self.order.status = "awaiting_customer_response"
        self.order.save(update_fields=["status"])
        self.client.force_authenticate(self.customer)

        response = self.client.post(f"/api/orders/{self.order.pk}/reject-quotation/", {"quotation_id": older.pk}, format="json")

        self.assertEqual(response.status_code, 409)
        older.refresh_from_db()
        newer.refresh_from_db()
        self.assertEqual(older.status, "pending")
        self.assertEqual(newer.status, "pending")


class AdminDashboardStatusFilterTests(APITestCase):
    endpoint = "/api/orders/admin/dashboard/"

    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_superuser(
            username="dashboard-admin",
            email="dashboard-admin@example.com",
            password="password123",
        )

    def setUp(self):
        self.client.force_authenticate(user=self.admin)
        self.today = date.today()

    def create_order(self, status, **kwargs):
        values = {
            "status": status,
            "total_amount": Decimal("100.00"),
            "full_name": "Scheduled Customer",
            "delivery_date": self.today + timedelta(days=1),
            "delivery_time": time(10, 30),
        }
        values.update(kwargs)
        return Order.objects.create(**values)

    def dashboard(self, **params):
        response = self.client.get(self.endpoint, params)
        self.assertEqual(response.status_code, 200)
        return response.data

    def queue_ids(self, data):
        return [order["id"] for order in data["all_upcoming_orders"]]

    def test_status_filters_find_matching_orders_beyond_the_default_page(self):
        for _ in range(9):
            self.create_order("processing")
        pending = self.create_order(
            "pending_review", delivery_date=self.today + timedelta(days=2)
        )
        awaiting = self.create_order(
            "awaiting_downpayment", delivery_date=self.today + timedelta(days=3)
        )

        self.assertEqual(self.queue_ids(self.dashboard(page=2)), [pending.id, awaiting.id])
        for status, order in [
            ("pending_review", pending),
            ("awaiting_downpayment", awaiting),
        ]:
            with self.subTest(status=status):
                data = self.dashboard(status=status)
                self.assertEqual(self.queue_ids(data), [order.id])
                self.assertEqual(data["all_upcoming_total"], 1)

    def test_completed_filter_includes_delivered_and_legacy_completed_orders(self):
        delivered = self.create_order("delivered")
        completed = self.create_order("completed")
        self.create_order("processing")

        data = self.dashboard(status="completed")

        self.assertCountEqual(self.queue_ids(data), [delivered.id, completed.id])
        self.assertEqual(data["all_upcoming_total"], 2)
        self.assertEqual(
            {order["status"] for order in data["all_upcoming_orders"]},
            {"delivered", "completed"},
        )

    def test_filtered_pagination_counts_matches_and_clamps_page_numbers(self):
        self.create_order("processing")
        pending = [
            self.create_order(
                "pending_review", delivery_date=self.today + timedelta(days=i + 2)
            )
            for i in range(7)
        ]

        middle = self.dashboard(status="pending_review", per_page=3, page=2)
        self.assertEqual(self.queue_ids(middle), [order.id for order in pending[3:6]])
        self.assertEqual(middle["all_upcoming_total"], 7)
        self.assertEqual(middle["all_upcoming_total_pages"], 3)
        self.assertEqual(middle["all_upcoming_page"], 2)
        self.assertTrue(middle["all_upcoming_has_prev"])
        self.assertTrue(middle["all_upcoming_has_next"])

        last = self.dashboard(status="pending_review", per_page=3, page=999)
        self.assertEqual(self.queue_ids(last), [pending[-1].id])
        self.assertEqual(last["all_upcoming_page"], 3)
        self.assertFalse(last["all_upcoming_has_next"])

        first = self.dashboard(status="pending_review", per_page=3, page=0)
        self.assertEqual(self.queue_ids(first), [order.id for order in pending[:3]])
        self.assertEqual(first["all_upcoming_page"], 1)
        self.assertFalse(first["all_upcoming_has_prev"])

    def test_default_all_and_overdue_filters_keep_terminal_orders_out_of_active_queue(self):
        overdue = self.create_order(
            "pending_review", delivery_date=self.today - timedelta(days=1)
        )
        scheduled = self.create_order("awaiting_downpayment")
        for status in ["delivered", "completed", "cancelled", "rejected"]:
            self.create_order(status, delivery_date=self.today - timedelta(days=1))

        for params in [{}, {"status": "all"}]:
            with self.subTest(params=params):
                self.assertCountEqual(
                    self.queue_ids(self.dashboard(**params)),
                    [overdue.id, scheduled.id],
                )
        self.assertEqual(self.queue_ids(self.dashboard(status="overdue")), [overdue.id])
        self.assertEqual(
            self.queue_ids(self.dashboard(status="awaiting_downpayment")),
            [scheduled.id],
        )
        self.assertCountEqual(
            self.queue_ids(self.dashboard(status="all")),
            [overdue.id, scheduled.id],
        )

    def test_per_page_uses_requested_size_with_supported_bounds(self):
        for _ in range(101):
            self.create_order("pending_review")

        self.assertEqual(len(self.queue_ids(self.dashboard())), 9)
        self.assertEqual(len(self.queue_ids(self.dashboard(per_page=10))), 10)
        self.assertEqual(len(self.queue_ids(self.dashboard(per_page=0))), 1)
        self.assertEqual(len(self.queue_ids(self.dashboard(per_page=1000))), 100)

    def test_filters_preserve_order_details_global_stats_and_upcoming_widget(self):
        self.create_order("pending_review")
        awaiting = self.create_order(
            "awaiting_downpayment", full_name="Awaiting Customer"
        )
        self.create_order("delivered", payment_status="paid")
        baseline = self.dashboard()

        filtered = self.dashboard(status="awaiting_downpayment")
        order = filtered["all_upcoming_orders"][0]
        self.assertEqual(order["id"], awaiting.id)
        self.assertEqual(order["full_name"], "Awaiting Customer")
        self.assertEqual(order["delivery_date"], awaiting.delivery_date.isoformat())
        self.assertEqual(order["delivery_time"], "10:30:00")
        self.assertEqual(order["status"], "awaiting_downpayment")
        self.assertEqual(order["total_amount"], "100.00")
        self.assertIn("items", order)
        self.assertIn("payments", order)
        self.assertIn("status_history", order)

        for key in [
            "total_orders", "pending_review", "awaiting_downpayment", "completed",
            "total_revenue", "status_breakdown", "upcoming_orders",
        ]:
            with self.subTest(key=key):
                self.assertEqual(filtered[key], baseline[key])
