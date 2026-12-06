/**
 * @file HarnessHooks.ts
 * @description 可插拔 Harness 生命周期拦截器体系（Harness 原语 #5）：
 * - `PreToolUse`：工具调用前拦截（可放行、修改入参、拒绝、或要求人工中断审批）；
 * - `PostToolUse`：工具返回后拦截（可清洗、审计或阻断含违规内容的返回）；
 * - `StopHook`：Agent 试图交卷前的确定性验证闸门（例如检查任务清单是否全勾完、必需验证工具是否已调用）。
 */

export interface HarnessPlanStep {
  readonly id: string;
  readonly title: string;
  readonly status: 'pending' | 'in_progress' | 'done' | 'skipped';
}

export interface PreToolUseContext {
  readonly runId: string;
  readonly nodeId: string;
  readonly agentId: string;
  readonly toolName: string;
  readonly args: Record<string, unknown>;
  readonly workingDir?: string;
}

export type PreToolUseVerdict =
  | { readonly action: 'ALLOW'; readonly modifiedArgs?: Record<string, unknown> }
  | { readonly action: 'DENY'; readonly reason: string }
  | { readonly action: 'REQUIRE_APPROVAL'; readonly reason: string };

export interface PostToolUseContext {
  readonly runId: string;
  readonly nodeId: string;
  readonly agentId: string;
  readonly toolName: string;
  readonly args: Record<string, unknown>;
  readonly rawOutput: string;
}

export interface PostToolUseVerdict {
  readonly output: string;
  readonly warning?: string;
}

export interface StopHookContext {
  readonly runId: string;
  readonly nodeId: string;
  readonly agentId: string;
  readonly candidateContent: string;
  readonly planSteps: ReadonlyArray<HarnessPlanStep>;
  readonly toolsInvoked: ReadonlyArray<string>;
  readonly requiredTools?: ReadonlyArray<string>;
  readonly toolOutputs?: ReadonlyArray<{ readonly toolName: string; readonly output: string }>;
}

export interface StopHookVerdict {
  readonly allowStop: boolean;
  readonly rejectionReasons: ReadonlyArray<string>;
}

export interface HarnessLifecycleHook {
  readonly name: string;
  preToolUse?(ctx: PreToolUseContext): Promise<PreToolUseVerdict> | PreToolUseVerdict;
  postToolUse?(ctx: PostToolUseContext): Promise<PostToolUseVerdict> | PostToolUseVerdict;
  onStop?(ctx: StopHookContext): Promise<StopHookVerdict> | StopHookVerdict;
}

/**
 * 内置确定性交卷检查钩子（Plan & Required-Tools Stop Hook）：
 * 1. 若 Agent 维护了结构化任务清单（update_plan），尚有未完成步骤（pending / in_progress）时拦截交卷；
 * 2. 若配置了必跑验证工具（如 `run_sandbox_test` 或 `search_kb`），未调用时拦截交卷。
 */
export class PlanAndVerificationStopHook implements HarnessLifecycleHook {
  public readonly name = 'builtin-plan-and-verification-stop-hook';

  public onStop(ctx: StopHookContext): StopHookVerdict {
    const reasons: string[] = [];
    const unfinished = ctx.planSteps.filter(
      (s) => s.status === 'pending' || s.status === 'in_progress',
    );
    if (unfinished.length > 0) {
      reasons.push(
        `任务清单尚有 ${unfinished.length} 项未完成：[${unfinished.map((s) => `${s.id}:${s.title}(${s.status})`).join(', ')}]，请完成后再交卷`,
      );
    }
    for (const reqTool of ctx.requiredTools ?? []) {
      const called = ctx.toolsInvoked.some((t) => t === reqTool || t.endsWith(`__${reqTool}`));
      if (!called) {
        reasons.push(`尚未调用必需验证工具 [${reqTool}]，请先执行验证后再提交最终交付物`);
      }
    }
    return {
      allowStop: reasons.length === 0,
      rejectionReasons: reasons,
    };
  }
}

export class HarnessHookPipeline {
  private readonly hooks: HarnessLifecycleHook[] = [new PlanAndVerificationStopHook()];

  public register(hook: HarnessLifecycleHook): void {
    const idx = this.hooks.findIndex((h) => h.name === hook.name);
    if (idx >= 0) {
      this.hooks[idx] = hook;
    } else {
      this.hooks.push(hook);
    }
  }

  public listHooks(): ReadonlyArray<string> {
    return this.hooks.map((h) => h.name);
  }

  public async runPreToolUse(
    ctx: PreToolUseContext,
    extraHooks?: ReadonlyArray<HarnessLifecycleHook>,
  ): Promise<PreToolUseVerdict> {
    let currentArgs = ctx.args;
    const allHooks =
      extraHooks && extraHooks.length > 0 ? [...this.hooks, ...extraHooks] : this.hooks;
    for (const hook of allHooks) {
      if (!hook.preToolUse) {
        continue;
      }
      const verdict = await hook.preToolUse({ ...ctx, args: currentArgs });
      if (verdict.action === 'DENY' || verdict.action === 'REQUIRE_APPROVAL') {
        return verdict;
      }
      if (verdict.modifiedArgs) {
        currentArgs = verdict.modifiedArgs;
      }
    }
    return { action: 'ALLOW', modifiedArgs: currentArgs };
  }

  public async runPostToolUse(
    ctx: PostToolUseContext,
    extraHooks?: ReadonlyArray<HarnessLifecycleHook>,
  ): Promise<{
    readonly output: string;
    readonly warnings: ReadonlyArray<string>;
  }> {
    let current = ctx.rawOutput;
    const warnings: string[] = [];
    const allHooks =
      extraHooks && extraHooks.length > 0 ? [...this.hooks, ...extraHooks] : this.hooks;
    for (const hook of allHooks) {
      if (!hook.postToolUse) {
        continue;
      }
      const res = await hook.postToolUse({ ...ctx, rawOutput: current });
      current = res.output;
      if (res.warning) {
        warnings.push(`[${hook.name}] ${res.warning}`);
      }
    }
    return { output: current, warnings };
  }

  public async runStopHooks(
    ctx: StopHookContext,
    extraHooks?: ReadonlyArray<HarnessLifecycleHook>,
  ): Promise<StopHookVerdict> {
    const allReasons: string[] = [];
    const allHooks =
      extraHooks && extraHooks.length > 0 ? [...this.hooks, ...extraHooks] : this.hooks;
    for (const hook of allHooks) {
      if (!hook.onStop) {
        continue;
      }
      const verdict = await hook.onStop(ctx);
      if (!verdict.allowStop) {
        allReasons.push(...verdict.rejectionReasons);
      }
    }
    return {
      allowStop: allReasons.length === 0,
      rejectionReasons: allReasons,
    };
  }
}
