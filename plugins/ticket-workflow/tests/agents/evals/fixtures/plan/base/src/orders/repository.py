"""Reads the orders from the database."""
from .models import Order

_ORDERS: list[Order] = []


def orders_for_customer(customer_id: int) -> list[Order]:
    return [o for o in _ORDERS if o.customer_id == customer_id]
