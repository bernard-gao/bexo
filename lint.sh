#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
# EJS is checked by Hexo generation; no obsolete standalone lint dependencies.
while IFS= read -r -d '' file; do
  node --check "$file"
done < <(find source/js scripts -type f -name '*.js' -print0)
