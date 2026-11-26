# PROJECT.md（duckdb_crm）

## 概况

多租户 CRM 数据分析平台：租户登记外部数据源（PG / MySQL / MongoDB / 对象存储文件 / DuckDB 文件），按水位线或全量比对同步进各租户独占的 DuckLake 数据湖，再用平台自有 YAML DSL 与分析模板算指标、标签；运营者在 `/ops` 管租户。领域术语见根目录 `CONTEXT.md`。

- 技术栈：TypeScript、React Router v8（SSR）+ Vite、Tailwind 4 + shadcn/ui、Drizzle ORM + PostgreSQL 17（平台元数据，`platform` schema）、DuckDB 1.5 + DuckLake（租户数据）、Vitest。包管理 pnpm。
- `app/routes/`、`app/routes.ts`：页面与接口路由；`app/.server/`：领域逻辑（权限矩阵 `access.ts`、双人发布 `publishing.ts`、数据源、身份打通等）；`app/.server/pipeline/`：任务与工作进程，任务类型登记在 `handlers.ts`；`app/.server/db/schema.ts`：平台表结构。
- `app/components/ui/`：shadcn 生成代码，保持原样；`app/i18n/`：英文词典；`app/lib/`：前后端共用（如 `compare.ts`）。
- `drizzle/`：迁移（drizzle-kit 生成）。`scripts/`：运维与评测脚本（`pnpm tenant:create`、`pnpm dispatcher` 等）。`test/`：测试。`docs/adr/`：架构决定；`docs/agents/`：给 agent 的约定（UI、拆票）。
- `src/`、`dbt/`、`wasm/`、`db_script/`、`reports/`：早期 DuckDB 性能实验与本地 docker compose，不属于平台；票没点名就不要改。

## 运行环境

- 测试连的平台 PG、源库 PG、对象存储（SeaweedFS）、MongoDB、pgvector 已经由沙箱环境变量配好，库名 / 前缀按票加后缀；不要改连接配置，也不要改 `vitest.config.ts`、`test/setup-env.ts`、`scripts/test-resource-names.ts` 里的命名规则。
- 测试里用到库名、账号名、数据湖目录时从环境变量或 `test/setup-env.ts` 的 `WORKER_SUFFIX` 取，不要写死。
- 没配的外部依赖（如 `TEST_MYSQL_URL`）对应用例会被 `describe.skipIf` 跳过，这不算失败。
- 首次跑测试要联网下载 DuckDB 扩展（ducklake、postgres、mongo）。

## 开发命令

- 类型检查：`pnpm typecheck`（含 `react-router typegen`）。
- 跑单个测试文件：`npx vitest run <file>`。全量 `pnpm test` 约 16 分钟，交给合并门槛跑，不要在票里跑全量。
- 改了 `app/.server/db/schema.ts`：`pnpm db:generate` 生成迁移，不手写 SQL、不手改 `snapshot.json`；`test/migrations.test.ts` 会查。
- 改了 `app/i18n/en.client.json` 或 `en.server.json`：提交前跑 `pnpm i18n:sort`（`test/i18n-catalog.test.ts` 检查排序与重复键）。
- 改了页面或 `app/.server` 里的中文文字：跑 `npx vitest run test/i18n-ratchet.test.ts`。接入翻译后变红就 `pnpm i18n:ratchet --update` 下调 `test/i18n-ratchet-baseline.json` 并一起提交；新增未翻译中文时优先接入翻译，确需调高用 `--allow-increase` 并在 PR 里说明。
- 新增 shadcn 组件：`pnpm dlx shadcn@latest add <组件名>`。

## 测试

- 写测试前读 `test/README.md`（运行、两种接缝、夹具、模板、约定），不要读 `harness.ts`、`fixtures.ts` 的源码全文；要细节时 `grep -n` 定位再读那一段。
- 选接缝：纯函数 `test/*.test.ts` > 流水线 `test/pipeline/`（直接调 `app/.server` 领域函数、调度器跑空队列） > HTTP `test/http/`（`startApp()` + `loginAs()`，只测界面能做到、权限挡得住）。
- 主要夹具：`test/pipeline/fixtures.ts`（`newTenant`、`memberOf`、`runTask`）、`source-fixtures.ts`、`mapping-fixtures.ts`、`identity-fixtures.ts`、`llm-fixtures.ts`、`test/http/harness.ts`（`resetDb`、`startApp`、`loginAs`）。
- 约定：`beforeEach` 里 `resetDb()`，`afterAll` 里 `closeDb()`；用例名用中文写可观察的行为；不 mock 模块，时间用 `vi.useFakeTimers({ toFake: ['Date'] })`，配置用 `vi.stubEnv`，发信用 `app.outbox`，模型服务用 `app.setLlmFetch`。
- 找相似用例：`grep -n <关键词> test/CATALOG.md`（不要整份读），再到对应文件 `grep -n "it('"`。
- 新增测试文件在 `test/CATALOG.md` 加一行；新增夹具 helper 在 `test/README.md` 的「夹具」里补说明。

## 编码规范

另见根目录 `CODING_STANDARDS.md`（必读）和页面约定 `docs/agents/ui.md`（改页面前读）。最常违反的几条：

- 每个文件第一行是 `// <路径> —— <是什么>`。
- 每个 loader / action 入口用 `requirePermission`（`app/.server/access.ts`），无权限 403；其他租户的对象一律 404。
- 用户写的 SQL、YAML 表达式、标识符在 DuckDB 解析树上按白名单校验，不按文本或名字判断；PII 不以明文离开数据湖（含样例、预览、报错、审计详情）。
- 先检查再动作（仅在未被引用时删除、草稿未变时发布）放在一个事务里，并锁住竞争方也会锁的那一行。
- 双人发布类功能（映射、模板、源视图、自定义实体）与兄弟功能的状态码、展示方式一致，复用 `publishing.ts`。
- 排序用 `app/lib/compare.ts` 的 `cmpName`（给人看的名字）/ `cmp`（内部键），不用不带 locale 的 `localeCompare`（ADR-0045）。
- 界面文字走 `app/lib/i18n.ts`（组件里 `useT()`，入库 / 报错用 `msg()`），中文原文当翻译键，只维护英文词典（ADR-0060）。

## 领域与文档

- 术语按 `CONTEXT.md`，不用它明确避开的同义词；新概念先确认是否真缺，缺了就补进去。
- ADR：先读索引 `docs/adr/README.md`（第三列写了「改到哪些地方时要读」），只打开相关的；新增 ADR 时在索引加一行。改动与现有 ADR 冲突时明确指出。
- 运维流程变了（命令、环境变量、页面行为）同步更新 `README.md` 的「平台」一节；测试设施变了同步 `test/README.md`。

## 必须停下

- 改动削弱租户隔离：跨租户读写、工作进程 DuckDB 的锁定配置、租户 PG 角色 / S3 账号与桶策略（ADR-0001、0008）。
- 凭据加密、`PLATFORM_MASTER_KEY`、数据源只读权限探测的放宽（ADR-0009）；PII 明文落到标准层及以后（ADR-0005）。
- 运营者身份与 TOTP、Magic Link 签发与限流、`/ops` 访问控制（ADR-0007）。
- 迁移里有删表、删列、改类型等丢数据的操作，或要改已合入的迁移。
- `/api/v1`、`/mcp` 对外接口的不兼容改动。
- 需要调高 `test/i18n-ratchet-baseline.json` 却说不出理由。

## 合并冲突

- **两边都追加的文件，两边内容都保留**：`test/CATALOG.md`、`test/README.md`、`docs/adr/README.md`、`CONTEXT.md`、`app/routes.ts`、`app/.server/pipeline/handlers.ts`、`app/.server/access.ts`。
- **英文词典** `app/i18n/en.client.json`、`en.server.json`：两边词条都保留，然后 `pnpm i18n:sort`；同一键两种译文时选一个。
- **`test/i18n-ratchet-baseline.json`**：不要手工合并数字，取 main 的版本后跑 `pnpm i18n:ratchet --update`。
- **drizzle 迁移**：每个迁移的 `snapshot.json` 用 `prevIds` 链到上一个，不能手工合并。rebase 后若 main 有新迁移：删掉本票加的 `drizzle/<时间戳>_<名字>/` 目录，保留 `app/.server/db/schema.ts` 的合并结果，重新 `pnpm db:generate`，再跑 `npx vitest run test/migrations.test.ts`。
- **`pnpm-lock.yaml`**：取 main 的版本，再按本票的 `package.json` 改动重新 `pnpm install` 生成，不手工合并。

## 浏览器验收

1. 准备：`node --import tsx scripts/browser-lab.ts`（在这张票自己的验收库里建空租户 `crmlab-smoke` 与 `admin@` / `eng@` / `an@crmlab-smoke.test`，环境变量已配好）。需要的数据（数据源、定义等）在页面上自己建，建不出来就写进结论。
2. 起服务：`npx react-router dev --port 5180 --strictPort > /tmp/dev.log 2>&1 &`，等 `curl -s -o /dev/null http://localhost:5180/login` 成功。
3. 登录：`playwright-cli open http://localhost:5180/login` → `snapshot` 找邮箱框和「发送登录链接」的 ref → `fill` / `click` → `grep -o 'http://localhost:5180/auth/verify?token=[A-Za-z0-9_-]*' /tmp/dev.log | tail -1` → `goto` 这个链接 → **点「登录」按钮** → 地址离开 `/auth` 才算登录。换角色先点「退出登录」。英文界面：页面右上角切换语言，或按 `docs/agents/ui.md` 的说明。
4. 对照 Browser check 和 `docs/agents/ui.md` 判断截图。查错：`playwright-cli console error`，`grep -n -i error /tmp/dev.log`；首次加载时 vite 的 `Failed to fetch dynamically imported module` / 依赖预构建重载是噪声，刷新后不再出现就忽略。
5. `/ops` 要 TOTP，沙箱里验不了，写进结论。

## 人工验收

宿主机上按 `README.md`「平台」一节：`.env` 指向开发库 `crm_platform`，`pnpm db:migrate`，`pnpm dispatcher`（另开终端），`MAILER=console pnpm dev`，打开 `http://localhost:5173/login`，Magic Link 从 dev 控制台取（取最后一条，打开后还要点按钮）。验收账号用 `crmlab-smoke` 租户的 `admin@` / `eng@` / `an@crmlab-smoke.test`；`/ops` 需要 TOTP，由人登录。

## 提交

- 中文提交信息：首行写做了什么、可观察的行为变化与关键决定（带 issue 号，如 `(#123)`），可以较长；需要时空一行后补改动的文件、验证结果（typecheck、跑过的测试文件）。
- 新增测试文件登记到 `test/CATALOG.md`；新增夹具登记到 `test/README.md`；新增 ADR 登记到 `docs/adr/README.md`。
- 迁移目录、`test/i18n-ratchet-baseline.json` 与引起它们的代码放在同一个提交里。
