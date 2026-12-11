#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
LOCKKEEP_API_URL="${LOCKKEEP_API_URL:-http://localhost:8001/api/orgs/v1}"
LOCKKEEP_PREFIX="${LOCKKEEP_PREFIX:-}"
LOCKKEEP_CI_BIN="${LOCKKEEP_CI_BIN:-${ROOT_DIR}/lockkeep-backend/lockkeep-ci}"

WRITE_PATH=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --write-path)
      WRITE_PATH="${2:-}"
      shift 2
      ;;
    --prefix)
      LOCKKEEP_PREFIX="${2:-}"
      shift 2
      ;;
    -h|--help)
      cat <<'EOF'
Usage: LOCKKEEP_TOKEN=lk_svc_... ./examples/ci-demo/scripts/simulate-ci.sh [options]

Options:
  --prefix <path>       Optional secret path prefix filter
  --write-path <path>   Also test write-back (`lockkeep-ci set --merge`) to this path

Environment:
  LOCKKEEP_TOKEN        Required project service token (lk_svc_...)
  LOCKKEEP_API_URL      Org API base URL (default: http://localhost:8001/api/orgs/v1)
  LOCKKEEP_PREFIX       Optional secret path prefix filter
  LOCKKEEP_CI_BIN       Path to lockkeep-ci binary (default: lockkeep-backend/lockkeep-ci)
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
  esac
done

if [[ -z "${LOCKKEEP_TOKEN:-}" ]]; then
  echo "ERROR: LOCKKEEP_TOKEN is required (e.g. export LOCKKEEP_TOKEN=lk_svc_...)" >&2
  exit 1
fi

if [[ ! -x "${LOCKKEEP_CI_BIN}" ]]; then
  echo "Building lockkeep-ci binary..."
  make -C "${ROOT_DIR}" build-ci-cli
fi

prefix_args=()
if [[ -n "${LOCKKEEP_PREFIX}" ]]; then
  prefix_args+=(--prefix "${LOCKKEEP_PREFIX}")
fi

export LOCKKEEP_API_URL LOCKKEEP_TOKEN

echo "==> 1. Testing 'lockkeep-ci export --format dotenv' (keys only)"
dotenv_out="$("${LOCKKEEP_CI_BIN}" export --format dotenv "${prefix_args[@]}")"
echo "${dotenv_out}" | awk -F= 'NF { print "  - " $1 }'

echo "==> 2. Testing 'lockkeep-ci run' against examples/ci-demo/server.mjs --check"
"${LOCKKEEP_CI_BIN}" run "${prefix_args[@]}" -- node "${ROOT_DIR}/examples/ci-demo/server.mjs" --check

echo "==> 3. Testing 'lockkeep-ci github-env' masking and GITHUB_ENV output"
tmp_env="$(mktemp)"
trap 'rm -f "${tmp_env}"' EXIT
mask_output="$(GITHUB_ENV="${tmp_env}" "${LOCKKEEP_CI_BIN}" github-env "${prefix_args[@]}")"
mask_count="$(printf '%s\n' "${mask_output}" | grep -c '^::add-mask::' || true)"
env_lines="$(wc -l <"${tmp_env}" | tr -d ' ')"
echo "  Emitted ${mask_count} ::add-mask:: directive(s) and ${env_lines} line(s) in GITHUB_ENV."

if [[ -n "${WRITE_PATH}" ]]; then
  sha="$(git -C "${ROOT_DIR}" rev-parse --short HEAD 2>/dev/null || echo "local")"
  echo "==> 4. Testing write-back ('lockkeep-ci set --merge') on ${WRITE_PATH}"
  "${LOCKKEEP_CI_BIN}" set \
    --path "${WRITE_PATH}" \
    --env "RELEASE_SHA=${sha}" \
    --merge >/dev/null
  echo "  Updated RELEASE_SHA=${sha} on ${WRITE_PATH}."
fi

echo "All CI simulation checks passed."
