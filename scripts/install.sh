#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
node -e 'if(+process.versions.node.split(".")[0]<24) throw Error("Node.js 24+ required")'
npm ci --no-audit --no-fund
npm run build
npm test
cli=${CODEX_CLI:-$(command -v codex)}
"$cli" mcp add chatgpt-desktop -- "$(command -v node)" "$PWD/dist/index.js"
"$cli" mcp get chatgpt-desktop
