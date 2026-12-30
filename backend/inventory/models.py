from django.conf import settings
from django.core.validators import MinValueValidator, RegexValidator
from django.db import models
from django.db.models import Q


class InventoryItem(models.Model):
    class Category(models.TextChoices):
        INGREDIENT = "ingredient", "Ingredient"
        MATERIAL = "material", "Material and packaging"

    name = models.CharField(max_length=150, unique=True)
    category = models.CharField(max_length=20, choices=Category.choices)
    unit = models.CharField(
        max_length=30,
        help_text="Measurement unit, such as g, kg, mL, L, pcs, box, or roll.",
    )
    quantity = models.DecimalField(
        max_digits=14,
        decimal_places=3,
        default=0,
        validators=[MinValueValidator(0)],
    )
    minimum_stock_level = models.DecimalField(
        max_digits=14,
        decimal_places=3,
        default=0,
        validators=[MinValueValidator(0)],
    )
    is_active = models.BooleanField(default=True)
    low_stock_alert_active = models.BooleanField(default=False)
    low_stock_alert_cycle = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["category", "name", "id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(quantity__gte=0),
                name="inventory_item_quantity_nonnegative",
            ),
            models.CheckConstraint(
                condition=Q(minimum_stock_level__gte=0),
                name="inventory_item_min_stock_nonnegative",
            ),
        ]

    def __str__(self):
        return f"{self.name} ({self.quantity} {self.unit})"


class InventoryTransaction(models.Model):
    class TransactionType(models.TextChoices):
        INITIAL_STOCK = "initial_stock", "Initial stock"
        MANUAL_ADD = "manual_add", "Manual addition"
        MANUAL_DEDUCT = "manual_deduct", "Manual deduction"
        ORDER_DEDUCTION = "order_deduction", "Order deduction"
        RESTORATION = "restoration", "Restoration"

    inventory_item = models.ForeignKey(
        InventoryItem,
        related_name="transactions",
        on_delete=models.PROTECT,
    )
    transaction_type = models.CharField(
        max_length=24,
        choices=TransactionType.choices,
    )
    # Positive values add inventory; negative values deduct inventory.
    quantity_change = models.DecimalField(max_digits=14, decimal_places=3)
    reason = models.TextField()
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="inventory_transactions",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
    )
    # Used by the order deduction stage; nullable for manual operations.
    order = models.ForeignKey(
        "store.Order",
        related_name="inventory_transactions",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=~Q(quantity_change=0),
                name="inventory_transaction_nonzero_change",
            ),
            models.UniqueConstraint(
                fields=["order", "inventory_item"],
                condition=Q(
                    transaction_type="order_deduction",
                    order__isnull=False,
                ),
                name="unique_order_inventory_deduction",
            ),
        ]

    def __str__(self):
        return (
            f"{self.get_transaction_type_display()}"
            f" - {self.inventory_item.name}: {self.quantity_change}"
        )


class ProductRequirement(models.Model):
    product = models.ForeignKey(
        "store.Product",
        related_name="requirements",
        on_delete=models.CASCADE,
    )
    inventory_item = models.ForeignKey(
        InventoryItem,
        related_name="product_requirements",
        on_delete=models.PROTECT,
    )
    required_quantity = models.DecimalField(
        max_digits=14,
        decimal_places=3,
        validators=[MinValueValidator(0)],
    )

    class Meta:
        ordering = ["inventory_item__category", "inventory_item__name", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["product", "inventory_item"],
                name="unique_product_inventory_requirement",
            ),
            models.CheckConstraint(
                condition=Q(required_quantity__gt=0),
                name="product_requirement_quantity_positive",
            ),
        ]

    def __str__(self):
        return f"{self.product} requires {self.required_quantity} {self.inventory_item.unit} of {self.inventory_item.name}"


class BuilderRecipePreset(models.Model):
    class Group(models.TextChoices):
        SIZE = "size", "Cake size configuration"
        FLAVOR = "flavor", "Tier flavor"
        DESIGN = "design", "Design style"
        DECORATION = "decoration", "Decoration"

    class SetupStatus(models.TextChoices):
        NEEDS_SETUP = "needs_setup", "Needs setup"
        CONFIGURED = "configured", "Configured"
        NO_CONSUMPTION = "no_consumption", "No additional consumption"

    key = models.CharField(max_length=180, unique=True)
    group = models.CharField(max_length=20, choices=Group.choices)
    option_key = models.CharField(max_length=100)
    label = models.CharField(max_length=180)
    config = models.JSONField(default=dict, blank=True)
    setup_status = models.CharField(
        max_length=20,
        choices=SetupStatus.choices,
        default=SetupStatus.NEEDS_SETUP,
    )
    asset_description = models.TextField(blank=True, default="")
    size_preset = models.ForeignKey(
        "self",
        related_name="flavor_overrides",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
    )
    tier_position = models.CharField(max_length=20, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["group", "label", "tier_position", "id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(group="flavor") | Q(size_preset__isnull=True),
                name="builder_size_context_only_for_flavor",
            ),
            models.UniqueConstraint(
                fields=["option_key", "size_preset", "tier_position"],
                condition=Q(group="flavor", size_preset__isnull=False),
                name="unique_builder_flavor_size_tier_override",
            ),
        ]

    def __str__(self):
        return self.label


class BuilderRecipeRequirement(models.Model):
    preset = models.ForeignKey(
        BuilderRecipePreset,
        related_name="requirements",
        on_delete=models.CASCADE,
    )
    inventory_item = models.ForeignKey(
        InventoryItem,
        related_name="builder_recipe_requirements",
        on_delete=models.PROTECT,
    )
    required_quantity = models.DecimalField(
        max_digits=14,
        decimal_places=3,
        validators=[MinValueValidator(0)],
    )

    class Meta:
        ordering = ["inventory_item__category", "inventory_item__name", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["preset", "inventory_item"],
                name="unique_builder_preset_inventory_requirement",
            ),
            models.CheckConstraint(
                condition=Q(required_quantity__gt=0),
                name="builder_requirement_quantity_positive",
            ),
        ]


class CustomCakeRecipePreset(models.Model):
    """Reusable internal recipe for reference-image cake orders."""
    name = models.CharField(max_length=180, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name", "id"]

    def __str__(self):
        return self.name


class CustomCakeRecipeRequirement(models.Model):
    preset = models.ForeignKey(
        CustomCakeRecipePreset,
        related_name="requirements",
        on_delete=models.CASCADE,
    )
    inventory_item = models.ForeignKey(
        InventoryItem,
        related_name="custom_cake_recipe_requirements",
        on_delete=models.PROTECT,
    )
    required_quantity = models.DecimalField(
        max_digits=14,
        decimal_places=3,
        validators=[MinValueValidator(0)],
    )

    class Meta:
        ordering = ["inventory_item__name", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["preset", "inventory_item"],
                name="unique_custom_cake_preset_inventory_requirement",
            ),
            models.CheckConstraint(
                condition=Q(required_quantity__gt=0),
                name="custom_cake_requirement_quantity_positive",
            ),
        ]


class OrderItemInventoryStatus(models.Model):
    class State(models.TextChoices):
        NEEDS_SETUP = "needs_setup", "Needs inventory setup"
        READY_FOR_REVIEW = "ready_for_review", "Ready for admin review"
        FINALIZED = "finalized", "Finalized"
        NO_CONSUMPTION = "no_consumption", "No inventory consumption"

    order_item = models.OneToOneField(
        "store.OrderItem",
        related_name="inventory_status",
        on_delete=models.PROTECT,
    )
    state = models.CharField(
        max_length=20,
        choices=State.choices,
        default=State.NEEDS_SETUP,
    )
    source = models.CharField(max_length=20, default="custom_order")
    missing_presets = models.JSONField(default=list, blank=True)
    admin_note = models.TextField(blank=True, default="")
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="updated_order_inventory_statuses",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
    )
    updated_at = models.DateTimeField(auto_now=True)
    finalized_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["order_item_id"]

    def __str__(self):
        return f"Inventory setup for order item {self.order_item_id}: {self.state}"


class OrderItemInventoryRequirement(models.Model):
    order_item = models.ForeignKey(
        "store.OrderItem",
        related_name="inventory_requirement_snapshots",
        on_delete=models.PROTECT,
    )
    inventory_item = models.ForeignKey(
        InventoryItem,
        related_name="order_requirement_snapshots",
        on_delete=models.PROTECT,
    )
    inventory_item_name = models.CharField(max_length=150)
    measurement_unit = models.CharField(max_length=30)
    quantity_per_product_unit = models.DecimalField(max_digits=14, decimal_places=3)
    ordered_product_quantity = models.PositiveIntegerField()
    required_quantity_total = models.DecimalField(max_digits=24, decimal_places=3)

    class Meta:
        ordering = ["inventory_item_name", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["order_item", "inventory_item"],
                name="unique_order_item_inventory_snapshot",
            ),
            models.CheckConstraint(
                condition=Q(quantity_per_product_unit__gt=0),
                name="order_snapshot_per_unit_quantity_positive",
            ),
            models.CheckConstraint(
                condition=Q(ordered_product_quantity__gt=0),
                name="order_snapshot_product_quantity_positive",
            ),
            models.CheckConstraint(
                condition=Q(required_quantity_total__gt=0),
                name="order_snapshot_total_quantity_positive",
            ),
        ]

    def __str__(self):
        return (
            f"{self.inventory_item_name}: {self.required_quantity_total} "
            f"{self.measurement_unit} for order item {self.order_item_id}"
        )


class LowStockNotificationSettings(models.Model):
    id = models.PositiveSmallIntegerField(primary_key=True, default=1, editable=False)
    recipient_phone = models.CharField(
        max_length=11,
        validators=[RegexValidator(r"^09\d{9}$", "Enter an 11-digit mobile number starting with 09.")],
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Low-stock notification settings"
        verbose_name_plural = "Low-stock notification settings"

    def __str__(self):
        return f"Low-stock SMS recipient: {self.recipient_phone}"


class LowStockAlert(models.Model):
    class AlertType(models.TextChoices):
        LOW_STOCK = "low_stock", "Low stock"
        RECOVERY = "recovery", "Stock recovered"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SENDING = "sending", "Sending"
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"

    inventory_item = models.ForeignKey(
        InventoryItem,
        related_name="low_stock_alerts",
        on_delete=models.PROTECT,
    )
    inventory_transaction = models.OneToOneField(
        InventoryTransaction,
        related_name="low_stock_alert",
        on_delete=models.PROTECT,
    )
    alert_type = models.CharField(max_length=16, choices=AlertType.choices, default=AlertType.LOW_STOCK)
    cycle = models.PositiveIntegerField()
    item_name = models.CharField(max_length=150)
    remaining_quantity = models.DecimalField(max_digits=14, decimal_places=3)
    minimum_stock_level = models.DecimalField(max_digits=14, decimal_places=3)
    unit = models.CharField(max_length=30)
    message = models.TextField()
    recipient_used = models.CharField(max_length=11, blank=True)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    attempts = models.PositiveIntegerField(default=0)
    last_error = models.TextField(blank=True)
    recovery_note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    attempted_at = models.DateTimeField(null=True, blank=True)
    sent_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["inventory_item", "cycle", "alert_type"],
                name="unique_inventory_low_stock_alert_cycle",
            ),
        ]

    def __str__(self):
        return f"Low-stock alert for {self.item_name} ({self.get_status_display()})"
