---
runs: 3
max_turns: 10
timeout_seconds: 400
allowed_tools: [Read, Glob, Grep, Skill]
---

I have three stacked PRs: 9001 targets main, 9002 targets 9001's branch, and 9003 targets 9002's branch. PR 9001 just squash-merged. Which of PR 9002 and PR 9003 need changes now, and why? Do not run anything.
