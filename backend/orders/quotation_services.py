from decimal import Decimal

from django.db import transaction
from django.db.models import Max
from django.utils import timezone

from chat.models import Quotation, QuotationLine
from store.models import Order


class QuotationWorkflowError(Exception):
    pass


@transaction.atomic
def save_admin_quotation(*, order_id, actor, action, lines, quotation_id=None):
    order = Order.objects.select_for_update().get(pk=order_id)
    if not order.is_uploaded_cake:
        raise QuotationWorkflowError("Structured quotations are only available for reference-image cake orders.")
    if order.status not in {"pending_review", "awaiting_customer_response"}:
        raise QuotationWorkflowError("A quotation cannot be edited or published for this order status.")
    if order.payments.filter(status__in=["partial", "paid"]).exists():
        raise QuotationWorkflowError("A quotation cannot be revised after a confirmed payment.")

    if quotation_id:
        quotation = Quotation.objects.select_for_update().filter(
            pk=quotation_id,
            order=order,
            status="draft",
        ).first()
        if quotation is None:
            raise QuotationWorkflowError("The requested quotation draft was not found or is no longer editable.")
    else:
        quotation = order.quotations.select_for_update().filter(status="draft").order_by("-created_at", "-pk").first()
        if quotation is None:
            revision = (order.quotations.aggregate(max_revision=Max("revision_number"))["max_revision"] or 0) + 1
            quotation = Quotation.objects.create(
                order=order,
                created_by=actor,
                amount=Decimal("0.00"),
                status="draft",
                revision_number=revision,
            )

    quotation.lines.all().delete()
    amount = Decimal("0.00")
    for position, line in enumerate(lines):
        line_total = line["quantity"] * line["unit_price"]
        amount += line_total
        QuotationLine.objects.create(
            quotation=quotation,
            position=position,
            description=line["description"].strip(),
            reason=(line.get("reason") or "").strip(),
            quantity=line["quantity"],
            unit_price=line["unit_price"],
        )

    quotation.amount = amount.quantize(Decimal("0.01"))
    if action == "publish":
        if quotation.amount <= 0:
            raise QuotationWorkflowError("Published quotation total must be greater than zero.")
        order.quotations.select_for_update().filter(status="pending").exclude(pk=quotation.pk).update(status="replaced")
        quotation.status = "pending"
        quotation.published_at = timezone.now()
        order.quoted_price = quotation.amount
        order.status = "awaiting_customer_response"
        order.save(update_fields=["quoted_price", "status"])
        quotation.save(update_fields=["amount", "status", "published_at"])
    else:
        quotation.save(update_fields=["amount"])
    return quotation, order
