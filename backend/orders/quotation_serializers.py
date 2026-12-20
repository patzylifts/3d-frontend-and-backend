from decimal import Decimal

from rest_framework import serializers

from chat.models import Quotation, QuotationLine


class QuotationLineSerializer(serializers.ModelSerializer):
    line_total = serializers.SerializerMethodField()

    class Meta:
        model = QuotationLine
        fields = ["id", "description", "reason", "quantity", "unit_price", "line_total", "position"]
        read_only_fields = fields

    def get_line_total(self, obj):
        return f"{obj.line_total.quantize(Decimal('0.01')):.2f}"


class QuotationSerializer(serializers.ModelSerializer):
    created_by_name = serializers.SerializerMethodField()
    lines = QuotationLineSerializer(many=True, read_only=True)

    class Meta:
        model = Quotation
        fields = [
            "id", "order", "created_by", "created_by_name", "amount", "status",
            "revision_number", "published_at", "created_at", "accepted_at", "lines",
        ]
        read_only_fields = fields

    def get_created_by_name(self, obj):
        return obj.created_by.username if obj.created_by else "System"


class QuotationLineInputSerializer(serializers.Serializer):
    description = serializers.CharField(max_length=200, allow_blank=False, trim_whitespace=True)
    reason = serializers.CharField(required=False, allow_blank=True, max_length=2000, trim_whitespace=True)
    quantity = serializers.DecimalField(max_digits=12, decimal_places=3, min_value=Decimal("0.001"), required=False, default=Decimal("1"))
    unit_price = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.00"))


class QuotationDraftInputSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["save_draft", "publish"])
    quotation_id = serializers.IntegerField(min_value=1, required=False)
    lines = QuotationLineInputSerializer(many=True, allow_empty=True)

    def validate_lines(self, lines):
        if self.initial_data.get("action") == "publish" and not lines:
            raise serializers.ValidationError("Add at least one quotation line before publishing.")
        total = sum((row["quantity"] * row["unit_price"] for row in lines), Decimal("0.00"))
        if total <= 0 and self.initial_data.get("action") == "publish":
            raise serializers.ValidationError("Published quotation total must be greater than zero.")
        if total > Decimal("99999999.99"):
            raise serializers.ValidationError("Quotation total is too large.")
        return lines
