#!/bin/sh
# Sandcastle 合并门槛：typecheck + 测试。用法：scripts/sandcastle-gate.sh <baseRef>
# - GATE_FULL=1 或改了全局文件（依赖、vitest 配置、测试 setup、迁移）时跑完整测试，否则 vitest related 只跑受影响的测试。
# - 失败的测试文件逐个单独重跑；都过了就输出重跑的文件、GATE_FLAKY、首次失败摘要，退出 0。
exec 2>&1
# 关掉颜色：失败行的匹配和 PR 正文都要纯文本
export NO_COLOR=1 FORCE_COLOR=0
base="${1:-origin/main}"
pnpm typecheck || exit 1

log=/tmp/sandcastle-gate.log
changed=$(git diff --name-only --diff-filter=d "$base"...HEAD)
if [ "${GATE_FULL:-}" = 1 ] || echo "$changed" | grep -qE '^(package\.json|pnpm-lock\.yaml|vitest\.config|test/(setup|helpers|fixtures)|drizzle/)'; then
  echo "GATE_TIER: full"
  pnpm exec vitest run >"$log" 2>&1
else
  files=$(echo "$changed" | grep -E '\.[cm]?[jt]sx?$' | tr '\n' ' ')
  echo "GATE_TIER: selected (vitest related: $(echo "$files" | wc -w | tr -d ' ') changed files)"
  [ -z "$files" ] && exit 0
  # shellcheck disable=SC2086
  pnpm exec vitest related --run --passWithNoTests $files >"$log" 2>&1
fi
status=$?
cat "$log"
[ $status -eq 0 ] && exit 0

failed=$(grep -E '^ *(FAIL|×) ' "$log" | grep -oE '[^ ]+\.(test|spec)\.[cm]?[jt]sx?' | sort -u)
[ -z "$failed" ] && exit $status
echo "--- 单独重跑失败的文件 ---"
for f in $failed; do
  pnpm exec vitest run "$f" >/tmp/sandcastle-gate-rerun.log 2>&1 || { cat /tmp/sandcastle-gate-rerun.log; exit 1; }
done
echo "$failed"
echo "GATE_FLAKY"
grep -E -A15 '^ *(FAIL|×) ' "$log" | head -60
exit 0
