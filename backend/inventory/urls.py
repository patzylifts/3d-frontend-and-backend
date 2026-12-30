from django.urls import path

from . import views
from . import builder_views, custom_recipe_views

urlpatterns = [
    path("items/", views.inventory_items, name="inventory_items"),
    path("items/<int:item_id>/", views.inventory_item_detail, name="inventory_item_detail"),
    path("items/<int:item_id>/adjust/", views.adjust_inventory_item, name="inventory_adjustment"),
    path("transactions/", views.inventory_transactions, name="inventory_transactions"),
    path("low-stock/settings/", views.low_stock_notification_settings, name="low_stock_settings"),
    path("low-stock/alerts/", views.low_stock_alerts, name="low_stock_alerts"),
    path("low-stock/alerts/<int:alert_id>/retry/", views.retry_low_stock_alert_view, name="retry_low_stock_alert"),
    path("builder-presets/", builder_views.builder_presets, name="builder_presets"),
    path("builder-presets/<int:preset_id>/", builder_views.builder_preset_detail, name="builder_preset_detail"),
    path("custom-cake-recipes/", custom_recipe_views.custom_cake_recipe_presets, name="custom_cake_recipe_presets"),
    path("custom-cake-recipes/<int:preset_id>/", custom_recipe_views.custom_cake_recipe_preset_detail, name="custom_cake_recipe_preset_detail"),
]
