# chat/signals.py
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

from orders.models import OrderDeliveryChangeRequest
from payments.models import Payment
from store.models import Order
from .models import Conversation, Quotation
from .services import ChatService

@receiver(pre_save, sender=Order)
def remember_order_status(sender, instance, **kwargs):
    if not instance.pk:
        instance._notification_fields = None
        return

    instance._notification_fields = sender.objects.filter(
        pk=instance.pk
    ).values("status", "payment_status", "delivery_date", "delivery_time").first()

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
        ChatService.notify_order_on_commit(instance.pk, "order_status")
    elif previous and any(getattr(instance, name) != value for name, value in previous.items()):
        ChatService.notify_order_on_commit(instance.pk)


@receiver(post_save, sender=Quotation)
@receiver(post_save, sender=Payment)
@receiver(post_save, sender=OrderDeliveryChangeRequest)
def broadcast_order_update(sender, instance, update_fields, **kwargs):
    if instance.status == "draft" or (update_fields and "status" not in update_fields):
        return
    ChatService.notify_order_on_commit(instance.order_id)