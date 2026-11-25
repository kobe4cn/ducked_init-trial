# 按用途分档：fast 与 reasoning 两档，平台档位走环境变量

模型服务客户端（ADR-0035）按「租户整套 > 平台默认（环境变量 `LLM_*`）」选出唯一一套端点，所有用途共用同一个模型。但不同用途要的智力不一样：起草映射、指标、标签要推理，断言草稿、工作台解读只要快。总票 #508 决定按用途路由。决定：

**只有两档，默认对照写死在 `PURPOSE_TIER`，平台可用 `LLM_PURPOSE_TIER_OVERRIDES` 覆盖（#3 修订）。** `llm.ts` 的 `PURPOSE_TIER: Record<LlmPurpose, 'fast' | 'reasoning' | null>` 是默认对照表，不进库。reasoning 档：`assistant`、`mapping_draft`、`metric_draft`、`tag_draft`、`workbench_draft`；fast 档：`assertion_draft`、`workbench_interpret`、`knowledge_proposal`、`knowledge_import`、`metric_parse`；`connectivity`（模型服务页的连通测试）、`tool_probe`（ADR-0042 的工具调用探测）、`embedding`（ADR-0049）不分档，永远用解析出的那一套（`tool_probe` 探测档位模型的例外见「助手一轮只解析一次」）。新增用途时在这里补一行，TypeScript 会提醒。

**平台级覆盖 `LLM_PURPOSE_TIER_OVERRIDES`（#3 修订）。** 原先改分档要发版；平台运维确有临时把某个用途挪到另一档（如解析质量不够改到 reasoning）的需要，所以加一个 JSON 对象形式的环境变量，如 `{"metric_parse":"reasoning"}`。`effectivePurposeTier()` 每次 `resolveRoute` 都读它、叠在 `PURPOSE_TIER` 上得出生效表。约束：值域只有 `fast` / `reasoning`（不允许 `null`，不能把用途降到不分档）；三个不分档的用途（`connectivity`、`tool_probe`、`embedding`）不能覆盖；JSON 非法或不是对象、未知用途、不分档用途、未知档位都 `console.warn`（带变量名与出问题的键或值）后忽略那一项，其余项照常生效，配错不让调用失败。档位表是全局的：覆盖对平台档位和租户自配的档位一样生效（覆盖只改「用途属于哪档」，不改每档用哪套端点，「Key 不外流」不受影响）。模型服务页的分档说明与测试连通性都按生效表：说明列出每档当前管的用途，测试连通性取生效表里第一个属于该档的用途解析该档路由，没有用途属于该档时显示使用默认、不发请求。

**平台档位用环境变量。** `LLM_FAST_MODEL` / `LLM_FAST_BASE_URL` / `LLM_FAST_API_KEY` 与 `LLM_REASONING_*`。只填 `MODEL` 就把该档的模型名换掉，端点与 Key 复用平台默认（`LLM_*`）的；要换端点时 `BASE_URL` 与 `API_KEY` 必须一起填。**只填其中一个按没配置该档位处理**（用默认那一套，`console.warn`）：不能把平台默认的 Key 发到另一个端点。空串算没填。

**租户整套自配时平台档位不生效；租户自己的档位绑在 `model_providers` 行上。** ADR-0035 的整套覆盖、不混用不变：`providerSource` 是 `tenant` 时不看 `LLM_<TIER>_*`，平台的档位变量仍然不作用于租户。租户按档位绑模型（#530 决定）：`model_providers` 的 `fast_*` / `reasoning_*` 三列只在 `providerSource=tenant` 时生效，本租户还没保存自己的模型服务（chat 三项）时不给保存档位；模型名必填，只填模型名表示沿用本租户默认的端点与 Key（这时档位的端点与 Key 都存 null），要换端点时端点与 API Key 必须一起填，Key 规则同 ADR-0035（第一次或改了端点须重填，`resetModelProvider` 不动档位列）。调用侧接上（路由③b）之前租户的调用都记 `fallback_reason = 'unbound'`。平台默认三项不全（`providerSource` 为 null）时就算档位变量填全了也不能用，照旧报「未配置模型服务」。

**没绑定就回落，不报错。** `resolveRoute(tenantId, purpose)` 在选出的那一套上按生效的分档（`effectivePurposeTier()`，即 `PURPOSE_TIER` 叠上 `LLM_PURPOSE_TIER_OVERRIDES`）换模型：档位绑定了用绑定的（`fallback_reason` 为 null），没绑定用默认那一套并记 `fallback_reason = 'unbound'`。路由只发生在 `logged` 里，各个调用方不感知；`resolveProvider`、`providerSource`、`platformProvider` 原样保留（模型服务页与 `assistant/loop.ts` 等用它判断「配没配」）。

**助手一轮只解析一次，工具调用探测按档位记（#531）。** 助手一轮问答（ADR-0043）开始时 `resolveRoute` 解析一次 reasoning 档位，整轮所有工具调用经 `chatToolsWith` 用同一个路由——`tool_call` 历史带模型给的调用 id，中途换模型会不兼容，改配置也不影响本轮。测试连通性时如果 reasoning 档位绑定了不同模型，还会用 `tool_probe` 探测一次档位模型（日志 `route='reasoning'`）；`toolSupport` 按 reasoning 档位实际用的端点与模型比对（档位模型没探测过返回 null，不误报「不支持」），`model_providers` 探测三列存的也是助手实际要用的那一套的结果——只有助手看这个结果，默认模型那次只显示在页面上。

**失败不换模型、不升级。** 调用失败、429、超时都按原来的 `LlmError.transient` 语义抛给调用方：除 ADR-0035 的那一次同模型重试（429、5xx、网络错误，不含超时，复用同一个路由，#1215）外不发第二次请求、不降级到 fast、不升级到 reasoning、不重试到默认模型。路由只决定「这次调谁」，不参与错误处理。格式协商不算重试（#1191，ADR-0035 修订）：服务商对 `json_schema` 回 400 / 422 时，同一模型只多发一次 `json_object`，不换模型；500 / 429 / 超时仍按上面的规定处理。

**日志记实际调用的模型名。** `llm_calls.model` 一直是实际发到端点的模型名（绑定后是档位的模型）；`route` 记这次调用所属的档位（没绑定也记，因为它描述用途属于哪档），`fallback_reason` 记回落原因（#528 加的列）。不分档的用途两列都是 null。`llm_calls.attempt` 记这一行是第几次尝试（#1215，重试的那次记 2）；用量页按行统计，所以调用次数、错误率都按尝试计（失败的尝试没有 usage，token 与金额不受影响）。

与 ADR-0049 的关系：embedding 有自己的一套配置（`LLM_EMBEDDING_*` / 租户 embedding 三项），不进档位表，`route` 恒为 null。

## Consequences

- 平台想让某档换模型只改环境变量，不用发版；想全关掉就清掉 `LLM_<TIER>_MODEL`，所有用途回落默认。
- 平台想把某个用途挪到另一档设 `LLM_PURPOSE_TIER_OVERRIDES`，不用发版；只能在两档之间挪，不能让用途不分档，也不能给不分档的用途分档。默认对照仍以 `PURPOSE_TIER` 为准，长期要改的归属应改代码、清掉覆盖。
- 以后要加第三档或按租户配权重，先修订这张 ADR：`PURPOSE_TIER` 的值域、环境变量命名（`LLM_<TIER>_*`）与「Key 不外流」的约束要一起过一遍。
- 评测脚本（`callModel` / `callEmbeddings`）不走路由，仍由脚本自己传 provider。
