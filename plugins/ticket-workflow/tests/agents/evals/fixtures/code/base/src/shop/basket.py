"""The prices of a basket."""


def basket_total_pence(prices_pence: list[int]) -> int:
    """Return the sum of the prices of the items of a basket."""
    total = 0
    for price in prices_pence:
        total += price
    return total
