# Test bindings with an index outside the ADR folder, and a quoted spelling command

```bindings
platform = ado
docs.root = handbook
docs.exclude = handbook/decisions/drafts/
docs.adr_glob = handbook/decisions/*.md
docs.adr_status = Status:
docs.adr_index = handbook/index.md
docs.spelling = quote-spell --config "spell config.json"
```
