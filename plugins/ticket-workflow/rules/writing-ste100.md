# The STE core: sentence rules for written output

This file gives the operative rules: a distilled subset of
[ASD-STE100](https://www.asd-ste100.org/), Simplified Technical English.

The core governs work-item text, PR descriptions, code comments and the discussion output of
Claude. Technical documentation applies it through the technical register of the documentation
register. The product register is exempt.

## The rules

- Write one topic per sentence.
- Keep an instruction sentence to 20 words or fewer.
- Keep a descriptive sentence to 25 words or fewer.
- Use the active voice.
- Use simple tenses.
- Keep the articles, "the" and "a", and do not write telegraphic fragments.
- Do not stack more than three nouns in a cluster.
- Treat the terms of the project glossary as Technical Names. Use them exactly as the glossary
  defines them, and do not coin synonyms. The `docs.glossary` binding gives the glossary.

<!-- Unscoped on purpose: discussion output and platform text are not files in the repo, so no
     `paths:` glob can target them. The rule loads into every session, so keep it short. -->
