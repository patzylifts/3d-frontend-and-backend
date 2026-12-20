from django.db import transaction
from rest_framework import serializers

from .models import BuilderRecipePreset, BuilderRecipeRequirement, InventoryItem


class BuilderRecipeRequirementSerializer(serializers.ModelSerializer):
    inventory_item = serializers.PrimaryKeyRelatedField(queryset=InventoryItem.objects.all())
    inventory_item_name = serializers.CharField(source="inventory_item.name", read_only=True)
    unit = serializers.CharField(source="inventory_item.unit", read_only=True)
    category = serializers.CharField(source="inventory_item.category", read_only=True)

    class Meta:
        model = BuilderRecipeRequirement
        fields = ["id", "inventory_item", "inventory_item_name", "category", "unit", "required_quantity"]
        read_only_fields = ["id", "inventory_item_name", "category", "unit"]

    def validate_required_quantity(self, value):
        if value <= 0:
            raise serializers.ValidationError("Required quantity must be greater than zero.")
        return value


class BuilderRecipePresetSerializer(serializers.ModelSerializer):
    requirements = BuilderRecipeRequirementSerializer(many=True, required=False)

    class Meta:
        model = BuilderRecipePreset
        # Partial updates do not include group/size_preset, so DRF's generated
        # conditional unique validator cannot evaluate the constraint safely.
        # Database constraints remain authoritative and views translate conflicts.
        validators = []
        fields = [
            "id", "key", "group", "option_key", "label", "config", "setup_status",
            "asset_description", "size_preset", "tier_position", "requirements",
        ]

    def validate(self, attrs):
        group = attrs.get("group", getattr(self.instance, "group", None))
        size_preset = attrs.get("size_preset", getattr(self.instance, "size_preset", None))
        tier_position = attrs.get("tier_position", getattr(self.instance, "tier_position", ""))
        requirements = attrs.get("requirements")
        status = attrs.get("setup_status", getattr(self.instance, "setup_status", "needs_setup"))

        if size_preset and (group != BuilderRecipePreset.Group.FLAVOR or size_preset.group != BuilderRecipePreset.Group.SIZE):
            raise serializers.ValidationError({"size_preset": "A size-specific override must be a flavor preset linked to a cake size preset."})
        if size_preset and not tier_position:
            raise serializers.ValidationError({"tier_position": "Choose the tier position for this flavor override."})
        if requirements is not None:
            inventory_ids = [row["inventory_item"].pk for row in requirements]
            if len(inventory_ids) != len(set(inventory_ids)):
                raise serializers.ValidationError({"requirements": "An inventory item can only appear once in a preset."})
            existing_ids = set(self.instance.requirements.values_list("inventory_item_id", flat=True)) if self.instance else set()
            inactive_new = [row["inventory_item"].name for row in requirements
                            if not row["inventory_item"].is_active and row["inventory_item"].pk not in existing_ids]
            if inactive_new:
                raise serializers.ValidationError({"requirements": f"Inactive inventory items cannot be newly assigned: {', '.join(inactive_new)}."})
            if status == BuilderRecipePreset.SetupStatus.CONFIGURED and not requirements:
                raise serializers.ValidationError({"requirements": "A configured preset needs at least one inventory requirement."})
            if status == BuilderRecipePreset.SetupStatus.NO_CONSUMPTION and requirements:
                raise serializers.ValidationError({"requirements": "Remove requirements before marking this preset as no consumption."})
        elif self.instance:
            has_requirements = self.instance.requirements.exists()
            if status == BuilderRecipePreset.SetupStatus.CONFIGURED and not has_requirements:
                raise serializers.ValidationError({"requirements": "A configured preset needs at least one inventory requirement."})
            if status == BuilderRecipePreset.SetupStatus.NO_CONSUMPTION and has_requirements:
                raise serializers.ValidationError({"requirements": "Remove requirements before marking this preset as no consumption."})
        elif status == BuilderRecipePreset.SetupStatus.CONFIGURED:
            raise serializers.ValidationError({"requirements": "A configured preset needs at least one inventory requirement."})
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        requirements = validated_data.pop("requirements", [])
        preset = BuilderRecipePreset.objects.create(**validated_data)
        for row in requirements:
            BuilderRecipeRequirement.objects.create(preset=preset, **row)
        return preset

    @transaction.atomic
    def update(self, instance, validated_data):
        requirements = validated_data.pop("requirements", None)
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()
        if requirements is not None:
            instance.requirements.all().delete()
            for row in requirements:
                BuilderRecipeRequirement.objects.create(preset=instance, **row)
        return instance
