from rest_framework import serializers

from .models import (
    InventoryItem,
    InventoryTransaction,
    LowStockAlert,
    LowStockNotificationSettings,
    OrderItemInventoryRequirement,
    ProductRequirement,
)
from .services import inventory_item_deletion_state, low_stock_alert_is_stale

INVENTORY_UNITS_BY_CATEGORY = {
    InventoryItem.Category.INGREDIENT: {"g", "kg", "mL", "L", "pcs"},
    InventoryItem.Category.MATERIAL: {"pcs", "pack", "box", "roll", "meter"},
}


class InventoryItemSerializer(serializers.ModelSerializer):
    initial_quantity = serializers.DecimalField(
        max_digits=14,
        decimal_places=3,
        min_value=0,
        required=False,
        write_only=True,
    )
    initial_stock_reason = serializers.CharField(
        max_length=500,
        required=False,
        write_only=True,
    )
    transaction_count = serializers.IntegerField(read_only=True, default=0)
    recipe_reference_count = serializers.IntegerField(read_only=True, default=0)
    order_snapshot_count = serializers.IntegerField(read_only=True, default=0)
    can_delete = serializers.SerializerMethodField()
    deletion_block_reason = serializers.SerializerMethodField()

    class Meta:
        model = InventoryItem
        fields = [
            "id",
            "name",
            "category",
            "unit",
            "quantity",
            "minimum_stock_level",
            "is_active",
            "created_at",
            "updated_at",
            "transaction_count",
            "recipe_reference_count",
            "order_snapshot_count",
            "can_delete",
            "deletion_block_reason",
            "initial_quantity",
            "initial_stock_reason",
        ]
        read_only_fields = ["id", "quantity", "created_at", "updated_at"]

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Name cannot be blank.")
        return value

    def validate_unit(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Measurement unit is required.")
        return value

    def validate(self, attrs):
        quantity_fields = {
            "quantity",
            "initial_quantity",
            "initial_stock_reason",
        }
        if self.instance and quantity_fields.intersection(self.initial_data):
            raise serializers.ValidationError(
                "Use the adjustment endpoint to change current quantity."
            )
        if not self.instance and "quantity" in self.initial_data:
            raise serializers.ValidationError(
                {"quantity": "Use initial_quantity when creating an item."}
            )
        initial_quantity = attrs.get("initial_quantity", 0)
        reason = attrs.get("initial_stock_reason", "Initial stock entry").strip()
        if initial_quantity > 0 and not reason:
            raise serializers.ValidationError(
                {"initial_stock_reason": "A reason is required for initial stock."}
            )
        if not self.instance:
            attrs["initial_stock_reason"] = reason

        category = attrs.get("category", self.instance.category if self.instance else None)
        unit = attrs.get("unit", self.instance.unit if self.instance else None)
        category_changed = bool(self.instance and category != self.instance.category)
        unit_changed = bool(self.instance and unit != self.instance.unit)

        if not self.instance or category_changed or unit_changed:
            allowed_units = INVENTORY_UNITS_BY_CATEGORY.get(category, set())
            if unit not in allowed_units:
                raise serializers.ValidationError({
                    "unit": f"Choose a supported measurement unit for {category}."
                })

        if unit_changed:
            has_history = self.instance.transactions.exists()
            has_recipe_references = self.instance.product_requirements.exists()
            has_order_snapshots = self.instance.order_requirement_snapshots.exists()
            if has_history or has_recipe_references or has_order_snapshots:
                raise serializers.ValidationError({
                    "unit": (
                        "The measurement unit cannot be changed after stock history, "
                        "product recipes, or order snapshots exist. Create a separate "
                        "inventory item in the new unit and deactivate this item instead."
                    )
                })
        return attrs

    def get_can_delete(self, obj):
        return self._get_deletion_state(obj)["can_delete"]

    def get_deletion_block_reason(self, obj):
        return self._get_deletion_state(obj)["deletion_block_reason"]

    @staticmethod
    def _get_deletion_state(obj):
        if not hasattr(obj, "_inventory_deletion_state"):
            obj._inventory_deletion_state = inventory_item_deletion_state(obj)
        return obj._inventory_deletion_state


class InventoryAdjustmentSerializer(serializers.Serializer):
    direction = serializers.ChoiceField(choices=["add", "deduct"])
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=0)
    reason = serializers.CharField(max_length=500, allow_blank=False, trim_whitespace=True)

    def validate_quantity(self, value):
        if value <= 0:
            raise serializers.ValidationError("Quantity must be greater than zero.")
        return value

    def validate_reason(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("A reason is required.")
        return value


class InventoryTransactionSerializer(serializers.ModelSerializer):
    inventory_item_name = serializers.CharField(
        source="inventory_item.name", read_only=True
    )
    actor_name = serializers.SerializerMethodField()
    unit = serializers.CharField(source="inventory_item.unit", read_only=True)

    class Meta:
        model = InventoryTransaction
        fields = [
            "id",
            "inventory_item",
            "inventory_item_name",
            "unit",
            "transaction_type",
            "quantity_change",
            "reason",
            "actor",
            "actor_name",
            "order",
            "created_at",
        ]
        read_only_fields = fields

    def get_actor_name(self, obj):
        if not obj.actor:
            return None
        return obj.actor.get_full_name() or obj.actor.get_username()


class ProductRequirementSerializer(serializers.ModelSerializer):
    inventory_item = serializers.PrimaryKeyRelatedField(
        queryset=InventoryItem.objects.all()
    )
    inventory_item_name = serializers.CharField(source="inventory_item.name", read_only=True)
    category = serializers.CharField(source="inventory_item.category", read_only=True)
    unit = serializers.CharField(source="inventory_item.unit", read_only=True)

    class Meta:
        model = ProductRequirement
        fields = [
            "id",
            "inventory_item",
            "inventory_item_name",
            "category",
            "unit",
            "required_quantity",
        ]
        read_only_fields = ["id", "inventory_item_name", "category", "unit"]

    def validate_required_quantity(self, value):
        if value <= 0:
            raise serializers.ValidationError("Required quantity must be greater than zero.")
        return value

    def validate_inventory_item(self, item):
        if item.is_active:
            return item
        product_serializer = getattr(self.parent, "parent", None)
        product = getattr(product_serializer, "instance", None)
        if product and ProductRequirement.objects.filter(
            product=product, inventory_item=item
        ).exists():
            return item
        raise serializers.ValidationError("Select an active inventory item.")


class OrderItemInventoryRequirementSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderItemInventoryRequirement
        fields = [
            "id",
            "inventory_item",
            "inventory_item_name",
            "measurement_unit",
            "quantity_per_product_unit",
            "ordered_product_quantity",
            "required_quantity_total",
        ]
        read_only_fields = fields


class LowStockNotificationSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = LowStockNotificationSettings
        fields = ["recipient_phone", "updated_at"]
        read_only_fields = ["updated_at"]

    def validate_recipient_phone(self, value):
        value = value.strip()
        if len(value) != 11 or not value.startswith("09") or not value.isdigit():
            raise serializers.ValidationError("Enter an 11-digit mobile number starting with 09.")
        return value


class LowStockAlertSerializer(serializers.ModelSerializer):
    is_stale = serializers.SerializerMethodField()

    class Meta:
        model = LowStockAlert
        fields = [
            "id", "inventory_item", "alert_type", "message", "item_name", "remaining_quantity",
            "minimum_stock_level", "unit", "status", "attempts", "last_error",
            "recovery_note", "is_stale", "recipient_used", "created_at",
            "attempted_at", "sent_at",
        ]
        read_only_fields = fields

    def get_is_stale(self, obj):
        return low_stock_alert_is_stale(obj)
