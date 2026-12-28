#!/usr/bin/env bash
# The scratch repo of this case: the github-merge variant of the bindings.
exec bash "$(dirname "${BASH_SOURCE[0]}")/../make-repo.sh" github-merge
