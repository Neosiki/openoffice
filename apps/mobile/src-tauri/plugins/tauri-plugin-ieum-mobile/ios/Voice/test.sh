#!/bin/bash
# Tests the iPhone recorder on a Mac with Xcode: on a simulator with a known sound in the
# microphone's place, then measures what is missing from the notes, and builds it for a real iPhone.
# usage: test.sh <folder for the results>
set -euo pipefail
out=$(mkdir -p "$1" && cd "$1" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
plugin=$here/../..
root=$(cd "$plugin/../../../../.." && pwd)
export IPHONEOS_DEPLOYMENT_TARGET=15.0
rustup target add aarch64-apple-ios aarch64-apple-ios-sim

library() {
  local target=$1
  (cd "$plugin/voice" && cargo rustc --lib --release --locked --crate-type staticlib --target "$target")
  mkdir -p "$here/lib"
  cp "$plugin/voice/target/$target/release/libieum_voice_mobile.a" "$here/lib/"
}

echo "== the loop in Rust on this Mac"
(cd "$plugin/voice" && env -u IPHONEOS_DEPLOYMENT_TARGET cargo test --locked)

echo "== simulator"
library aarch64-apple-ios-sim
udid=${IEUM_SIMULATOR:-$(xcrun simctl list devices available -j |
  python3 -c 'import json,sys; print([d["udid"] for r,l in json.load(sys.stdin)["devices"].items() if "iOS" in r for d in l if d["name"].startswith("iPhone")][-1])')}
cd "$here"
xcodebuild -list 2>&1 | tail -8
notes=$out/notes
rm -rf "$notes" && mkdir -p "$notes"
TEST_RUNNER_IEUM_VOICE_OUT=$notes xcodebuild test -scheme IeumVoice \
  -destination "platform=iOS Simulator,id=$udid" -derivedDataPath "$out/derived" \
  2>&1 | tee "$out/xcodebuild-test.log" | grep -E "error:|warning: .*IeumVoice|Test Case|Executed|\*\* TEST|failed" || true
grep -q "\*\* TEST SUCCEEDED \*\*" "$out/xcodebuild-test.log"

echo "== what is missing from the notes"
"$here/measure.sh" "$notes"

echo "== a real iPhone, build only"
library aarch64-apple-ios
for configuration in Debug Release; do
  xcodebuild build -scheme IeumVoice -configuration $configuration \
    -destination "generic/platform=iOS" -derivedDataPath "$out/derived" \
    CODE_SIGNING_ALLOWED=NO 2>&1 | tee "$out/xcodebuild-$configuration.log" |
    grep -E "error:|\*\* BUILD" || true
  grep -q "\*\* BUILD SUCCEEDED \*\*" "$out/xcodebuild-$configuration.log"
done
echo "== done"
