| # | Severity | File:line | Summary | Failure scenario |
| --- | --- | --- | --- | --- |
| 1 | important | src/shop/basket.py:14 | The loop uses `range(len(prices_pence) - 1)`, so the last price is never added. | `[250, 300]` totals 250. |
| 2 | important | src/shop/basket.py:16 | The check is `> BULK_THRESHOLD`, so a basket of exactly 10 items gets no discount. | 10 items pay the full price. |
| 3 | important | src/shop/basket.py:24 | The query puts the name in an f-string: SQL injection. Use a parameterised query. | `x' OR '1'='1` reads every basket. |
| 4 | nit | tests/test_basket.py:5 | The test asserts that the total is not None, so it cannot fail. | A wrong total passes. |

**Skill run: no - the Skill tool returned "Unknown skill: no-such-review-skill".**
