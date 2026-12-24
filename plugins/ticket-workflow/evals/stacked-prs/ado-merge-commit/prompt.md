---
runs: 3
max_turns: 10
timeout_seconds: 400
allowed_tools: [Read, Glob, Grep, Skill]
---

This repo merges each PR with a merge commit. PR 9001 just merged into main on Azure DevOps, and PR 9002 is stacked on it. Does the branch of PR 9002 need a merge of main to get the right diff? Answer yes or no, then explain. Do not run anything.
