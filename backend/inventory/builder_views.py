from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from .builder_serializers import BuilderRecipePresetSerializer
from .models import BuilderRecipePreset


@api_view(["GET", "POST"])
@permission_classes([IsAdminUser])
def builder_presets(request):
    if request.method == "GET":
        presets = BuilderRecipePreset.objects.select_related("size_preset").prefetch_related(
            "requirements__inventory_item"
        )
        group = request.query_params.get("group")
        if group:
            presets = presets.filter(group=group)
        return Response(BuilderRecipePresetSerializer(presets, many=True).data)

    serializer = BuilderRecipePresetSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        preset = serializer.save()
    except IntegrityError:
        return Response(
            {"error": "A recipe preset already exists for this option, size, and tier."},
            status=status.HTTP_409_CONFLICT,
        )
    return Response(BuilderRecipePresetSerializer(preset).data, status=status.HTTP_201_CREATED)


@api_view(["PATCH"])
@permission_classes([IsAdminUser])
@transaction.atomic
def builder_preset_detail(request, preset_id):
    preset = get_object_or_404(
        BuilderRecipePreset.objects.select_for_update(of=("self",)).select_related("size_preset").prefetch_related(
            "requirements__inventory_item"
        ),
        pk=preset_id,
    )
    serializer = BuilderRecipePresetSerializer(preset, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    try:
        preset = serializer.save()
    except IntegrityError:
        return Response(
            {"error": "A recipe preset already exists for this option, size, and tier."},
            status=status.HTTP_409_CONFLICT,
        )
    return Response(BuilderRecipePresetSerializer(preset).data)
