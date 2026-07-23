#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pi remove "$ROOT"
echo "kor-pi removed from global Pi packages: $ROOT"
