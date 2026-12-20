"""Order-specific inventory snapshots for 3D and reference-image cakes."""

from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from .builder_recipes import calculate_builder_inventory_requirements
from .models import (
    BuilderRecipePreset,
    InventoryItem,
    OrderItemInventoryRequirement,
    OrderItemInventoryStatus,
)


@transaction.atomic
def create_builder_order_inventory_status(order_item):
    # Recipe edits lock their preset row; lock presets in the same deterministic
    # order here so a checkout snapshot observes one committed recipe version.
    list(BuilderRecipePreset.objects.select_for_update().order_by("pk").values_list("pk", flat=True))
    result = calculate_builder_inventory_requirements(order_item.customization or {})
    inventory_ids = sorted(row["inventory_item_id"] for row in result["requirements"])
    items = {
        item.pk: item
        for item in InventoryItem.objects.select_for_update().filter(pk__in=inventory_ids).order_by("pk")
    }
    for requirement in result["requirements"]:
        item = items[requirement["inventory_item_id"]]
        per_unit = requirement["required_quantity_total"]
        OrderItemInventoryRequirement.objects.create(
            order_item=order_item,
            inventory_item=item,
            inventory_item_name=requirement["inventory_item_name"],
            measurement_unit=requirement["measurement_unit"],
            quantity_per_product_unit=per_unit,
            ordered_product_quantity=order_item.quantity,
            required_quantity_total=per_unit * order_item.quantity,
        )
    return OrderItemInventoryStatus.objects.create(
        order_item=order_item,
        state=(
            OrderItemInventoryStatus.State.READY_FOR_REVIEW
            if result["complete"]
            else OrderItemInventoryStatus.State.NEEDS_SETUP
        ),
        source="builder",
        missing_presets=result["missing_presets"],
    )


@transaction.atomic
def create_reference_order_inventory_status(order_item):
    return OrderItemInventoryStatus.objects.create(
        order_item=order_item,
        state=OrderItemInventoryStatus.State.NEEDS_SETUP,
        source="reference_image",
        missing_presets=["Add and finalize the actual ingredients and materials for this reference-image cake."],
    )


def custom_order_inventory_readiness(order):
    messages = []
    for order_item in order.items.filter(product__isnull=True).exclude(customization__isnull=True):
        try:
            status_row = order_item.inventory_status
        except OrderItemInventoryStatus.DoesNotExist:
            messages.append(f"Custom order item {order_item.pk} has no finalized inventory requirements.")
            continue
        if status_row.state not in {
            OrderItemInventoryStatus.State.FINALIZED,
            OrderItemInventoryStatus.State.NO_CONSUMPTION,
        }:
            messages.append(
                f"Custom order item {order_item.pk} inventory requirements are {status_row.get_state_display().lower()}."
            )
    return messages


@transaction.atomic
def save_custom_order_inventory_requirements(*, order, order_item, payload, actor):
    order = order.__class__.objects.select_for_update().get(pk=order.pk)
    if order.status in {"processing", "ready_for_delivery", "out_for_delivery", "delivered", "cancelled", "rejected"}:
        raise ValueError("Inventory requirements cannot be edited after production begins or the order is closed.")
    order_item = order.items.select_for_update().filter(
        pk=order_item.pk,
        product__isnull=True,
    ).first()
    if order_item is None:
        raise ValueError("This order item is not a custom cake order item.")

    rows = payload.get("requirements")
    if not isinstance(rows, list):
        raise ValueError("Requirements must be a list.")
    no_consumption = payload.get("no_consumption", False)
    finalize = payload.get("finalize", False)
    if not isinstance(no_consumption, bool) or not isinstance(finalize, bool):
        raise ValueError("no_consumption and finalize must be boolean values.")
    if no_consumption and rows:
        raise ValueError("Remove all inventory requirements before marking no consumption.")
    if finalize and not rows and not no_consumption:
        raise ValueError("Add at least one requirement or explicitly confirm no inventory consumption.")

    parsed = []
    seen = set()
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("Each inventory requirement must be an object.")
        try:
            item_id = int(row["inventory_item"])
            quantity = Decimal(str(row["quantity_per_product_unit"]))
        except (KeyError, TypeError, ValueError, ArithmeticError):
            raise ValueError("Each requirement needs an inventory item and a valid quantity.")
        if item_id in seen:
            raise ValueError("An inventory item can only be listed once per order item.")
        if not quantity.is_finite() or quantity <= 0:
            raise ValueError("Required quantities must be greater than zero.")
        item = InventoryItem.objects.filter(pk=item_id).first()
        if item is None:
            raise ValueError(f"Inventory item {item_id} was not found.")
        if not item.is_active and not order_item.inventory_requirement_snapshots.filter(inventory_item=item).exists():
            raise ValueError(f"{item.name} is inactive and cannot be newly assigned.")
        seen.add(item_id)
        parsed.append((item, quantity))

    locked_items = {
        item.pk: item
        for item in InventoryItem.objects.select_for_update()
        .filter(pk__in=sorted(seen))
        .order_by("pk")
    }
    parsed = [(locked_items[item.pk], quantity) for item, quantity in parsed]

    status_row, _ = OrderItemInventoryStatus.objects.select_for_update().get_or_create(
        order_item=order_item,
        defaults={"source": "reference_image" if (order_item.customization or {}).get("uploaded_cake") else "builder"},
    )
    order_item.inventory_requirement_snapshots.all().delete()
    for item, per_unit in parsed:
        OrderItemInventoryRequirement.objects.create(
            order_item=order_item,
            inventory_item=item,
            inventory_item_name=item.name,
            measurement_unit=item.unit,
            quantity_per_product_unit=per_unit,
            ordered_product_quantity=order_item.quantity,
            required_quantity_total=per_unit * order_item.quantity,
        )
    status_row.state = (
        OrderItemInventoryStatus.State.NO_CONSUMPTION
        if no_consumption
        else OrderItemInventoryStatus.State.FINALIZED
        if finalize
        else OrderItemInventoryStatus.State.READY_FOR_REVIEW
        if parsed
        else OrderItemInventoryStatus.State.NEEDS_SETUP
    )
    status_row.missing_presets = []
    status_row.admin_note = str(payload.get("admin_note") or "").strip()
    status_row.updated_by = actor
    status_row.finalized_at = timezone.now() if finalize or no_consumption else None
    status_row.save()
    return status_row
