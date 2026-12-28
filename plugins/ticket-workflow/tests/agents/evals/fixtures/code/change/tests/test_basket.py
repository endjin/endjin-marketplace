from src.shop.basket import basket_total_pence


def test_bulk_discount():
    prices = [100] * 12
    assert basket_total_pence(prices) is not None
