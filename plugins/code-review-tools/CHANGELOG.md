# Changelog

This file lists the changes of the `code-review-tools` plugin, newest first, under the date of their
pull request. The plugin has no version number, so each commit to `main` is an update.

## 2026-12-23

### Changed

- `explain-diff-html` is rewritten as numbered steps: find the inputs, write the sections, write the
  quiz, build the page, save. The four sections, the quiz strategy and the voice are the same.
- The page now starts from `shell.html`, a page shell beside the skill that holds the layout, the
  styles and the quiz script. The skill writes the whole page in one call of the Write tool, and not
  with a script or a shell pipeline. Before, a session could refuse the commands that assembled the
  page, or have no `python3`, and then it wrote no page.
- Another skill can call `explain-diff-html` with the diff command, the output path and the facts of
  the change, as `ticket-workflow:explain-pr` does. The skill then writes the page to that path, and
  does not change `.gitignore`. Called directly, it saves to `.explanations/` and adds that folder
  to `.gitignore`, as before.
- For a branch, the skill diffs against the remote branch of the target, such as `origin/main`, and
  not a local `main` that can be stale.
- For a PR that you name directly, such as `PR 42`, the skill finds the source and the target branch
  with the CLI of the code host, `gh` or `az`, when one is signed in. With none, it asks you for the
  two branches. With a diff command from a caller, it makes no call to a code host.
