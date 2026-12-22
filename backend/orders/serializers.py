# orders/serializers.py
from django.db.models import OuterRef, Subquery
from rest_framework import serializers
from chat.models import Quotation
from payments.models import Payment
from payments.serializers import PaymentSerializer
from store.models import Order, OrderItem, Product
from .models import ( OrderStatusHistory, OrderDeliveryChangeRequest )
from .quotation_serializers import QuotationSerializer
        
def order_notification_snapshot(orders):
    """Read only notification fields from the caller's authorized orders in one query."""
    quote = Quotation.objects.filter(order_id=OuterRef("pk")).exclude(
        status="draft"
    ).order_by("-revision_number", "-pk")
    change = OrderDeliveryChangeRequest.objects.filter(order_id=OuterRef("pk")).order_by("-pk")
    payment = Payment.objects.filter(order_id=OuterRef("pk")).order_by("-pk")
    return orders.values(
        "id", "status", "rejection_reason", "payment_status", "delivery_date", "delivery_time",
        quote_id=Subquery(quote.values("id")[:1]),
        quote_revision=Subquery(quote.values("revision_number")[:1]),
        quote_status=Subquery(quote.values("status")[:1]),
        change_id=Subquery(change.values("id")[:1]),
        change_status=Subquery(change.values("status")[:1]),
        payment_id=Subquery(payment.values("id")[:1]),
        latest_payment_status=Subquery(payment.values("status")[:1]),
    )


class OrderItemSerializer(serializers.ModelSerializer):
    product_name = serializers.SerializerMethodField()
    product_price = serializers.DecimalField(source='product.price', max_digits=10, decimal_places=2, read_only=True)
    product_image = serializers.SerializerMethodField()
        
    class Meta:
        model = OrderItem
        fields = ['id', 'product', 'product_name', "product_image", 'product_price', 'quantity', 'price', 'customization', 'subtotal']

    def get_product_image(self, obj):
        if not obj.product:
            return None

        if not obj.product.image:
            return None

        return obj.product.image.url

    def get_product_name(self, obj):
        if obj.product:
            return obj.product.name
    
        if obj.customization:
            shape = obj.customization.get("shape", "")
            flavor = obj.customization.get("flavor", "")
            return f"Custom {shape} {flavor} Cake"
    
        return "Custom Cake"

class OrderStatusHistorySerializer(
    serializers.ModelSerializer
):
    class Meta:
        model = OrderStatusHistory
        fields = [
            "id",
            "status",
            "created_at",
        ]
        
class OrderDeliveryChangeRequestSerializer(serializers.ModelSerializer):

    requested_by_name = serializers.CharField(
        source="requested_by.username",
        read_only=True,
    )

    reviewed_by_name = serializers.SerializerMethodField()

    class Meta:
        model = OrderDeliveryChangeRequest

        fields = [
            "id",
            "order",
            "status",
            "original_details",
            "requested_details",
            "admin_note",
            "requested_by_name",
            "reviewed_by_name",
            "created_at",
            "reviewed_at",
        ]

        read_only_fields = fields

    def get_reviewed_by_name(self, obj):
        if obj.reviewed_by:
            return obj.reviewed_by.username

        return None

class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    user_name = serializers.CharField(source='user.username', read_only=True)
    customer_email = serializers.CharField(source='user.email', read_only=True)
    total_paid = serializers.SerializerMethodField()
    remaining_balance = serializers.SerializerMethodField()
    full_address = serializers.SerializerMethodField()
    formatted_phone = serializers.SerializerMethodField()
    payments = PaymentSerializer(many=True, read_only=True)
    quotations = serializers.SerializerMethodField()
    status_history = (
        OrderStatusHistorySerializer(
            many=True,
            read_only=True
        )
    )
    
    class Meta:
        model = Order
        fields = [
            'id', 'user', 'user_name', 'customer_email', 'created_at', 'full_name', 'phone', 'formatted_phone', 'street', 'city', 'province', 'postal_code', 'full_address', 'delivery_date', 'delivery_time', 'order_notes', 'total_amount', 'status', 'payment_status', 'total_paid', 'remaining_balance', 'items', 'rejection_reason', 'quoted_price', 'quotations', 'payments', "status_history", "region", "region_code", "province_code", "city_code", "barangay", "barangay_code", "delivery_change_requests",
        ]
        
    def get_total_paid(self, obj):
        return sum(
            p.amount
            for p in obj.payments.filter(status__in=["partial", "paid"])
        )
        
    def get_remaining_balance(self, obj):
        total_paid = sum(
            p.amount
            for p in obj.payments.filter(status__in=["partial", "paid"])
        )
        return max(0, obj.total_amount - total_paid)

    def get_quotations(self, obj):
        request = self.context.get("request")
        can_view_drafts = bool(request and getattr(request.user, "is_staff", False))
        quotations = obj.quotations.all().prefetch_related("lines")
        if not can_view_drafts:
            quotations = quotations.exclude(status="draft")
        return QuotationSerializer(quotations, many=True, context=self.context).data
    
    def get_full_address(self, obj):
        address_parts = [
            obj.street,
            obj.barangay,
            obj.city,
            obj.province,
            obj.region,
            obj.postal_code,
        ]

        address_parts = [
            part.strip()
            for part in address_parts
            if part and str(part).strip()
        ]

        return (
            ", ".join(address_parts)
            if address_parts
            else "No address provided"
        )
    
    def get_formatted_phone(self, obj):
        """Formats phone number nicely (e.g., 09123456789 -> 0912-345-6789)"""
        if not obj.phone:
            return "No phone provided"
        
        phone = str(obj.phone)
        if len(phone) == 11 and phone.startswith('09'):
            # Format: 0912-345-6789
            return f"{phone[:4]}-{phone[4:7]}-{phone[7:]}"
        return phone
    
    delivery_change_requests = OrderDeliveryChangeRequestSerializer(
        many=True,
        read_only=True,
    )

class CustomerOrderSerializer(serializers.ModelSerializer):
    class Meta:
        model = Order
        fields = ["id", "user", "user_name", "status", "payment_status", "total_amount", "created_at", "items"]
