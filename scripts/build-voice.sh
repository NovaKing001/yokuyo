#!/bin/sh
# Builds the program that talks to VOICEVOX into resources/voice/. Needs a C compiler; on Windows, run it in MSYS2 (CLANG64).
# The voice itself is downloaded by the app when someone asks for it.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) os=linux-x64 ;;
  Darwin-arm64) os=mac-arm64 ;;
  Darwin-x86_64) os=mac-x64 ;;
  MINGW*-x86_64 | MSYS*-x86_64) os=win-x64 ;;
  *) echo "The app has no voice for $(uname -s) on $(uname -m)" >&2; exit 1 ;;
esac
out="$root/resources/voice/$os"
mkdir -p "$out"
case "$os" in
  linux-*) "${CC:-cc}" -O2 -Wall -Wextra -s -o "$out/yokuyo-voice" "$root/native/voice.c" -ldl ;;
  mac-*) MACOSX_DEPLOYMENT_TARGET=13.0 "${CC:-cc}" -O2 -Wall -Wextra -o "$out/yokuyo-voice" "$root/native/voice.c" ;;
  win-*)
    mkdir -p "$root/.cache"
    (cd "$root/native" && windres utf8.rc ../.cache/utf8.o)
    "${CC:-clang}" -O2 -Wall -Wextra -static -s -o "$out/yokuyo-voice.exe" "$root/native/voice.c" "$root/.cache/utf8.o" ;;
esac
echo "Ready: $out"
