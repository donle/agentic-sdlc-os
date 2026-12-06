/**
 * @file dynamic-contract-and-blueprint.spec.ts
 * @description Phase 1 验收测试：JSON Schema 校验器、DynamicJsonArtifactContract、
 * AgentProfile 校验、WorkflowBlueprint（含空位草稿、环路拦截、拓扑排序与槽位装配）、
 * UpstreamCompressor 通用提取与 DynamicArtifactRiskHandler 风险评估。
 */

import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { UpstreamCompressor } from '../src/agents/context/UpstreamCompressor.ts';
import { ArtifactContractFactory } from '../src/agents/deserialize/ArtifactContractFactory.ts';
import { createDefaultAgentProfile, validateAgentProfile } from '../src/domain/agentProfile.ts';
import { DynamicJsonArtifactContract, ProjectProposalContract } from '../src/domain/contracts.ts';
import { BusinessRiskLevel, GateActionType, WorkflowStageId } from '../src/domain/enums.ts';
import { ScopeDiffReport } from '../src/domain/models.ts';
import { validateJsonSchema } from '../src/domain/schemaValidator.ts';
import {
  applyBindingsToBlueprint,
  getDownstreamClosure,
  validateWorkflowBlueprint,
  type WorkflowBlueprint,
} from '../src/domain/workflowBlueprint.ts';
import {
  RiskEvaluationContext,
  RiskEvaluationPipeline,
} from '../src/patterns/RiskEvaluationChain.ts';

describe('Phase 1 — 领域去硬编码、动态契约与工作流蓝图基础测试', () => {
  it('1. validateJsonSchema 能准确校验必填字段、嵌套类型、枚举与数组长度', () => {
    const schema = {
      type: 'object',
      required: ['summary', 'clauses', 'severity'],
      properties: {
        summary: { type: 'string', minLength: 4 },
        severity: { type: 'string', enum: ['LOW', 'HIGH'] },
        clauses: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['clauseId', 'riskNote'],
            properties: {
              clauseId: { type: 'string' },
              riskNote: { type: 'string' },
            },
          },
        },
      },
    };

    const okViolations = validateJsonSchema(
      {
        summary: '法务条款核查完成',
        severity: 'HIGH',
        clauses: [{ clauseId: 'C-1', riskNote: '违约金比例过高' }],
      },
      schema,
    );
    assert.deepEqual(okViolations, []);

    const badViolations = validateJsonSchema(
      {
        summary: '短',
        severity: 'EXTREME',
        clauses: [],
      },
      schema,
    );
    assert.ok(badViolations.length >= 3);
  });

  it('2. ArtifactContractFactory 在 allowDynamic=true 时支持任意自定义节点并做 Schema 校验', () => {
    const schema = {
      type: 'object',
      required: ['summary', 'clauses'],
      properties: {
        summary: { type: 'string', minLength: 3 },
        clauses: { type: 'array', minItems: 1 },
      },
    };

    const parsed = ArtifactContractFactory.parse(
      'SLOT_LEGAL_REVIEW',
      {
        summary: '完成合同条款初审',
        coreRequirementIds: ['REQ_1'],
        clauses: [{ id: 'C1', verdict: 'WARN' }],
        riskFlags: ['UNLIMITED_LIABILITY'],
        declaredRiskLevel: 'HIGH',
      },
      {
        allowDynamic: true,
        producerRole: 'AGENT_LEGAL',
        outputSchema: schema,
      },
    );
    assert.equal(parsed.ok, true);
    assert.ok(parsed.artifact instanceof DynamicJsonArtifactContract);
    assert.equal(parsed.artifact.validateContractIntegrity().isValid(), true);

    const invalidParsed = ArtifactContractFactory.parse(
      'SLOT_LEGAL_REVIEW',
      {
        summary: 'TBD',
        coreRequirementIds: ['REQ_1'],
        clauses: [],
      },
      {
        allowDynamic: true,
        producerRole: 'AGENT_LEGAL',
        outputSchema: schema,
      },
    );
    assert.equal(invalidParsed.ok, true);
    assert.equal(invalidParsed.artifact!.validateContractIntegrity().isValid(), false);
  });

  it('3. UpstreamCompressor 与 RiskEvaluationPipeline 正确处理动态契约节点', () => {
    const dynamicArtifact = new DynamicJsonArtifactContract({
      stageId: 'SLOT_FINANCE_CHECK',
      producerRole: 'AGENT_FINANCE',
      summary: '财务付款条款存在敞口风险',
      coreRequirementIds: ['REQ_PAY'],
      payload: {
        paymentTerms: '预付 80%',
        exposureAmount: 500000,
        ignoredVerboseNote: '冗长备注'.repeat(50),
      },
      riskFlags: ['HIGH_PREPAYMENT_EXPOSURE'],
      declaredRiskLevel: BusinessRiskLevel.HIGH,
      passed: false,
    });

    const compressor = new UpstreamCompressor();
    const digests = compressor.compress([
      {
        stageId: 'SLOT_FINANCE_CHECK' as WorkflowStageId,
        artifact: dynamicArtifact,
        digestFields: ['paymentTerms', 'exposureAmount'],
      },
    ]);
    assert.equal(digests.length, 1);
    assert.equal(digests[0].keyFields.paymentTerms, '预付 80%');
    assert.equal(digests[0].keyFields.exposureAmount, 500000);
    assert.equal(digests[0].keyFields.ignoredVerboseNote, undefined);

    const pipeline = new RiskEvaluationPipeline(60);
    const proposal = new ProjectProposalContract({
      proposalId: 'PROP-1',
      title: '合同审查',
      summary: '审查采购合同',
      requirements: { REQ_PAY: '核对付款条款' },
    });
    const verdict = pipeline.evaluate(
      new RiskEvaluationContext({
        stageId: 'SLOT_FINANCE_CHECK' as WorkflowStageId,
        proposal,
        artifact: dynamicArtifact,
        scopeDiff: new ScopeDiffReport(['REQ_PAY'], ['REQ_PAY']),
        negotiationEscalated: false,
      }),
    );
    assert.equal(verdict.gateAction, GateActionType.BLOCK_FOR_HUMAN_VERIFICATION);
    assert.ok(verdict.riskScore >= 60);
  });

  it('4. WorkflowBlueprint 支持先留空位保存草稿、运行前空位拦截、环路拦截、装配后变为 READY', () => {
    const baseGate = {
      mode: 'RISK_BASED' as const,
      lowRiskAction: 'AUTO_PASS_WITH_AUDIT' as const,
      highRiskAction: 'BLOCK_FOR_HUMAN' as const,
      ownerRole: '审批人',
    };
    const draftBlueprint: WorkflowBlueprint = {
      blueprintId: 'wf-contract-review',
      name: '合同协同审查流',
      description: '1 统筹 -> 2 并行审查 -> 1 终审（支持打回）',
      version: 1,
      status: 'DRAFT',
      guardrails: {
        maxNegotiationTurns: 3,
        maxExecutionRetries: 2,
        tokenBudgetLimit: 80000,
        enableSemanticCache: true,
        enableFalseConsensusDiffGuard: true,
        highRiskScoreThreshold: 60,
      },
      nodes: [
        {
          nodeId: 'SLOT_INTAKE',
          slotName: '合同拆解员',
          responsibilityPrompt: '拆解核心条款与审查点',
          boundAgentId: null,
          gatePolicy: baseGate,
        },
        {
          nodeId: 'SLOT_LEGAL',
          slotName: '法务审查员',
          responsibilityPrompt: '核查法律风险',
          boundAgentId: null,
          gatePolicy: baseGate,
        },
        {
          nodeId: 'SLOT_FINANCE',
          slotName: '财务审查员',
          responsibilityPrompt: '核查付款与税务条款',
          boundAgentId: null,
          gatePolicy: baseGate,
        },
        {
          nodeId: 'SLOT_FINAL',
          slotName: '终审汇总官',
          responsibilityPrompt: '综合法务与财务意见出具结论',
          boundAgentId: null,
          gatePolicy: baseGate,
        },
      ],
      edges: [
        { edgeId: 'e1', fromNodeId: 'SLOT_INTAKE', toNodeId: 'SLOT_LEGAL', kind: 'DELEGATE' },
        { edgeId: 'e2', fromNodeId: 'SLOT_INTAKE', toNodeId: 'SLOT_FINANCE', kind: 'DELEGATE' },
        { edgeId: 'e3', fromNodeId: 'SLOT_LEGAL', toNodeId: 'SLOT_FINAL', kind: 'SEQUENCE' },
        { edgeId: 'e4', fromNodeId: 'SLOT_FINANCE', toNodeId: 'SLOT_FINAL', kind: 'SEQUENCE' },
        {
          edgeId: 'e5',
          fromNodeId: 'SLOT_FINAL',
          toNodeId: 'SLOT_LEGAL',
          kind: 'LOOP_BACK',
          maxLoops: 2,
          conditionExpr: 'artifact.passed == false',
        },
      ],
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    };

    // 草稿校验：结构合法，但不可运行（4 个空位）
    const draftCheck = validateWorkflowBlueprint(draftBlueprint);
    assert.equal(draftCheck.valid, true);
    assert.equal(draftCheck.runnable, false);
    assert.equal(draftCheck.unboundSlotIds.length, 4);
    assert.equal(draftCheck.topologicalOrder[0], 'SLOT_INTAKE');
    assert.equal(draftCheck.topologicalOrder[3], 'SLOT_FINAL');

    // 启动前严格校验应拦截空位
    const strictCheck = validateWorkflowBlueprint(draftBlueprint, { requireFullyBound: true });
    assert.equal(strictCheck.valid, false);
    assert.ok(strictCheck.errors.some((e) => e.includes('未装配')));

    // 下游闭包计算
    const closure = getDownstreamClosure(draftBlueprint, 'SLOT_LEGAL');
    assert.deepEqual([...closure].sort(), ['SLOT_FINAL', 'SLOT_LEGAL']);

    // 装配所有槽位后变为 READY 且可运行
    const bound = applyBindingsToBlueprint(draftBlueprint, {
      blueprintId: draftBlueprint.blueprintId,
      slotBindings: {
        SLOT_INTAKE: 'agent-intake',
        SLOT_LEGAL: 'agent-legal',
        SLOT_FINANCE: 'agent-finance',
        SLOT_FINAL: 'agent-final',
      },
    });
    assert.equal(bound.status, 'READY');
    const readyCheck = validateWorkflowBlueprint(bound, { requireFullyBound: true });
    assert.equal(readyCheck.valid, true);
    assert.equal(readyCheck.runnable, true);

    // 非法环路（SEQUENCE 成环）应被拦截
    const cyclic: WorkflowBlueprint = {
      ...bound,
      edges: [
        ...bound.edges,
        { edgeId: 'e_bad', fromNodeId: 'SLOT_FINAL', toNodeId: 'SLOT_INTAKE', kind: 'SEQUENCE' },
      ],
    };
    const cyclicCheck = validateWorkflowBlueprint(cyclic);
    assert.equal(cyclicCheck.valid, false);
    assert.ok(cyclicCheck.errors.some((e) => e.includes('环路')));
  });

  it('5. AgentProfile 创建与校验规则生效', () => {
    const profile = createDefaultAgentProfile({
      agentId: 'agent_legal_01',
      name: '法务审查专家',
      personaSystemPrompt: '你是一名资深企业法务顾问，负责合同风险审查。',
    });
    assert.deepEqual(validateAgentProfile(profile), []);

    const badAcp = {
      ...profile,
      runtime: { ...profile.runtime, type: 'acp' as const, acpCommand: '' },
    };
    const errs = validateAgentProfile(badAcp);
    assert.ok(errs.some((e) => e.includes('acpCommand')));
  });
});
