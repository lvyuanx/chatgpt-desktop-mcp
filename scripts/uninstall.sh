#!/bin/bash
set -euo pipefail
cli=${CODEX_CLI:-$(command -v codex)}
"$cli" mcp remove chatgpt-desktop
