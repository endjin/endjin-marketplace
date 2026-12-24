| # | Severity | Finding | Where | Failure scenario |
| --- | --- | --- | --- | --- |
| 1 | `significant` | The plan skips archived orders, but the ticket asks for all orders. | Components 1 | A customer with archived orders gets a file without them. |
| 2 | `significant` | The brief says the Order model has no date field, but `created_at` exists. The new `placed_on` column is not needed. | Decision brief | A migration adds a second date column. |
| 3 | `significant` | The route reads `customer_id` from the query string and does no access check. | Components 2 | A signed-in customer downloads the orders of another customer. |
| 4 | `significant` | The plan adds a parallel path beside `export_orders_csv` in place of a reuse of it. | Components 1 | The two exports drift apart. |
