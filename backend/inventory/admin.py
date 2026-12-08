from django.contrib import admin

from .models import (
    InventoryItem,
    InventoryTransaction,
    LowStockAlert,
    LowStockNotificationSettings,
)
from .services import retry_low_stock_alert


@admin.register(InventoryItem)
class InventoryItemAdmin(admin.ModelAdmin):
    list_display = ("name", "category", "quantity", "unit", "minimum_stock_level", "is_active")
    list_filter = ("category", "is_active")
    search_fields = ("name",)
    readonly_fields = ("quantity", "created_at", "updated_at")


@admin.register(InventoryTransaction)
class InventoryTransactionAdmin(admin.ModelAdmin):
    list_display = ("inventory_item", "transaction_type", "quantity_change", "actor", "created_at")
    list_filter = ("transaction_type", "created_at")
    search_fields = ("inventory_item__name", "reason")
    readonly_fields = (
        "inventory_item", "transaction_type", "quantity_change", "reason",
        "actor", "order", "created_at",
    )

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(LowStockNotificationSettings)
class LowStockNotificationSettingsAdmin(admin.ModelAdmin):
    list_display = ("recipient_phone", "updated_at")

    def has_add_permission(self, request):
        return not LowStockNotificationSettings.objects.exists()

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(LowStockAlert)
class LowStockAlertAdmin(admin.ModelAdmin):
    list_display = (
        "item_name", "remaining_quantity", "minimum_stock_level", "unit",
        "status", "attempts", "created_at",
    )
    list_filter = ("status", "created_at")
    search_fields = ("item_name", "last_error", "recipient_used")
    readonly_fields = tuple(field.name for field in LowStockAlert._meta.fields)
    actions = ["retry_selected_alerts"]

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    @admin.action(description="Retry selected low-stock SMS alerts")
    def retry_selected_alerts(self, request, queryset):
        count = 0
        for alert in queryset.exclude(status=LowStockAlert.Status.SENT):
            retry_low_stock_alert(alert.pk)
            count += 1
        self.message_user(request, f"Queued {count} low-stock alert retry attempt(s).")
