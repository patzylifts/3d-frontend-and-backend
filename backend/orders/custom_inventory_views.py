from decimal import Decimal

from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from inventory.custom_orders import save_custom_order_inventory_requirements
from inventory.models import OrderItemInventoryRequirement, OrderItemInventoryStatus
from store.models import Order, OrderItem


class OrderInventoryRequirementInputSerializer(serializers.Serializer):
    inventory_item = serializers.IntegerField(min_value=1)
    quantity_per_product_unit = serializers.DecimalField(
        max_digits=14, decimal_places=3, min_value=Decimal("0.001")
    )


class CustomOrderInventoryInputSerializer(serializers.Serializer):
    requirements = OrderInventoryRequirementInputSerializer(many=True)
    finalize = serializers.BooleanField(required=False, default=False)
    no_consumption = serializers.BooleanField(required=False, default=False)
    admin_note = serializers.CharField(required=False, allow_blank=True, max_length=2000)


def serialize_custom_order_inventory(order_item):
    status_row = getattr(order_item, "inventory_status", None)
    snapshots = order_item.inventory_requirement_snapshots.select_related("inventory_item")
    return {
        "order_item_id": order_item.pk,
        "order_item_name": str(order_item),
        "quantity": order_item.quantity,
        "state": status_row.state if status_row else OrderItemInventoryStatus.State.NEEDS_SETUP,
        "source": status_row.source if status_row else "legacy_custom_order",
        "missing_presets": status_row.missing_presets if status_row else [
            "This older custom order has no saved inventory requirement review."
        ],
        "admin_note": status_row.admin_note if status_row else "",
        "requirements": [
            {
                "id": row.pk,
                "inventory_item": row.inventory_item_id,
                "inventory_item_name": row.inventory_item_name,
                "measurement_unit": row.measurement_unit,
                "is_active": row.inventory_item.is_active,
                "quantity_per_product_unit": str(row.quantity_per_product_unit),
                "ordered_product_quantity": row.ordered_product_quantity,
                "required_quantity_total": str(row.required_quantity_total),
            }
            for row in snapshots
        ],
    }


@api_view(["GET", "PUT"])
@permission_classes([IsAdminUser])
def custom_order_inventory_requirements(request, order_id, order_item_id):
    order = get_object_or_404(Order, pk=order_id)
    order_item = get_object_or_404(
        OrderItem.objects.select_related("inventory_status").filter(order=order),
        pk=order_item_id,
        product__isnull=True,
    )
    if request.method == "GET":
        return Response(serialize_custom_order_inventory(order_item))

    serializer = CustomOrderInventoryInputSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        save_custom_order_inventory_requirements(
            order=order,
            order_item=order_item,
            payload=serializer.validated_data,
            actor=request.user,
        )
    except ValueError as exc:
        return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    order_item = OrderItem.objects.select_related("inventory_status").get(pk=order_item_id)
    return Response(serialize_custom_order_inventory(order_item))
