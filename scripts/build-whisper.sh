#!/bin/sh
# Builds whisper.cpp for the app into resources/whisper/. Needs git, cmake and a C++ compiler.
# One program for every x86-64 processor: it picks the fastest of the ggml-cpu libraries at start.
# libggml-vulkan.so runs it on the graphics card (AMD, Intel or NVIDIA). It is only loaded where Vulkan
# is installed; everywhere else the same program works on the processor.
# Building that part also needs glslc, the Vulkan headers and loader, and the SPIR-V headers:
#   Arch:   sudo pacman -S --needed git cmake shaderc vulkan-headers vulkan-icd-loader spirv-headers
#   Ubuntu: sudo apt install git cmake glslc libvulkan-dev spirv-headers
# An older glslc works, but leaves out the shaders for the newest cards. GPU=off builds without it.
set -eu
TAG=v1.9.6
COMMIT=96ec4d9823e9d0211944172da35f9f29134af990
root=$(cd "$(dirname "$0")/.." && pwd)
case "$(uname -m)" in x86_64) arch=x64 ;; aarch64) arch=arm64 ;; *) echo "No recipe for $(uname -m)" >&2; exit 1 ;; esac
out="$root/resources/whisper/linux-$arch"
work="$root/.cache/whisper-$TAG"
gpu="${GPU:-on}"
if [ "$gpu" = on ] && ! command -v glslc >/dev/null; then
  echo "glslc is missing, so Whisper could not use the graphics card. See the top of this script, or set GPU=off." >&2
  exit 1
fi

if [ ! -d "$work/src" ]; then
  mkdir -p "$work"
  git clone -q --depth 1 -b "$TAG" https://github.com/ggml-org/whisper.cpp "$work/src"
fi
[ "$(git -C "$work/src" rev-parse HEAD)" = "$COMMIT" ] || { echo "whisper.cpp $TAG is not the expected commit" >&2; exit 1; }

static="-static-libstdc++ -static-libgcc"
cmake -S "$work/src" -B "$work/build" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=ON \
  -DGGML_NATIVE=OFF -DGGML_BACKEND_DL=ON -DGGML_CPU_ALL_VARIANTS=ON -DGGML_OPENMP=OFF -DGGML_VULKAN="$gpu" \
  -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF \
  -DCMAKE_BUILD_WITH_INSTALL_RPATH=ON -DCMAKE_INSTALL_RPATH='$ORIGIN' \
  -DCMAKE_SHARED_LINKER_FLAGS="$static" -DCMAKE_MODULE_LINKER_FLAGS="$static" -DCMAKE_EXE_LINKER_FLAGS="$static" >/dev/null
cmake --build "$work/build" -j "$(nproc)" --target whisper-cli

rm -rf "$out"
mkdir -p "$out"
bin="$work/build/bin"
cp "$bin/whisper-cli" "$out/"
# the names the programs look for, without the chain of links
cp -L "$bin/libwhisper.so.1" "$bin/libggml.so.1" "$bin/libggml-base.so.1" "$out/"
if [ "$arch" = x64 ]; then
  for v in x64 sse42 sandybridge haswell skylakex icelake alderlake zen4; do cp "$bin/libggml-cpu-$v.so" "$out/"; done
else
  cp "$bin"/libggml-cpu-*.so "$out/"
fi
[ "$gpu" = off ] || cp "$bin/libggml-vulkan.so" "$out/"
strip --strip-unneeded "$out"/*
cp "$work/src/models/for-tests-silero-v6.2.0-ggml.bin" "$out/silero-vad.bin"
{ echo "whisper.cpp $TAG, https://github.com/ggml-org/whisper.cpp"; echo; cat "$work/src/LICENSE"; echo; echo "silero-vad.bin: Silero VAD 6.2, MIT License, Copyright (c) 2020-present Silero Team"; } > "$out/LICENSE.txt"
"$out/whisper-cli" --help >/dev/null 2>&1 && echo "Ready: $out"
