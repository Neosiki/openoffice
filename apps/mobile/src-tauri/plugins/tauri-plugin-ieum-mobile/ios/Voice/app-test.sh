#!/bin/bash
# The recorder in the whole app on a simulator: records, is ended by the system, goes on, finishes.
# Builds a debug app whose only page is app-test.html. Needs Node, and `rustup target add
# aarch64-apple-ios-sim`. usage: app-test.sh <folder for the results>
set -euo pipefail
out=$(mkdir -p "$1" && cd "$1" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
mobile=$(cd "$here/../../../../.." && pwd)
app=com.ieumoffice.mobile
cd "$mobile"
mkdir -p src-tauri/gen/web
cp "$here/app-test.html" src-tauri/gen/web/index.html
[ -d src-tauri/gen/apple ] || npx --yes @tauri-apps/cli@2 ios init --ci
IEUM_IOS_VOICE_TEST=1 node scripts/apply-native-config.mjs ios
npx --yes @tauri-apps/cli@2 ios build --debug --target aarch64-sim --no-sign --ci \
  -c '{"build":{"beforeBuildCommand":"","frontendDist":"gen/web"}}' > "$out/tauri-build.log" 2>&1 ||
  { grep -E "error|undefined|Undefined" "$out/tauri-build.log" | head -40; tail -40 "$out/tauri-build.log"; exit 1; }
bundle=""
while read -r plist; do
  if [ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$plist")" = $app ]; then
    bundle=$(dirname "$plist")
    break
  fi
done < <(find src-tauri/gen/apple/build "$HOME/Library/Developer/Xcode/DerivedData" -maxdepth 9 -path "*.app/Info.plist" 2>/dev/null)
[ -n "$bundle" ] || { echo "no app was built"; exit 1; }
plutil -p "$bundle/Info.plist" | grep -A2 -E "Microphone|BackgroundModes"
ls "$bundle" | grep lproj

udid=${IEUM_SIMULATOR:-$(xcrun simctl list devices available -j |
  python3 -c 'import json,sys; print([d["udid"] for r,l in json.load(sys.stdin)["devices"].items() if "iOS" in r for d in l if d["name"].startswith("iPhone")][-1])')}
xcrun simctl boot "$udid" 2>/dev/null || true
xcrun simctl bootstatus "$udid" -b > /dev/null
xcrun simctl uninstall "$udid" $app 2>/dev/null || true
xcrun simctl install "$udid" "$bundle"
xcrun simctl privacy "$udid" grant microphone $app
data=$(xcrun simctl get_app_container "$udid" $app data)
voice="$data/Library/Application Support/$app/voice"
mkdir -p "$voice" && touch "$voice/test-sound"

step() {
  xcrun simctl launch "$udid" $app
  sleep "$2"
  xcrun simctl io "$udid" screenshot "$out/step-$1.png" 2>/dev/null || true
}
step 0 14
xcrun simctl terminate "$udid" $app
step 1 24
xcrun simctl terminate "$udid" $app
echo "== session folders"; ls "$voice/sessions"
rm -rf "$out/app-notes" && cp -R "$voice/sessions" "$out/app-notes"
if ls "$voice/sessions" | grep -q '^failed'; then exit 1; fi
test -f "$voice/sessions/all-well/session.json"
"$here/measure.sh" "$out/app-notes"
pieces=$(python3 -c 'import json,sys; print(len(json.load(open(sys.argv[1]))["audio"]))' "$out/app-notes/app-ended/session.json")
test "$pieces" = 2

echo "== the simulator's own microphone (nothing here fails)"
rm "$voice/test-sound"
step 2 14
cat "$voice/sessions/real-microphone/session.json" || true
ls "$voice/sessions"
xcrun simctl spawn "$udid" log show --last 1m --style compact --predicate "process == 'IeumOffice' AND (eventMessage CONTAINS[c] 'AVAudio' OR eventMessage CONTAINS[c] 'exception')" 2>/dev/null | tail -20 || true
find "$HOME/Library/Logs/DiagnosticReports" -name "IeumOffice*" -exec cp {} "$out/" \; 2>/dev/null || true
xcrun simctl terminate "$udid" $app 2>/dev/null || true
echo "== done"
