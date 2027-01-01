#!/bin/bash
# Simulator test of the iPhone app, see .github/workflows/app-ios.yml. Argument: a temporary folder.
set -euo pipefail
TMP="$1"; REPO="$(cd "$(dirname "$0")/../.." && pwd)"; SITE="$TMP/site"; SHOTS="$TMP/shots"; LOG="$SHOTS/driver.log"
mkdir -p "$SITE" "$SHOTS"; : > "$LOG"
git -C "$REPO" archive HEAD | tar -x -C "$SITE"
cp "$REPO/app/ios-test/driver.js" "$SITE/__driver.js"
# no permission question over the screenshots
perl -pi -e 's/FM\.requestPermissions\(/FM.checkPermissions(/' "$SITE/app-bridge.js"
for f in index.html resident/index.html; do
  perl -0pi -e 's#</head>#<script src="/__driver.js"></script></head>#' "$SITE/$f"
done
python3 "$REPO/app/ios-test/server.py" "$SITE" "$LOG" & SERVER=$!
trap 'kill $(jobs -p) 2>/dev/null || true' EXIT

UDID=$(xcrun simctl list devices available -j | python3 -c 'import json,sys
d=json.load(sys.stdin)["devices"]
print([x["udid"] for k in sorted(d) if "iOS" in k for x in d[k] if x["name"].startswith("iPhone") and x["name"].endswith(" Pro")][-1])')
say() { echo "$(date +%T) $*"; }
xcrun simctl boot "$UDID" & # starts while the app is being built
cd "$REPO/app/ios/App"
say "build"
xcodebuild build -project App.xcodeproj -scheme App -configuration Debug -destination "id=$UDID" ONLY_ACTIVE_ARCH=YES \
  -derivedDataPath "$TMP/dd-sim" CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= > "$TMP/sim.log" 2>&1 || { grep -E "error:" "$TMP/sim.log" || tail -60 "$TMP/sim.log"; exit 1; }
APP="$TMP/dd-sim/Build/Products/Debug-iphonesimulator/App.app"
# the test copy opens the local website instead of ibizastardustradio.com
python3 - "$APP/capacitor.config.json" <<'P'
import json, sys
p = sys.argv[1]; c = json.load(open(p))
c["server"]["url"] = "http://localhost:8123/?app=1"; c["server"]["allowNavigation"] = ["localhost"]
json.dump(c, open(p, "w"))
P
/usr/libexec/PlistBuddy -c "Add :NSAppTransportSecurity dict" -c "Add :NSAppTransportSecurity:NSAllowsLocalNetworking bool true" "$APP/Info.plist"

codesign -f -s - "$APP" # changed above; the entitlements for CarPlay stay in the binary
say "built, waiting for the simulator"; xcrun simctl bootstatus "$UDID" -b | tail -1
say "install"
xcrun simctl install "$UDID" "$APP"
ID=com.icreo.ibizastardustradio1
say "launch"
xcrun simctl launch --console-pty "$UDID" "$ID" > "$SHOTS/console.log" 2>&1 &
shot() { xcrun simctl io "$UDID" screenshot "$SHOTS/$1.png" > /dev/null 2>&1 || true; }
for i in $(seq 1 150); do
  for n in $(sed -n 's/^shot "\(.*\)"$/\1/p' "$LOG"); do
    [ -f "$SHOTS/$n.done" ] || { shot "$n"; touch "$SHOTS/$n.done"; }
  done
  grep -qE "^done|^driver-error" "$LOG" && break
  sleep 2
done
shot 4-end

# CarPlay (CarPlaySceneDelegate.swift): open the car screen of the simulator, start the app there and take pictures.
# Only for looking at, it does not fail the test: the menu exists only in some Xcode versions.
say "carplay"
(
  open -a Simulator --args -CurrentDeviceUDID "$UDID"; sleep 15
  osascript -e 'tell application "Simulator" to activate' -e 'delay 2' -e 'tell application "System Events" to tell process "Simulator" to click menu item "CarPlay" of menu 1 of menu item "External Displays" of menu 1 of menu bar item "I/O" of menu bar 1'
  sleep 15
  car() { xcrun simctl io "$UDID" screenshot --display=external "$SHOTS/$1.png"; }
  # tap at x y of the 800x480 car screen: the window shows it at half size, 27 points from the left and 60 from the top
  cat > "$TMP/tap.swift" <<'S'
import CoreGraphics
import Foundation
let p = CGPoint(x: Double(CommandLine.arguments[1])!, y: Double(CommandLine.arguments[2])!)
for t in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
    CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: p, mouseButton: .left)?.post(tap: .cghidEventTap)
    usleep(120_000)
}
S
  swiftc -o "$TMP/tap" "$TMP/tap.swift"
  tap() {
    read -r X Y <<< "$(osascript -e 'tell application "System Events" to tell process "Simulator" to set p to position of (first window whose name contains "CarPlay")' -e '(item 1 of p as text) & " " & (item 2 of p as text)')"
    "$TMP/tap" $((X + 27 + $1 / 2)) $((Y + 60 + $2 / 2)); sleep "$3"
  }
  car 5-car-home
  tap 200 280 8; car 6-car-app
  tap 420 140 12; car 7-car-playing
  xcrun simctl terminate "$UDID" "$ID"; sleep 4 # started by the car alone
  tap 52 440 4; car 8-car-home
  tap 200 280 10; car 9-car-app
  tap 420 140 12; car 10-car-playing
  shot 11-phone-after-car
  screencapture -x "$SHOTS/12-desktop.png"
  # the same on a wide car screen (1920x720): there CarPlay shows the cover next to the title
  menu() { osascript -e 'tell application "Simulator" to activate' -e 'delay 1' -e "tell application \"System Events\" to tell process \"Simulator\" to click menu item \"$1\" of menu 1 of menu item \"External Displays\" of menu 1 of menu bar item \"I/O\" of menu bar 1"; }
  menu Disabled; sleep 3
  osascript -e 'tell application "Simulator" to quit'; sleep 5
  defaults write com.apple.iphonesimulator CarPlayExtraOptions -bool YES
  open -a Simulator --args -CurrentDeviceUDID "$UDID"; sleep 12
  menu CarPlay & sleep 5
  osascript -e 'tell application "System Events" to tell process "Simulator" to get entire contents of window 1'
  screencapture -x "$SHOTS/13-desktop-size.png"
  osascript -e 'tell application "System Events"' -e 'keystroke "a" using command down' -e 'keystroke "1920"' -e 'keystroke tab' -e 'keystroke "720"' -e 'keystroke tab' -e 'keystroke "3"' -e 'end tell'
  screencapture -x "$SHOTS/14-desktop-size.png"
  osascript -e 'tell application "System Events" to keystroke return'; sleep 15
  car 15-wide; screencapture -x "$SHOTS/15-desktop.png"
) > "$SHOTS/carplay.log" 2>&1 || true
cat "$SHOTS/carplay.log"
echo "--- driver"; cat "$LOG"
echo "--- app console"; tail -40 "$SHOTS/console.log"
grep -q '^home-playing {.*"playing":true' "$LOG"
grep -q '^home-button {"site":true' "$LOG"
grep -q '^resident-playing {.*"playing":true' "$LOG"
grep -q '^resident-stopped {.*"playing":false' "$LOG"
