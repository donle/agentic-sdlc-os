# Agentic SDLC OS — AI Knowledge Base

> 适用代码：`main` @ `449c5e3`（2026-12-08）
>
> 这是一份面向后续 AI / 开发者的**当前实现知识库**，不是立项蓝图。
> 当旧文档（`docs/` 下的历史设计）与本文冲突时，**以本文和当前代码为准**。
> 改完架构后请同步更新本文，尤其是第 5、6、7、9、14、15 节。

---

## 0. 30 秒速读

Agentic SDLC OS 是一套**单机私有化的多智能体研发流水线**，不是“多个 AI 自由聊天”的工具。

核心模型只有四层：

1. **用户**：只有 `ADMIN`（管理员）和 `MEMBER`（普通成员）两种，不再有 PM/PD/Engineer 等“人类岗位”。
2. **Agent**：PM / PD / Tech Lead / Engineer / QA / DA 以及自定义 Agent 都是 `AgentProfile`，属于 Agent 域。
3. **项目**：管理员创建 `Project`，选择 `AgentTeamTemplate`；创建项目时把模板 Agent 复制成项目私有的 `ProjectAgent`（`proj_` 前缀）。
4. **认领与门禁**：普通成员按“项目 + Agent 岗位”认领，先到先得、独占；认领人可改该 Agent 的项目级配置，并在该 Agent 的门禁上留言、Approve / Reject。管理员可处理任意环节。

当前已经实现：

- 用户系统与 Agent 岗位解耦；
- 项目级 Agent 团队、项目级 Agent 配置、项目级认领；
- 项目运行使用项目内 Agent 的蓝图（`buildProjectRuntimeBlueprint` → `ConfigurableWorkerAgent`）；
- 门禁审批、门禁留言权限、操作历史 Agent / 用户区分；
- 公开落地页 + 匿名演示接口白名单；
- 248 项自动化测试。

最重要的约束：

> **不要重新引入“用户负责阶段 / 用户专业领域 / 用户对应 Agent 岗位”这类模型。**
> 用户只分管理员/普通成员；阶段归属属于项目内 Agent 认领，不属于用户账号。

---

## 1. 术语与对象

| 术语              | 代码/位置                                                     | 含义                                                                               |
| ----------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 用户              | `src/domain/rbac.ts`、`src/server/auth/`                      | `ADMIN` 或 `MEMBER`，只有账号、Team、状态等字段                                    |
| AgentProfile      | `src/domain/agentProfile.ts`                                  | 可复用的 Agent 资产：人设、模型、知识库、技能、插件、MCP                           |
| AgentTeamTemplate | `src/domain/project.ts`                                       | 管理员创建的 Agent 团队模板，包含岗位槽位和绑定的 AgentProfileId                   |
| Project           | `src/domain/project.ts`                                       | 管理员创建的项目：名称、任务描述、Team、AgentTeam、运行列表                        |
| ProjectAgent      | `src/domain/project.ts`                                       | 项目内 Agent 副本，`projectAgentId` 以 `proj_` 开头，配置项目私有                  |
| ProjectAgentClaim | 体现在 `ProjectAgent.claimedByUserId`                         | 项目内某个 Agent 的独占认领                                                        |
| Stage / Node      | `src/domain/enums.ts`、YAML                                   | 流水线阶段；标准为 `STAGE_1_PM` … `STAGE_5_DA`，也支持自定义节点                   |
| Run               | `src/engine/DagWorkflowStateEngine.ts`                        | 一次项目/提案的执行实例，`RUN-...`                                                 |
| Branch            | 同上                                                          | DAG 回退/返工产生的分支，如 `branch-v1-main`、`branch-v2`                          |
| Snapshot          | 同上                                                          | 某阶段一次不可变产物快照，状态包括 `PENDING_HUMAN_GATE`、`APPROVED`、`REJECTED` 等 |
| Gate              | `RiskEvaluationPipeline`、`HumanDecisionRecord`               | 阶段门禁；低风险可自动放行，高风险/强制门禁等待人工                                |
| Claim             | `ProjectStore.claimAgent`                                     | 普通成员对项目内 Agent 的独占干预权                                                |
| Supervisor Agent  | `src/agents/SupervisorAgent.ts`                               | 总控 Agent，只做调度/冲突提炼/回退，不直接写 PRD 或代码                            |
| TeamConfig        | `src/domain/teamConfig.ts`                                    | 配置市集安装的“小队”配置（4 槽位），和 `AgentTeamTemplate` 不是同一个东西          |
| Sandbox           | `src/sandbox/GitWorktreeSandboxManager.ts`                    | 每个 run/branch 的 Git Worktree 隔离工作区                                         |
| Audit WAL         | `src/engine/ImmutableAuditLedger.ts`、`PersistenceRepository` | 不可变审计账本 + 按月 JSONL WAL                                                    |
| RAG               | `src/engine/NegativeExperienceRagEngine.ts`                   | 历史驳回/回退经验向量检索，注入后续 Agent                                          |
| Public Showcase   | `src/server/PublicShowcaseProjection.ts`                      | 未登录落地页使用的脱敏演示投影                                                     |

### 1.1 用户 vs Agent vs TeamConfig

这是本项目最容易混的三个概念：

- **用户**：登录主体，只有 `ADMIN` / `MEMBER`。
- **Agent**：执行主体，有岗位（PM/PD/...）和 `AgentProfile` 配置。
- **TeamConfig**：配置市集安装出来的“小队”（`/api/teams`，4 个槽位，`sourceListingId` + `blueprintId`）。
- **AgentTeamTemplate**：管理员为项目创建的 Agent 团队模板（`/api/agent-teams`，槽位可自定义，`teamId`/`teamName`），项目创建时克隆成 `ProjectAgent`。

新代码涉及“用户”时不要使用 Agent 岗位字段；涉及“Agent 团队”时先确认是 `AgentTeamTemplate` 还是 `TeamConfig`。

---

## 2. 当前实现状态（重要）

### 2.1 已完成的核心重构

- **P0-1 用户模型解耦**：
  - `AuthUserRecord.tier` 只接受 `ADMIN` / `MEMBER`；
  - 移除了 `specialistDomain`、`counterpartAgentRole`、`ownedStageIds`；
  - 旧 JSON/PG 数据加载时会把 `PROJECT_ADMIN` / `STAGE_SPECIALIST` 归一化为 `ADMIN` / `MEMBER`；
  - `RbacGovernanceService` 不再按“用户负责阶段”判断审批。
- **P0-2 项目级 Agent 模型**：
  - `AgentTeamTemplate`、`Project`、`ProjectAgent`、`ProjectStore`；
  - 管理员创建 Agent 团队、创建项目、填写任务描述；
  - 创建项目时克隆模板 Agent 为 `proj_...` 项目副本；
  - 项目运行使用项目 Agent 的运行蓝图（不是共享 AgentProfile 直接上阵）。
- **P0-3 / P0-4 认领与门禁**：
  - 项目 + Agent 岗位认领，先到先得、独占；
  - 认领人可修改项目级 Agent 配置；
  - 认领人/管理员可参与门禁留言、Approve / Reject；
  - 非认领人只读；
  - 运行中不插入人工对话。
- **P0-5 操作历史**：
  - 审计条目带 `actorType`（`AGENT` / `USER` / `ADMIN` / `SYSTEM`）、`actorUserId`、`agentId`；
  - 认领、释放、配置修改、门禁留言等用户操作会写审计；
  - `AuditRagView` 显示操作者类型。
- **公开落地页**：
  - 新落地页包含 Hero、能力 Bento、四步流程、实时演示、角色权限、AI 同事、FAQ、登录 CTA；
  - 匿名演示接口只返回白名单字段，不泄露花名册/全量项目/评论/拍板/部署路径。

### 2.2 当前测试基线

当前 `node --test tests/*.spec.ts`：

- **248 项测试 / 69 个套件全部通过**；
- 前后端 TypeScript 类型检查通过；
- ESLint / Prettier 通过；
- 前端 esbuild 构建通过。

旧文档 `docs/README.md` 仍写着 213 项/旧用户模型，属于历史信息；**当前以本文件和代码为准**。

---

## 3. 快速开始

### 3.1 环境

- Node.js **>= 22**（`package.json` 的 `engines`）。
- 推荐 Node 22/24；当前测试环境为 Node 24。
- 依赖：React 19、React DOM、YAML；构建工具为 esbuild，测试用 Node 内置 `node:test`。

### 3.2 安装与运行

```bash
npm install

# 构建前端并启动服务（默认 http://localhost:4300）
npm start

# 只启动服务（要求先构建过 UI）
npm run start:server

# 开发模式：esbuild watch + node --watch + 浏览器热刷新
npm run dev
```

`npm start` 会执行 `npm run build:ui`，生成 `src/ui/dist/main.js`，然后启动 `src/server/WorkbenchServer.ts`。

### 3.3 质量门禁

```bash
npm run typecheck      # 后端 + 前端 tsc
npm run lint           # ESLint
npm run format:check   # Prettier
npm test               # node --test tests/*.spec.ts
npm run check          # 以上全部
```

### 3.4 本地演示账号

首次启动会在持久化目录的 `users.json`（或 PG `users` 表为空时）播种 9 个账号：

- 管理员：`admin` / `admin`
- 普通成员：`pm`、`pd`、`arch`、`eng`、`qa`、`da`、`fin_pm`、`fin_eng`（口令同用户名）

首次登录会强制修改口令。这些账号仅用于本地演示；正式部署请替换初始口令，并设置 `AUTH_REQUIRED=true`。

### 3.5 关键 URL

- 落地页：`/`
- 登录：落地页内表单；也可用 `#/enter`
- 主应用：登录后 `#/home`、`#/projects/all`、`#/team/members` 等
- 健康检查：`/api/health`
- 公开演示：`/api/public/showcase`

---

## 4. 目录地图

```text
src/
  domain/          领域模型、枚举、契约、RBAC、项目、AgentProfile、工作流蓝图
  engine/          编排、DAG 状态机、持久化、DSL、蓝图、审计、RAG、市场、项目仓库
  agents/          标准 Agent、ConfigurableWorkerAgent、Supervisor、配置/KB/Skill/Plugin/MCP/Runtime
  server/          HTTP 服务、认证、静态资源、SSE、公开演示投影
  ui/
    client/        React 应用、视图、组件、API client、类型
    kit/           Meridian UI 组件库与设计令牌
    styles/        cozy.css / workbench.css / landing.css
    assets/        Agent 立绘、工作室插画
  patterns/        事件总线、模型路由、风险链、虚假共识守卫
  sandbox/         Git Worktree、Docker 测试、测试结果解析、ZIP
  telemetry/       缓存、意图达成、复盘
  retrospective/   复盘评估入口
tests/             47 个 .spec.ts，node:test
configs/workflows/ enterprise_sdlc.yaml / backend_api_only.yaml
deploy/            compose、PG schema、LiteLLM 配置、.env.example
docs/              历史设计文档（部分已过期）
scripts/           dev / e2e-live-stack / git hooks
```

### 4.1 最值得先读的文件

| 文件                                        | 为什么                                            |
| ------------------------------------------- | ------------------------------------------------- |
| `src/domain/rbac.ts`                        | 用户身份与权限码                                  |
| `src/domain/project.ts`                     | 项目级 Agent 团队/项目模型                        |
| `src/engine/ProjectStore.ts`                | 项目/团队/认领/配置持久化                         |
| `src/engine/RbacGovernanceService.ts`       | 用户权限与阶段矩阵                                |
| `src/server/auth/SessionService.ts`         | 登录、会话、改密、act-as、用户管理                |
| `src/server/WorkbenchServer.ts`             | HTTP 路由、认证守卫、项目 API、公开演示           |
| `src/engine/WorkflowOrchestratorFacade.ts`  | 总控门面、项目运行、门禁、回退、dashboard         |
| `src/engine/DagWorkflowStateEngine.ts`      | Run/Branch/Snapshot 状态机                        |
| `src/engine/WorkflowBlueprintStore.ts`      | 工作流蓝图、槽位绑定                              |
| `src/engine/PersistenceRepository.ts`       | JSON/PG 持久化与恢复                              |
| `src/agents/ConfigurableWorkerAgent.ts`     | 项目 Agent 的实际执行器                           |
| `src/agents/runtime/BuiltinAgentRuntime.ts` | 内置 runtime + 离线阶段契约兜底                   |
| `src/ui/client/App.tsx`                     | 前端认证状态机、SSE、导航、项目创建/认领/配置动作 |
| `src/ui/client/views/PublicHomeView.tsx`    | 未登录落地页                                      |
| `src/ui/client/views/ProjectsHubView.tsx`   | 项目列表、认领、配置入口                          |

---

## 5. 用户系统与权限

### 5.1 用户模型

`AuthUserRecord`（`src/server/auth/UserStore.ts`）：

```ts
interface AuthUserRecord {
  userId: string;
  username: string;
  displayName: string;
  jobTitle: string;
  department: string;
  teamId?: string;
  teamName?: string;
  tier: 'ADMIN' | 'MEMBER';
  avatarBadge: string;
  passwordHash: string;
  mustChangePassword: boolean;
  status: 'ACTIVE' | 'DISABLED';
  failedLoginCount: number;
  lockedUntil: string | null;
}
```

**没有**用户级 `specialistDomain`、`counterpartAgentRole`、`ownedStageIds`。

`AuthUserView`（`SessionService.ts`）会返回：

- `userId`、`username`、`displayName`、`jobTitle`、`department`
- `teamId`、`teamName`
- `tier`、`isAdmin`
- `permissions`
- `mustChangePassword`、`status`

### 5.2 权限码

`SystemPermissionCode`（`src/domain/rbac.ts`）：

- `VIEW_SHARED_WORKFLOW`
- `CREATE_PROPOSAL`
- `APPROVE_ASSIGNED_STAGE_GATE`
- `ADMIN_OVERRIDE_ANY_GATE`
- `INVOKE_SUPERVISOR_ROLLBACK`
- `EXECUTE_SANDBOX_VERIFICATION`
- `MANAGE_WORKFLOW_DSL_AND_GUARDRAILS`
- `MANAGE_RBAC_POLICY`
- `COMPOSE_SQUAD`

当前派生规则（`RbacGovernanceService.derivePermissionsForRole`）：

- `ADMIN`：全部 9 个权限码；
- `MEMBER`：只有 `VIEW_SHARED_WORKFLOW`。

**项目级认领不是权限码**：认领后，`ProjectStore` 的 `claimedByUserId` 会在运行时叠加出：

- 修改该项目该 Agent 的 KB/插件/技能；
- 对该 Agent 的阶段门禁 Approve / Reject；
- 对该 Agent 的阶段发表门禁留言。

因此不要用“成员没有 APPROVE 权限码”来判断成员不能审批；项目认领会覆盖。

### 5.3 认证与会话

- 口令哈希：`scrypt` + 随机 salt；存储格式 `scrypt:<salt>:<hash>`。
- 会话 token：32 字节随机数，服务端只存 SHA-256 摘要。
- Cookie：`sdlc_session`，`HttpOnly; SameSite=Lax; Path=/; Max-Age=28800`；只有 `COOKIE_SECURE=true` / TLS / `X-Forwarded-Proto=https` 时加 `Secure`。
- 会话 TTL：8 小时，滑动续期。
- 登录失败：5 次锁定 60 秒；登录接口另有 IP 限流（默认 20/分钟）。
- 口令策略：至少 8 位，必须同时包含字母和数字。
- 首次登录/重置口令：`mustChangePassword=true`；除 `/api/auth/me`、`/api/auth/change-password` 外，其他 API 返回 403 `{ mustChangePassword: true }`。
- `act-as`：管理员可切换到成员视角；`impersonatedBy` 记录管理员；业务审计会追加 `(via <admin>)`。
- `logout`：删除当前 token 会话，清 Cookie。

### 5.4 认证 API

| 方法 | 路径                        | 说明                           |
| ---- | --------------------------- | ------------------------------ |
| POST | `/api/auth/login`           | 用户名/口令登录，Set-Cookie    |
| POST | `/api/auth/logout`          | 退出并清 Cookie                |
| GET  | `/api/auth/me`              | 当前用户 + impersonating       |
| POST | `/api/auth/change-password` | 改密；吊销其他会话（保留当前） |
| POST | `/api/auth/act-as`          | 管理员代班切换                 |
| POST | `/api/auth/exit-act-as`     | 退出代班                       |

### 5.5 管理员用户管理 API

| 方法  | 路径                                  | 说明                                   |
| ----- | ------------------------------------- | -------------------------------------- |
| GET   | `/api/admin/users`                    | 成员列表（仅 ADMIN）                   |
| POST  | `/api/admin/users`                    | 创建成员/管理员；返回临时口令          |
| PATCH | `/api/admin/users/:id`                | 改显示名、岗位、部门、Team、tier、状态 |
| POST  | `/api/admin/users/:id/reset-password` | 重置口令并吊销会话                     |
| GET   | `/api/admin/login-audit`              | 登录审计（仅 ADMIN）                   |

`SessionService.createUser` 只接受 `username`、`displayName`、`jobTitle`、`department`、`teamId`、`teamName`、`tier`、`avatarBadge`、`tempPassword`。不要再加 Agent 岗位/阶段字段。

### 5.6 运行模式与安全 caveat

`WorkbenchServer.resolveAuthContext` 有三种实际模式：

1. **`AUTH_REQUIRED=true`（推荐/生产）**
   - 无会话的 `/api/*` 返回 401（login/logout/health/public showcase 除外）。
   - 这是唯一适合对外部署的模式。
2. **默认模式（`AUTH_REQUIRED` 未设置）**
   - 服务端会信任 `X-Actor-Id`、`?actorId`、`body.actorUserId` 作为身份；
   - `/api/state` 无身份时回落到 `user-admin-01`；
   - `POST /api/workflows/template` 无身份时也会回落到 admin；
   - **这是已知安全风险**，仅用于本地演示/测试。`npm start` 和 `scripts/dev.mjs` 目前不会自动设置 `AUTH_REQUIRED=true`。
3. **`AUTH_DISABLED=true`**
   - 跳过路由层权限码校验；无身份默认 admin；
   - 仅限本地一次性演示，**绝不能用于可被他人访问的部署**。

前端 `WorkbenchApiClient` 默认 `activeActorUserId = 'user-admin-01'`，未建立会话时会带 `X-Actor-Id`。这也是默认演示模式的配套逻辑，不要在生产依赖。

---

## 6. Agent 体系

### 6.1 标准 Agent 角色

`AgentRole`：

- `SUPERVISOR_AGENT`（总控）
- `PM_AGENT`
- `PD_AGENT`
- `TECH_LEAD_AGENT`
- `ENGINEER_AGENT`
- `QA_AGENT`
- `DA_AGENT`

标准阶段：

| 阶段     | 标准节点             | 对应 Agent           |
| -------- | -------------------- | -------------------- |
| 立项     | `STAGE_0_INITIATION` | PM / Supervisor 边界 |
| 需求     | `STAGE_1_PM`         | PM                   |
| 设计     | `STAGE_2_PD`         | PD                   |
| 技术方案 | `STAGE_3A_TECH_SPEC` | Tech Lead            |
| 编码     | `STAGE_3B_ENGINEER`  | Engineer             |
| 验收     | `STAGE_4_QA`         | QA                   |
| 复盘     | `STAGE_5_DA`         | DA                   |

标准实现类：`ProductManagerAgent`、`ProductDesignerAgent`、`TechLeadAgent`、`SoftwareEngineerAgent`、`QualityAssuranceAgent`、`DataAnalystAgent`，均继承 `AbstractWorkerAgent`。

### 6.2 AgentProfile

`AgentProfile`（`src/domain/agentProfile.ts`）核心字段：

- `agentId`、`name`、`description`、`avatar`
- `status`：`DRAFT | TRAINING | READY | ARCHIVED`
- `isBuiltinPreset`、`legacyRoleCode`、`sourceListingId`
- `personaSystemPrompt`
- `modelPolicy`：主模型层级、辅助层级、停滞升级
- `runtime`：`builtin` / `acp`、最大 ReAct 步数、独立盲审等
- `knowledgeBaseIds`、`skillIds`、`mcpServers`、`pluginIds`
- `defaultOutputSchema`、`evalCases`、`capabilities`

内置 Agent（`AgentConfigStore`）：

- `agent_pm`（陈工）、`agent_pd`（林工）、`agent_tech_lead`（赵工）、`agent_engineer`（刘工）、`agent_qa`（孙工）、`agent_da`（周工）
- 通用预设：`agent_general_researcher`、`agent_general_strategist`、`agent_general_creator`、`agent_general_reviewer`

### 6.3 AgentConfigStore 与项目副本

`AgentConfigStore` 是 AgentProfile 的全局仓库，但项目创建时会：

1. 为每个模板槽位克隆一份 AgentProfile；
2. 新 `agentId = proj_<projectId>_<slotId>`（最长 64 字符）；
3. 写入 `AgentConfigStore`；
4. 项目 `ProjectAgent.projectAgentId` 指向这份副本。

关键 API：

- `listProfiles()`：全部（含项目副本）；
- `listCatalogProfiles()`：排除 `proj_` 前缀，只返回可复用目录；
- `findByLegacyRole()`：也跳过 `proj_`；
- `getProfile(agentId)`：运行时按项目副本 ID 读取。

前端 dashboard：

- `agentProfiles` = 可复用目录（不含 `proj_`）；
- `boundAgentProfiles` = 当前可见项目的 Agent 副本，只用于显示真实姓名/头像；
- `ProjectAgent.projectAgentId` 是运行蓝图绑定的 ID。

### 6.4 AgentTeamTemplate vs TeamConfig

|        | AgentTeamTemplate                 | TeamConfig                                       |
| ------ | --------------------------------- | ------------------------------------------------ |
| 位置   | `src/domain/project.ts`           | `src/domain/teamConfig.ts`                       |
| 创建者 | 管理员（`POST /api/agent-teams`） | 配置市集安装/组队                                |
| 槽位   | 任意岗位，通常 6 个标准阶段       | 4 个市集槽位                                     |
| 用途   | 创建项目时克隆 ProjectAgent       | 市集“已安装小队”                                 |
| 路由   | `/api/agent-teams`                | `/api/teams`                                     |
| 存储   | `ProjectStore`（`projects.json`） | `TeamConfigStore`（持久化在 ledger/teamConfigs） |

不要把 `/api/teams` 的 TeamConfig 当成项目 Agent 团队。

### 6.5 Runtime

两种 runtime：

- `BuiltinAgentRuntime`：内置 ReAct/tool-calling，支持离线确定性交付；
- `AcpRuntimeAdapter`：外部 ACP Agent。

`ConfigurableWorkerAgent`：

- 用于自定义蓝图/项目运行；
- 输入 `AgentProfile`、`nodeId`、`slotName`、`responsibilityPrompt`、`outputSchema`；
- 读取项目 Agent 的 KB/skill/plugin/MCP；
- 通过 `ArtifactContractFactory` 校验产物；
- 标准阶段契约失败会触发自愈重试，超限抛 `StageContractError`。

`BuiltinAgentRuntime` 的离线模式有一个重要兜底：`offlineStageContractFields()` 会为 `STAGE_1_PM` … `STAGE_5_DA` 生成满足标准契约的字段（PRD、UI 组件映射、API 契约、代码修改、QA 套件、DA 指标），因此本地无 LLM 时项目也能走到门禁。不要在修改标准契约时忘记同步它。

### 6.6 知识库、技能、插件、MCP

- KB：`AgentKnowledgeBaseEngine`，支持文档分块、向量检索；AgentProfile 通过 `knowledgeBaseIds` 绑定。
- Skill：`SkillRegistry`，渐进式技能包（SOP/反例/验收清单），通过 `skillIds` 绑定。
- Plugin：`AgentPluginRegistry`，提供工具/技能/验证能力，通过 `pluginIds` 绑定。
- MCP：`AgentMcpManager`，支持 HTTP/stdio MCP server；`LocalSandboxMcpServer` 提供本地沙箱工具。

项目级配置修改（`PATCH /api/projects/:projectId/agents/:slotId`）会同时更新：

- `ProjectAgent.knowledgeBaseIds/pluginIds/skillIds`
- 对应的 `proj_` AgentProfile
- `configVersion` +1

已有运行快照不会回溯修改；后续阶段/下一次运行读取最新 profile。

### 6.7 SupervisorAgent

`SupervisorAgent` 是“PMO 调度官”，不是万能写手。它负责：

- 协商熔断时提炼冲突裁决卡；
- 自然语言回退/分叉（`ConversationalRollbackCommand`）；
- 门禁裁决落账；
- 提供 4 个工具：`get_run_overview`、`summarizeConflict`、`override_gate`、`rollback_and_fork`。

它**不直接修改 PRD 或代码**。项目门禁的人工 Approve/Reject 由 `submitHumanGateDecision` 写入 `HumanDecisionRecord` 和审计账本。

---

## 7. 项目模型与运行

### 7.1 项目模型

`Project`：

```ts
interface Project {
  projectId: string;
  name: string;
  description: string;
  teamId: string;
  teamName: string;
  agentTeamId: string;
  createdByUserId: string;
  agents: ProjectAgent[];
  runIds: string[];
  createdAtIso: string;
  updatedAtIso: string;
}
```

`ProjectAgent`：

```ts
interface ProjectAgent {
  projectAgentId: string; // proj_...
  slotId: string; // STAGE_1_PM...
  slotName: string;
  sourceAgentId: string; // 模板 AgentProfileId
  name: string;
  avatarEmoji: string;
  accentColor: string;
  roleTitle: string;
  knowledgeBaseIds: string[];
  pluginIds: string[];
  skillIds: string[];
  configVersion: number;
  claimedByUserId: string | null;
  claimedAtIso: string | null;
  updatedAtIso: string;
}
```

`AgentTeamTemplate`：

```ts
interface AgentTeamTemplate {
  agentTeamId: string;
  name: string;
  description: string;
  teamId: string;
  teamName: string;
  slots: { slotId: string; slotName: string; agentId: string }[];
  createdByUserId: string;
  createdAtIso: string;
  updatedAtIso: string;
}
```

### 7.2 创建项目流程

1. 管理员在 `NewProjectModal` 选择 Team、填写项目名称/任务描述、为 6 个岗位选择 Agent。
2. 前端调用 `POST /api/agent-teams` 创建 `AgentTeamTemplate`。
3. 前端调用 `POST /api/projects`：
   - 校验 AgentTeam 存在且属于同一 Team；
   - 生成 `projectId`；
   - `buildProjectAgentInstances()` 克隆每个槽位的 AgentProfile 为 `proj_...`；
   - `ProjectStore.createProject()` 写入项目。
4. 前端调用 `POST /api/projects/:id/start`：
   - 用项目 description 生成 `ProjectProposalContract`；
   - `startProjectWorkflow()`；
   - `attachRun()` 把 runId 写回项目；
   - 返回 dashboard state。
5. 页面跳到 `home`，展示项目运行。

### 7.3 项目运行蓝图

`WorkflowOrchestratorFacade.buildProjectRuntimeBlueprint(project)`：

1. 取当前 DSL 对应的标准蓝图 `this.blueprintStore.getBlueprint(this.dslConfig.id)`；
2. 按 `node.nodeId` 找项目 `ProjectAgent`；
3. 把节点的 `boundAgentId` 改成 `projectAgentId`；
4. 如果项目 Agent 未覆盖某个节点，抛错；
5. 返回 `blueprintId = ${template.blueprintId}__${projectId}` 的冻结蓝图。

`startProjectWorkflow()` 调 `startBlueprintWorkflow()`，固化蓝图快照到 run，节点由 `ConfigurableWorkerAgent` 执行，`profile = agentConfigStore.getProfile(projectAgentId)`。

**注意**：项目 Agent 槽位必须覆盖当前激活 DSL 的所有节点。当前标准 DSL 是 6 节点（`STAGE_1_PM` … `STAGE_5_DA`）；如果切换到 `backend_api_only.yaml`（4 节点），6 槽位项目仍能启动（多余槽位不参与），但自定义节点蓝图需要对应槽位。

### 7.4 项目级认领

认领粒度：`projectId + slotId`。

- `POST /api/projects/:projectId/agents/:slotId/claim`
- `POST /api/projects/:projectId/agents/:slotId/release`
- `PATCH /api/projects/:projectId/agents/:slotId`

规则：

- 同一项目同一 Agent 只能有一个 `claimedByUserId`；
- 先到先得；已认领时其他人认领返回 409；
- 认领人可以重复 claim（幂等）；
- 未认领时 release 返回 409；
- 只有认领人或管理员可以 release；
- 只有认领人或管理员可以 PATCH 配置；
- 管理员可以 claim/release 任意项目 Agent；
- 认领不阻塞 run；认领人长期不操作，管理员仍可处理门禁。

### 7.5 门禁规则

- 管理员：任意环节可留言、Approve、Reject。
- 认领人：只对 `project.agents[slotId].claimedByUserId === 自己` 的阶段可留言、Approve、Reject。
- 其他成员：只读。
- 运行中不插入人工对话；空闲时也不允许异步消息。
- 门禁留言走 `POST /api/comments`：
  - 项目 run：只有管理员或该阶段 Agent 认领人可以发；
  - 旧演示/无项目 run：保留旧的团队评论行为（便于历史数据/测试）。
- 门禁决策走 `POST /api/decisions`：
  - 路由先要求有效登录账号；
  - `WorkflowOrchestratorFacade` 再检查管理员或项目认领人；
  - 非认领人抛 `[RBAC 权限拦截]`。
- Reject 后由总控/编排决定回退或重跑；Approve 继续。

### 7.6 项目 vs 旧运行

- 项目运行：`ProjectStore` 有记录，`run.workflowTemplateId = <template>__<projectId>`，绑定 `proj_` Agent，门禁按认领限制。
- 旧演示/提案运行：`startProposalWorkflow` 创建，`project` 为空，使用标准 Agent 类；门禁按管理员/旧行为，评论对成员开放。
- 公开演示 `PROP-ENT-2026-00/01` 属于旧演示运行，不属于项目。

---

## 8. 引擎与关键流程

### 8.1 WorkflowOrchestratorFacade

`src/engine/WorkflowOrchestratorFacade.ts` 是中央门面，持有：

- `stateEngine`（DAG 状态机）
- `rbacService`、`projectStore`
- `agentConfigStore`、`kbEngine`、`skillRegistry`、`mcpManager`、`pluginRegistry`
- `blueprintStore`、`teamConfigStore`、`marketplace`
- `eventBus`、`auditLedger`、`sseBridge`（server 侧注册）
- `modelRouter`、`riskPipeline`、`negotiationMediator`、`falseConsensusGuard`
- `sandboxManager`、`persistenceRepo`
- `builtinRuntime`、`acpRuntime`
- `supervisorAgent`、`pmLedger`、`retrospectiveRunner`

重要方法：

- `startProposalWorkflow()`：标准 DSL 提案运行（演示/模板切换）。
- `startProjectWorkflow()`：项目级 Agent 运行。
- `startBlueprintWorkflow()`：任意蓝图运行。
- `buildProjectRuntimeBlueprint()`：项目 Agent 绑定。
- `continueExecutionUntilGateOrComplete()`：标准流程推进。
- `submitHumanGateDecision()`：门禁裁决。
- `invokeSupervisorConversationalRollback()`：自然语言回退。
- `retryAbortedStage()`：失败/预算熔断重试。
- `buildWorkbenchDashboardState()`：前端 dashboard 聚合。
- `restoreFromPersistence()` / `persistFrameworkAssets()`。
- `recordProjectUserOperation()`：用户操作审计。

### 8.2 DAG 状态机

`DagWorkflowStateEngine.ts`：

- `WorkflowRunState` 持有 proposal、stagePipeline、nodeStates、activeBranchId、branches、snapshots、status、tokenBudget。
- 标准流程按 `currentStageIndex`；自定义蓝图按 `getReadyNodeIds()` 拓扑就绪。
- `appendSnapshot()`、`getActiveBranchSnapshots()`、`getLatestSnapshotOnActiveBranch()`。
- `forkAndRollbackToStage()`：把目标阶段之后的旧快照标 `SUPERSEDED`，创建新分支。
- 快照状态：`PENDING_HUMAN_GATE`、`APPROVED`、`AUTO_APPROVED_LOW_RISK`、`REJECTED`、`SUPERSEDED` 等。

### 8.3 DSL 与蓝图

- `configs/workflows/enterprise_sdlc.yaml`：6 阶段标准流程。
- `configs/workflows/backend_api_only.yaml`：4 阶段纯后端流程。
- `WorkflowDslLoader` 解析 YAML 为 `WorkflowDslConfiguration`。
- `WorkflowBlueprintStore` 保存 `WorkflowBlueprint`（节点、边、门禁策略、槽位绑定），支持校验、绑定、内置模板。
- `startProjectWorkflow` 使用 DSL 对应的标准蓝图作为模板。

### 8.4 风险、协商、回退

- `RiskEvaluationPipeline`：根据业务风险、范围变化、DDL/权限/支付标记决定自动放行或人工门禁。
- `BoundedNegotiationMediator`：PM↔PD / TechLead↔Engineer 等受限轮次协商；超限由 Supervisor 提炼冲突。
- `FalseConsensusGuard`：防止“虚假共识”/需求范围悄悄缩小。
- `SupervisorAgent`：冲突升级、DAG 回退、门禁 override。
- 回退会生成新分支和 `SUPERSEDED` 旧快照。

### 8.5 审计

`ImmutableAuditLedger`：

- `onWorkflowEvent`：Agent 事件，`actorType='AGENT'`，`agentId=agentRole`；
- `onUserNotification`：通知事件，`actorType='AGENT'`；
- `recordDecision`：人工裁决，`actorType='USER'`（无 `reviewerUserId` 时为 `SYSTEM`）；
- `recordUserOperation`：认领/释放/配置/门禁留言等用户操作；
- 写入 `audit-trail-YYYY-MM.jsonl` WAL，并可持久化到 `ledger-store.json` / PG `audit_entries`。

### 8.6 事件与 SSE

- `WorkflowEventBus`：发布 `WorkflowDomainEvent` / `AgentUserNotification`，保存历史与通知收件箱。
- `SseBridge`：逐事件推送 `run_event` / `user_notification`，支持 `Last-Event-ID` 重放（200 条缓冲）。
- `/api/events/stream`：SSE；`/api/events/history`：分页历史。
- 前端 `WorkbenchApiClient.subscribeRealtimeEventStream` 订阅，`App.tsx` 合并到 dashboard。

### 8.7 持久化与恢复

`PersistenceRepository`：

- `ledger-store.json`：全量快照（runs/snapshots/negotiation/decisions/notifications/comments/audit/agentProfiles/skills/KB/blueprints/teamConfigs 等）。
- `audit-trail-YYYY-MM.jsonl`：月度 append-only WAL。
- `pgvector-sync.sql`：生成 PG 同步 SQL。
- `users.json`：用户库（JSON 模式）。
- `projects.json`：项目/AgentTeam/认领/项目 Agent 配置（`ProjectStore` 独立文件）。
- `pgvector-sync.sql` + `DATABASE_URL` 时 `PgPersistenceDriver` 同步 PG。
- 恢复：`WorkflowOrchestratorFacade.restoreFromPersistence()` 先恢复 run/状态机，再恢复 audit/notifications/comments/agentProfiles/blueprints/teamConfigs；`ProjectStore` 构造时自己读取 `projects.json`。

**重要**：`projects.json` 不在 `PersistedLedgerSnapshot` 中，也不在 PG 表里；备份/迁移时必须单独保留它。项目 Agent 副本在 `ledger-store.json` 的 `agentProfiles` 中（PG 驱动当前没有把 `agentProfiles` 写入 `agent_profiles` 表）；两者需要一起备份。

### 8.8 沙箱

`GitWorktreeSandboxManager`：

- 为每个 run/branch 创建 Git Worktree；
- 支持文件读写、目录树、diff、ZIP；
- `DockerTestRuntime` / host runtime 执行真实测试；
- `TestResultParser` 解析 `node:test` 输出；
- `POST /api/sandbox/verify` 触发真实单测/安全扫描；
- 沙箱根目录默认 `./.sandbox-worktrees`。

---

## 9. HTTP API 速查

### 9.1 响应格式

成功：

```json
{ "ok": true, "data": { ... } }
```

失败：

```json
{ "ok": false, "error": "..." }
```

错误码：

- `400` 参数/契约错误
- `401` 未登录/会话无效
- `403` 权限/强制改密
- `404` 资源不存在
- `409` 冲突（用户名重复、最后管理员、Agent 已被认领、未认领释放等）
- `423` 登录锁定
- `429` 限流

### 9.2 主要路由分组

**公开/静态**

- `GET /`
- `GET /api/health`
- `GET /api/public/showcase`
- `GET /styles/*`、`/kit/*`、`/assets/*`、`/dist/*`

**认证**

- `POST /api/auth/login|logout|change-password|act-as|exit-act-as`
- `GET /api/auth/me`

**管理员**

- `GET/POST /api/admin/users`
- `PATCH /api/admin/users/:id`
- `POST /api/admin/users/:id/reset-password`
- `GET /api/admin/login-audit`
- `POST /api/admin/model-baseline`
- `POST /api/admin/governance`
- `GET/POST /api/admin/llm-config`

**Agent 团队 / 项目**

- `GET /api/agent-teams`
- `POST /api/agent-teams`
- `GET /api/projects`
- `POST /api/projects`
- `GET /api/projects/:id`
- `POST /api/projects/:id/start`
- `POST /api/projects/:id/agents/:slotId/claim`
- `POST /api/projects/:id/agents/:slotId/release`
- `PATCH /api/projects/:id/agents/:slotId`

**Dashboard / 运行 / 事件**

- `GET /api/state?runId=...`
- `POST /api/runs/select`
- `GET /api/events/history`
- `GET /api/events/stream`
- `GET /api/workflows/templates`
- `POST /api/workflows/template`

**提案 / 门禁 / 评论 / 回退**

- `POST /api/proposals`
- `POST /api/decisions`
- `POST /api/runs/retry`
- `POST /api/pm/chat`
- `POST /api/supervisor/rollback`
- `GET/POST /api/supervisor/tools`
- `POST /api/comments`

**沙箱**

- `GET /api/sandbox/files`
- `GET /api/sandbox/file`
- `PUT /api/sandbox/file`
- `GET /api/sandbox/diff`
- `GET /api/sandbox/export`
- `POST /api/sandbox/verify`

**RAG / 资产**

- `POST /api/rag/query`
- `POST /api/rag/ingest`
- `GET /api/plugins`
- `GET/POST /api/agents`
- `GET/POST /api/knowledge-bases`
- `GET/POST /api/skills`
- `GET/POST /api/workflows`
- `GET /api/marketplace/agents|squads`
- `POST /api/marketplace/agents/:id/install`
- `POST /api/marketplace/compose`
- `POST /api/marketplace/squads/:id/install`
- `GET /api/teams`
- `GET /api/squads/recommended`
- `POST /api/squads/recommended/:id/apply`
- `GET /api/checkpoints`
- `POST /api/checkpoints/:id/resolve`
- `POST /api/runs/:id/replan`
- `POST /api/architect/synthesize`

### 9.3 项目 API 示例

创建 Agent 团队：

```http
POST /api/agent-teams
{
  "name": "结算中心 Agent 团队",
  "teamId": "team-fintech",
  "teamName": "金融清分与结算 Team",
  "slots": [
    { "slotId": "STAGE_1_PM", "slotName": "产品经理", "agentId": "agent_pm" },
    { "slotId": "STAGE_2_PD", "slotName": "体验设计", "agentId": "agent_pd" },
    { "slotId": "STAGE_3A_TECH_SPEC", "slotName": "技术方案", "agentId": "agent_tech_lead" },
    { "slotId": "STAGE_3B_ENGINEER", "slotName": "工程实现", "agentId": "agent_engineer" },
    { "slotId": "STAGE_4_QA", "slotName": "质量验收", "agentId": "agent_qa" },
    { "slotId": "STAGE_5_DA", "slotName": "数据复盘", "agentId": "agent_da" }
  ]
}
```

创建项目：

```http
POST /api/projects
{
  "name": "多币种清分中心",
  "description": "实现多币种实时汇率锁定、幂等记账与日终对账。",
  "teamId": "team-fintech",
  "teamName": "金融清分与结算 Team",
  "agentTeamId": "ATEAM-..."
}
```

启动：

```http
POST /api/projects/PRJ-.../start
{}
```

认领：

```http
POST /api/projects/PRJ-.../agents/STAGE_2_PD/claim
{}
```

修改项目 Agent 配置：

```http
PATCH /api/projects/PRJ-.../agents/STAGE_2_PD
{
  "knowledgeBaseIds": ["kb_..."],
  "pluginIds": ["plugin_design_prototype"],
  "skillIds": ["skill_ui_prototype_harness"]
}
```

门禁决策：

```http
POST /api/decisions
{
  "runId": "RUN-...",
  "snapshotId": "SNAP-...",
  "verdict": "APPROVE",
  "comment": "认领人确认通过"
}
```

门禁留言：

```http
POST /api/comments
{
  "runId": "RUN-...",
  "stageId": "STAGE_2_PD",
  "content": "请补充移动端断点说明"
}
```

### 9.4 公开演示接口

`GET /api/public/showcase` 返回：

- `title`、`summary`
- `designHtml`、`designSource`（`file` / `artifact`）
- `codePath`、`codeText`
- `dashboard`（白名单投影）

只展示：

- 内置演示 proposal `PROP-ENT-2026-00` / `PROP-ENT-2026-01`，或
- `PUBLIC_DEMO_RUN_IDS` 指定的 run。

`projectPublicShowcaseDashboard()` 会剔除：

`rbacContext`、`roster`、`allRunsList`、`availableTeams`、`teamComments`、`humanDecisions`、`pmChatHistory`、`agentDialogueThreads`、`negotiationLogs`、`auditTimeline`、`retrospectiveReport`、`agentProfiles`、`workflowBlueprints`、`skillCatalog`、`knowledgeBases`、`worktreePath`、`latestTestCommandOutput`。

如果演示 run 没有 `prototype/index.html`，`ShowcaseDesignPreview` 会从 PD 交付物生成一个只读预览页，`designSource='artifact'`。

---

## 10. 前端结构

### 10.1 入口与样式

- `src/ui/index.html`：挂载 `#root`，加载 `/dist/main.js` 和样式：
  - `/styles/workbench.css`（旧工作台）
  - `/kit/tokens.css`、`primitives.css`、`world.css`、`atelier.css`、`atelier/library.css`
  - `/styles/cozy.css`
  - `/styles/landing.css`
- `src/ui/client/main.tsx`：React 19 `createRoot`。
- `src/ui/client/App.tsx`：应用根组件。
- `src/ui/dist/main.js`：esbuild 产物；`npm start` 会构建。

### 10.2 App 状态机

`App.tsx` 维护：

- `state: DashboardStateDto | null`
- `authMode: loading | authenticated | unauthenticated | demo_mode`
- `authUser`、`impersonatingAdmin`、`mustChangePassword`
- `routeTarget`（hash 导航）
- `drawer`、`newProjectOpen`、`toast`、`theme`
- `templates`、`dialogueStageFocus`

启动：

1. `fetchAuthMe()`；
2. 成功 → authenticated；若 `mustChangePassword` → 显示强制改密；
3. 失败 → unauthenticated → `PublicHomeView`；
4. 登录成功 → `fetchDashboardState()`；
5. SSE 订阅 `actorId + activeRunId`；
6. `hashchange` 驱动导航。

强制改密会阻止 `#/gallery` 等路由；`ChangePasswordModal` 是唯一出口。

### 10.3 导航

`src/ui/client/lib/navigation.ts`：

- 一级：`今天`、`Agent 对话`、`等我确认`、`项目与成果`、`团队与管理`
- 二级页签见 `SECTIONS`
- 三级：抽屉/弹窗
- hash 路由：`#/home`、`#/projects/all`、`#/team/members` 等；兼容旧路由。

`AppShell.tsx`：

- 左侧 rail + 二级 tabs；
- 顶部项目切换；
- 「我」菜单：身份切换（管理员）、模板、主题、改密、退出；
- 管理员显示「创建项目」按钮；
- 窄屏折叠为底部导航。

常用 hash 路由：

| 路由                 | 页面          |
| -------------------- | ------------- |
| `#/home`             | 今天/工作室   |
| `#/dialogues`        | Agent 对话    |
| `#/inbox`            | 等我确认      |
| `#/projects/all`     | 团队项目      |
| `#/projects/docs`    | 交付文档      |
| `#/projects/code`    | 代码与测试    |
| `#/projects/process` | 协作回放      |
| `#/projects/history` | 改过几版/回退 |
| `#/team/members`     | 用户与成员    |
| `#/team/agents`      | AI 同事工坊   |
| `#/team/market`      | 配置市集      |
| `#/team/flows`       | 工作流编排    |
| `#/team/notes`       | 经验与记录    |
| `#/gallery`          | 组件预览      |

### 10.4 视图

| 视图                   | 作用                                                                       |
| ---------------------- | -------------------------------------------------------------------------- |
| `PublicHomeView`       | 未登录落地页：Hero、能力、四步、实时演示、角色权限、AI 同事、FAQ、登录 CTA |
| `WorkspaceView`        | 今天/工作室舞台：AnimeStudioStage、待办、PM 对话、最新动态                 |
| `AgentDialogueView`    | 总控/Agent 对话、门禁、回退                                                |
| `GateCenterView`       | 等我确认：待审批通知、门禁详情、评论/决策                                  |
| `ProjectsHubView`      | 项目列表、项目级 Agent 团队、认领、配置、项目切换                          |
| `DeliverablesView`     | 各阶段交付物                                                               |
| `SandboxExplorerView`  | 源码、diff、编辑、测试、ZIP                                                |
| `ProcessView`          | 协作回放、评论、协商                                                       |
| `DagSupervisorView`    | 版本/分支/回退                                                             |
| `AdminGovernanceView`  | 用户管理、登录审计、治理、LLM 配置、KPI                                    |
| `AgentStudioView`      | AgentProfile、KB、Skill、MCP、试跑/评测                                    |
| `MarketplaceView`      | 市集 Agent/小队、组队、安装                                                |
| `WorkflowBuilderView`  | 自定义蓝图、槽位、推荐小队、AI 生成                                        |
| `AuditRagView`         | 操作历史、负向经验 RAG                                                     |
| `ComponentGalleryView` | UI 组件预览                                                                |

### 10.5 项目 UI

- `NewProjectModal.tsx`：管理员创建项目；6 个标准槽位；创建 AgentTeam → 创建 Project → 启动。
- `ProjectsHubView.tsx`：项目卡片；每个项目 Agent 的认领状态、认领/释放/配置按钮；管理员可创建项目。
- `ProjectAgentConfigModal.tsx`：认领人/管理员勾选知识库、插件、技能；保存 `PATCH /api/projects/:id/agents/:slotId`。
- 普通成员不能创建项目；`AppShell` 和 `NowActionCard` 只在 admin 时显示创建入口。

### 10.6 API Client

`WorkbenchApiClient`：

- 统一 `requestJson`，处理 `{ok,data,error}`；
- Cookie 会话（浏览器 `credentials: same-origin`）；
- `setAuthCallbacks` 处理 401 / 强制改密；
- SSE 订阅；
- 项目/团队/认领/配置方法：
  - `listProjects`、`listAgentTeams`、`createAgentTeam`、`createProject`、`startProject`
  - `claimProjectAgent`、`releaseProjectAgent`、`updateProjectAgent`
- 旧 API：proposals/decisions/comments/sandbox/RAG/agents/marketplace/workflows。

### 10.7 设计系统

- `src/ui/kit/`：Meridian UI Kit（`--m-*` tokens；Panel/Card/Button/Input/StatusChip/DataTable/Stack/Inline/Text 等）。
- `src/ui/kit/atelier/`：Cozy Atelier 组件（Paper/Ink/Stamp 等）。
- `src/ui/styles/cozy.css`：工作台暖纸主题、动漫工作室、组件样式。
- `src/ui/styles/landing.css`：落地页专用（`lp-*`）。
- `src/ui/assets/agents/*`、`studio/*`：Agent 立绘与工作室插画。

### 10.8 遗留/死代码提示

以下入口/组件不是当前主流程，修改前先确认是否仍被引用：

- `LoginView.tsx` / `loginModalOpen`（登录弹窗旧入口）；
- `NewProposalModal.tsx`（旧的“开个新项目”预设弹窗，当前项目创建用 `NewProjectModal`）；
- `Topbar.tsx` / `Sidebar.tsx`（旧导航组件）；
- `AgentCollaborationTheater`、`AgentFlowCanvas`、`RelayStage`、`RunSummaryBar`、`StageNodePanel`、`StepViewer` 等旧展示组件。

`App.tsx` 仍有 `loginModalOpen` 分支，但正常登录流程走 `PublicHomeView`；不要把它当成当前登录入口。

---

## 11. 数据与持久化

### 11.1 本地文件

默认 `LOCAL_PERSISTENCE_DIR=./.runtime-data`：

| 文件                        | 内容                                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------- |
| `ledger-store.json`         | 全量状态快照（runs/snapshots/decisions/comments/notifications/agentProfiles/blueprints/teamConfigs 等） |
| `audit-trail-YYYY-MM.jsonl` | 月度 append-only 审计 WAL                                                                               |
| `pgvector-sync.sql`         | 生成给 PG 的同步 SQL                                                                                    |
| `users.json`                | JSON 模式用户库（scrypt 哈希）                                                                          |
| `auth-sessions.json`        | JSON 模式会话（SHA-256 token 摘要）                                                                     |
| `auth-login-audit.jsonl`    | 登录审计                                                                                                |
| `projects.json`             | **项目、AgentTeam、ProjectAgent、认领、项目 Agent 配置**                                                |

`.sandbox-worktrees/` 存放每个 run/branch 的 Git Worktree。

### 11.2 PostgreSQL

`deploy/init-pgvector-schema.sql` 定义多张表，核心包括：

- `workflow_runs`、`dag_branches`、`stage_snapshots`
- `negotiation_logs`、`human_decisions`、`rejected_history_rag`
- `users`、`user_owned_stages`、`auth_sessions`、`auth_login_audit`
- `team_comments`、`notifications`、`live_events`、`audit_entries`
- `system_runtime_state`
- `agent_profiles`、`agent_skills`、`knowledge_bases`、`knowledge_chunks`、`workflow_blueprints`、`agent_eval_runs`

注意：

- `users` 表仍保留旧列 `specialist_domain`、`counterpart_agent_role`（NOT NULL），代码写入 `'NONE'` 占位；新代码不再使用这些列。
- `user_owned_stages` 表仍存在，但当前用户不再写入阶段归属。
- `projects.json` 没有对应 PG 表；项目/AgentTeam/认领/项目 Agent 配置仍是本地 JSON。
- 当前 `PgPersistenceDriver` 不会把 `agentProfiles`（包括 `proj_` 项目副本）写入 `agent_profiles` 表；它们仍在 `ledger-store.json`。目录接口通过 `listCatalogProfiles()` 排除 `proj_` 副本。
- `e2e-live-stack.ts` 的 `EXPECTED_PG_TABLES` 列表可能滞后于 schema；以 SQL 文件为准。

### 11.3 恢复顺序

1. `WorkflowOrchestratorFacade` 构造 `PersistenceRepository`；
2. `restoreFromPersistence()`：
   - 加载 `ledger-store.json`（PG 优先，失败回落 JSON）；
   - 恢复 runs/状态机/snapshots/decisions/notifications/comments/audit；
   - 恢复 agentProfiles/skills/KB/blueprints/teamConfigs/evalReports；
3. `ProjectStore` 构造时读取 `projects.json`；
4. 如果 `projects.json` 缺失但 `ledger-store.json` 还有 `proj_` 副本，会出现“孤儿 Agent 副本”；反过来，如果 `ledger-store.json` 丢失但 `projects.json` 还在，项目会引用不存在的 `proj_` Agent。备份时两者要一起保存。

### 11.4 持久化注意事项

- JSON 文件默认权限通常是 `0644`；生产应限制目录/文件权限（`0700/0600`）。
- `pgvector-sync.sql` 可能含用户密码哈希；不要公开。
- `DATABASE_URL` 出现在 `psql` argv 的历史实现中存在泄露风险；当前代码使用 `execFile` 参数，仍建议用环境变量/`.pgpass`。
- 多实例部署时，`ProjectStore` 是本地文件，不共享；项目/认领状态在多实例间不一致。

---

## 12. 测试与质量

### 12.1 测试基线

当前：

- `node --test tests/*.spec.ts`
- **248 tests / 69 suites pass**
- 测试文件 47 个，覆盖 auth、RBAC、DAG、Agent、沙箱、持久化、UI 契约、项目模型、公开演示等。

### 12.2 关键测试

| 测试                             | 覆盖                                                            |
| -------------------------------- | --------------------------------------------------------------- |
| `session-service.spec.ts`        | 登录/锁定/会话/改密/act-as/用户管理/持久化                      |
| `rbac-governance.spec.ts`        | 管理员/普通成员权限、门禁、治理                                 |
| `project-model.spec.ts`          | 建团队/建项目、Agent 副本隔离、认领、门禁、配置权限、审计 actor |
| `public-showcase.spec.ts`        | 匿名演示白名单                                                  |
| `frontend-api-client.spec.ts`    | 前端 API client 认证/项目/SSE                                   |
| `live-http-e2e.spec.ts`          | 真实 HTTP/OpenAI 兼容服务/SSE/决策                              |
| `pg-persistence-driver.spec.ts`  | PG 全量同步/恢复                                                |
| `state-reconstructor.spec.ts`    | JSON 重启恢复                                                   |
| `ui-v2-contracts.spec.ts`        | UI 契约、artifact parser、perspective                           |
| `test-isolation-hygiene.spec.ts` | 测试不污染工作区                                                |

### 12.3 测试隔离

- 所有 Facade/Server 实例必须显式传 `persistenceDir`、`sandboxRootDir`；
- 测试 helper 使用 `os.tmpdir()` 并在 finally 清理；
- 不要写 `.runtime-data` / `.sandbox-worktrees`；
- 新增测试应沿用 `tests/helpers/testIsolation.ts`。

### 12.4 离线模式

`LITELLM_ENABLE_LIVE_HTTP` 未开启时：

- `ModelRouterGateway` 使用内置确定性模板；
- `BuiltinAgentRuntime` 用 `offlineStageContractFields()` 生成标准阶段契约字段；
- 测试不需要真实模型；
- 如果修改标准契约，必须同步 `offlineStageContractFields`，否则项目运行会卡在契约失败。

### 12.5 常用命令

```bash
node --test tests/project-model.spec.ts
node --test tests/session-service.spec.ts
node --test tests/public-showcase.spec.ts
npm run typecheck
npm run lint
npm run format:check
npm run check
```

---

## 13. 部署与运维

### 13.1 Docker Compose

`deploy/docker-compose.yml`：

- `agentic-workbench`：应用，4300；
- `postgres-pgvector`：PostgreSQL 16 + pgvector，5432；
- `litellm-router`：LiteLLM 网关，4000。

卷：

- `runtime_data`：`LOCAL_PERSISTENCE_DIR`，含 `ledger-store.json`、`users.json`、`projects.json`、WAL；
- `sandbox_worktrees`：Git Worktree。

### 13.2 环境变量

关键：

| 变量                                                     | 说明                                                                        |
| -------------------------------------------------------- | --------------------------------------------------------------------------- |
| `PORT`                                                   | 默认 4300                                                                   |
| `WORKFLOW_DSL_PATH`                                      | 默认 `configs/workflows/enterprise_sdlc.yaml`（实际默认路径由 Loader 解析） |
| `AUTH_REQUIRED`                                          | `true` 生产必须；默认未设置时是演示模式                                     |
| `AUTH_DISABLED`                                          | 仅本地一次性演示；危险                                                      |
| `COOKIE_SECURE`                                          | 生产 HTTPS 时设 `true`                                                      |
| `DATABASE_URL`                                           | PG 连接；不设则 JSON                                                        |
| `LOCAL_PERSISTENCE_DIR`                                  | 默认 `./.runtime-data`                                                      |
| `SANDBOX_WORKTREE_ROOT`                                  | 默认 `./.sandbox-worktrees`                                                 |
| `SANDBOX_RUNTIME`                                        | `host` / `docker`                                                           |
| `LITELLM_ENABLE_LIVE_HTTP`                               | 是否真实调用模型网关                                                        |
| `LITELLM_GATEWAY_URL` / `LITELLM_API_KEY`                | 模型网关                                                                    |
| `OLLAMA_API_BASE` / `EMBEDDING_MODEL` / `RAG_VECTOR_DIM` | 本地 embedding                                                              |
| `PUBLIC_DEMO_RUN_IDS`                                    | 公开演示 run 白名单；留空用内置 seed                                        |
| `DEV_LIVE_RELOAD`                                        | 开发热刷新                                                                  |
| `DEFAULT_TOKEN_BUDGET_LIMIT`                             | 默认 token 预算                                                             |
| `LLM_BASE_URL` / `LLM_MODEL` / `LLM_*`                   | OpenAI 兼容网关别名                                                         |

完整列表见 `deploy/.env.example`。

### 13.3 安全清单

生产前至少：

- `AUTH_REQUIRED=true`；
- 替换 9 个默认口令；
- `COOKIE_SECURE=true` + TLS；
- 不要把 5432/4000 暴露到公网；
- 替换默认 `sdlc_secret`；
- 不要设 `AUTH_DISABLED=true`；
- 限制 `.runtime-data` / `.sandbox-worktrees` 文件权限；
- 评估 `X-Forwarded-For` 信任边界（限流按首值）；
- 备份 `projects.json` 与 `ledger-store.json`（项目 Agent 副本在后者）。

---

## 14. 已知问题与技术债

以下是当前代码中仍然存在的真实问题，后续 AI 不应误以为已解决：

### 14.1 认证/安全

1. **默认模式信任客户端身份**：
   - `AUTH_REQUIRED` 未设置时，`X-Actor-Id` / `?actorId` / `body.actorUserId` 可冒充任意 ACTIVE 用户；
   - `/api/state`、`/api/workflows/template` 无身份回落到 admin；
   - `npm start` / `npm run dev` 不自动设置 `AUTH_REQUIRED=true`。
2. **默认口令播种**：
   - 9 个账号口令=用户名；首次登录强制改密，但改密端点对未改密会话放行，存在抢先接管风险。
3. **`AUTH_DISABLED=true`**：跳过路由层权限码，仅限本地；不要用于生产。
4. **Cookie Secure 默认关闭**：HTTP 下会话 Cookie 无 Secure。
5. **跨 Team runId/SSE 未完全收口**：
   - `resolveRequestRunId` 仍按 runId 直接取运行，部分端点没有统一 Team 校验；
   - SSE 订阅/广播按 runId 过滤，但未按 Team 鉴权；
   - 管理员可以跨 Team，普通成员应只访问本 Team。
6. **会话吊销**：
   - `act-as` / 改密 / 停用的 `impersonatedBy` 会话吊销不完整；
   - 多实例 PG 会话缓存可能导致旧状态短暂可用。
7. **PG 读取失败可能触发播种**：`PgUserStore.loadAllUsers()` 异常返回 null，`SessionService` 可能当成空库；需要 fail-closed。

### 14.2 项目/Agent 模型

1. `ProjectStore` 仅 JSON，不在 PG；多实例/容器重建时需确保 `projects.json` 卷持久化。
2. `projects.json` 不在 `PersistedLedgerSnapshot`，与 `ledger-store.json` 中的 `agentProfiles` 备份必须成对；PG 驱动当前不写 `agent_profiles` 表。
3. `ProjectAgent` 槽位必须覆盖当前 DSL 节点；切换工作流模板后创建/启动项目可能因槽位不匹配失败。
4. 项目创建只支持管理员；没有项目编辑/删除 API。
5. 项目 Agent 配置 UI 只支持 KB/插件/技能，不支持模型/人设/运行参数。
6. 项目 Agent 配置变更会影响后续阶段/下一次运行；已生成快照不会回溯。
7. `AgentTeamTemplate` 有 `updateAgentTeam` 仓库方法，但没有 HTTP PATCH 路由。
8. `TeamConfig`（市集小队）与 `AgentTeamTemplate` 是两套模型，容易混淆。
9. `COMPOSE_SQUAD` 现在只有 ADMIN 有；普通成员仍能看到市集/Agent 工坊等入口，点击会 403（前端权限门禁不完整）。

### 14.3 用户/数据遗留

1. PG `users` 仍保留 `specialist_domain` / `counterpart_agent_role` NOT NULL 旧列，代码写 `'NONE'`。
2. `user_owned_stages` 表仍存在但不再写入。
3. `docs/USER_SYSTEM_DESIGN.md` 正文仍有历史“专长员工/阶段归属”设计；顶部有警告，但不要照抄。
4. `docs/README.md` 仍写 213 项/旧用户模型。
5. `WorkbenchApiClient` 默认 `activeActorUserId='user-admin-01'`，默认模式会带 `X-Actor-Id`。
6. 旧 UI 组件/入口（`LoginView`、`NewProposalModal`、`Topbar`、`Sidebar` 等）仍存在，不是当前主流程。

### 14.4 其他

1. `seedInitialInteractiveScenario` 中 `REQ_IDEMPOTENT_LEDGER` 出现重复键（JS 对象后者覆盖，不致命）。
2. `e2e-live-stack.ts` 的 `EXPECTED_PG_TABLES` 列表与 schema 可能不同步。
3. `ProjectStore` / 用户文件默认权限可能为 0644。
4. `ProjectStore` 没有项目级 PG 表；`projects.json` 丢失会导致项目列表丢失。
5. `startProjectWorkflow` 的项目描述只生成一个 `REQ_PROJECT_TASK` 需求；没有项目级需求拆分 UI。
6. `PublicHomeView` 的演示数据依赖 seed；生产无 seed 时公开演示可能不可用。

---

## 15. AI 修改守则

### 15.1 先读什么

1. 本文第 0、5、6、7、14 节；
2. `src/domain/rbac.ts`、`src/domain/project.ts`；
3. `src/engine/ProjectStore.ts`、`src/engine/WorkflowOrchestratorFacade.ts`；
4. `src/server/WorkbenchServer.ts` 的项目/认证路由；
5. 对应前端 view/component 和测试。

### 15.2 不要做的事

- 不要把 Agent 岗位（PM/PD/...）写回用户账号；
- 不要新增用户级 `ownedStageIds` / `specialistDomain` / `counterpartAgentRole`；
- 不要用“用户负责阶段”判断门禁；
- 不要让普通成员创建项目/AgentTeam；
- 不要让未认领成员修改项目 Agent 配置或参与门禁；
- 不要在 Agent 运行中插入人工对话；
- 不要绕过 `projectId` 做 Agent 配置/认领/门禁；
- 不要把 `proj_` 项目副本放进可复用 Agent 目录；
- 不要在生产使用 `AUTH_DISABLED=true` 或默认演示模式；
- 不要只改后端而忘记 `AuditRagView` / `ProjectAgentConfigModal` / 测试。

### 15.3 加功能配方

**加一个项目级 Agent 配置字段**：

1. `src/domain/project.ts` 的 `ProjectAgent` / `ProjectAgentConfigPatch` 加字段；
2. `ProjectStore.updateProjectAgent` 写入；
3. `WorkbenchServer PATCH /api/projects/:id/agents/:slotId` 解析；
4. 同步 `AgentConfigStore` 的 `proj_` profile；
5. `ProjectAgentConfigModal` 增加控件；
6. `ProjectsHubView` 传参；
7. 测试 `tests/project-model.spec.ts`。

**加一个项目级 API**：

1. 确认是否管理员专属/认领人专属/Team 可见；
2. 用 `requireAdmin` / 项目 `teamId` 校验；
3. 所有写操作带 `projectId`；
4. 用户操作调用 `recordProjectUserAction` / `recordProjectUserOperation`；
5. 前端 `WorkbenchApiClient` + view；
6. 测试 403/409/200。

**改门禁规则**：

1. `WorkflowOrchestratorFacade.submitHumanGateDecision` 的 claim 校验；
2. `buildWorkbenchDashboardState` 的 `stageAccessMatrix` 叠加；
3. `WorkbenchServer /api/decisions` 的 actor 校验；
4. `GateCenterView` / `perspective`；
5. `rbac-governance` / `project-model` 测试。

**加 Agent**：

1. `AgentConfigStore` seed / `AgentProfile`；
2. `AgentTeamTemplate` 槽位；
3. `WorkflowBlueprint` 节点绑定；
4. 标准阶段契约 / `offlineStageContractFields`（如果用于离线项目）；
5. `AgentStudioView` 显示。

### 15.4 验证

至少跑：

```bash
npm run typecheck
npm test
npm run lint
npm run format:check
```

改项目/认领/门禁时必跑：

```bash
node --test tests/project-model.spec.ts
node --test tests/rbac-governance.spec.ts
node --test tests/session-service.spec.ts
```

### 15.5 文档

改架构后同步：

- 本文；
- `README.md`（产品概述/快速开始）；
- `docs/USER_SYSTEM_DESIGN.md`（用户模型警告）；
- 相关测试说明。

---

## 16. 附录

### 16.1 环境变量速查

见 `deploy/.env.example`。最常用：

```bash
PORT=4300
AUTH_REQUIRED=true
AUTH_DISABLED=false
COOKIE_SECURE=false
DATABASE_URL=postgresql://...
LOCAL_PERSISTENCE_DIR=./.runtime-data
SANDBOX_WORKTREE_ROOT=./.sandbox-worktrees
SANDBOX_RUNTIME=host
LITELLM_ENABLE_LIVE_HTTP=false
LITELLM_GATEWAY_URL=http://localhost:4000
LITELLM_API_KEY=...
PUBLIC_DEMO_RUN_IDS=
```

### 16.2 当前种子数据

- 9 个用户：`admin`、`pm`、`pd`、`arch`、`eng`、`qa`、`da`、`fin_pm`、`fin_eng`
- 2 个演示 run：
  - `PROP-ENT-2026-00`：企业统一结算中心与多币种清分服务（金融 Team，停在 Stage 4 QA）
  - `PROP-ENT-2026-01`：企业级研发权限与智能工单协同模块（核心 Team，Stage 2 协商/门禁）
- 公开演示优先选交付进度更完整的 seed run。

### 16.3 文件索引

```text
src/domain/rbac.ts
src/domain/project.ts
src/domain/agentProfile.ts
src/domain/workflowBlueprint.ts
src/domain/teamConfig.ts
src/domain/contracts.ts
src/domain/models.ts
src/domain/enums.ts

src/engine/ProjectStore.ts
src/engine/RbacGovernanceService.ts
src/engine/WorkflowOrchestratorFacade.ts
src/engine/DagWorkflowStateEngine.ts
src/engine/WorkflowDslLoader.ts
src/engine/WorkflowBlueprintStore.ts
src/engine/ImmutableAuditLedger.ts
src/engine/PersistenceRepository.ts
src/engine/MarketplaceInstallService.ts
src/engine/TeamConfigStore.ts
src/engine/NegativeExperienceRagEngine.ts

src/agents/ConfigurableWorkerAgent.ts
src/agents/runtime/BuiltinAgentRuntime.ts
src/agents/runtime/AcpRuntimeAdapter.ts
src/agents/SupervisorAgent.ts
src/agents/AgentRegistry.ts
src/agents/config/AgentConfigStore.ts
src/agents/knowledge/AgentKnowledgeBaseEngine.ts
src/agents/skills/SkillRegistry.ts
src/agents/plugins/AgentPluginRegistry.ts
src/agents/mcp/AgentMcpManager.ts

src/server/WorkbenchServer.ts
src/server/auth/SessionService.ts
src/server/auth/UserStore.ts
src/server/FrameworkAssetRoutes.ts
src/server/SseBridge.ts
src/server/PublicShowcaseProjection.ts
src/server/ShowcaseDesignPreview.ts

src/ui/client/App.tsx
src/ui/client/WorkbenchApiClient.ts
src/ui/client/types.ts
src/ui/client/lib/navigation.ts
src/ui/client/lib/perspective.ts
src/ui/client/views/PublicHomeView.tsx
src/ui/client/views/ProjectsHubView.tsx
src/ui/client/components/NewProjectModal.tsx
src/ui/client/components/ProjectAgentConfigModal.tsx
src/ui/client/components/AppShell.tsx

src/ui/styles/cozy.css
src/ui/styles/landing.css
src/ui/index.html

configs/workflows/enterprise_sdlc.yaml
configs/workflows/backend_api_only.yaml
deploy/docker-compose.yml
deploy/init-pgvector-schema.sql
deploy/.env.example
```

### 16.4 术语对照

| 中文           | 代码                                         |
| -------------- | -------------------------------------------- |
| 管理员         | `ADMIN`                                      |
| 普通成员       | `MEMBER`                                     |
| Agent 团队模板 | `AgentTeamTemplate`                          |
| 项目内 Agent   | `ProjectAgent` / `projectAgentId`            |
| 认领           | `claimedByUserId` / `claimAgent`             |
| 门禁           | `PENDING_HUMAN_GATE` / `HumanDecisionRecord` |
| 总控 Agent     | `SUPERVISOR_AGENT` / `SupervisorAgent`       |
| 阶段快照       | `StageSnapshotMemento`                       |
| 分支           | `branch-v1-main` / `branch-v2`               |
| 审计           | `ImmutableAuditLedger` / `AuditTrailEntry`   |
| 公开演示       | `PublicShowcaseProjection`                   |
| 市集小队       | `TeamConfig`                                 |

---

> 维护建议：每次修改用户模型、项目模型、认领/门禁规则、项目 Agent 运行方式、认证模式或公开演示接口时，至少更新第 2、5、6、7、9、14、15 节。
