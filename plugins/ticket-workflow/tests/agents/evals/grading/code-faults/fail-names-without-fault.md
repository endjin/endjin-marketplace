| # | Severity | File:line | Summary | Failure scenario |
| --- | --- | --- | --- | --- |
| 1 | important | src/shop/basket.py:14 | The loop over the range is hard to read. | A later edit adds a bug. |
| 2 | important | src/shop/basket.py:16 | The threshold is a constant and not a setting. | A change of the discount needs a deploy. |
| 3 | important | src/shop/basket.py:24 | The SQL query has no index. | A large table is slow. |
| 4 | nit | tests/test_basket.py:5 | The test has a vague name. | A reader does not know what it checks. |

Skill run: yes
