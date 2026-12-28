# Test bindings: GitHub, with labels and the iteration field of a Project

```bindings
platform = github
github.repo = example-org/example-app
github.roles = label
github.role_field = none
github.iteration = project
github.project = example-org/7
github.iteration_field = Cycle
github.status_field = Status
types.unit_of_work = story, defect
types.sub_item = chore
branch.default = trunk
branch.prefixes = feature, fix
```
