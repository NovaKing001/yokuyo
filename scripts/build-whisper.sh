#!/bin/sh
# Builds whisper.cpp for the app into resources/whisper/. Needs git, cmake and a C++ compiler.
# One program for every x86-64 processor: it picks the fastest of the ggml-cpu libraries at start.
# libggml-vulkan.so runs it on the graphics card (AMD, Intel or NVIDIA). It is only loaded where Vulkan
# is installed; everywhere else the same program works on the processor.
# Building that part also needs glslc, the Vulkan headers and loader, and the SPIR-V headers:
#   Arch:   sudo pacman -S --needed git cmake shaderc vulkan-headers vulkan-icd-loader spirv-headers
#   Ubuntu: sudo apt install git cmake glslc libvulkan-dev spirv-headers
#   Windows, in MSYS2 (CLANG64): pacman -S git and, each with mingw-w64-clang-x86_64- in front,
#           clang cmake ninja llvm-tools shaderc vulkan-headers vulkan-loader spirv-headers
# On a Mac with Apple silicon it uses Metal, which needs nothing extra. Intel Macs work on the processor.
# An older glslc works, but leaves out the shaders for the newest cards. GPU=off builds without it.
set -eu
TAG=v1.9.6
COMMIT=96ec4d9823e9d0211944172da35f9f29134af990
root=$(cd "$(dirname "$0")/.." && pwd)
case "$(uname -m)" in x86_64) arch=x64 ;; aarch64 | arm64) arch=arm64 ;; *) echo "No recipe for $(uname -m)" >&2; exit 1 ;; esac
case "$(uname -s)" in Linux) os=linux ;; Darwin) os=mac ;; MINGW* | MSYS*) os=win ;; *) echo "No recipe for $(uname -s)" >&2; exit 1 ;; esac
out="$root/resources/whisper/$os-$arch"
work="$root/.cache/whisper-$TAG"
gpu="${GPU:-on}"
if [ "$gpu" = on ] && [ "$os" != mac ] && ! command -v glslc >/dev/null; then
  echo "glslc is missing, so Whisper could not use the graphics card. See the top of this script, or set GPU=off." >&2
  exit 1
fi

if [ ! -d "$work/src" ]; then
  mkdir -p "$work"
  git clone -q --depth 1 -b "$TAG" https://github.com/ggml-org/whisper.cpp "$work/src"
fi
[ "$(git -C "$work/src" rev-parse HEAD)" = "$COMMIT" ] || { echo "whisper.cpp $TAG is not the expected commit" >&2; exit 1; }

finish() {
  cp "$work/src/models/for-tests-silero-v6.2.0-ggml.bin" "$out/silero-vad.bin"
  { echo "whisper.cpp $TAG, https://github.com/ggml-org/whisper.cpp"; echo; cat "$work/src/LICENSE"; echo; echo "silero-vad.bin: Silero VAD 6.2, MIT License, Copyright (c) 2020-present Silero Team"; } > "$out/LICENSE.txt"
  "$out/whisper-cli" --help >/dev/null 2>&1 || { echo "The program was built but doesn't start" >&2; exit 1; }
  echo "Ready: $out"
}

if [ "$os" = mac ]; then
  # One file with everything in it: all Macs of one kind can do the same.
  metal=ON
  [ "$arch" = arm64 ] && [ "$gpu" = on ] || metal=OFF
  cmake -S "$work/src" -B "$work/build" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DCMAKE_OSX_DEPLOYMENT_TARGET=13.0 \
    -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DGGML_METAL="$metal" -DGGML_METAL_EMBED_LIBRARY=OFF -DGGML_METAL_MACOSX_VERSION_MIN=13.0 \
    -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF >/dev/null
  cmake --build "$work/build" -j "$(sysctl -n hw.ncpu)" --target whisper-cli
  [ "$metal" = OFF ] || cmake --build "$work/build" -j "$(sysctl -n hw.ncpu)" --target ggml-metal-lib
  rm -rf "$out"
  mkdir -p "$out"
  cp "$work/build/bin/whisper-cli" "$out/"
  # built here, because every Mac would otherwise need half a minute for it before the first line
  [ "$metal" = OFF ] || cp "$work/build/bin/"*.metallib "$out/"
  finish
  exit 0
fi

if [ "$os" = win ]; then
  # clang, because gcc can't keep the fast variants' data in place on Windows. utf8.o: see native/utf8.rc
  (cd "$root/native" && windres utf8.rc "$work/utf8.o")
  cmake -G Ninja -S "$work/src" -B "$work/build" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=ON \
    -DCMAKE_C_COMPILER=clang -DCMAKE_CXX_COMPILER=clang++ \
    -DGGML_NATIVE=OFF -DGGML_BACKEND_DL=ON -DGGML_CPU_ALL_VARIANTS=ON -DGGML_OPENMP=OFF -DGGML_VULKAN="$gpu" \
    -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF \
    -DCMAKE_SHARED_LINKER_FLAGS="-static -s" -DCMAKE_MODULE_LINKER_FLAGS="-static -s" -DCMAKE_EXE_LINKER_FLAGS="-static -s $(cygpath -m "$work/utf8.o")" >/dev/null
  cmake --build "$work/build" -j "$(nproc)" --target whisper-cli
  rm -rf "$out"
  mkdir -p "$out"
  cp "$work/build/bin/whisper-cli.exe" "$work/build/bin/"*whisper.dll "$work/build/bin/"*ggml.dll "$work/build/bin/"*ggml-base.dll "$out/"
  for v in x64 sse42 sandybridge haswell skylakex icelake alderlake zen4; do cp "$work/build/bin/ggml-cpu-$v.dll" "$out/"; done
  [ "$gpu" = off ] || cp "$work/build/bin/ggml-vulkan.dll" "$out/"
  finish
  exit 0
fi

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
finish
