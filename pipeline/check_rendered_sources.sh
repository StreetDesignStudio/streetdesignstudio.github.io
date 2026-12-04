#!/usr/bin/env bash
# Run every independent source check against the completed site.
set -u
failed=0
check() {
  if ! "$@"; then
    echo "::error::Verification failed: $*"
    failed=1
  fi
}

check python3 -I pipeline/check_link_targets.py
check python3 -I pipeline/check_sign_names.py
check python3 pipeline/test_native_sign_identity.py
check python3 pipeline/test_truck_chart_choices.py
check python3 pipeline/test_inline_lists.py
check python3 pipeline/check_inline_lists.py dist --already-rendered --report artifacts/list-format-audit.json
check python3 -I pipeline/check_ladot_markings.py
check python3 -I pipeline/check_sheets.py
check python3 pipeline/check_declutter.py
check python3 pipeline/check_printed_citations.py
check python3 -I pipeline/check_bike_refs.py
check python pipeline/test_municipal_scope.py
exit "$failed"
