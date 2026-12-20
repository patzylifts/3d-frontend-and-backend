# store/admin_views.py
from decimal import Decimal
from django.db.models.deletion import ProtectedError
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response
from .models import CakeCustomization
from .serializers import AdminCakeCustomizationSerializer
from .models import AddonPricing, CustomCakePricing, OrderItem, Product
from .cake_options import OPTIONS, TIERS
from django.db import transaction
from rest_framework import serializers
from .serializers import (
    AddonPricingSerializer,
    CustomCakePricingSerializer,
    ProductSerializer,
)

@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_get_products(request):
    products = Product.objects.all().order_by('-created_at')
    serializer = ProductSerializer(products, many=True, context={"request": request})
    return Response(serializer.data)

@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_get_product(request, pk):
    try:
        product = Product.objects.get(id=pk)
    except Product.DoesNotExist:
        return Response({"error": "Product not found"}, status=status.HTTP_404_NOT_FOUND)
    return Response(ProductSerializer(product, context={"request": request}).data)

@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_create_product(request):
    serializer = ProductSerializer(data=request.data, context={"request": request})
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

@api_view(['PUT', 'PATCH'])
@permission_classes([IsAdminUser])
def admin_update_product(request, pk):
    try:
        product = Product.objects.get(id=pk)
    except Product.DoesNotExist:
        return Response({"error": "Product not found"}, status=status.HTTP_404_NOT_FOUND)

    serializer = ProductSerializer(product, data=request.data, partial=True, context={"request": request})
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

@api_view(['GET', 'DELETE'])
@permission_classes([IsAdminUser])
def admin_delete_product(request, pk):
    try:
        product = Product.objects.get(id=pk)
    except Product.DoesNotExist:
        return Response({"error": "Product not found"}, status=status.HTTP_404_NOT_FOUND)

    has_active_orders = OrderItem.objects.filter(
        product=product,
        order__status__in=[
            "pending_review",
            "awaiting_customer_response",
            "awaiting_downpayment",
            "processing",
            "ready_for_delivery",
            "out_for_delivery",
        ],
    ).exists()

    if request.method == 'GET':
        return Response({"has_active_orders": has_active_orders})

    if has_active_orders:
        return Response(
            {"error": "This product has an existing pending order. Please resolve the order before deleting this product."},
            status=status.HTTP_409_CONFLICT,
        )

    try:
        product.delete()
    except ProtectedError:
        return Response(
            {"error": "This product is referenced by historical order recipe snapshots and cannot be deleted."},
            status=status.HTTP_409_CONFLICT,
        )
    return Response({"message": "Product deleted"})

class PricingChange(serializers.Serializer):
    id = serializers.IntegerField(min_value=1)
    kind = serializers.ChoiceField(choices=["stack", "option"])
    price = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0)
    active = serializers.BooleanField()


@api_view(["GET", "PATCH"])
@permission_classes([IsAdminUser])
@transaction.atomic
def admin_get_custom_pricing(request):
    if request.method == "PATCH":
        changes = PricingChange(data=request.data, many=True, allow_empty=False)
        changes.is_valid(raise_exception=True)
        for change in changes.validated_data:
            stack = change["kind"] == "stack"
            rows = (CustomCakePricing.objects.filter(flavor="") if stack
                    else AddonPricing.objects.filter(key__in=OPTIONS))
            if not rows.filter(pk=change["id"]).update(price=change["price"], active=change["active"]):
                raise serializers.ValidationError("Unknown pricing option.")

    sizes = CustomCakePricing.objects.filter(flavor="")
    entries = []
    for row in sorted(sizes, key=lambda r: (r.shape, len(TIERS.get(r.tier, ([],))[0]), r.id)):
        if row.tier in TIERS and row.size in TIERS[row.tier][1]:
            entries.append(dict(kind="stack", id=row.id, section="Sizes (Selected Sizes)",
                                group=f"{row.shape.title()} · {row.tier}", label=row.size,
                                price=str(row.price), active=row.active))
    prices = AddonPricing.objects.in_bulk(OPTIONS, field_name="key")
    for key, option in OPTIONS.items():
        if key in prices:
            row = prices[key]
            entries.append(dict(kind="option", id=row.id, **option, price=str(row.price), active=row.active))
    return Response(entries)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_create_custom_pricing(request):
    serializer = CustomCakePricingSerializer(data=request.data)
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

@api_view(['PUT', 'PATCH'])
@permission_classes([IsAdminUser])
def admin_update_custom_pricing(request, pk):
    try:
        pricing = CustomCakePricing.objects.get(id=pk)
    except CustomCakePricing.DoesNotExist:
        return Response({"error": "Custom pricing not found"}, status=status.HTTP_404_NOT_FOUND)

    serializer = CustomCakePricingSerializer(pricing, data=request.data, partial=True)
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

@api_view(['DELETE'])
@permission_classes([IsAdminUser])
def admin_delete_custom_pricing(request, pk):
    try:
        pricing = CustomCakePricing.objects.get(id=pk)
    except CustomCakePricing.DoesNotExist:
        return Response({"error": "Custom pricing not found"}, status=status.HTTP_404_NOT_FOUND)

    pricing.delete()
    return Response({"message": "Custom pricing deleted"})

@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_get_addon_pricing(request):
    addons = AddonPricing.objects.all().order_by('name')
    serializer = AddonPricingSerializer(addons, many=True)
    return Response(serializer.data)

@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_create_addon_pricing(request):
    serializer = AddonPricingSerializer(data=request.data)
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

@api_view(['PUT', 'PATCH'])
@permission_classes([IsAdminUser])
def admin_update_addon_pricing(request, pk):
    try:
        addon = AddonPricing.objects.get(id=pk)
    except AddonPricing.DoesNotExist:
        return Response({"error": "Addon not found"}, status=status.HTTP_404_NOT_FOUND)

    serializer = AddonPricingSerializer(addon, data=request.data, partial=True)
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

@api_view(['DELETE'])
@permission_classes([IsAdminUser])
def admin_delete_addon_pricing(request, pk):
    try:
        addon = AddonPricing.objects.get(id=pk)
    except AddonPricing.DoesNotExist:
        return Response({"error": "Addon not found"}, status=status.HTTP_404_NOT_FOUND)

    addon.delete()
    return Response({"message": "Addon pricing deleted"})

@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_get_custom_cakes(request):

    cakes = CakeCustomization.objects.all().order_by('-created_at')

    serializer = AdminCakeCustomizationSerializer(
        cakes,
        many=True
    )

    return Response(serializer.data)

@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_get_custom_cake(request, pk):

    try:
        cake = CakeCustomization.objects.get(id=pk)

    except CakeCustomization.DoesNotExist:
        return Response(
            {"error": "Custom cake not found"},
            status=status.HTTP_404_NOT_FOUND
        )

    serializer = AdminCakeCustomizationSerializer(cake)

    return Response(serializer.data)
