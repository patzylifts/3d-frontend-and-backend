from decimal import Decimal
from unittest.mock import Mock, patch

from django.contrib.auth.models import User
from django.test import override_settings
from django.urls import reverse
from rest_framework.test import APITestCase

from payments.models import Payment
from store.models import Order


class CheckoutRedirectTests(APITestCase):
    def setUp(self):
        self.customer = User.objects.create_user(
            username="payment-customer",
            email="payment-customer@example.com",
            password="test-password",
        )
        self.order = Order.objects.create(
            user=self.customer,
            full_name="Payment Customer",
            total_amount=Decimal("100.00"),
            status="awaiting_downpayment",
        )
        self.client.force_authenticate(user=self.customer)

    def _mock_paymongo_response(self):
        response = Mock()
        response.status_code = 200
        response.ok = True
        response.text = ""
        response.json.return_value = {
            "data": {
                "id": "cs_test_mock",
                "attributes": {
                    "checkout_url": "https://checkout.example.test/session",
                },
            },
        }
        return response

    def _create_checkout_and_get_attributes(self):
        with patch("payments.views.requests.post") as paymongo_post:
            paymongo_post.return_value = self._mock_paymongo_response()
            response = self.client.post(
                f"/api/payments/{self.order.pk}/checkout/",
                {"amount": "50.00", "tip": "3.00"},
                format="json",
            )

        self.assertEqual(response.status_code, 200, response.data)
        payload = paymongo_post.call_args.kwargs["json"]
        return payload["data"]["attributes"]

    @override_settings(
        PAYMONGO_SECRET_KEY="mock-secret",
        PAYMONGO_REDIRECT_BASE_URL="https://spc-local.ngrok-free.app/",
        FRONTEND_BASE_URL="http://localhost:5173",
    )
    def test_configured_public_base_uses_backend_return_urls(self):
        attributes = self._create_checkout_and_get_attributes()

        self.assertEqual(
            attributes["success_url"],
            f"https://spc-local.ngrok-free.app/api/payments/"
            f"{self.order.pk}/return/success/",
        )
        self.assertEqual(
            attributes["cancel_url"],
            f"https://spc-local.ngrok-free.app/api/payments/"
            f"{self.order.pk}/return/cancel/",
        )

    @override_settings(
        PAYMONGO_SECRET_KEY="mock-secret",
        PAYMONGO_REDIRECT_BASE_URL="",
        FRONTEND_BASE_URL="http://localhost:5173/",
    )
    def test_empty_public_base_preserves_frontend_redirect_urls(self):
        attributes = self._create_checkout_and_get_attributes()

        self.assertEqual(
            attributes["success_url"],
            f"http://localhost:5173/orders/{self.order.pk}?checkout=returned",
        )
        self.assertEqual(
            attributes["cancel_url"],
            f"http://localhost:5173/orders/{self.order.pk}?checkout=cancelled",
        )

    @override_settings(FRONTEND_BASE_URL="http://localhost:5173/")
    def test_success_return_redirects_to_customer_order_page_without_state_changes(self):
        self.order.status = "processing"
        self.order.payment_status = "partial"
        self.order.save(update_fields=["status", "payment_status"])
        payment = Payment.objects.create(
            order=self.order,
            user=self.customer,
            amount=Decimal("50.00"),
            status="partial",
        )

        response = self.client.get(
            reverse("checkout-success-return", args=[self.order.pk]),
            {"next": "https://attacker.example.test/"},
        )

        self.assertEqual(response.status_code, 302)
        self.assertEqual(
            response["Location"],
            f"http://localhost:5173/orders/{self.order.pk}?checkout=returned",
        )
        self.order.refresh_from_db()
        payment.refresh_from_db()
        self.assertEqual(self.order.status, "processing")
        self.assertEqual(self.order.payment_status, "partial")
        self.assertEqual(payment.status, "partial")

    @override_settings(FRONTEND_BASE_URL="http://localhost:5173")
    def test_cancellation_return_redirects_to_customer_order_page_without_state_changes(self):
        payment = Payment.objects.create(
            order=self.order,
            user=self.customer,
            amount=Decimal("50.00"),
            status="pending",
        )

        response = self.client.get(
            reverse("checkout-cancel-return", args=[self.order.pk])
        )

        self.assertEqual(response.status_code, 302)
        self.assertEqual(
            response["Location"],
            f"http://localhost:5173/orders/{self.order.pk}?checkout=cancelled",
        )
        self.order.refresh_from_db()
        payment.refresh_from_db()
        self.assertEqual(self.order.status, "awaiting_downpayment")
        self.assertEqual(self.order.payment_status, "pending")
        self.assertEqual(payment.status, "pending")

    def test_invalid_or_missing_order_identifiers_return_404(self):
        responses = [
            self.client.get("/api/payments/999999/return/success/"),
            self.client.get("/api/payments/not-an-id/return/cancel/"),
            self.client.get("/api/payments/return/success/"),
        ]

        for response in responses:
            with self.subTest(path=response.request["PATH_INFO"]):
                self.assertEqual(response.status_code, 404)
