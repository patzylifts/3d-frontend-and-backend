# chat/signals.py
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

from orders.models import OrderDeliveryChangeRequest
from orders.serializers import order_notification_snapshot
from payments.models import Payment
from store.models import Order
from .models import Conversation, Quotation
from .services import ChatService

ORDER_FIELDS = {"status", "payment_status", "delivery_date", "delivery_time"}


@receiver(pre_save, sender=Order)
@receiver(pre_save, sender=Quotation)
@receiver(pre_save, sender=Payment)
@receiver(pre_save, sender=OrderDeliveryChangeRequest)
def remember_order_status(sender, instance, update_fields, **kwargs):
    order_id = instance.pk if sender is Order else instance.order_id
    fields = ORDER_FIELDS if sender is Order else {"status"}
    if not order_id or (sender is Quotation and instance.status == "draft") or (
        update_fields and fields.isdisjoint(update_fields)
    ):
        instance._notification_fields = None
        return

    instance._notification_fields = order_notification_snapshot(Order.objects.filter(pk=order_id)).first()


@receiver(post_save, sender=Order)
def create_order_conversation(sender, instance, created, **kwargs):
    if created:
        Conversation.objects.create(order=instance)


@receiver(post_save, sender=Order)
def broadcast_order_status_change(sender, instance, created, **kwargs):
    if created:
        ChatService.notify_order_on_commit(instance.pk, "order_created")
        return

    previous = instance._notification_fields
    if previous and previous["status"] != instance.status:
        ChatService.notify_order_on_commit(instance.pk, "order_status", previous)
    elif previous and any(getattr(instance, name) != previous[name] for name in ORDER_FIELDS):
        ChatService.notify_order_on_commit(instance.pk, previous=previous)


@receiver(post_save, sender=Quotation)
@receiver(post_save, sender=Payment)
@receiver(post_save, sender=OrderDeliveryChangeRequest)
def broadcast_order_update(sender, instance, **kwargs):
    if instance._notification_fields:
        ChatService.notify_order_on_commit(instance.order_id, previous=instance._notification_fields)
