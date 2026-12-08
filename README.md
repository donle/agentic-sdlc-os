# Agentic SDLC OS — AI 原生多智能体研发协同管理系统

> **给后续 AI / 开发者的入口**：先读 [`KNOWLEDGE.md`](KNOWLEDGE.md)。这是当前实现知识库（用户模型、项目级 Agent、认领/门禁、API、持久化、已知问题与修改守则）；历史设计文档可能过期。

一套面向 B 端团队单机私有化交付的 **可观测、可回滚、可审计的 AI 原生研发流水线操作系统（Agentic SDLC OS）**。系统不是“让多个 AI 自由聊天的对话工具”，而是通过**多智能体受限协商 + 全流程可控 DAG 状态机 + 团队多角色交叉审核与评论 + 总管 Agent 异常接管与分叉回退 + 全链路不可变审计账本**，完整覆盖从 **业务提案 (Stage 0) -> PM Agent (Stage 1) -> PD Agent (Stage 2) -> Tech Lead Agent (Stage 3a) -> Engineer Agent (Stage 3b) -> QA Agent (Stage 4) -> DA Agent (Stage 5)** 的端到端研发闭环。

---

## 一、 核心创意理念与系统设计文档 (`docs/`)

项目的最初构想、产品创意理念、六大关键遗漏补全以及工程化落地蓝图均完整收录在 `docs/` 目录中：

1. **[《AI 原生多智能体研发协同管理系统——完整方案设计报告》](docs/SYSTEM_DESIGN_REPORT.md)** (`docs/SYSTEM_DESIGN_REPORT.md`)
   - **四层解耦架构**：人机协同与治理层、编排与状态机引擎层、专业职能智能体层、企业底座与连接层。
   - **端到端 6 阶段工作流**：Stage 0 立项挂载 → Stage 1 PM 结构化 PRD 与前置埋点 → Stage 2 PD 交互设计与 PM-PD 受限轮次协商 → Stage 3a 架构契约与表结构前置门禁 → Stage 3b 隔离沙箱编码 → Stage 4 QA 自动化验证 → Stage 5 DA 埋点核验与复盘。
   - **六大关键遗漏补全**：技术方案前置门禁（3a/3b 拆分）、埋点设计前置、防“虚假共识” Scope Diff 守卫、沙箱与分支物理隔离、外部工具同步、基于业务风险的分级门禁（消除审批疲劳）。
2. **[《工程落地架构草案（Engineering Blueprint）》](docs/ENGINEERING_BLUEPRINT.md)** (`docs/ENGINEERING_BLUEPRINT.md`)
   - 单机私有化部署拓扑（Docker Compose + PostgreSQL `pgvector` + LiteLLM / Ollama 本地模型网关 + Git Worktree 沙箱）。
   - 核心数据库 Schema（`workflow_runs`、`stage_snapshots`、`negotiation_logs`、`human_decisions`、`rejected_history_rag`）与总管 Agent 受控调度契约。
3. **[《Agent 模块面向对象架构与 7 步标准生命周期说明书》](docs/AGENT_ARCHITECTURE.md)** (`docs/AGENT_ARCHITECTURE.md`)
   - 模板方法模式 (`AbstractWorkerAgent`)、中介者模式 (`BoundedNegotiationMediator`)、命令模式 (`SupervisorAgent`)、备忘录模式 (`StageSnapshotMemento`)、责任链模式 (`RiskEvaluationPipeline`) 详细解析。
4. **[《复盘任务与成本控制指标检测规范》](docs/RETROSPECTIVE_PLAN.md)** (`docs/RETROSPECTIVE_PLAN.md`)
   - L1/L2 双层语义缓存命中率、意图识别到最终契约达成率、自愈重试次数分布及 SLA 诊断标准。

---

## 二、 核心系统架构特性

1. **两级用户系统 + 项目级 Agent 团队 (`src/domain/rbac.ts`, `src/domain/project.ts`, `src/engine/ProjectStore.ts`, `src/ui/`)**：
   - **用户只有管理员与普通成员**：`ADMIN` 负责创建 Agent 团队、创建项目并填写任务描述、管理账号与全局门禁；`MEMBER` 进入自己 Team 的项目，认领项目内 Agent、管理其知识库/插件，并在对应 Agent 的门禁上留言、Approve / Reject。
   - **Agent 岗位与用户解耦**：PM / PD / Tech Lead / Engineer / QA / DA 以及自定义岗位属于 AgentProfile / AgentTeam，不再写入用户账号。
   - **项目级独立配置**：创建项目时把 Agent 团队展开为项目内 `ProjectAgent`，知识库、插件、参数、认领与门禁都以 `projectId` 为作用域；A 项目的修改不会影响 B 项目。
   - **管理员建项目、成员认领**：项目只能由管理员创建；普通成员不能创建项目或 Agent 团队。同一项目内某个 Agent 先到先得、独占认领，后到成员只读。
2. **声明式 YAML 工作流 DSL 引擎 (`src/engine/WorkflowDslLoader.ts`, `configs/workflows/`)**：
   - 动态解析 `enterprise_sdlc.yaml`（全栈 6 步骤）与 `backend_api_only.yaml`（纯后端 4 步骤，动态跳过 UI 设计阶段），无需改代码即可按客户微调流程。
3. **BYOM 混合模型路由网关与脱敏中间件 (`src/patterns/ModelRouterGateway.ts`)**：
   - 支持本地私有模型与混合高阶推理模型分级路由，内置 `PayloadDesensitizer` 自动脱敏数据库连接串、API Key、JWT 与内网 IPv4，并提供模型 JSON 契约遵循度基线体检。
4. **双模持久化仓储与负向经验向量 RAG (`src/engine/PersistenceRepository.ts`, `src/engine/NegativeExperienceRagEngine.ts`)**：
   - 支持本地 JSON + Append-Only JSONL 审计流落盘与 PostgreSQL 16 + `pgvector` SQL 同步脚本生成；自动将历史驳回/回退意见脱敏并转化为 64 维归一化向量，按余弦相似度检索 Top-K 历史避坑经验注入给 Agent。
5. **Git Worktree 隔离代码与测试沙箱 (`src/sandbox/GitWorktreeSandboxManager.ts`)**：
   - 为每个任务与回退分叉分支创建独立的 Git Worktree 沙箱目录，真实落盘 TypeScript 业务类、SQL 迁移脚本与单测文件，并支持子进程运行真实单测与静态安全漏洞扫描。

---

## 三、 快速运行与工程化质量门禁

```bash
# 1. 运行全量工程化质量门禁（前后端 TypeScript 类型检查 + ESLint + Prettier 格式检查 + 7大测试套件共19项测试）
npm run check

# 2. 单独运行自动化测试套件
npm test

# 3. 运行复盘与成本控制基准评测任务 (输出缓存命中率、意图达成率与重试分布报告)
npm run retrospective:eval

# 4. 编译前端 TypeScript 模块并启动多角色研发协同网站 (默认监听 http://localhost:4300)
npm start
```

---

## 四、 本地演示账号

首次启动会在 `.runtime-data/users.json`（或 PostgreSQL `users` 表为空时）播种本地演示成员，初始口令与用户名相同：

- 管理员：`admin` / `admin`
- 环节成员：`pm`、`pd`、`arch`、`eng`、`qa`、`da`、`fin_pm`、`fin_eng`（口令同用户名）

> [!WARNING]
> 这些账号仅用于本地演示与联调。首次登录会强制修改口令；正式部署前请替换初始口令、关闭演示入口，并按 `deploy/.env.example` 配置 `AUTH_REQUIRED=true` 与 TLS。
