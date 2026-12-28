# Level of detail

This is the default reference for the detail that a decision record, such as an ADR, holds. The
`docs.level_of_detail` binding of `project.md` can point at the project's own
reference in place of this file.

## What a decision record holds

A decision record records a decision and its impacts. It does not record how the team builds the
decision.

- **Hold** the question, the scope, the options, the decision drivers with their sources, the
  preferred option, and the consequences.
- **Hold** each limit that a signer must accept, such as a guarantee that the decision cannot give.
- **Leave out** each mechanism: API calls, table and column design, error handling, tests and
  grants. The work items that implement the decision choose the mechanism.

## The test for each fact

Ask one question for each technical fact: **does it change which option wins, or what the signer
agrees to?**

- If it does, keep it in the record.
- If it does not, move it to the acceptance criteria or the plan of the work item that implements
  the decision.

## A finding that asks for a mechanism

When a review finding asks for a mechanism, such as a lock, a retry or a recovery step, do not add
it to the record. State the outcome that must hold, such as "a retry writes no second entry". Give
the mechanism to the work item that implements the decision.

## Size

A record near decision level is short. The `docs.adr_max_words` and `docs.adr_max_code_spans`
bindings give the budget of the project. A record over its budget, or with many API names and
settings, usually holds implementation detail.
