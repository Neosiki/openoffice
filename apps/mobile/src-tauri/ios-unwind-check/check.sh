#!/bin/bash
# Links the app's libraries as the iPhone app does and has each of them panic, on a simulator (see
# src/lib.rs). Needs Xcode and CMake. usage: check.sh <folder for the results>
set -euo pipefail
out=$(mkdir -p "$1" && cd "$1" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
plugin=$here/../plugins/tauri-plugin-ieum-mobile
export IPHONEOS_DEPLOYMENT_TARGET=15.0
target=aarch64-apple-ios-sim arch=arm64
[[ $(uname -m) == x86_64 ]] && target=x86_64-apple-ios arch=x86_64
rustup target add $target

xcodebuild -version
(cd "$here" && cargo build --release --locked --lib --target $target)
xcrun -sdk iphonesimulator clang -target $arch-apple-ios15.0-simulator -fobjc-arc -dead_strip \
  -I "$plugin/ios/Voice/Sources/CIeumVoice/include" "$here/main.m" \
  "$here/target/$target/release/libios_unwind_check.a" \
  -lc++ -framework Foundation -framework Accelerate -framework AudioToolbox -o "$out/ios-unwind-check"
# Older linkers write more than fit without a word, and then nothing is caught where it should be.
count=$(xcrun llvm-objdump --macho --unwind-info "$out/ios-unwind-check" |
  awk '/Number of personality functions/ { print $NF }')
echo "personality routines: $count"
[[ $((count)) == 3 ]]

# Any small model of the engine does (`models` in src/lib.rs): this one finds speech.
file=silero-vad-v6.2-F32.gguf
model=$out/small.gguf
curl -fsSL --retry 3 -o "$model" "https://huggingface.co/handy-computer/silero-vad-v6.2-gguf/resolve/a9b2d61c20ae4ddf3644edb34969e8185a485448/$file" ||
  curl -fsSL --retry 3 -o "$model" "https://github.com/pblsketch/ieumoffice-models/releases/download/voice-models-1/$file"
echo "0d871a800c420fdd5d1b17a3aea4296d1c39608f0ff4a9295eb76457eb1c88e6  $model" | shasum -a 256 -c

udid=${IEUM_SIMULATOR:-$(xcrun simctl list devices available -j |
  python3 -c 'import json,sys; print([d["udid"] for r,l in json.load(sys.stdin)["devices"].items() if "iOS" in r for d in l if d["name"].startswith("iPhone")][-1])')}
xcrun simctl bootstatus "$udid" -b
rm -rf "$out/data" && mkdir "$out/data"
code=0
xcrun simctl spawn "$udid" "$out/ios-unwind-check" "$out/data" "$model" \
  > "$out/said.log" 2> "$out/errors.log" || code=$?
cat "$out/said.log"
echo "== what it said of its errors"
cat "$out/errors.log"
[[ $code == 0 ]] && grep -qx "everything was caught" "$out/said.log"
grep -q "threw during teardown .*TRANSCRIBE_TEST_TEARDOWN_THROW" "$out/errors.log"
echo "== done"
