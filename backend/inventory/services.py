from decimal import Decimal
from datetime import timedelta
import logging

from django.db import transaction
from django.utils import timezone
from store.models import Order
from utils.sms import send_sms

from .models import (
    InventoryItem,
    InventoryTransaction,
    LowStockAlert,
    LowStockNotificationSettings,
    OrderItemInventoryRequirement,
    ProductRequirement,
)

logger = logging.getLogger(__name__)
LOW_STOCK_SEND_TIMEOUT = timedelta(minutes=5)


class InventoryDeductionError(Exception):
    def __init__(self, message, *, status_code=409, item_name=None, required=None, available=None, unit=None):
        super().__init__(message)
        self.status_code = status_code
        self.item_name = item_name
        self.required = required
        self.available = available
        self.unit = unit


class InventoryItemDeletionError(Exception):
    def __init__(self, state):
        super().__init__(state["deletion_block_reason"])
        self.state = state


def inventory_item_deletion_state(item):
    """Check whether an unused item has only a removable opening-stock record."""
    transaction_count = getattr(item, "transaction_count", None)
    if transaction_count is None:
        transaction_count = item.transactions.count()
    recipe_reference_count = getattr(item, "recipe_reference_count", None)
    if recipe_reference_count is None:
        recipe_reference_count = item.product_requirements.count()
    order_snapshot_count = getattr(item, "order_snapshot_count", None)
    if order_snapshot_count is None:
        order_snapshot_count = item.order_requirement_snapshots.count()

    opening_transaction = None
    reasons = []
    if recipe_reference_count:
        reasons.append(
            f"referenced by {recipe_reference_count} product recipe(s)"
        )
    if order_snapshot_count:
        reasons.append(
            f"referenced by {order_snapshot_count} historical order snapshot(s)"
        )

    if transaction_count == 1:
        opening_transaction = item.transactions.order_by("pk").first()
        verified_opening = (
            opening_transaction.transaction_type
            == InventoryTransaction.TransactionType.INITIAL_STOCK
            and opening_transaction.quantity_change > 0
            and opening_transaction.order_id is None
            and opening_transaction.quantity_change == item.quantity
        )
        if verified_opening:
            if LowStockAlert.objects.filter(
                inventory_transaction_id=opening_transaction.pk
            ).exists():
                reasons.append("its opening-stock record has notification history")
        else:
            opening_transaction = None
            reasons.append(
                "its only transaction is not a verified, unchanged opening-stock record"
            )
    elif transaction_count > 1:
        reasons.append(
            f"it has {transaction_count} inventory transactions, including stock history that must be preserved"
        )

    can_delete = not reasons
    if can_delete:
        block_reason = ""
    else:
        block_reason = (
            "This item cannot be deleted because it is "
            + "; ".join(reasons)
            + ". Deactivate it to preserve its history and references."
        )

    return {
        "transaction_count": transaction_count,
        "recipe_reference_count": recipe_reference_count,
        "order_snapshot_count": order_snapshot_count,
        "can_delete": can_delete,
        "deletion_block_reason": block_reason,
        "opening_transaction": opening_transaction if can_delete else None,
    }


@transaction.atomic
def delete_unused_inventory_item(*, item_id):
    item = InventoryItem.objects.select_for_update().get(pk=item_id)
    state = inventory_item_deletion_state(item)
    if not state["can_delete"]:
        raise InventoryItemDeletionError(state)

    if state["opening_transaction"] is not None:
        state["opening_transaction"].delete()
    item.delete()
    return state


@transaction.atomic
def create_inventory_item(*, validated_data, actor):
    values = dict(validated_data)
    initial_quantity = values.pop("initial_quantity", Decimal("0"))
    reason = values.pop("initial_stock_reason", "Initial stock entry")

    item = InventoryItem.objects.create(quantity=Decimal("0"), **values)
    if initial_quantity:
        item.quantity = initial_quantity
        item.save(update_fields=["quantity", "updated_at"])
        InventoryTransaction.objects.create(
            inventory_item=item,
            transaction_type=InventoryTransaction.TransactionType.INITIAL_STOCK,
            quantity_change=initial_quantity,
            reason=reason,
            actor=actor,
        )
    return item


@transaction.atomic
def adjust_inventory(*, item_id, direction, quantity, reason, actor):
    item = InventoryItem.objects.select_for_update().get(pk=item_id)
    previous_quantity = item.quantity
    quantity = Decimal(quantity)

    if direction == "deduct":
        if item.quantity < quantity:
            raise ValueError(
                f"Insufficient quantity for {item.name}. "
                f"Available: {item.quantity} {item.unit}."
            )
        change = -quantity
        transaction_type = InventoryTransaction.TransactionType.MANUAL_DEDUCT
    else:
        change = quantity
        transaction_type = InventoryTransaction.TransactionType.MANUAL_ADD

    item.quantity += change
    item.save(update_fields=["quantity", "updated_at"])
    history = InventoryTransaction.objects.create(
        inventory_item=item,
        transaction_type=transaction_type,
        quantity_change=change,
        reason=reason,
        actor=actor,
    )
    record_low_stock_transition(
        item=item,
        previous_quantity=previous_quantity,
        inventory_transaction=history,
    )
    return item, history


def record_low_stock_transition(*, item, previous_quantity, inventory_transaction):
    """Persist one alert per downward threshold crossing; re-arm above threshold."""
    if item.quantity > item.minimum_stock_level:
        if item.low_stock_alert_active:
            item.low_stock_alert_active = False
            item.save(update_fields=["low_stock_alert_active", "updated_at"])
            message = (
                "Smiley Page Corner stock recovered: "
                f"{item.name} is back above its minimum. Current stock is "
                f"{item.quantity} {item.unit}; minimum is "
                f"{item.minimum_stock_level} {item.unit}."
            )
            alert = LowStockAlert.objects.create(
                inventory_item=item,
                inventory_transaction=inventory_transaction,
                alert_type=LowStockAlert.AlertType.RECOVERY,
                cycle=item.low_stock_alert_cycle,
                item_name=item.name,
                remaining_quantity=item.quantity,
                minimum_stock_level=item.minimum_stock_level,
                unit=item.unit,
                message=message,
            )
            transaction.on_commit(
                lambda alert_id=alert.pk: deliver_low_stock_alert(alert_id), robust=True
            )
            return alert
        return None

    if previous_quantity <= item.minimum_stock_level or item.low_stock_alert_active:
        return None

    item.low_stock_alert_active = True
    item.low_stock_alert_cycle += 1
    item.save(update_fields=["low_stock_alert_active", "low_stock_alert_cycle", "updated_at"])
    message = (
        "Smiley Page Corner low stock: "
        f"{item.name} has {item.quantity} {item.unit} remaining; "
        f"minimum stock is {item.minimum_stock_level} {item.unit}."
    )
    alert = LowStockAlert.objects.create(
        inventory_item=item,
        inventory_transaction=inventory_transaction,
        alert_type=LowStockAlert.AlertType.LOW_STOCK,
        cycle=item.low_stock_alert_cycle,
        item_name=item.name,
        remaining_quantity=item.quantity,
        minimum_stock_level=item.minimum_stock_level,
        unit=item.unit,
        message=message,
    )
    transaction.on_commit(
        lambda alert_id=alert.pk: deliver_low_stock_alert(alert_id), robust=True
    )
    return alert


def deliver_low_stock_alert(alert_id):
    """Send one persisted alert after commit and record delivery or failure."""
    with transaction.atomic():
        alert = LowStockAlert.objects.select_for_update().get(pk=alert_id)
        if alert.status in {LowStockAlert.Status.SENT, LowStockAlert.Status.SENDING}:
            return alert
        settings_row = LowStockNotificationSettings.objects.filter(pk=1).first()
        if not settings_row:
            alert.status = LowStockAlert.Status.FAILED
            alert.last_error = "Low-stock notification recipient is not configured."
            alert.attempts += 1
            alert.attempted_at = timezone.now()
            alert.save(update_fields=["status", "last_error", "attempts", "attempted_at"])
            logger.error("Low-stock SMS %s failed: recipient is not configured", alert.pk)
            return alert
        recipient = settings_row.recipient_phone
        alert.status = LowStockAlert.Status.SENDING
        alert.recipient_used = recipient
        alert.attempts += 1
        alert.attempted_at = timezone.now()
        alert.last_error = ""
        alert.save(update_fields=["status", "recipient_used", "attempts", "attempted_at", "last_error"])

    try:
        result = send_sms(recipient, alert.message)
        if not result.get("success"):
            raise RuntimeError(result.get("error") or "SMS provider reported an unsuccessful delivery.")
    except Exception as exc:
        alert.status = LowStockAlert.Status.FAILED
        alert.last_error = str(exc)
        alert.save(update_fields=["status", "last_error"])
        logger.error("Low-stock SMS %s failed: %s", alert.pk, exc)
        return alert

    alert.status = LowStockAlert.Status.SENT
    alert.sent_at = timezone.now()
    alert.save(update_fields=["status", "sent_at"])
    return alert


def low_stock_alert_is_stale(alert, *, now=None):
    if alert.status != LowStockAlert.Status.SENDING:
        return False
    now = now or timezone.now()
    return alert.attempted_at is None or alert.attempted_at <= now - LOW_STOCK_SEND_TIMEOUT


def retry_low_stock_alert(alert_id):
    with transaction.atomic():
        alert = LowStockAlert.objects.select_for_update().get(pk=alert_id)
        if alert.status == LowStockAlert.Status.SENT:
            return alert
        if alert.status == LowStockAlert.Status.SENDING:
            now = timezone.now()
            if not low_stock_alert_is_stale(alert, now=now):
                return alert
            started = alert.attempted_at.isoformat() if alert.attempted_at else "unknown time"
            recovery_entry = (
                f"{now.isoformat()}: Recovered a stale SMS send attempt started at {started}; "
                f"it exceeded the {int(LOW_STOCK_SEND_TIMEOUT.total_seconds() // 60)}-minute timeout. "
                "The provider result is unknown, so retrying may send a duplicate."
            )
            alert.recovery_note = "\n".join(
                part for part in [alert.recovery_note, recovery_entry] if part
            )
        alert.status = LowStockAlert.Status.PENDING
        alert.save(update_fields=["status", "recovery_note"])
        transaction.on_commit(
            lambda alert_id=alert.pk: deliver_low_stock_alert(alert_id), robust=True
        )
    return alert


@transaction.atomic
def replace_product_requirements(*, product, requirements):
    ProductRequirement.objects.filter(product=product).delete()
    ProductRequirement.objects.bulk_create([
        ProductRequirement(
            product=product,
            inventory_item=row["inventory_item"],
            required_quantity=row["required_quantity"],
        )
        for row in requirements
    ])


@transaction.atomic
def snapshot_order_item_requirements(*, order_item, product):
    requirements = list(
        ProductRequirement.objects.select_related("inventory_item")
        .filter(product=product)
        .order_by("inventory_item_id")
    )
    OrderItemInventoryRequirement.objects.bulk_create([
        OrderItemInventoryRequirement(
            order_item=order_item,
            inventory_item=requirement.inventory_item,
            inventory_item_name=requirement.inventory_item.name,
            measurement_unit=requirement.inventory_item.unit,
            quantity_per_product_unit=requirement.required_quantity,
            ordered_product_quantity=order_item.quantity,
            required_quantity_total=requirement.required_quantity * order_item.quantity,
        )
        for requirement in requirements
    ])


@transaction.atomic
def deduct_order_inventory_and_mark_ready(*, order_id, actor):
    order = Order.objects.select_for_update().get(pk=order_id)
    if order.status != "processing":
        raise InventoryDeductionError(
            f"Invalid transition from {order.status} to ready_for_delivery.",
            status_code=400,
        )

    from .custom_orders import custom_order_inventory_readiness

    inventory_issues = custom_order_inventory_readiness(order)
    if inventory_issues:
        raise InventoryDeductionError(
            "Custom cake inventory requirements must be finalized before production: "
            + " ".join(inventory_issues)
        )

    if InventoryTransaction.objects.filter(
        order=order,
        transaction_type=InventoryTransaction.TransactionType.ORDER_DEDUCTION,
    ).exists():
        raise InventoryDeductionError(
            "Inventory was already deducted for this order. Review the order before retrying."
        )

    aggregated = {}
    snapshots = OrderItemInventoryRequirement.objects.filter(
        order_item__order=order
    ).order_by("inventory_item_id", "id")
    for snapshot in snapshots:
        entry = aggregated.setdefault(
            snapshot.inventory_item_id,
            {"quantity": Decimal("0"), "names": set(), "units": set()},
        )
        entry["quantity"] += snapshot.required_quantity_total
        entry["names"].add(snapshot.inventory_item_name)
        entry["units"].add(snapshot.measurement_unit)

    items = {
        item.pk: item
        for item in InventoryItem.objects.select_for_update()
        .filter(pk__in=sorted(aggregated))
        .order_by("pk")
    }

    for item_id, requirement in aggregated.items():
        item = items[item_id]
        names = ", ".join(sorted(requirement["names"]))
        units = requirement["units"]
        if units != {item.unit}:
            snapshot_unit = ", ".join(sorted(units))
            raise InventoryDeductionError(
                f"Cannot deduct {names}: order recipe unit ({snapshot_unit}) does not match "
                f"the inventory unit ({item.unit}). Align the units before retrying.",
                item_name=names,
                required=requirement["quantity"],
                available=item.quantity,
                unit=snapshot_unit,
            )
        if item.quantity < requirement["quantity"]:
            raise InventoryDeductionError(
                f"Insufficient inventory for {names}: required {requirement['quantity']} "
                f"{item.unit}, available {item.quantity} {item.unit}.",
                item_name=names,
                required=requirement["quantity"],
                available=item.quantity,
                unit=item.unit,
            )

    for item_id, requirement in aggregated.items():
        item = items[item_id]
        previous_quantity = item.quantity
        quantity = requirement["quantity"]
        names = ", ".join(sorted(requirement["names"]))
        item.quantity -= quantity
        item.save(update_fields=["quantity", "updated_at"])
        inventory_transaction = InventoryTransaction.objects.create(
            inventory_item=item,
            transaction_type=InventoryTransaction.TransactionType.ORDER_DEDUCTION,
            quantity_change=-quantity,
            reason=f"Order #{order.pk} ready for delivery: {quantity} {item.unit} of {names}.",
            actor=actor,
            order=order,
        )
        record_low_stock_transition(
            item=item,
            previous_quantity=previous_quantity,
            inventory_transaction=inventory_transaction,
        )

    order.status = "ready_for_delivery"
    order.save(update_fields=["status"])
    return order
