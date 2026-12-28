# Azure DevOps: the wiki rules

These rules apply when the `docs.wiki` binding is `yes`: the docs root of the repo is published as
an Azure DevOps code wiki. File names and heading anchors are **hard constraints**. A mistake breaks
a page or a link, and it does not give an error.

`check-docs.sh` of `review-adr` checks the path length, a space in a path and the heading
punctuation. It cannot check the other rules.

## File names

Each file and folder name under the docs root is a wiki page name.

- **No spaces.** Azure DevOps is explicit: *"To avoid errors in page syntax and browser navigation,
  don't use the space character in page file names."* Use `-` instead.
- **Never `/`, `\` or `#`.** Use no Unicode control or surrogate characters, and no leading or
  trailing `.`.
- **A hyphen shows as a space in the page title.** `part1-part2-part3.md` becomes the page
  "part1 part2 part3". A `YYYY-MM-DD` prefix shows as "2026 02 12".
- **A name is unique in its folder, and case-sensitive.**
- **The fully qualified path is 235 characters or fewer.** The full path is the repo URL, then the
  folder path and the file name. The repo URL is `{organisation url}/{project}/_git/{repo}/`, with
  the values of the bindings. Subtract its length from 235 to get the limit of the repo-relative
  path, and write it in the `docs.wiki_max_path` binding. `check-docs.sh` reports an error for a
  longer path. With none, it uses 130 characters, which suits a repo URL of about 105 characters.
- `:` `<` `>` `*` `?` `|` `"` are permitted, but the wiki URL-encodes them (`%3A`, `%2A`, `%3F`,
  `%7C`, `%22`). Avoid them, unless the title needs one.
- **A folder shows blank in the table of contents unless it holds at least one file of its own.**
  Give each folder a `README.md`.

**A rename of a published page breaks its wiki URL and each inbound link.** If you must rename one,
search the whole repo for the plain form and the `%20`-encoded form of the old name. Look for a
reference that wraps across two lines, such as in a code comment.

Reference: [wiki file naming conventions](https://learn.microsoft.com/en-us/azure/devops/project/wiki/wiki-file-structure#file-naming-conventions).

## Heading anchors

The same publishing constraint applies to headings, and it fails silently. **Write a heading that a
link can point at with no punctuation.** Use letters, digits, spaces and hyphens only.

The wiki and the other renderers do not agree about anchors. The wiki lowercases a heading,
hyphenates its spaces and **keeps its punctuation**. The GitHub rule, which the repo file view and
the VS Code preview follow, removes the punctuation. So one heading gets two anchors:

| heading | on the wiki | everywhere else |
|---|---|---|
| `### Chunking (mandatory, not an optimisation)` | `chunking-(mandatory,-not-an-optimisation)` | `chunking-mandatory-not-an-optimisation` |

A relative link cannot satisfy both rules. A link in the GitHub form does not navigate on the wiki.
The reader lands at the top of the page, with no error and nothing in the source to explain it. A
percent-encoded anchor reverses the problem, and does not solve it. A heading with no punctuation
solves it, because the two rules then agree.

Commas, colons, dots and dashes behave as parentheses do. Do not audit this with a search for
brackets. Compute both slugs for each heading, and compare them:

```python
gh  = re.sub(r"\s+", "-", re.sub(r"[^\w\s-]", "", h.strip().lower()))   # removes punctuation
ado = re.sub(r"\s+", "-", h.strip().lower())                            # keeps it
```

There are two traps when you check this again.

- **The API cannot answer it.** The `wiki` tool of the MCP server, with the action
  `get_page_content`, and the wiki REST endpoint both return the Markdown source, even when you ask
  for `text/html`. Only a browser can show it: open the page and select the anchor icon of a heading.
- **The [Markdown guidance](https://learn.microsoft.com/en-us/azure/devops/project/wiki/markdown-guidance)
  of Azure DevOps is wrong here.** Its example, `#### Team #1 : Release Wiki!`, gives
  `#team-1--release-wiki`. That is the GitHub rule, not the behaviour of the product.

<!-- Scoped: the `setup` skill copies this rule into `.claude/rules/` of the repo when `docs.wiki` is
     `yes`, and writes its `paths:` from the `docs.root` binding. -->
