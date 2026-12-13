from decimal import Decimal

from django.db import migrations, models


DECORATIONS = [
    ("ginko_leaf", "Ginkgo Leaf", "ginko_leaf", "All Themes"),
    ("cute_flower", "White Flower", "cute_flower", "All Themes"),
    ("giftbox", "Red Gift Box", "giftbox", "All Themes"),
    ("mini_liquor", "Small Bottle", "mini_liquor", "All Themes"),
    ("hershey_kisses", "Chocolate Kiss", "hershey_kisses", "All Themes"),
    ("ribbon", "Bow Ribbon", "ribbon", "All Themes"),
    ("oreo", "Oreo Cookie", "oreo", "All Themes"),
    ("flower1", "Pink Rose", "flower1", "All Themes"),
    ("flower2", "Cream Rose", "flower2", "All Themes"),
    ("figurine", "Figurine", "figurine", "Wedding / Anniversary"),
    ("birthday_topper1", "Birthday Topper 1", "birthday_topper1", "Birthday"),
    ("birthday_topper2", "Birthday Topper 2", "birthday_topper2", "Birthday"),
    ("congrats_topper", "Congrats Topper", "congrats_topper", "Others"),
    ("happy_anniv_topper", "Happy Anniversary Topper", "happy_anniv_topper", "Wedding / Anniversary"),
    ("love_topper", "Love Topper", "love_topper", "Wedding / Anniversary"),
    ("wedding_topper", "Wedding Topper", "wedding_topper", "Wedding / Anniversary"),
]


def seed_decorations(apps, schema_editor):
    AddonPricing = apps.get_model("store", "AddonPricing")
    for key, name, blender_name, theme_group in DECORATIONS:
        AddonPricing.objects.update_or_create(
            key=key,
            defaults={
                "name": name,
                "blender_name": blender_name,
                "theme_group": theme_group,
                "price": Decimal("0.00"),
            },
        )


class Migration(migrations.Migration):
    dependencies = [
        ("store", "0035_loginattempt"),
    ]

    operations = [
        migrations.AddField(
            model_name="addonpricing",
            name="blender_name",
            field=models.CharField(blank=True, max_length=100),
        ),
        migrations.AddField(
            model_name="addonpricing",
            name="theme_group",
            field=models.CharField(blank=True, max_length=50),
        ),
        migrations.AddField(
            model_name="addonpricing",
            name="active",
            field=models.BooleanField(default=True),
        ),
        migrations.RunPython(seed_decorations, migrations.RunPython.noop),
    ]
