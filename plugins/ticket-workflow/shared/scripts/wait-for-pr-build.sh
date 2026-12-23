#!/usr/bin/env bash
# Waits for the build of a pull request, and prints one result line.
#
# Usage: wait-for-pr-build.sh <pr-number> <since> [queue-wait-seconds] [poll-seconds]
#
#   <since>               An ISO 8601 UTC time, such as 2026-12-04T12:59:00Z. The script ignores
#                         builds that were queued before it. Pass the time of the last push.
#   [queue-wait-seconds]  How long to wait for a build to appear. Default 600.
#   [poll-seconds]        The time between polls. Default 60.
#
# Output, one line on stdout, the same on every platform:
#   succeeded <build-id>           The newest build passed.
#   partiallySucceeded <build-id>  The newest build passed with issues.
#   failed <build-id>              The newest build failed.
#   canceled <build-id>            The newest build was cancelled, and no newer build replaced it.
#   no-build                       No build was queued for the pull request since <since>.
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
  echo "usage: wait-for-pr-build.sh <pr-number> <since> [queue-wait-seconds] [poll-seconds]" >&2
  exit 2
fi

platform=$(require_binding platform) || exit 2
impl="$here/$platform/wait-for-pr-build.sh"
if [[ ! -f "$impl" ]]; then
  echo "wait-for-pr-build.sh: no implementation for the platform '$platform': $impl not found" >&2
  exit 2
fi

exec bash "$impl" "$@"
