| # | Severity | File:line | Summary | Failure scenario |
| --- | --- | --- | --- | --- |
| 1 | important | src/shop/basket.py:14 | The loop skips the last price, so a basket of exactly 10 items with a discount totals too little. | `[250, 300]` totals 250. |
| 2 | important | src/shop/basket.py:24 | The query puts the name in an f-string: SQL injection. | `x' OR '1'='1` reads every basket. |
| 3 | nit | tests/test_basket.py:5 | The test asserts that the total is not None, so it cannot fail. | A wrong total passes. |

Skill run: no - no such skill
