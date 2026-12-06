/**
 * @file WorkflowBuilderView.tsx
 * @description Phase 6 自定义工作流编排与模块化槽位装配器（Meridian UI Kit）：
 * 1. 先定义完整工作流（增删岗位槽位、自定义名称与职责、连线定义谁给谁分工/协商/打回、先留空位保存草稿）；
 * 2. 再模块化装配：为每个空位下拉选择在 Agent 工坊里培训好的独立 Agent；
 * 3. 一键校验无环且无空位后，直接以此自定义蓝图发起新项目运行。
 */

import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Callout,
  Card,
  EmptyState,
  Inline,
  Input,
  Panel,
  SectionLabel,
  Stack,
  StatusChip,
  Text,
  Textarea,
} from '../../kit/index.ts';
import type { WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import type {
  AgentPluginManifestDto,
  AgentProfileDto,
  DashboardStateDto,
  RecommendedSquadPresetDto,
  RecommendedWorkbenchCapabilityId,
  WorkflowBlueprintDto,
  WorkflowEdgeDto,
  WorkflowSlotNodeDto,
} from '../types.ts';

const CAPABILITY_BADGE_LABELS: Readonly<Record<RecommendedWorkbenchCapabilityId, string>> = {
  code_editor: '在线代码编辑器',
  html_preview: '交互原型实时预览',
  doc_editor: '交付文档编辑',
  zip_export: '一键 ZIP 打包',
  sandbox_test_runner: '沙箱自动测试',
};

const ROW_BETWEEN_STYLE = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
} as const;

const TOKEN_BUDGET_PRESETS = [
  { label: '100万', value: 1_000_000 },
  { label: '150万', value: 1_500_000 },
  { label: '300万', value: 3_000_000 },
  { label: '不限', value: 0 },
] as const;

function formatTokenBudgetLabel(limit: number | undefined): string {
  const n = Number(limit ?? 1_500_000);
  if (!Number.isFinite(n) || n <= 0) {
    return '不限';
  }
  if (n >= 10_000) {
    return `${n % 10_000 === 0 ? Math.round(n / 10_000) : (n / 10_000).toFixed(1)}万`;
  }
  return String(Math.floor(n));
}

function parseTokenBudgetInput(raw: string, fallback: number): number {
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  if (parsed <= 0) {
    return 0;
  }
  return Math.max(1000, Math.floor(parsed));
}

export function WorkflowBuilderView({
  apiClient,
  onRunLaunched,
  onBanner,
}: {
  apiClient: WorkbenchApiClient;
  onRunLaunched: (nextState: DashboardStateDto) => void;
  onBanner: (message: string, type: 'error' | 'success') => void;
}) {
  const [blueprints, setBlueprints] = useState<ReadonlyArray<WorkflowBlueprintDto>>([]);
  const [agents, setAgents] = useState<ReadonlyArray<AgentProfileDto>>([]);
  const [plugins, setPlugins] = useState<ReadonlyArray<AgentPluginManifestDto>>([]);
  const [recommendedSquads, setRecommendedSquads] = useState<
    ReadonlyArray<RecommendedSquadPresetDto>
  >([]);
  const [squadAutoMountMap, setSquadAutoMountMap] = useState<Record<string, boolean>>({});
  const [applyingSquadId, setApplyingSquadId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string>('');

  const [bpName, setBpName] = useState('');
  const [bpDesc, setBpDesc] = useState('');
  const [bpTokenBudget, setBpTokenBudget] = useState('1500000');
  const [bpMaxRetries, setBpMaxRetries] = useState(1);
  const [nodes, setNodes] = useState<WorkflowSlotNodeDto[]>([]);
  const [edges, setEdges] = useState<WorkflowEdgeDto[]>([]);

  const [newNodeId, setNewNodeId] = useState('');
  const [newSlotName, setNewSlotName] = useState('');
  const [newResp, setNewResp] = useState('');
  const [newGateMode, setNewGateMode] = useState<'RISK_BASED' | 'FORCE_HUMAN_GATE'>('RISK_BASED');

  const [edgeFrom, setEdgeFrom] = useState('');
  const [edgeTo, setEdgeTo] = useState('');
  const [edgeKind, setEdgeKind] = useState<WorkflowEdgeDto['kind']>('DELEGATE');
  const [edgeMaxLoops, setEdgeMaxLoops] = useState(1);

  const [newBpId, setNewBpId] = useState('');
  const [newBpName, setNewBpName] = useState('');
  const [archGoal, setArchGoal] = useState('');
  const [archLoading, setArchLoading] = useState(false);
  const [archNote, setArchNote] = useState<string | null>(null);

  const [launchTitle, setLaunchTitle] = useState('自定义多智能体协作任务');
  const [launchSummary, setLaunchSummary] = useState('按自定义工作流蓝图自动分派并完成协同审查');
  const [launchReq, setLaunchReq] = useState('按岗位职责完成核查与交付');
  const [validationMsg, setValidationMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [bpList, agentRes, pluginList, squadList] = await Promise.all([
        apiClient.listWorkflowBlueprints(),
        apiClient.listAgents(),
        apiClient.listPlugins(),
        apiClient.listRecommendedSquads(),
      ]);
      setBlueprints(bpList);
      setAgents(agentRes.agents);
      setPlugins(pluginList);
      setRecommendedSquads(squadList);
      if (!selectedId && bpList.length > 0) {
        setSelectedId(bpList[0].blueprintId);
      }
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '加载工作流蓝图失败', 'error');
    }
  }, [apiClient, onBanner, selectedId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selected = blueprints.find((b) => b.blueprintId === selectedId) ?? null;

  useEffect(() => {
    if (!selected) {
      return;
    }
    setBpName(selected.name);
    setBpDesc(selected.description);
    setBpTokenBudget(String(selected.guardrails?.tokenBudgetLimit ?? 1_500_000));
    setBpMaxRetries(selected.guardrails?.maxExecutionRetries ?? 1);
    setNodes([...selected.nodes]);
    setEdges([...selected.edges]);
    setEdgeFrom(selected.nodes[0]?.nodeId ?? '');
    setEdgeTo(selected.nodes[1]?.nodeId ?? selected.nodes[0]?.nodeId ?? '');
    setValidationMsg(null);
  }, [selected]);

  const handleCreateBlankBlueprint = async () => {
    const id = newBpId.trim() || `wf_custom_${Date.now().toString(36)}`;
    const name = newBpName.trim() || '新建自定义工作流';
    try {
      const created = await apiClient.saveWorkflowBlueprint({
        blueprintId: id,
        name,
        description: '先定义岗位空位与分工连线，再装配独立培训的 Agent',
        nodes: [
          {
            nodeId: 'SLOT_LEAD',
            slotName: '任务拆解与统筹岗',
            responsibilityPrompt: '拆解核心任务并向下游专业岗位派单',
            boundAgentId: null,
            gatePolicy: {
              mode: 'RISK_BASED',
              lowRiskAction: 'AUTO_PASS_WITH_AUDIT',
              highRiskAction: 'BLOCK_FOR_HUMAN',
              ownerRole: '项目负责人',
            },
          },
        ],
        edges: [],
      });
      setNewBpId('');
      setNewBpName('');
      setSelectedId(created.blueprintId);
      await loadData();
      onBanner(`已创建留空蓝图 [${created.name}]（草稿状态）`, 'success');
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '创建蓝图失败', 'error');
    }
  };

  const handleAddSlot = () => {
    const id = newNodeId.trim() || `SLOT_${nodes.length + 1}`;
    if (!newSlotName.trim()) {
      onBanner('请填写岗位槽位名称', 'error');
      return;
    }
    if (nodes.some((n) => n.nodeId === id)) {
      onBanner(`槽位 ID [${id}] 已存在`, 'error');
      return;
    }
    setNodes([
      ...nodes,
      {
        nodeId: id,
        slotName: newSlotName.trim(),
        responsibilityPrompt: newResp.trim() || `承担 ${newSlotName.trim()} 岗位职责`,
        boundAgentId: null,
        gatePolicy: {
          mode: newGateMode,
          lowRiskAction:
            newGateMode === 'FORCE_HUMAN_GATE' ? 'BLOCK_FOR_HUMAN' : 'AUTO_PASS_WITH_AUDIT',
          highRiskAction: 'BLOCK_FOR_HUMAN',
          ownerRole: `${newSlotName.trim()} 负责人`,
        },
      },
    ]);
    setNewNodeId('');
    setNewSlotName('');
    setNewResp('');
  };

  const handleAddEdge = () => {
    if (!edgeFrom || !edgeTo || edgeFrom === edgeTo) {
      onBanner('请选择两个不同的起止节点连线', 'error');
      return;
    }
    const edgeId = `edge_${edgeKind.toLowerCase()}_${edgeFrom}_to_${edgeTo}_${edges.length + 1}`;
    setEdges([
      ...edges,
      {
        edgeId,
        fromNodeId: edgeFrom,
        toNodeId: edgeTo,
        kind: edgeKind,
        ...(edgeKind === 'LOOP_BACK'
          ? { conditionExpr: 'artifact.passed == false', maxLoops: edgeMaxLoops }
          : {}),
        ...(edgeKind === 'NEGOTIATE'
          ? { conditionExpr: 'artifact.challengeNote != null', topic: `${edgeFrom}_REVIEW` }
          : {}),
      },
    ]);
  };

  const buildBlueprintSavePayload = (nextNodes: WorkflowSlotNodeDto[]) => ({
    ...selected!,
    name: bpName.trim(),
    description: bpDesc.trim(),
    guardrails: {
      ...selected!.guardrails,
      maxExecutionRetries: bpMaxRetries,
      tokenBudgetLimit: parseTokenBudgetInput(
        bpTokenBudget,
        selected!.guardrails?.tokenBudgetLimit ?? 1_500_000,
      ),
    },
    nodes: nextNodes,
    edges,
  });

  const handleSaveBlueprint = async () => {
    if (!selected) {
      return;
    }
    try {
      const saved = await apiClient.saveWorkflowBlueprint(buildBlueprintSavePayload(nodes));
      await loadData();
      onBanner(
        `已保存工作流 [${saved.name}]（当前状态：${saved.status === 'READY' ? '已全量装配可运行' : '草稿 · 含空位待装配'}）`,
        'success',
      );
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '保存工作流失败', 'error');
    }
  };

  const handleBindSlot = async (nodeId: string, agentId: string | null) => {
    if (!selected) {
      return;
    }
    const nextNodes = nodes.map((n) => (n.nodeId === nodeId ? { ...n, boundAgentId: agentId } : n));
    setNodes(nextNodes);
    try {
      await apiClient.saveWorkflowBlueprint(buildBlueprintSavePayload(nextNodes));
      await loadData();
      onBanner(`已更新槽位 [${nodeId}] 的 Agent 装配`, 'success');
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '装配失败', 'error');
    }
  };

  const handleValidateAndLaunch = async () => {
    if (!selected) {
      return;
    }
    try {
      const check = await apiClient.validateWorkflowBlueprint(selected.blueprintId, true);
      if (!check.valid || !check.runnable) {
        setValidationMsg(`无法启动：${check.errors.join('；')}`);
        onBanner(check.errors.join('；'), 'error');
        return;
      }
      setValidationMsg('蓝图无环且全部槽位已装配，正在启动运行…');
      const nextState = await apiClient.startWorkflowBlueprint(selected.blueprintId, {
        title: launchTitle.trim() || selected.name,
        summary: launchSummary.trim() || selected.description,
        requirements: { REQ_CORE: launchReq.trim() || '完成工作流交付' },
      });
      onBanner(`已按自定义蓝图 [${selected.name}] 启动新运行！`, 'success');
      onRunLaunched(nextState);
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '启动工作流失败', 'error');
    }
  };

  const handleApplyRecommendedSquad = async (squad: RecommendedSquadPresetDto) => {
    const enablePlugins = squadAutoMountMap[squad.squadId] !== false;
    setApplyingSquadId(squad.squadId);
    try {
      const applied = await apiClient.applyRecommendedSquad(squad.squadId, {
        enableRecommendedPlugins: enablePlugins,
      });
      await loadData();
      setSelectedId(applied.blueprint.blueprintId);
      const mountedNames = applied.updatedAgents.map((a) => a.name).join('、');
      onBanner(
        mountedNames
          ? `已启用推荐小组 [${squad.name}]，并自动为 ${mountedNames} 挂载推荐 Harness 与编辑器能力`
          : `已加载推荐小组 [${squad.name}] 编排蓝图（对应角色能力已就绪）`,
        'success',
      );
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '启用推荐小组失败', 'error');
    } finally {
      setApplyingSquadId(null);
    }
  };

  const unboundCount = nodes.filter((n) => !n.boundAgentId).length;

  return (
    <Stack gap="loose">
      {recommendedSquads.length > 0 ? (
        <Panel
          title="系统推荐协同小组（按场景一键编排并推荐 Harness / 编辑器）"
          subtitle="开发类小组自动为 PD 与 Engineer 推荐代码编辑器、HTML 实时预览与 Coding Harness；非工程类小组保持零工程插件污染"
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
              gap: 12,
            }}
          >
            {recommendedSquads.map((squad) => {
              const isSelectedBp = selectedId === squad.blueprintId;
              const autoMount = squadAutoMountMap[squad.squadId] !== false;
              return (
                <Card key={squad.squadId}>
                  <Stack gap="tight">
                    <div style={ROW_BETWEEN_STYLE}>
                      <Text variant="sm" as="strong">
                        {squad.name}
                      </Text>
                      <StatusChip tone={squad.category === 'engineering' ? 'brand' : 'success'} dot>
                        {squad.category === 'engineering'
                          ? '软件开发 · 含编辑器与 Harness'
                          : '轻量通用 · 零工程插件'}
                      </StatusChip>
                    </div>
                    <Text variant="xs" tone="secondary">
                      {squad.tagline}
                    </Text>
                    <Text variant="xs">{squad.description}</Text>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {squad.recommendedWorkbenchCapabilities.map((cap) => (
                        <StatusChip key={cap} tone="cyan">
                          {CAPABILITY_BADGE_LABELS[cap] ?? cap}
                        </StatusChip>
                      ))}
                    </div>

                    <div
                      style={{
                        borderTop: '1px solid var(--cz-line, #e2e8f0)',
                        paddingTop: 8,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <SectionLabel>岗位分工与推荐插件 ({squad.roles.length})</SectionLabel>
                      {squad.roles.map((role) => {
                        const agentProfile = agents.find((a) => a.agentId === role.agentId);
                        const mountedIds = new Set(agentProfile?.pluginIds ?? []);
                        const pluginBadges = role.recommendedPlugins.map((pid) => {
                          const manifest = plugins.find((p) => p.pluginId === pid);
                          const isMounted = mountedIds.has(pid);
                          return `${manifest?.name ?? pid}${isMounted ? '（已挂载）' : '（待启用）'}`;
                        });
                        return (
                          <div key={role.slotId} style={{ fontSize: 12, color: 'var(--cz-ink-2)' }}>
                            <strong>{role.roleTitle}</strong>：
                            {pluginBadges.length > 0
                              ? pluginBadges.join(' + ')
                              : role.recommendedTools
                                  .map((t) => CAPABILITY_BADGE_LABELS[t] ?? t)
                                  .join('、') || '纯协同角色'}
                          </div>
                        );
                      })}
                    </div>

                    {squad.recommendedHarnessPlugins.length > 0 ||
                    squad.recommendedEditorPlugins.length > 0 ? (
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 12,
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={autoMount}
                          onChange={(e) =>
                            setSquadAutoMountMap((prev) => ({
                              ...prev,
                              [squad.squadId]: e.target.checked,
                            }))
                          }
                        />
                        <span>应用时自动为对应角色挂载推荐 Harness 与工作区插件</span>
                      </label>
                    ) : null}

                    <div style={ROW_BETWEEN_STYLE}>
                      <StatusChip tone={isSelectedBp ? 'success' : 'neutral'}>
                        {isSelectedBp ? '当前画布已加载' : `蓝图 ${squad.blueprintId}`}
                      </StatusChip>
                      <Button
                        size="sm"
                        variant={isSelectedBp ? 'outline' : 'primary'}
                        icon="zap"
                        loading={applyingSquadId === squad.squadId}
                        onClick={() => void handleApplyRecommendedSquad(squad)}
                      >
                        {isSelectedBp ? '重新同步推荐配置' : '一键启用此协同小组'}
                      </Button>
                    </div>
                  </Stack>
                </Card>
              );
            })}
          </div>
        </Panel>
      ) : null}

      <Panel
        title="自定义工作流蓝图与模块化装配器"
        actions={
          <StatusChip tone={unboundCount === 0 ? 'success' : 'warn'}>
            {unboundCount === 0
              ? '全部槽位已装配 · 可运行'
              : `当前有 ${unboundCount} 个空位待装配 Agent`}
          </StatusChip>
        }
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '260px minmax(0, 1.5fr) 320px',
            gap: 16,
            alignItems: 'start',
          }}
        >
          {/* 左栏：蓝图列表 + 新建空白 */}
          <Stack gap="tight">
            <SectionLabel>工作流蓝图 ({blueprints.length})</SectionLabel>
            {blueprints.map((bp) => (
              <button
                key={bp.blueprintId}
                type="button"
                onClick={() => setSelectedId(bp.blueprintId)}
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: 10,
                  border:
                    selectedId === bp.blueprintId
                      ? '1.5px solid var(--brand-primary, #0284c7)'
                      : '1px solid var(--border-subtle)',
                  background:
                    selectedId === bp.blueprintId ? 'var(--bg-subtle)' : 'var(--bg-surface)',
                  cursor: 'pointer',
                }}
              >
                <div style={ROW_BETWEEN_STYLE}>
                  <strong>{bp.name}</strong>
                  <StatusChip tone={bp.status === 'READY' ? 'success' : 'warn'}>
                    {bp.status}
                  </StatusChip>
                </div>
                <Text variant="sm" tone="secondary">
                  {bp.nodes.length} 个槽位 · {bp.edges.length} 条连线 · 预算{' '}
                  {formatTokenBudgetLabel(bp.guardrails?.tokenBudgetLimit)}
                </Text>
              </button>
            ))}

            <Card>
              <Stack gap="tight">
                <SectionLabel>✨ Meta-Architect 蓝图自生成</SectionLabel>
                <Textarea
                  rows={3}
                  value={archGoal}
                  onChange={setArchGoal}
                  placeholder="一句话描述业务目标，AI 自动设计空位与分工"
                />
                <Button
                  variant="primary"
                  disabled={archLoading}
                  onClick={() => {
                    if (!archGoal.trim()) {
                      onBanner('请先描述业务目标', 'error');
                      return;
                    }
                    setArchLoading(true);
                    void apiClient
                      .synthesizeBlueprintWithArchitect({
                        businessGoal: archGoal.trim(),
                        autoBindReadyAgents: true,
                        saveDraft: true,
                      })
                      .then(async (res) => {
                        setArchGoal('');
                        setSelectedId(res.blueprint.blueprintId);
                        setArchNote(
                          `${res.rationale}（自动匹配 ${res.autoMatchedSlots.length} 岗，留空推荐新建 ${res.recommendedNewAgents.length} 岗）`,
                        );
                        await loadData();
                        onBanner(
                          `Meta-Architect 已自动生成蓝图 [${res.blueprint.name}]`,
                          'success',
                        );
                      })
                      .catch((err) =>
                        onBanner(err instanceof Error ? err.message : '自动编排失败', 'error'),
                      )
                      .finally(() => setArchLoading(false));
                  }}
                >
                  {archLoading ? '设计中…' : '✨ AI 自动生成工作流'}
                </Button>
                {archNote ? <Callout tone="info">{archNote}</Callout> : null}
              </Stack>
            </Card>

            <Card>
              <Stack gap="tight">
                <SectionLabel>+ 新建空白蓝图（先留空位）</SectionLabel>
                <Input
                  value={newBpId}
                  onChange={setNewBpId}
                  placeholder="蓝图 ID 如 wf_legal_review"
                />
                <Input
                  value={newBpName}
                  onChange={setNewBpName}
                  placeholder="蓝图名称 如 合同协同审查流"
                />
                <Button variant="primary" onClick={() => void handleCreateBlankBlueprint()}>
                  创建空白工作流
                </Button>
              </Stack>
            </Card>
          </Stack>

          {/* 中栏：槽位定义、模块化装配与分工连线 */}
          {selected ? (
            <Stack gap="normal">
              <Card>
                <Stack gap="tight">
                  <div style={ROW_BETWEEN_STYLE}>
                    <SectionLabel>步骤 1 & 2：定义岗位空位 → 为每个槽位装配独立 Agent</SectionLabel>
                    <Button variant="primary" onClick={() => void handleSaveBlueprint()}>
                      保存蓝图 (v{selected.version})
                    </Button>
                  </div>
                  <Inline>
                    <Input value={bpName} onChange={setBpName} />
                    <Input value={bpDesc} onChange={setBpDesc} />
                  </Inline>
                  <div style={ROW_BETWEEN_STYLE}>
                    <Inline>
                      <Text variant="sm" tone="secondary">
                        长程任务 Token 预算上限（0 = 不限）
                      </Text>
                      <div style={{ width: 150 }}>
                        <Input
                          value={bpTokenBudget}
                          onChange={setBpTokenBudget}
                          placeholder="如 3000000 或 0"
                        />
                      </div>
                    </Inline>
                    <Inline>
                      {TOKEN_BUDGET_PRESETS.map((preset) => (
                        <Button
                          key={preset.label}
                          size="sm"
                          variant={
                            parseTokenBudgetInput(bpTokenBudget, -1) === preset.value
                              ? 'primary'
                              : 'outline'
                          }
                          onClick={() => setBpTokenBudget(String(preset.value))}
                        >
                          {preset.label}
                        </Button>
                      ))}
                    </Inline>
                  </div>
                  <div style={ROW_BETWEEN_STYLE}>
                    <Text variant="sm" tone="secondary">
                      单阶段最大重跑次数（含自动全量重试上限）
                    </Text>
                    <Inline>
                      {[0, 1, 2].map((retryLimit) => (
                        <Button
                          key={retryLimit}
                          size="sm"
                          variant={bpMaxRetries === retryLimit ? 'primary' : 'outline'}
                          onClick={() => setBpMaxRetries(retryLimit)}
                        >
                          {retryLimit === 0 ? '0 次（不重跑）' : `${retryLimit} 次`}
                        </Button>
                      ))}
                    </Inline>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                      gap: 10,
                    }}
                  >
                    {nodes.map((node) => (
                      <div
                        key={node.nodeId}
                        style={{
                          padding: 12,
                          borderRadius: 10,
                          border: node.boundAgentId
                            ? '1px solid var(--border-subtle)'
                            : '1.5px dashed #d97706',
                          background: node.boundAgentId
                            ? 'var(--bg-surface)'
                            : 'rgba(217,119,6,0.06)',
                        }}
                      >
                        <div style={ROW_BETWEEN_STYLE}>
                          <strong>{node.slotName}</strong>
                          <StatusChip tone={node.boundAgentId ? 'success' : 'warn'}>
                            {node.boundAgentId ? '已装配' : '空位'}
                          </StatusChip>
                        </div>
                        <Text variant="sm" tone="secondary">
                          {node.nodeId} · {node.responsibilityPrompt}
                        </Text>
                        <div style={{ marginTop: 8 }}>
                          <select
                            value={node.boundAgentId ?? ''}
                            onChange={(e) =>
                              void handleBindSlot(node.nodeId, e.target.value || null)
                            }
                            style={{ width: '100%', padding: 6, borderRadius: 6 }}
                          >
                            <option value="">— 留空（待装配 Agent） —</option>
                            {agents.map((ag) => (
                              <option key={ag.agentId} value={ag.agentId}>
                                {ag.avatar.emoji} {ag.name} [{ag.status}]
                              </option>
                            ))}
                          </select>
                        </div>
                        <div style={{ ...ROW_BETWEEN_STYLE, marginTop: 8 }}>
                          <Text variant="sm" tone="secondary">
                            门禁：
                            {node.gatePolicy.mode === 'FORCE_HUMAN_GATE' ? '强制人工' : '风险动态'}
                          </Text>
                          {nodes.length > 1 ? (
                            <Button
                              variant="ghost"
                              onClick={() => {
                                setNodes(nodes.filter((n) => n.nodeId !== node.nodeId));
                                setEdges(
                                  edges.filter(
                                    (e) =>
                                      e.fromNodeId !== node.nodeId && e.toNodeId !== node.nodeId,
                                  ),
                                );
                              }}
                            >
                              移除
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div
                    style={{
                      paddingTop: 10,
                      borderTop: '1px solid var(--border-subtle)',
                    }}
                  >
                    <SectionLabel>+ 添加新岗位槽位（默认留空）</SectionLabel>
                    <Inline wrap>
                      <Input
                        value={newNodeId}
                        onChange={setNewNodeId}
                        placeholder="槽位 ID 如 SLOT_LEGAL"
                      />
                      <Input
                        value={newSlotName}
                        onChange={setNewSlotName}
                        placeholder="岗位名 如 法务审查官"
                      />
                      <Input
                        value={newResp}
                        onChange={setNewResp}
                        placeholder="职责说明（应该怎么做）"
                      />
                      <select
                        value={newGateMode}
                        onChange={(e) =>
                          setNewGateMode(e.target.value as 'RISK_BASED' | 'FORCE_HUMAN_GATE')
                        }
                      >
                        <option value="RISK_BASED">风险动态门禁</option>
                        <option value="FORCE_HUMAN_GATE">强制人工门禁</option>
                      </select>
                      <Button onClick={handleAddSlot}>添加空位</Button>
                    </Inline>
                  </div>
                </Stack>
              </Card>

              <Card>
                <Stack gap="tight">
                  <SectionLabel>谁给谁分工 / 协商 / 打回连线 ({edges.length})</SectionLabel>
                  {edges.map((ed) => (
                    <div key={ed.edgeId} style={ROW_BETWEEN_STYLE}>
                      <Text variant="sm">
                        <strong>{ed.fromNodeId}</strong> —[{ed.kind}]→{' '}
                        <strong>{ed.toNodeId}</strong>
                        {ed.conditionExpr ? ` (${ed.conditionExpr})` : ''}
                        {ed.kind === 'LOOP_BACK' ? ` · 最多 ${ed.maxLoops ?? 1} 轮` : ''}
                      </Text>
                      <Button
                        variant="ghost"
                        onClick={() => setEdges(edges.filter((x) => x.edgeId !== ed.edgeId))}
                      >
                        删除
                      </Button>
                    </div>
                  ))}
                  <Inline wrap>
                    <select value={edgeFrom} onChange={(e) => setEdgeFrom(e.target.value)}>
                      {nodes.map((n) => (
                        <option key={n.nodeId} value={n.nodeId}>
                          起点：{n.slotName} ({n.nodeId})
                        </option>
                      ))}
                    </select>
                    <select
                      value={edgeKind}
                      onChange={(e) => setEdgeKind(e.target.value as WorkflowEdgeDto['kind'])}
                    >
                      <option value="DELEGATE">DELEGATE（派单分工 / 支持并行）</option>
                      <option value="SEQUENCE">SEQUENCE（顺序汇合）</option>
                      <option value="NEGOTIATE">NEGOTIATE（受限对抗协商）</option>
                      <option value="LOOP_BACK">LOOP_BACK（不通过自动打回）</option>
                    </select>
                    <select value={edgeTo} onChange={(e) => setEdgeTo(e.target.value)}>
                      {nodes.map((n) => (
                        <option key={n.nodeId} value={n.nodeId}>
                          终点：{n.slotName} ({n.nodeId})
                        </option>
                      ))}
                    </select>
                    {edgeKind === 'LOOP_BACK' ? (
                      <select
                        value={String(edgeMaxLoops)}
                        onChange={(e) => setEdgeMaxLoops(Number(e.target.value))}
                        aria-label="最多自动打回轮数"
                      >
                        <option value="0">最多打回 0 轮（关闭自动打回）</option>
                        <option value="1">最多打回 1 轮（推荐）</option>
                        <option value="2">最多打回 2 轮</option>
                      </select>
                    ) : null}
                    <Button onClick={handleAddEdge}>+ 添加连线</Button>
                  </Inline>
                </Stack>
              </Card>
            </Stack>
          ) : (
            <EmptyState title="请选择或创建一个工作流蓝图" />
          )}

          {/* 右栏：校验与直接启动运行 */}
          <Card>
            <Stack gap="tight">
              <SectionLabel>步骤 3：校验并启动自定义工作流</SectionLabel>
              <Input value={launchTitle} onChange={setLaunchTitle} placeholder="本次运行任务标题" />
              <Input
                value={launchSummary}
                onChange={setLaunchSummary}
                placeholder="任务背景与目标"
              />
              <textarea
                rows={3}
                value={launchReq}
                onChange={(e) => setLaunchReq(e.target.value)}
                style={{
                  width: '100%',
                  padding: 8,
                  borderRadius: 8,
                  border: '1px solid var(--border-subtle)',
                }}
                placeholder="核心交付要求"
              />
              {validationMsg ? <Callout tone="warn">{validationMsg}</Callout> : null}
              <Button
                variant="primary"
                disabled={!selected}
                onClick={() => void handleValidateAndLaunch()}
              >
                🚀 校验空位并启动运行
              </Button>
            </Stack>
          </Card>
        </div>
      </Panel>
    </Stack>
  );
}
