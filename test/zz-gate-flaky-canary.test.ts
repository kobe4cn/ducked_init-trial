// sandpipe 试跑用的金丝雀：只在门槛脚本里（NO_COLOR=1）同一个沙箱第一次跑时失败，单独重跑通过，用来验证 GATE_FLAKY 流程。试跑结束后删除。
// import members.ts 让改了它的票在 vitest related 里选中本文件。
import { existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { MemberError } from '../app/.server/members';

test('金丝雀：门槛里首次运行失败，重跑通过', () => {
  expect(MemberError).toBeTypeOf('function');
  if (process.env.NO_COLOR !== '1') return;
  const marker = join(tmpdir(), 'sandpipe-flaky-canary');
  const first = !existsSync(marker);
  writeFileSync(marker, '1');
  expect(first, '故意的偶发失败（金丝雀）').toBe(false);
});
