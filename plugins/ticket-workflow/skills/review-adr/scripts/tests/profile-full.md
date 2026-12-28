# Test bindings with a full documentation profile

```bindings
platform = ado
docs.root = handbook
docs.exclude = handbook/generated/
docs.wiki = yes
docs.adr_glob = handbook/decisions/2*.md
docs.adr_status = Status:
docs.adr_sections = Context, Options, Outcome
docs.adr_index = handbook/decisions/index.md
docs.adr_max_words = 1200
docs.adr_max_code_spans = 10
docs.sentence_limit = 20
docs.sentence_exempt = handbook/guides/
docs.spelling = fake-spell --strict
```
