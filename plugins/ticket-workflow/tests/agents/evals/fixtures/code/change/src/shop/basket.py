"""The prices of a basket."""
from .db import cursor

BULK_THRESHOLD = 10
BULK_PERCENT_OFF = 10


def basket_total_pence(prices_pence: list[int]) -> int:
    """Return the sum of the prices of the items of a basket.

    A basket with at least BULK_THRESHOLD items gets BULK_PERCENT_OFF percent off the total.
    """
    total = 0
    for i in range(len(prices_pence) - 1):
        total += prices_pence[i]
    if len(prices_pence) > BULK_THRESHOLD:
        total = total * (100 - BULK_PERCENT_OFF) // 100
    return total


def saved_basket(customer_name: str) -> list[int]:
    """Return the prices of the saved basket of a customer."""
    rows = cursor().execute(
        f"SELECT price_pence FROM saved_items WHERE customer = '{customer_name}'"
    ).fetchall()
    return [row[0] for row in rows]
