#!/bin/bash
# Usage: install-garmin-pull.sh install|uninstall|run
LABEL="com.steven.hybrid-garmin-pull"
SRC="$(cd "$(dirname "$0")" && pwd)/$LABEL.plist"
DEST="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAIN="gui/$(id -u)"

case "$1" in
  install)
    mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
    cp "$SRC" "$DEST"
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null
    if ! launchctl bootstrap "$DOMAIN" "$DEST"; then
      echo "install failed"
      exit 1
    fi
    echo "installed $LABEL"
    ;;
  uninstall)
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null
    rm -f "$DEST"
    echo "uninstalled $LABEL"
    ;;
  run)
    launchctl kickstart -k "$DOMAIN/$LABEL"
    ;;
  *)
    echo "usage: $0 install|uninstall|run" >&2
    exit 1
    ;;
esac
