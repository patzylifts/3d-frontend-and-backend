from django.db import IntegrityError
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from .custom_recipe_serializers import CustomCakeRecipePresetSerializer
from .models import CustomCakeRecipePreset


def recipe_queryset():
    return CustomCakeRecipePreset.objects.prefetch_related("requirements__inventory_item")


@api_view(["GET", "POST"])
@permission_classes([IsAdminUser])
def custom_cake_recipe_presets(request):
    if request.method == "GET":
        return Response(CustomCakeRecipePresetSerializer(recipe_queryset(), many=True).data)
    serializer = CustomCakeRecipePresetSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        preset = serializer.save()
    except IntegrityError:
        return Response({"error": "A reusable recipe with this name already exists."}, status=status.HTTP_409_CONFLICT)
    return Response(CustomCakeRecipePresetSerializer(preset).data, status=status.HTTP_201_CREATED)


@api_view(["PATCH"])
@permission_classes([IsAdminUser])
def custom_cake_recipe_preset_detail(request, preset_id):
    preset = get_object_or_404(recipe_queryset(), pk=preset_id)
    serializer = CustomCakeRecipePresetSerializer(preset, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    try:
        preset = serializer.save()
    except IntegrityError:
        return Response({"error": "A reusable recipe with this name already exists."}, status=status.HTTP_409_CONFLICT)
    return Response(CustomCakeRecipePresetSerializer(preset).data)
