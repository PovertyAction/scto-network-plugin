#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
OUT="$SCRIPT_DIR/network-cell-info.fieldplugin.zip"

if command -v zip &>/dev/null; then
  cd "$SCRIPT_DIR/source"
  zip -j "$OUT" manifest.json template.html style.css script.js
else
  # Fallback for Windows (no zip in PATH) — uses the Python interpreter
  python - "$SCRIPT_DIR" <<'PYEOF'
import zipfile, os, sys
script_dir = sys.argv[1]
out = os.path.join(script_dir, 'network-cell-info.fieldplugin.zip')
src = os.path.join(script_dir, 'source')
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for f in ['manifest.json', 'template.html', 'style.css', 'script.js']:
        z.write(os.path.join(src, f), arcname=f)
PYEOF
fi

echo "Built: $OUT"
