from django.contrib.auth.models import User
from django.db.models import Q

from .models import OrderNotification


def order_events(current, previous, event_type):
    """Several saves can describe a single change in the same order transaction."""
    if event_type == "order_created":
        yield "new", ""
        return

    if previous is None:
        # The payment failure bulk update bypasses pre_save.
        previous = {**current, "latest_payment_status": None}

    def changed(*fields):
        return any(current[field] != previous[field] for field in fields)

    status = current["status"]
    quote = current["quote_status"]
    if quote and changed("quote_id", "quote_revision", "quote_status"):
        action = quote
        if quote == "pending":
            action = "revised" if current["quote_revision"] > 1 else "published"
        yield f"quote-{current['quote_id']}-{current['quote_revision']}-{quote}", action

    change = current["change_status"]
    if change and changed("change_id", "change_status"):
        yield f"delivery-{current['change_id']}-{change}", change
    elif changed("delivery_date", "delivery_time"):
        yield f"delivery-{current['delivery_date']}-{current['delivery_time']}", "rescheduled"

    if status != "cancelled":
        payment = None
        if changed("payment_status"):
            payment = current["payment_status"]
        elif changed("payment_id", "latest_payment_status"):
            payment = current["latest_payment_status"]
        if payment:
            yield f"payment-{current['payment_id']}-{payment}", payment

    # Quotation publication and acceptance also advance the order.
    if changed("status"):
        if status == "awaiting_customer_response":
            if quote != "pending":
                yield "status-quote-published", "published"
        elif status == "awaiting_downpayment" and previous["status"] == "awaiting_customer_response":
            if quote != "accepted":
                yield "status-quote-accepted", "accepted"
        else:
            yield f"status-{status}", status


def record_notifications(snapshot, previous, event_type, owner_id):
    events = list(order_events(snapshot, previous, event_type))
    if not events:
        return
    admins = User.objects.filter(Q(is_staff=True) | Q(is_superuser=True), is_active=True)
    recipients = [(pk, True) for pk in admins.values_list("pk", flat=True)]
    if owner_id and event_type != "order_created":
        recipients.append((owner_id, False))

    # A second on_commit callback must never reset an existing read receipt.
    OrderNotification.objects.bulk_create([
        OrderNotification(
            recipient_id=recipient, is_admin=is_admin, order_id=snapshot["id"],
            key=key, status=status,
            reason=(snapshot["rejection_reason"] or "").strip() if key == "status-rejected" else "",
        )
        for recipient, is_admin in recipients
        for key, status in events
    ], ignore_conflicts=True)
