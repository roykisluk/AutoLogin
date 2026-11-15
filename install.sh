#!/bin/sh
# Registers host.py as the native messaging host for the unpacked extension in this folder.
# Mac: Brave reads user-level hosts from *Chrome's* folder, not its own (tested 2026-10-21).
# Linux: Brave's own folder (Claude in Chrome's host is registered there too).
set -e
DIR=$(cd "$(dirname "$0")" && pwd)
if [ "$(uname)" = Linux ]; then
  SUM="sha256sum"; OUT="$HOME/.config/BraveSoftware/Brave-Browser/NativeMessagingHosts"
else
  SUM="shasum -a 256"; OUT="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
fi
ID=$(printf %s "$DIR/extension" | $SUM | head -c 32 | tr 0-9a-f a-p)  # unpacked extension ID
mkdir -p "$OUT"
cat > "$OUT/com.roykisluk.autologin.json" <<JSON
{
  "name": "com.roykisluk.autologin",
  "description": "AutoLogin helper",
  "path": "$DIR/host.py",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$ID/"]
}
JSON
chmod +x "$DIR/host.py"
echo "registered host for extension $ID"
