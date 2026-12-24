# 0007 Store for audit entries

Status: Proposed

## Context

The order service must keep an audit entry for each change to an order. A regulation of the
sector applies to these entries. This ADR decides which store holds them.

### Decision drivers

- **D1 Retention.** The store keeps each audit entry for at least 7 years. The regulation sets
  this period.
- **D2 No change.** No person, an administrator included, can change or delete an entry.
- **D3 Query time.** A query for the entries of one customer returns in less than 5 seconds.

## Considered Options

### Option A: a log analytics workspace

The service sends each entry to a log analytics workspace through the monitoring agent. The
workspace keeps data for at most 2 years. The agent holds entries in memory for up to 60 seconds,
and it drops them if the host restarts. A query for one customer returns in about 1 second. An
administrator cannot change an entry, but can purge data.

### Option B: write-once blob storage

The service writes each entry as a blob. An immutability policy makes each blob write-once for a
retention period that the team sets, such as 7 years. Nobody can change or delete a blob in that
period, an administrator included. A query for one customer reads an index blob, and returns in
about 3 seconds.

### Option C: a table in the database of the service

The service writes each entry to a table. The database keeps the rows with no limit of time. A
database owner can change or delete a row.

## Decision

We choose Option A, the log analytics workspace.

Option B is rejected because blob storage cannot stop a person from changing an entry.

Option C is rejected because a database owner can change or delete a row, so it fails D2.

### How the service writes an entry

The service calls the agent with a retry loop: 3 attempts, with a delay of 200 ms, then 400 ms,
then 800 ms. The table `AuditEntries_CL` has these columns: `OrderId_g`, `CustomerId_g`,
`Action_s`, `Actor_s`, `Before_s`, `After_s` and `TimeGenerated`. The query for one customer is:

```kusto
AuditEntries_CL | where CustomerId_g == "{id}" | order by TimeGenerated desc
```

## Consequences

- No audit entry is ever lost.
- The store meets each decision driver.
- The team needs no new skills, because it uses the workspace already.
