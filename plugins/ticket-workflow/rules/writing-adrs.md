# Writing decision records

Before you draft, edit, plan or review a decision record, such as an ADR, read **Level of detail**.
The `docs.level_of_detail` binding gives it. The default is the plugin's
`shared/level-of-detail.md`. A decision record records a decision and its impacts,
not how the team builds it.

The test for each technical fact: does it change which option wins, or what the signer agrees to?
If it does not, it belongs in the acceptance criteria or the plan of the implementing work item.

When a review finding asks for a mechanism, such as a lock, a retry or a recovery step, do not add
it to the record. State the outcome that must hold, and give the mechanism to the implementing work
item.

<!-- Scoped: the `setup` skill copies this rule into `.claude/rules/` of the repo, and writes its
     `paths:` from the `docs.adr_glob` binding. -->
