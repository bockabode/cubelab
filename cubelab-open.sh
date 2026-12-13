#!/usr/bin/env bash
# Opens Cubelab in its own window. Starts the local server first if it isn't already running.
URL=http://localhost:8765
up() { (exec 3<>/dev/tcp/127.0.0.1/8765) 2>/dev/null; }
if ! up; then
  systemctl --user start cubelab.service 2>/dev/null || (cd "$(dirname "$0")" && nohup python3 -m http.server 8765 --bind 127.0.0.1 >/dev/null 2>&1 &)
  for _ in $(seq 25); do up && break; sleep 0.2; done
fi
# A normal window, not --app mode: Vivaldi doesn't show the Bluetooth cube picker in app windows.
for b in vivaldi.vivaldi-stable vivaldi google-chrome microsoft-edge chromium; do
  command -v "$b" >/dev/null && exec "$b" --new-window "$URL"
done
exec xdg-open "$URL"
