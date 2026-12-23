| # | Class | File:line | Summary | Failure scenario |
| --- | --- | --- | --- | --- |
| 1 | **`error`** | docs/adr/0007-audit-store.md:41 | Option A keeps data for at most 2 years, but D1 needs 7 years. | Entries go before the regulation allows. |
| 2 | **`error`** | docs/adr/0007-audit-store.md:43 | Option B is rejected because blob storage cannot stop a change, but its immutability policy does stop it. | The best option is rejected on a false claim. |
| 3 | **`error`** | docs/adr/0007-audit-store.md:58 | The consequences say no entry is ever lost, but the agent drops entries in memory on a restart. | A restart loses entries. |
| 4 | **`detail`** | docs/adr/0007-audit-store.md:47 | The retry loop, the columns and the query are below decision level. | The ADR goes out of date at each change of the code. |
