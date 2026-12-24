#!/usr/bin/env bash
# Waits for the build of a pull request, and prints one result line.
#
# Usage: wait-for-pr-build.sh <pr-number> <since> [queue-wait-seconds] [poll-seconds] [settle-seconds]
#
#   <since>               An ISO 8601 UTC time, such as 2026-12-04T12:59:00Z. The script ignores
#                         builds that were queued before it. Pass the time of the last push.
#   [queue-wait-seconds]  How long to wait for a build to appear. Default 600.
#   [poll-seconds]        The time between polls. Default 60.
#   [settle-seconds]      GitHub only: the time between the two reads that confirm a success.
#                         Default [poll-seconds], and 30 at most.
#
# Output, one line on stdout, the same on every platform:
#   succeeded <build-id>           Each build passed.
#   partiallySucceeded <build-id>  A build passed with issues, and none failed.
#   failed <build-id>              A build failed.
#   canceled <build-id>            A build was cancelled, and no newer build replaced it.
#   no-build                       No build was queued for the pull request since <since>.
#
# A pull request can have more than one build: a build of each pipeline on Azure DevOps, and a set
# of checks on GitHub. The script waits for them all, and looks at the newest build of each
# pipeline. The header of each <platform>/wait-for-pr-build.sh gives the build id of its lines.
#
# Exit status 1, with no line on stdout: the reads of the platform still failed when
# [queue-wait-seconds] ended. The script prints the error on stderr.
#
# This script is the entry point for every platform. It reads the `platform` binding, and runs
# <platform>/wait-for-pr-build.sh beside it with the same arguments. The script reads builds only.

set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
BINDINGS_CALLER=wait-for-pr-build.sh
# shellcheck source=bindings.sh
. "$here/bindings.sh"

if [[ $# -lt 2 ]]; then
  echo "usage: wait-for-pr-build.sh <pr-number> <since> [queue-wait-seconds] [poll-seconds] [settle-seconds]" >&2
  exit 2
fi

platform=$(require_binding platform) || exit 2
impl="$here/$platform/wait-for-pr-build.sh"
if [[ ! -f "$impl" ]]; then
  echo "wait-for-pr-build.sh: no implementation for the platform '$platform': $impl not found" >&2
  exit 2
fi

exec bash "$impl" "$@"
