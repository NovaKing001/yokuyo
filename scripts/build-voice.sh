#!/bin/sh
# Builds the program that talks to VOICEVOX into resources/voice/. Needs a C compiler.
# The voice itself is downloaded by the app when someone asks for it.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
case "$(uname -m)" in x86_64) arch=x64 ;; *) echo "The app has no voice for $(uname -m)" >&2; exit 1 ;; esac
out="$root/resources/voice/linux-$arch"
mkdir -p "$out"
"${CC:-cc}" -O2 -Wall -Wextra -s -o "$out/yokuyo-voice" "$root/native/voice.c" -ldl
echo "Ready: $out"
