#!/usr/bin/env bash
# Serves Cubelab on http://localhost:8765 (Web Bluetooth needs localhost or https) and opens it in a browser with Web Bluetooth (Vivaldi, Chrome, Edge).
cd "$(dirname "$0")"
URL=http://localhost:8765
( sleep 1; (vivaldi.vivaldi-stable "$URL" || vivaldi "$URL" || google-chrome "$URL" || microsoft-edge "$URL" || chromium "$URL" || xdg-open "$URL") >/dev/null 2>&1 ) &
exec python3 -m http.server 8765 --bind 127.0.0.1
