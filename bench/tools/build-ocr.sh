#!/usr/bin/env bash
# 编译 macOS Vision OCR 小工具（离线、免第三方依赖，支持中英文）
set -euo pipefail
cd "$(dirname "$0")"
swiftc -O ocr.swift -o ocr
echo "built: $(pwd)/ocr"
