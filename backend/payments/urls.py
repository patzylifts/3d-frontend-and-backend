# payments/urls.py
from django.urls import path
from . import views

urlpatterns = [
    path('<int:order_id>/checkout/', views.create_checkout_session), 
    path('<int:order_id>/checkout/cancel/', views.cancel_pending_checkout),
    path(
        '<int:order_id>/return/success/',
        views.checkout_success_return,
        name='checkout-success-return',
    ),
    path(
        '<int:order_id>/return/cancel/',
        views.checkout_cancel_return,
        name='checkout-cancel-return',
    ),
    path('webhook/', views.paymongo_webhook),
]
