#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC_DIR="$ROOT_DIR/src/cpp"
OUT_WASM="$ROOT_DIR/wasm/game.wasm"

mkdir -p "$ROOT_DIR/wasm"

em++ -O3 -std=c++17 -Wall -Wextra -Wshadow -fno-exceptions -fno-rtti \
  "$SRC_DIR/main.cpp" \
  "$SRC_DIR/ai_engine.cpp" \
  "$SRC_DIR/pathfinding.cpp" \
  "$SRC_DIR/collision.cpp" \
  "$SRC_DIR/physics.cpp" \
  "$SRC_DIR/combat.cpp" \
  -o "$OUT_WASM" \
  -s STANDALONE_WASM=1 \
  --no-entry \
  -s ALLOW_MEMORY_GROWTH=0 \
  -s TOTAL_STACK=524288 \
  -s INITIAL_MEMORY=2097152 \
  -s ERROR_ON_UNDEFINED_SYMBOLS=1

echo "編譯完成：$OUT_WASM ($(wc -c < "$OUT_WASM" | tr -d ' ') bytes)"
