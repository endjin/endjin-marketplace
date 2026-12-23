# Writing documentation

This rule gives the **voice** of the documentation in the repo. The documentation profile in the
bindings gives the facts of the project: the docs root, the folders of each register, the glossary
and the level of detail. When the `docs.wiki` binding is `yes`, the wiki rules of the platform
adapter also apply. They are hard constraints on file names and headings.

## Two registers

The documentation has two registers, split by folder. The `docs.product_paths` binding gives the
folders of the product register. Every other document under the docs root is in the technical
register. A generated file under `docs.exclude` follows the skill that writes it.

The technical register shares its sentence mechanics with the ticket register. Both follow the
sentence rules, which the **Writing register** binding gives. The difference is the structure and
the flow: a document is an explainer with a narrative thread, not a list of facts.

### The technical register

**Audience:** developers, architects, technical users and Claude.

Write the hybrid register: an explainer structure, carried by STE sentences. Put the context
before the detail, connect the sections with smooth transitions, and apply the sentence rules in
each sentence.

- Aim at content that a **mid-level developer** can follow without help.
- For a **less familiar tool or technology**, give enough detail for a developer to understand what
  happens, and **link** to its external documentation.
- **Link, do not restate,** when you refer to other documentation. Use relative links between
  documents.
- Use the terms of the glossary that the `docs.glossary` binding gives. If a term that you need is
  not there, **add it**. Do not coin a synonym.

Decision records also follow the house structure that the **Decision records** binding gives, and
keep to **Level of detail**. The ADR rule, [`writing-adrs.md`](writing-adrs.md), summarises it.

### The product register

**Audience:** business users and Claude.

Write with clarity and flow: engaging prose, with smooth transitions between the sections.
**Prefer ease of reading to terseness.** The STE core does not apply here.

- **Avoid technical terms**, unless one is necessary.
- **Link** when you refer to other documentation.
- Use the terms of the glossary, and **add** each term that is missing.

<!-- Scoped: the `setup` skill copies this rule into `.claude/rules/` of the repo, and writes its
     `paths:` from the `docs.root` binding. -->
