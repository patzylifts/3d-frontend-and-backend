# chat/services.py
import logging

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from rest_framework.renderers import JSONRenderer

from orders.serializers import order_notification_snapshot
from store.models import Order
from .models import Message, SupportMessage
from .notifications import record_notifications

logger = logging.getLogger(__name__)

class ChatService:

    @staticmethod
    def create_message(
        *,
        conversation,
        sender,
        sender_type,
        content,
        message_type="text",
        attachment=None,
        metadata=None,
        read_by_customer=False,
        read_by_admin=False,
    ):
        return Message.objects.create(
            conversation=conversation,
            sender=sender,
            sender_type=sender_type,
            message_type=message_type,
            content=content,
            attachment=attachment,
            metadata=metadata or {},
            read_by_customer=read_by_customer,
            read_by_admin=read_by_admin,
        )

    @staticmethod
    def create_system_message(
        *,
        conversation,
        content,
        metadata=None,
        read_by_customer=False,
        read_by_admin=False,
    ):
        return ChatService.create_message(
            conversation=conversation,
            sender=None,
            sender_type="system",
            message_type="system",
            content=content,
            metadata=metadata or {},
            read_by_customer=read_by_customer,
            read_by_admin=read_by_admin,
        )

    @staticmethod
    def websocket_payload(message):
        return {
            "id": message.id,
            "sender": message.sender_id,
            "sender_name": (
                message.sender.username
                if message.sender
                else "System"
            ),
            "sender_type": message.sender_type,
            "message_type": message.message_type,
            "message": message.content,
            "metadata": message.metadata or {},
            "attachment": (
                message.attachment.url
                if message.attachment
                else None
            ),
            "created_at": message.created_at.isoformat(),
        }

    @staticmethod
    def broadcast_message(message):
        channel_layer = get_channel_layer()

        if channel_layer is None:
            logger.warning(
                "Unable to broadcast chat message %s: "
                "no channel layer configured.",
                message.id,
            )
            return

        try:
            async_to_sync(
                channel_layer.group_send
            )(
                f"order_{message.conversation.order_id}",
                {
                    "type": "chat_message",
                    "message": ChatService.websocket_payload(
                        message
                    ),
                },
            )

        except Exception:
            # The message is already safely stored in the database.
            # A websocket failure should not make the API request fail.
            logger.exception(
                "Failed to broadcast chat message %s",
                message.id,
            )

    @staticmethod
    def notify_order_on_commit(order_id, event_type="order_update", previous=None):
        transaction.on_commit(
            lambda: ChatService.broadcast_order_status(order_id, event_type, previous),
            robust=True,
        )

    @staticmethod
    def broadcast_order_status(order_id, event_type, previous=None):
        # Read the final committed state, including any related writes in this transaction.
        snapshot = order_notification_snapshot(Order.objects.filter(pk=order_id)).annotate(
            owner_id=F("user_id")
        ).first()
        if not snapshot:
            return
        owner_id = snapshot.pop("owner_id")
        record_notifications(snapshot, previous, event_type, owner_id)
        channel_layer = get_channel_layer()
        if channel_layer is None:
            logger.warning("No channel layer for order %s", order_id)
            return
        payload = {
            "type": event_type,
            "order_id": order_id,
            "status": snapshot["status"],
            "rejection_reason": snapshot["rejection_reason"] or "",
            "snapshot": snapshot,
        }
        # Serialize dates and times just like the fallback HTTP response.
        event = {"type": "order_status_update", "text": JSONRenderer().render(payload).decode()}
        groups = ["admins"]
        if owner_id and event_type != "order_created":
            groups.append(f"customer_{owner_id}")
        for group in groups:
            try:
                async_to_sync(channel_layer.group_send)(group, event)
            except Exception:
                logger.exception("Failed to broadcast %s for order %s to %s", event_type, order_id, group)

    @staticmethod
    def notify_inbox_read(user_id):
        layer = get_channel_layer()
        if layer is not None:
            async_to_sync(layer.group_send)(
                f"notifications_{user_id}",
                {"type": "order_status_update", "text": '{"type":"notifications_read"}'},
            )
                
class SupportChatService:

    @staticmethod
    def create_message(
        *,
        conversation,
        sender,
        sender_type,
        content="",
        message_type="text",
        attachment=None,
    ):
        message = SupportMessage.objects.create(
            conversation=conversation,
            sender=sender,
            sender_type=sender_type,
            message_type=message_type,
            content=content,
            attachment=attachment,
            read_by_customer=False,
            read_by_admin=False,
        )

        # A new customer message reopens a resolved conversation.
        # Admin replies do not automatically resolve or reopen it.
        if sender_type == "customer":
            conversation.status = "open"

        conversation.last_message_at = message.created_at

        conversation.save(
            update_fields=[
                "status",
                "last_message_at",
                "updated_at",
            ]
        )

        return message

    @staticmethod
    def websocket_payload(message):
        attachment_url = None

        if message.attachment:
            try:
                attachment_url = message.attachment.url
            except Exception:
                attachment_url = None

        return {
            "id": message.id,
            "sender": message.sender_id,
            "sender_name": (
                message.sender.username
                if message.sender
                else "System"
            ),
            "sender_type": message.sender_type,
            "message_type": message.message_type,
            "message": message.content,
            "attachment": attachment_url,
            "created_at": message.created_at.isoformat(),
            "read_by_customer": message.read_by_customer,
            "read_by_admin": message.read_by_admin,
        }

    @staticmethod
    def broadcast_message(message):
        channel_layer = get_channel_layer()

        if channel_layer is None:
            logger.warning(
                "Unable to broadcast support message %s: "
                "no channel layer configured.",
                message.id,
            )
            return

        payload = SupportChatService.websocket_payload(message)

        try:
            async_to_sync(channel_layer.group_send)(
                f"support_{message.conversation_id}",
                {
                    "type": "support_message",
                    "message": payload,
                },
            )
        except Exception:
            logger.exception(
                "Failed to broadcast support message %s",
                message.id,
            )

        # Notify the admin inbox that this conversation has changed.
        try:
            async_to_sync(channel_layer.group_send)(
                "support_admins",
                {
                    "type": "support_inbox_update",
                    "conversation_id": message.conversation_id,
                    "status": message.conversation.status,
                },
            )
        except Exception:
            logger.exception(
                "Failed to notify support inbox for message %s",
                message.id,
            )

    @staticmethod
    def broadcast_conversation_update(conversation):
        channel_layer = get_channel_layer()

        if channel_layer is None:
            return

        event = {
            "conversation_id": conversation.id,
            "status": conversation.status,
        }

        try:
            async_to_sync(channel_layer.group_send)(
                f"support_{conversation.id}",
                {
                    "type": "support_conversation_update",
                    **event,
                },
            )
        except Exception:
            logger.exception(
                "Failed to broadcast support conversation update %s",
                conversation.id,
            )

        try:
            async_to_sync(channel_layer.group_send)(
                "support_admins",
                {
                    "type": "support_inbox_update",
                    **event,
                },
            )
        except Exception:
            logger.exception(
                "Failed to notify support admins about conversation %s",
                conversation.id,
            )
