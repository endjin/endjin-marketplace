| # | Severity | Finding | Where | Failure scenario |
| --- | --- | --- | --- | --- |
| 1 | significant | The plan skips archived orders even though export_orders_csv already emits created_at for customer_id. | Components 1 | A customer gets an incomplete file. |
