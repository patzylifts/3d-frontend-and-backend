from django.db import transaction
from rest_framework import serializers

from .models import CustomCakeRecipePreset, CustomCakeRecipeRequirement, InventoryItem


class CustomCakeRecipeRequirementSerializer(serializers.ModelSerializer):
    inventory_item = serializers.PrimaryKeyRelatedField(queryset=InventoryItem.objects.all())
    inventory_item_name = serializers.CharField(source="inventory_item.name", read_only=True)
    unit = serializers.CharField(source="inventory_item.unit", read_only=True)

    class Meta:
        model = CustomCakeRecipeRequirement
        fields = ["inventory_item", "inventory_item_name", "unit", "required_quantity"]

    def validate_inventory_item(self, item):
        if not item.is_active:
            raise serializers.ValidationError("Select an active inventory item.")
        return item


class CustomCakeRecipePresetSerializer(serializers.ModelSerializer):
    requirements = CustomCakeRecipeRequirementSerializer(many=True)

    class Meta:
        model = CustomCakeRecipePreset
        fields = ["id", "name", "requirements", "created_at", "updated_at"]
        read_only_fields = ["id", "created_at", "updated_at"]

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Recipe name cannot be blank.")
        return value

    def validate_requirements(self, rows):
        ids = [row["inventory_item"].pk for row in rows]
        if len(ids) != len(set(ids)):
            raise serializers.ValidationError("Each inventory item can only appear once.")
        if not rows:
            raise serializers.ValidationError("Add at least one inventory requirement.")
        return rows

    @transaction.atomic
    def create(self, validated_data):
        rows = validated_data.pop("requirements")
        preset = CustomCakeRecipePreset.objects.create(**validated_data)
        self._replace(preset, rows)
        return preset

    @transaction.atomic
    def update(self, instance, validated_data):
        rows = validated_data.pop("requirements", None)
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()
        if rows is not None:
            self._replace(instance, rows)
        return instance

    @staticmethod
    def _replace(preset, rows):
        CustomCakeRecipeRequirement.objects.filter(preset=preset).delete()
        CustomCakeRecipeRequirement.objects.bulk_create([
            CustomCakeRecipeRequirement(
                preset=preset,
                inventory_item=row["inventory_item"],
                required_quantity=row["required_quantity"],
            )
            for row in rows
        ])
