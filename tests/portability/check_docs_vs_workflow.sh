#!/usr/bin/env bash
# Static checks for t_9355e32d: docs match portability.yml, scope is docs+workflow only.
# Run from the repo root on the PR branch (needs a local `main` ref).
set -u
fail=0
W=.github/workflows/portability.yml
chk() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; fail=1; fi; }

chk "README: at most one && (prose line)" "[ \$(grep -c '&&' README.md) -le 1 ]"
chk "README: curl.exe health check" "grep -qF 'curl.exe http://localhost:5173/api/v1/health' README.md"
chk "README: bash health check" "grep -qE '^curl http://localhost:5173/api/v1/health' README.md"
chk "README: PowerShell FLUID_ADDR" "grep -qF '\$env:FLUID_ADDR=\"127.0.0.1:9000\"; cargo run -p fluid-api' README.md"
chk "README: PowerShell FLUID_API_URL" "grep -qF '\$env:FLUID_API_URL=\"http://127.0.0.1:9000\"; npm.cmd run dev' README.md"
chk "README: bash FLUID_ADDR" "grep -qF 'FLUID_ADDR=127.0.0.1:9000 cargo run -p fluid-api' README.md"
chk "README: bash FLUID_API_URL" "grep -qF 'FLUID_API_URL=http://127.0.0.1:9000 npm run dev' README.md"
chk "README: xcode and MSVC prerequisites" "grep -q 'xcode-select --install' README.md && grep -q 'Desktop development with C++' README.md"
chk "README: cmd set variant" "grep -q 'set FLUID_ADDR=127.0.0.1:9000' README.md"
chk "workflow: bash FLUID_ADDR form" "grep -qF 'FLUID_ADDR=127.0.0.1:9000 cargo run -p fluid-api' $W"
chk "workflow: bash FLUID_API_URL form" "grep -qF 'FLUID_API_URL=http://127.0.0.1:9000 npm run dev' $W"
chk "workflow: pwsh FLUID_ADDR form" "grep -qF '\$env:FLUID_ADDR=\"127.0.0.1:9000\"; Start-Process cargo' $W"
chk "workflow: pwsh FLUID_API_URL form" "grep -qF '\$env:FLUID_API_URL=\"http://127.0.0.1:9000\"; Start-Process npm.cmd' $W"
chk "workflow: curl.exe health check" "grep -qF 'curl.exe -s http://localhost:5173/api/v1/health' $W"
chk "workflow: shell powershell (5.1) step" "grep -q 'shell: powershell' $W"
chk "workflow: macos and windows runners" "grep -q macos-latest $W && grep -q windows-latest $W"
chk "workflow: paths-ignore md/docs + dispatch" "grep -qF \"'**/*.md'\" $W && grep -qF \"'docs/**'\" $W && grep -q workflow_dispatch $W"
chk "workflow: read perms, 20 min, cancel-in-progress" "grep -q 'contents: read' $W && grep -q 'timeout-minutes: 20' $W && grep -q 'cancel-in-progress: true' $W"
chk "workflow: no skip-ci text" "! grep -qi 'skip ci' $W"
chk "ci.yml unchanged vs main" "git diff --quiet main -- .github/workflows/ci.yml"
chk "no app code changed" "[ -z \"\$(git diff --name-only main | grep -vE '^(README.md|docs/|.github/workflows/portability.yml|tests/portability/)')\" ]"
chk "PLAN mentions portability.yml" "grep -q 'portability.yml' docs/PLAN.md"
chk "workflow: pwsh step uses npm.cmd ci/test/build" "grep -qF 'npm.cmd ci' $W && grep -qF 'npm.cmd test' $W && grep -qF 'npm.cmd run build' $W"
chk "workflow: no bare npm ci in pwsh step" "! grep -qE '^ +npm (ci|test|run build)$' <(sed -n '/PowerShell 5.1, one command/,/Start engine/p' $W)"
chk "OWNER_GUIDE: npm.cmd note and no && in preview row" "grep -qF 'npm.cmd' docs/OWNER_GUIDE.md && ! grep -qF 'cd ui && npm' docs/OWNER_GUIDE.md"
exit $fail
