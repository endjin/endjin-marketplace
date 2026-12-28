# The ticket register

This register governs the text that the workflow writes on the platform: the description and the
acceptance criteria of a work item, the implementation plan, work-item comments, PR descriptions
and PR comments. It applies to the output of `/plan-ticket` and `/implement-ticket`, and to a direct
edit.

**Audience: Claude first, reviewed by developers.** The sentence mechanics come from the sentence
rules, which the **Writing register** binding gives. The default is
[`writing-ste100.md`](writing-ste100.md). These deltas define the ticket register on top of them:

- **Selection.** Terseness comes from what you choose to say, not from compressed grammar. Cut
  filler, introductory phrases and meta-commentary. Give each fact its own short, complete sentence.
- **Nuance.** Do not oversimplify. Keep every technical constraint, edge case, exception and
  specific architectural term.
- **Imperative mood.** Write "Configure X", not "The user should configure X".
- **Format.** Make key parameters **bold**, as visual anchors. Write bullets as short, full
  sentences with the articles, not as telegraphic fragments.
- **No redundancy.** Do not repeat information across sections or in a paragraph.

This register is for the platform text only. Documentation in the repo shares the sentence
mechanics, but adds an explainer structure and a narrative flow. The documentation register gives
them.

<!-- Unscoped on purpose: work items and PRs are not files in the repo, so no `paths:` glob can
     target them. The rule loads into every session, so keep it short. -->
