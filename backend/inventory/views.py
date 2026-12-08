from django.db.models import Count, Q
from django.db.models.deletion import ProtectedError
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from .models import InventoryItem, InventoryTransaction, LowStockAlert, LowStockNotificationSettings
from .serializers import (
    InventoryAdjustmentSerializer,
    InventoryItemSerializer,
    InventoryTransactionSerializer,
    LowStockAlertSerializer,
    LowStockNotificationSettingsSerializer,
)
from .services import (
    InventoryItemDeletionError,
    adjust_inventory,
    create_inventory_item,
    delete_unused_inventory_item,
    retry_low_stock_alert,
)


def inventory_items_with_reference_counts():
    return InventoryItem.objects.annotate(
        transaction_count=Count("transactions", distinct=True),
        recipe_reference_count=Count("product_requirements", distinct=True),
        order_snapshot_count=Count("order_requirement_snapshots", distinct=True),
    )


@api_view(["GET", "POST"])
@permission_classes([IsAdminUser])
def inventory_items(request):
    if request.method == "GET":
        items = inventory_items_with_reference_counts()
        category = request.query_params.get("category")
        if category:
            items = items.filter(category=category)
        search = request.query_params.get("search", "").strip()
        if search:
            items = items.filter(Q(name__icontains=search))
        return Response(InventoryItemSerializer(items, many=True).data)

    serializer = InventoryItemSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    item = create_inventory_item(
        validated_data=serializer.validated_data,
        actor=request.user,
    )
    item = inventory_items_with_reference_counts().get(pk=item.pk)
    return Response(
        InventoryItemSerializer(item).data,
        status=status.HTTP_201_CREATED,
    )


@api_view(["GET", "PATCH", "DELETE"])
@permission_classes([IsAdminUser])
def inventory_item_detail(request, item_id):
    item = get_object_or_404(inventory_items_with_reference_counts(), pk=item_id)

    if request.method == "GET":
        return Response(InventoryItemSerializer(item).data)

    if request.method == "PATCH":
        serializer = InventoryItemSerializer(item, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(InventoryItemSerializer(item).data)

    try:
        delete_unused_inventory_item(item_id=item_id)
    except InventoryItemDeletionError as exc:
        state = exc.state
        return Response(
            {
                "error": state["deletion_block_reason"],
                "transaction_count": state["transaction_count"],
                "recipe_reference_count": state["recipe_reference_count"],
                "order_snapshot_count": state["order_snapshot_count"],
            },
            status=status.HTTP_409_CONFLICT,
        )
    except ProtectedError:
        # The database relation remains the final safeguard if another
        # referencing row is created while deletion is in progress.
        return Response(
            {"error": "This inventory item gained a history or reference and cannot be deleted. Deactivate it instead."},
            status=status.HTTP_409_CONFLICT,
        )
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(["POST"])
@permission_classes([IsAdminUser])
def adjust_inventory_item(request, item_id):
    item = get_object_or_404(InventoryItem, pk=item_id)
    serializer = InventoryAdjustmentSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        item, history = adjust_inventory(
            item_id=item.id,
            actor=request.user,
            **serializer.validated_data,
        )
    except ValueError as exc:
        return Response({"error": str(exc)}, status=status.HTTP_409_CONFLICT)
    return Response(
        {
            "item": InventoryItemSerializer(item).data,
            "transaction": InventoryTransactionSerializer(history).data,
        }
    )


@api_view(["GET"])
@permission_classes([IsAdminUser])
def inventory_transactions(request):
    transactions = InventoryTransaction.objects.select_related(
        "inventory_item", "actor"
    )
    item_id = request.query_params.get("inventory_item")
    if item_id:
        transactions = transactions.filter(inventory_item_id=item_id)
    return Response(InventoryTransactionSerializer(transactions, many=True).data)


@api_view(["GET", "PATCH"])
@permission_classes([IsAdminUser])
def low_stock_notification_settings(request):
    settings_row = get_object_or_404(LowStockNotificationSettings, pk=1)
    if request.method == "GET":
        return Response(LowStockNotificationSettingsSerializer(settings_row).data)
    serializer = LowStockNotificationSettingsSerializer(
        settings_row, data=request.data, partial=True
    )
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)


@api_view(["GET"])
@permission_classes([IsAdminUser])
def low_stock_alerts(request):
    alerts = LowStockAlert.objects.select_related("inventory_item")
    return Response(LowStockAlertSerializer(alerts[:100], many=True).data)


@api_view(["POST"])
@permission_classes([IsAdminUser])
def retry_low_stock_alert_view(request, alert_id):
    alert = get_object_or_404(LowStockAlert, pk=alert_id)
    retry_low_stock_alert(alert.pk)
    alert.refresh_from_db()
    return Response(LowStockAlertSerializer(alert).data)
