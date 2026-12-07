#!/bin/sh
# Renders flow.svg to flow.png (1600x1600) with headless Chrome. macOS path; set CHROME to override.
set -e
cd "$(dirname "$0")"
CHROME=${CHROME:-"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}
"$CHROME" --headless --disable-gpu --hide-scrollbars --force-device-scale-factor=2 \
  --window-size=800,800 --screenshot="$PWD/flow.png" "file://$PWD/flow.svg"
