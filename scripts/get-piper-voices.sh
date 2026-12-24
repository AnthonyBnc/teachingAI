#!/usr/bin/env bash
# Downloads the two NghiTTS voices this app uses into public/piper/models/.
set -euo pipefail
cd "$(dirname "$0")/.."
dir=public/piper/models
mkdir -p "$dir"
for v in calmwoman3688 deepman3909; do
  for ext in onnx.json onnx; do
    f="$dir/$v.$ext"
    if [ -s "$f" ]; then echo "✓ $f (đã có)"; continue; fi
    echo "↓ $v.$ext"
    curl -fL --retry 2 -o "$f.part" "https://nghitts.app/api/model/$v.$ext" && mv "$f.part" "$f" || {
      rm -f "$f.part"
      echo "✗ Không tải được $v.$ext. Tải tay từ Google Drive trong README của NghiTTS rồi bỏ vào $dir/"
    }
  done
done
ls -lh "$dir"
