# Semi-OS 下一阶段重构与智能化演进任务清单（面向「贾维斯」形态）

> 本文件为独立的新演进清单，不覆盖历史 MVP 清单 `tasks.md`。
>
> 目标定位：在保留 Semi-OS 既有信任底座（Rust 本地权威、SQLite 审计、外部副作用确认、Ego Lite 真实登录态浏览器）的前提下，完成战略转向——**从「规则驱动的重型防御状态机」转向「模型主导 + 边界可控的个人智能体操作系统」**。
>
> 重点聚焦五大主线：**① 修复实锤 Bug → ② 清理/接通死代码与架构减负 → ③ 解除过硬编码与人为死锁 → ④ 全面升级语音交互 → ⑤ 提升长期记忆、自主进化与主动执行智能水平**。

## 使用说明

- `[ ]`：计划中，尚未开始
- `[-]`：进行中或被阻塞（附说明）
- `[x]`：已完成并通过验证（附实现文件、验证命令与结果）
- 每完成一个独立切片后保留未提交改动供 review，经明确批准后再提交。

---

## 阶段 T0：P0 实锤 Bug 止血（让现有能力真正跑通且不失忆）

> 目标：优先修复源码中“已写但线上必然失败或静默丢弃”的 6 处硬伤，立竿见影恢复可用性。

- [x] **T0.1 修复 Host 策略校验漏配导致 6 个前台工具 100% 被拒**
  - **现状问题**：`crates/host/src/research.rs` 中 `validate_policy` 未列举 `lark_search_docs`、`lark_read_doc`、`lark_list_chats`、`lark_list_messages`、`workflow_find`、`workflow_decide_request`，它们落入 `_ => "external_side_effect"` 分支，与自身声明的 `read` / `local_write` 冲突而必定被 Host 静默拒绝。
  - **实现与证据**：[research.rs](file:///Users/leijinyang.686/Semi-OS/crates/host/src/research.rs) 已补齐 5 个只读工具与 `workflow_decide_request` 白名单并显式声明 `lark_send_message`，保留未知工具保守兜底；新增 `lark_and_workflow_registered_tools_match_bounded_risk` 正负向单测。验证：`pnpm check` 全绿（待 review 后提交）。

- [x] **T0.2 修复出站 RPC 账本漏配 `memory.candidate.result` 导致 Worker 被强杀重启**
  - **现状问题**：`crates/host/src/outbound_rpc.rs` 的 `matches_response` 漏配 `"memory.candidate.result" => response == "memory.candidate.received"`，且复核发现 `browser.login.open` 的二次异步终态响应（`browser.login.opened` / `browser.login.failed`）也漏在 `Acknowledged` 放行规则外。
  - **实现与证据**：[outbound_rpc.rs](file:///Users/leijinyang.686/Semi-OS/crates/host/src/outbound_rpc.rs) 补齐 `"memory.candidate.result" => "memory.candidate.received"`，抽离 `matches_async_result` 放行 `browser.login.opened` / `browser.login.failed` 并保持 `Sending` 严格首份确认约束；[supervisor_rpc_tests.rs](file:///Users/leijinyang.686/Semi-OS/crates/host/src/supervisor_rpc_tests.rs) 新增 4 项正负向回归测试。验证：`pnpm check` 全绿（待 review 后提交）。

- [x] **T0.3 修复 macOS 默认工作区含空格导致 100% 已验证经验被静默丢弃**
  - **现状问题**：`apps/desktop/src-tauri/src/main.rs` 的 `get_agent_workspace` 返回 `~/Library/Application Support/.../agent-workspace`（含空格），而 `experienceScopeId` 与 `valid_scope_id` 均拒绝含空格字符，导致 macOS 生产环境所有 L3/L5 经验写入与 `cwd` 范围绑定静默失效。
  - **实现与证据**：[memory_context.rs](file:///Users/leijinyang.686/Semi-OS/crates/host/src/memory_context.rs)（`workspace_scope_id_from_cwd`）与 [experience-persistence.ts](file:///Users/leijinyang.686/Semi-OS/packages/agent-worker/src/experience-persistence.ts)（`workspaceScopeIdFromCwd`）实现逐字节一致的规范化逻辑（短无空格路径保持兼容，含空格/超长路径映射为 `ws_<sha256前16位hex>`）；双端固定测试向量均断言为 `ws_4e87baf7822c6910`。验证：`pnpm check` 全绿（待 review 后提交）。

- [x] **T0.4 修复语音轮次在转写前组装记忆导致永远只拿基础包**
  - **现状问题**：`apps/desktop/src-tauri/src/main.rs` 在 `voice.turn.start`（此时尚未录音转写，`text` 为空）调用 `attach_turn_memory_context`，导致语音轮次永远停在 `Base` 阶段。
  - **实现与证据**：[protocol.schema.json](file:///Users/leijinyang.686/Semi-OS/schemas/protocol.schema.json) 新增 `memory.context.resolve` / `memory.context.resolved`（非持久不进 SQLite 账本） / `memory.context.received`；[memory-context.ts](file:///Users/leijinyang.686/Semi-OS/packages/agent-worker/src/memory-context.ts) 与 [voice-loop.ts](file:///Users/leijinyang.686/Semi-OS/packages/agent-worker/src/voice/voice-loop.ts) 在 `stt.final` 后、Pi `prompt` 前执行 1500ms 有界召回，超时/失败降级回退基础包；[memory_context.rs](file:///Users/leijinyang.686/Semi-OS/crates/host/src/memory_context.rs) 与 [router/mod.rs](file:///Users/leijinyang.686/Semi-OS/apps/desktop/src-tauri/src/router/mod.rs) 完成 Host 侧分层召回。验证：`pnpm check` 全绿（待 review 后提交）。

- [x] **T0.5 打通前台 Pi 会话跨重启上下文恢复（解决 UI 与模型“脑裂失忆”）**
  - **现状问题**：UI 聊天记录存于 SQLite，但前台 `VoiceLoop` 从未保存/加载 Pi checkpoint，重启应用或 Worker 崩溃后模型完全失忆。
  - **实现与证据**：[voice.rs](file:///Users/leijinyang.686/Semi-OS/crates/host/src/voice.rs) 新增 `attach_session_checkpoint`（剔除 WebView 伪造后注入可信 checkpoint）与 `persist_session_checkpoint`（强制 `task_id: None`）；[repository.rs](file:///Users/leijinyang.686/Semi-OS/crates/storage/src/repository.rs) 删除会话时同步清理 `agent_sessions`；[main.rs](file:///Users/leijinyang.686/Semi-OS/apps/desktop/src-tauri/src/main.rs) 注入 `SEMI_OS_PI_SESSION_DIR`（`<app_data_dir>/pi-sessions`）；[pi-runtime.ts](file:///Users/leijinyang.686/Semi-OS/packages/agent-worker/src/pi-runtime.ts) 对缺失或损坏 JSONL 文件优雅回退新建；[voice-loop.ts](file:///Users/leijinyang.686/Semi-OS/packages/agent-worker/src/voice/voice-loop.ts) 与 [worker-service.ts](file:///Users/leijinyang.686/Semi-OS/packages/agent-worker/src/worker-service.ts) 接入恢复与落盘事件。验证：`pnpm check` 全绿（待 review 后提交）。

- [x] **T0.6 修复桌面悬浮光环硬编码 `mode="idle"` 及无语音凭证阻断纯文字聊天**
  - **现状问题**：`AssistantSurface.tsx` 写死 `<HaloScene mode="idle" />`；`worker-service.ts` 在缺少 `DASHSCOPE_API_KEY` 或 `SEMI_OS_TTS_VOICE` 时直接抛错阻断纯文字聊天；静默文字模式下 `VoiceClient` 不显示 `summary`。
  - **实现与证据**：[assistant-model.ts](file:///Users/leijinyang.686/Semi-OS/apps/desktop/src/ui/assistant-model.ts) 与 [AssistantSurface.tsx](file:///Users/leijinyang.686/Semi-OS/apps/desktop/src/ui/AssistantSurface.tsx) 接入 `assistantVoice` 实时状态与确认态事件驱动 6 种视觉模式；[unconfigured-providers.ts](file:///Users/leijinyang.686/Semi-OS/packages/agent-worker/src/voice/unconfigured-providers.ts) 与 [worker-service.ts](file:///Users/leijinyang.686/Semi-OS/packages/agent-worker/src/worker-service.ts)（`selectVoiceProviders`）实现无凭证降级；[voice-client.ts](file:///Users/leijinyang.686/Semi-OS/apps/desktop/src/voice/voice-client.ts) 修复无音频流静默模式在 `voice.turn.completed` 补齐 `assistantText`。验证：`pnpm check` 全绿（待 review 后提交）。

---

## 阶段 T1：清理“死”代码与架构减负（砍掉冗余仪式，拆解上帝文件）

> 目标：清理未接线/已废弃模块，消除高昂的跨进程序列化与双 WebView 中继摩擦，降低后续迭代阻力。

- [ ] **T1.1 清理或收口确认无用的死代码与遗留空壳**
  - **范围清单**：
    - `crates/host/src/task.rs`：`TaskRuntime` 与 `DomainEventBus` 生产零调用，仅 `TaskStateMachine::can_transition` 被调用 2 次 → 拆出精简状态转移函数，删除未使用的运行时空壳。
    - `packages/agent-worker/src/active-tools.ts` 与 `packages/agent-worker/src/capabilities.ts`：生产从未接入 → 要么在会话初始化与工具刷新中真正接入动态能力探测，要么移除死抽象。
    - `packages/skills/src/manifest.ts`：仅单测调用 → 接入 T4 的用户 Skill 发现与校验流程，或精简删除。
    - `packages/agent-worker/src/collaboration/terminal.ts`（`node-pty` 封装）：所有 Provider 均用 `PipeProcess` → 明确是否保留给交互式终端能力，否则移除无用原生依赖负担。
    - `crates/desktop-macos/` 空壳、未使用的 `apps/desktop/package.json` 中的 `@react-three/drei` 依赖、以及 `crates/protocol/src/messages.generated.rs`（99% 未使用，要么在 `router/mod.rs` 真正采用以消灭原始 `Value` 索引，要么停止生成）。
  - **验收标准**：`pnpm check` 全绿，仓库净减少无用样板代码且无遗留未使用依赖。

- [ ] **T1.2 消除 4 跳双 WebView 中继并拆分 `main.rs` 与 `worker-service.ts` 上帝文件**
  - **现状问题**：
    - 客户端发文字、切会话必须走 `Client → Rust (20s spawn_blocking) → Assistant WebView → Rust → Worker`，悬浮窗一旦异常客户端即瘫痪。
    - `apps/desktop/src-tauri/src/main.rs`（2,017 行、45 个 command、9 个独立 Mutex）与 `packages/agent-worker/src/worker-service.ts`（1,029 行）高度耦合。
  - **改动要求**：
    - 让 `assistant` 窗口回归纯粹的透明视觉呈现层，彻底删除 `text_input.rs`（`TextInputRelay`）与跨窗口阻塞等待，由 Client 直接向 Rust Host 提交文字与会话切换。
    - 将 `main.rs` 按领域拆分为 `commands/voice.rs`、`commands/workflow.rs`、`commands/memory.rs`、`commands/settings.rs`；将 `worker-service.ts` 拆分为独立的消息处理器模块。
  - **验收标准**：关闭或重载 `assistant` 窗口时，客户端文字聊天与会话切换 100% 正常；单文件行数受控，全量测试通过。

- [ ] **T1.3 削减热路径上的重复协议校验、锁竞争与轮询抖动**
  - **现状问题**：
    - 单条消息在 Rust 侧校验 3 次 + Node 侧校验 2–3 次（含 481 KB Ajv 校验器与 3,264 行 JSON Schema），连每 100ms 的音频分片也全量校验并在 `main.rs` 中抢占 `state.storage.lock()`。
    - `crates/host/src/supervisor.rs` 使用 `recv_timeout(25ms)` 同步轮询，引入最高 25ms 额外抖动。
    - Worker 发出的每片 ~6 KB TTS 音频通过 `app.emit` 广播给**两个** WebView，即使 `client` 窗口根本不消费音频。
    - `OutboundLedger` 为几乎所有非 `voice.*` 内部 ACK 维持第二条 SQLite 连接并做递归规范 JSON SHA-256。
  - **改动要求**：
    - 协议校验收敛为“进程边界一次校验”，高频流式音频/delta 走轻量快速路径且不获取 `storage.lock()`；音频事件定向发给音频消费者而非全局广播。
    - 将 `supervisor.rs` 的 25ms 轮询改为事件驱动唤醒。
    - `OutboundLedger` 收敛至真正存在不可逆外部副作用的指令，减少无意义的写放大。
  - **验收标准**：契约测试保持全绿；热路径锁竞争与冗余广播消除，端到端 IPC 额外开销可观测下降。

- [ ] **T1.4 前端分包优化与基础产品化收口（设置页 + Keychain + Sidecar）**
  - **现状问题**：
    - `apps/desktop/dist` 主包高达 2.0 MB，Client 与 Assistant 两个窗口都加载完整的 Three.js + Workbench 代码。
    - 配置强依赖仓库根目录 `.env`，无 macOS Keychain，SQLite `settings` 表完全闲置，设置弹窗仅 2 个复选框，打包后的 `.app` 无法脱离源码仓独立运行。
  - **改动要求**：
    - Vite 拆分 `assistant`（Three.js）与 `client`（工作台）chunk，消除 2 MB 单包及 Three.js `Clock` 警告。
    - 接入 macOS Keychain 存 API Key，复用 SQLite `settings` 表，补齐设置页：LLM Provider/模型、STT/TTS Provider（接通已写未接线的 `openai-stt.ts` / `openai-tts.ts` 并支持免自定义音色 ID 启动）、音频设备选择、快捷键自定义、以及风险确认档位。
    - 将 `agent-worker` 打包为独立 Sidecar，摆脱 `repository_root()` 硬编码与复杂 Node PATH 探测。
  - **验收标准**：新用户打开 `.app` 后可通过设置界面完成 Key 与模型配置并正常对话，不再要求手改 `.env`；双窗口各自仅加载所需 chunk。

---

## 阶段 T2：解除“过硬编码”（把死板规则改为可配置、弹性与模型驱动）

> 目标：逐一拆掉之前为了“防呆/过单测”写死的刚性限制，释放真实使用场景的流畅度。

- [ ] **T2.1 解除记忆与纠正层的硬编码正则与死板过滤**
  - **硬编码现状**：
    - `memory_correction.rs` 仅识别 3 个写死偏好（语气/详略/语言）及固定句式（「请记住」「不是X是Y」），其余一律丢弃或错归 `ProjectFact`。
    - `memory_context.rs` 用 33 条写死问候语、28 个开发词、10 个回忆词硬判闲聊与阶段。
    - `memory_access.rs` 的 `IDENTITY_MARKERS` 把日常词「可能是」「应该是」「看起来」一刀切拦截为 `UnsupportedIdentity`；`estimate_tokens` 按 `chars / 4` 严重低估中文 token 4–6 倍。
  - **优化方向**：改由模型工具调用与轻量语义分类主导（详见 T4），保留仅针对真实密钥/PII 的安全过滤，修正中英文混合 token 估算。
  - **验收标准**：自然口语偏好与事实（如“我做前端”“发飞书前先给我看草稿”“这个项目用 pnpm”）能被准确识别与归类，不再因日常措辞被误杀。

- [ ] **T2.2 解除 Coding Agent 协作与 Git Worktree 的刚性约束**
  - **硬编码现状**：
    - `workflow_policy.rs` 的 `readonly_command` 过于严苛，连普通 `git status`、`git log`、`rg`、`find`、`pnpm test`、`cargo test`、`pytest` 都要弹 120s 人工确认；Codex 的 `file_change` 未纳入自动授权导致每次改文件都需人工确认。
    - 并发硬编码为 `2`（忽略 schema 里的 `ExecutionBudget.maxParallelRuns`）、返工硬编码为 `3`（忽略 `maxReworkRounds`）。
    - `WorkspaceService.clean()` 恒返回 `false` 导致 worktree 无限堆积；应用分支仅支持 `--ff-only`（用户期间提交过一次即失败）。
  - **优化方向**：
    - 隔离 worktree 内放宽只读检索与受控测试/构建命令白名单，补齐 Codex `file_change` 授权映射。
    - 真正尊重 `ExecutionBudget` 配置；实现安全可控的 worktree 自动回收；应用分支支持可预览的 rebase/cherry-pick/merge 策略而非仅 `--ff-only`。
    - 引入轻重分级：简单编码任务走轻量单 Agent 直出，复杂多模块改动才进入多 Agent DAG。
  - **验收标准**：在隔离 worktree 内运行常规代码检索、单测和构建不再频繁卡在人工确认；完成后可平滑合并并清理旧 worktree。

- [ ] **T2.3 解除浏览器工具（Ego Lite / Playwright）的脆弱硬编码**
  - **硬编码现状**：
    - 仅 4 个固定工具（无滚动、按键/Enter、下拉框、多标签、截图/视觉理解、上传下载）；`browser-observation.ts` 硬截断前 60 个元素；要求元素名称全局唯一（页面有两个“编辑/保存”按钮即报错）；对整页 `innerText` 做 SHA-256 导致动态页面频繁报 `SEMI_OS_STALE`。
    - `ego-browser-service.ts` 每次操作冷启一次 `ego-browser nodejs` 子进程，且多数非 stale 错误直接把当前 Space 永久锁死（`#blocked`），必须重启助手才能恢复。
    - 限制页检测仅靠对前 6,000 字做正则（文章里提到“验证码”也会误报）。
  - **优化方向**：
    - 扩展浏览器工具集（滚动、按键、选择、标签页管理、页面截图供多模态模型观察），改用稳定的结构化元素引用/局部签名而非整页文本哈希，突破 60 元素硬截断。
    - 优化 Ego Runner 会话复用，细化可恢复错误与真正需人工接管的边界，移除“一错永久锁死 Space”逻辑。
  - **验收标准**：能在真实动态网页（含导航栏、长列表、重复按钮、实时时钟）稳定完成搜索、翻页、表单与信息提取，不再频繁 `SEMI_OS_STALE` 或锁死。

- [ ] **T2.4 解除工具能力与运行时的封闭死锁（开放 MCP 与用户 Skills）**
  - **硬编码现状**：
    - `pi-runtime.ts` 强制 `isolatedResources: true`，屏蔽所有用户扩展、第三方 Skill、Prompt 模板和外部上下文；Claude 子进程硬加 `--strict-mcp-config` 剥离全部 MCP Server。
    - `ResearchWorkbench.tsx` 硬编码 `"浏览器登录"` 打开 `https://www.bing.com`；对话历史静默截断在 200 轮；`AgentStatusIsland` 仅展示 `workflows[0]`。
  - **优化方向**：
    - 在 Host 统一风险策略门禁下，开放用户级 **MCP Server 挂载** 与 **自定义 Skills 热加载**（沿用读自动、写/外发确认的安全分层）。
    - 解除对话历史 200 轮静默截断（支持分页加载），支持同会话多工作流切换展示，并补齐对话页空状态、生成中一键停止/打断、消息复制/重试/重播及 `VoicePill` 实时音量波形。
  - **验收标准**：用户可在配置中接入任意标准 MCP Server 或自定义 `SKILL.md` 并受 Host 策略保护运行；前端交互缺口补齐。

---

## 阶段 T3：全面升级语音交互（从“3.5 秒半双工对讲机”迈向“低延迟全双工伴侣”）

> 目标：消灭整句等待延迟、补齐自然交互感，并演进到“快慢双脑”语音架构。

- [ ] **T3.1 将音频采集与流式播放下沉至 Rust 原生音频层（根治 WKWebView 静音与 1.6s WAV 延迟）**
  - **现状问题**：因 macOS WKWebView 下 WebAudio 静音（根因未解），被迫使用 `mediaOutput: true` 等待整句 TTS 合成结束并打包 WAV 播放，实测多罚 **0.8–1.6 秒**；且仅第一句预热 TTS WS，第 2 句起逐句冷连易断音。
  - **改动要求**：
    - 在 Rust Host 侧引入原生音频 I/O（如 `cpal` / macOS CoreAudio `VoiceProcessingIO`），直接做 16 kHz 采集与首包到达即播的真流式 PCM 播放（彻底取代前端 WAV 封装与 dormant `PcmStream`）。
    - 复用长连接 TTS 会话，并在回复流式生成期间即在客户端实时展示流式文字（不再等到发声才显示文字）。
    - 原生音频振幅直接轻量推送给悬浮光环驱动声振。
  - **验收标准**：松手/说完到首音实际延迟压缩至 **1 秒级**；连续多句无明显停顿；原生 macOS 扬声器播放稳定且不再依赖 WKWebView WebAudio。

- [ ] **T3.2 补齐自然语音交互基础体验（本地 VAD、连续对话、硬件 AEC 与自然打断）**
  - **改动要求**：
    - 集成轻量本地 VAD（如 Silero VAD）与可选本地唤醒词（KWS），支持「按住说（PTT）」与「免提连续多轮对话」两种模式自由切换。
    - 借助 macOS `VoiceProcessingIO` 硬件回声消除（AEC），实现播放过程中直接开口即可自然打断（True Barge-In），立即停播并切入新指令。
    - 增加细腻的听觉/视觉微反馈（开始聆听/识别完成轻提示音 Earcon、悬浮光环实时展示聆听/思考/播报/待确认状态、支持拖动光环位置）。
    - 支持可选的 TTS 音色、语速、风格调节及离线/本地轻量兜底提示。
  - **验收标准**：可免提完成连续 5 轮以上自然对话与中途口头打断；真实真人 30 条语料（`docs/VOICE-HUMAN-CORPUS.md`）完成延迟 P50/P95 与准确率基线验收。

- [ ] **T3.3 演进为「快脑（Realtime S2S）+ 慢脑（Pi 执行引擎）」双层语音架构**
  - **设计思路**：
    - **快脑（交互层）**：接入原生端到端实时语音模型（如 Gemini Live / OpenAI Realtime / Qwen-Omni-Realtime / 豆包实时语音），负责 <500ms 低延迟自然对话、语气情绪、随时插话与意图快速承接。
    - **慢脑（执行层）**：涉及复杂检索、浏览器操作、飞书、代码委托或长任务时，快脑通过结构化工具调用派发给 Pi / 后台执行引擎，并保持前台自然交互不卡死。
    - **可控主动语音播报**：解除“后台绝对静音”的硬性禁令，允许用户按策略开启“重要后台任务完成/阻塞时主动口头简报”（如静音时段自动降级为系统通知）。
  - **验收标准**：闲聊与简单问答达到准实时语音体验；复杂任务派发给慢脑期间用户仍可继续语音追问或切换话题；后台完成后能按设置主动语音汇报。

---

## 阶段 T4：提升“智能水平”（真长期记忆 + 自主进化 + 通用后台主动代理）

> 目标：让 Semi-OS 真正具备“记得住、会学习、能进化、会主动干活”的贾维斯核心智能。

- [ ] **T4.1 赋予 Agent 记忆主权，升级混合检索底座**
  - **改动要求**：
    - 在 `ToolRegistry` 中正式注册 `memory_search`、`memory_save`、`memory_update`、`memory_forget` 工具，允许 Pi 在推理中途自主检索历史或记录重要信息（受 Host 所有权门禁保护：用户记录对 Agent 只读，冲突以版本链留痕）。
    - 重构 `crates/storage/src/memory_access.rs` 检索层：用 **SQLite FTS5（支持中文分词 / n-gram）+ 本地/云端 Embedding 向量（`sqlite-vec`）混合检索 + 时间衰减/访问频次加权**，彻底淘汰整表扫描 + 无分词子串匹配 + 忽略词频排序的旧实现。
    - 清理记忆层 1.5 万行中的过度样板与重复逻辑，保留核心不可变性、来源溯源与客户端可解释控制页。
  - **验收标准**：中文自然问句与短英文术语（`git`、`mcp`、`pr`、`api` 等）检索召回率显著提升；Agent 能在对话中自主查出数天前的决定与偏好。

- [ ] **T4.2 引入异步 LLM 记忆提炼、反思整合与会话压缩闭环**
  - **改动要求**：
    - 在每轮对话结束后或空闲时段，由轻量快速的模型异步执行 **Memory Extraction & Consolidation**（从对话与执行结果中提炼用户画像、隐性工作习惯、项目约束、关键决策，自动去重、合并相近条目、发现并标注冲突）。
    - 真正将 `Storage::compact_session` 接入运行期：长会话达到阈值时自动触发结构化压缩，兼顾长上下文连续性与 token 成本。
    - 接通 `personality_records` 全链路：提供默认贾维斯风格种子、客户端人格编辑 UI 与 Tauri Command，并允许 Agent 在长期相处后**提出人格/风格微调建议**（经用户确认生效）。
  - **验收标准**：连续使用多轮后，无需用户说“请记住”等固定咒语，系统能准确沉淀个人画像与项目习惯，且可在客户端记忆页追溯来源、一键纠正或撤回。

- [ ] **T4.3 打通真正的「自主进化飞轮」（Experience → Playbook → Skill）**
  - **现状问题**：L5 `workflow_candidate` 只是 `a+b+c` 工具名拼接，`skill_candidate` 被硬拒绝，`MemoryPackStage::Procedural` 未接线，不存在任何自进化能力。
  - **改动要求**：
    - 任务完成后由异步模型将成功轨迹（含 `bash`、浏览器、飞书等真实复杂流程，不再因 `bash` 返回 `inconclusive` 而全盘丢弃）抽象为**参数化 Playbook / SOP**（适用场景、输入参数、关键步骤、避坑经验）。
    - 接通按需加载的 `Procedural` 阶段，执行相似任务前自动召回历史 Playbook 避坑。
    - 当某类 Playbook 被重复验证成功（或经用户多次纠偏定型）时，Agent 自动起草标准 `SKILL.md` 草案，推送至客户端供用户**一键审核转正并热加载为真实可用 Skill**。
  - **验收标准**：端到端跑通“同类复杂任务执行 → 提炼 Playbook → 下次自动复用少走弯路 → 生成 Skill 草案 → 用户一键转正生效”完整闭环。

- [ ] **T4.4 泛化后台协调器为「通用长任务引擎 + 主动定时/事件代理」**
  - **现状问题**：`WorkflowCoordinator` 被锁死在 Git Repo + Worktree + Commit 验证路径上，非代码类长任务无法后台化，且全系统无定时/事件触发器与原生系统通知。
  - **改动要求**：
    - 拆离 Git/Worktree 强依赖，将单租约持久协调器泛化为通用 **Background Agent Engine**，支持异步深度调研、多步浏览器/飞书整理、长文档分析等非代码长任务在后台独立运行且不阻塞前台对话。
    - 新增 **Scheduler & Trigger 子系统（Cron / 定时任务 / 状态变更轮询 Watcher）**：支持用户用自然语言创建周期性或条件触发任务（例如“每天早 9 点汇总飞书重要未读和今日日程”“持续关注某网页/PR 更新并提醒我”）。
    - 接入 `tauri-plugin-notification` 原生 macOS 系统通知，并与 T3.3 的可选主动语音简报联动。
  - **验收标准**：用户可通过一句自然语言创建后台深度调研或定时早报任务，关闭主窗口后后台仍持续按计划推进，完成后通过系统通知 + 可选语音简报交付。

- [ ] **T4.5 扩展个人 OS 感知与行动面（飞书深化 + 受控 macOS 生产力桥接）**
  - **改动要求**：
    - **深化飞书能力**：在修好 T0.1 策略放行的基础上，扩展飞书文档创建/编辑、多维表格/Wiki、日程、待办、按姓名查人与线程回复，并支持受控监听关键消息摘要。
    - **受控 macOS 个人生产力集成**（通过安全结构化接口而非脆弱 GUI 模拟）：接入 macOS 日历、提醒事项、备忘录、Apple Shortcuts、Spotlight/本地文件语义检索及可选的当前工作上下文感知，让助手真正贴身了解你的日程与工作流。
  - **验收标准**：能用自然语言完成跨“日历/提醒 + 飞书 + 浏览器 + 本地文档”的真实个人助理闭环任务，且所有写/外发动作严格走 Host 审计与确认边界。

---

## 推荐执行顺序（里程碑视图）

1. **第一阶段（先止血 + 减负）**：完成 `T0.1–T0.6`（修完 6 个实锤断点）+ `T1.1–T1.4`（删死代码、拆双 WebView 中继、上线设置页与 Keychain）。
2. **第二阶段（语音与去硬编码）**：完成 `T3.1–T3.2`（Rust 原生音频流 + VAD/连续对话/自然打断）+ `T2.1–T2.4`（解锁 Coding 白名单、Ego 浏览器与 MCP/用户 Skills）。
3. **第三阶段（大脑与主动性成型）**：完成 `T4.1–T4.5`（Agent 记忆主权 + 混合检索 + LLM 反思压缩 + Playbook→Skill 自主进化 + 通用后台/定时主动代理）+ `T3.3`（快慢双脑实时语音）。
