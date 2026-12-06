/**
 * @file AgentStudioView.tsx
 * @description Phase 6 独立 Agent 配置与培训工坊（Meridian UI Kit）：
 * 1. 左侧：独立 Agent 资产目录（含 DRAFT / TRAINING / READY 状态与新建自定义 Agent）；
 * 2. 中间：独立配置人设/模型策略/Runtime(内置多轮 ReAct vs 可选 ACP)、挂载专属知识库（含文档导入）、
 *    挂载渐进式 Skills（含新建）、配置专属 MCP Server 并探测工具；
 * 3. 右侧：单 Agent 独立 Playground 试跑（实时展示 ReAct Trace、KB 命中、Skill 激活与 JSON 产物）+ 一键上岗评测（Eval）。
 */

import { useCallback, useEffect, useState, type FormEvent } from 'react';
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
} from '../../kit/index.ts';
import type { WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import type {
  AgentEvalReportDto,
  AgentPluginManifestDto,
  AgentProfileDto,
  KnowledgeBaseDto,
  PlaygroundRunResultDto,
  SkillDefinitionDto,
} from '../types.ts';

const ROW_BETWEEN_STYLE = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
} as const;

export function AgentStudioView({
  apiClient,
  onRefreshState,
  onBanner,
}: {
  apiClient: WorkbenchApiClient;
  onRefreshState: () => Promise<void>;
  onBanner: (message: string, type: 'error' | 'success') => void;
}) {
  const [agents, setAgents] = useState<ReadonlyArray<AgentProfileDto>>([]);
  const [plugins, setPlugins] = useState<ReadonlyArray<AgentPluginManifestDto>>([]);
  const [evalReports, setEvalReports] = useState<Readonly<Record<string, AgentEvalReportDto>>>({});
  const [kbs, setKbs] = useState<ReadonlyArray<KnowledgeBaseDto>>([]);
  const [skills, setSkills] = useState<ReadonlyArray<SkillDefinitionDto>>([]);
  const [selectedId, setSelectedId] = useState<string>('');

  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editPersona, setEditPersona] = useState('');
  const [editPrimaryTier, setEditPrimaryTier] = useState('HIGH_REASONING_HYBRID');
  const [editRuntimeType, setEditRuntimeType] = useState<'builtin' | 'acp'>('builtin');
  const [editMaxSteps, setEditMaxSteps] = useState(8);
  const [editCritique, setEditCritique] = useState(true);
  const [editAcpCommand, setEditAcpCommand] = useState('');
  const [editKbIds, setEditKbIds] = useState<string[]>([]);
  const [editSkillIds, setEditSkillIds] = useState<string[]>([]);
  const [editPluginIds, setEditPluginIds] = useState<string[]>([]);
  const [mcpServerId, setMcpServerId] = useState('');
  const [mcpName, setMcpName] = useState('');
  const [mcpUrl, setMcpUrl] = useState('');
  const [mcpReadOnly, setMcpReadOnly] = useState(true);

  const [newAgentId, setNewAgentId] = useState('');
  const [newAgentName, setNewAgentName] = useState('');
  const [newKbName, setNewKbName] = useState('');
  const [docKbId, setDocKbId] = useState('');
  const [docTitle, setDocTitle] = useState('');
  const [docContent, setDocContent] = useState('');
  const [newSkillId, setNewSkillId] = useState('');
  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillBody, setNewSkillBody] = useState('');

  const [pgTitle, setPgTitle] = useState('单 Agent 能力试跑验证');
  const [pgSummary, setPgSummary] = useState('依据专属知识库与技能规范完成结构化分析');
  const [pgReqText, setPgReqText] = useState('核查核心条款并输出可执行建议');
  const [pgLoading, setPgLoading] = useState(false);
  const [pgResult, setPgResult] = useState<PlaygroundRunResultDto | null>(null);
  const [mcpToolsHint, setMcpToolsHint] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [agentRes, kbList, skillList, pluginList] = await Promise.all([
        apiClient.listAgents(),
        apiClient.listKnowledgeBases(),
        apiClient.listSkills(),
        apiClient.listPlugins(),
      ]);
      setAgents(agentRes.agents);
      setPlugins(pluginList);
      setEvalReports(agentRes.evalReports);
      setKbs(kbList);
      setSkills(skillList);
      if (!selectedId && agentRes.agents.length > 0) {
        setSelectedId(agentRes.agents[0].agentId);
      }
      if (!docKbId && kbList.length > 0) {
        setDocKbId(kbList[0].kbId);
      }
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '加载 Agent 资产失败', 'error');
    }
  }, [apiClient, docKbId, onBanner, selectedId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selected = agents.find((a) => a.agentId === selectedId) ?? null;

  useEffect(() => {
    if (!selected) {
      return;
    }
    setEditName(selected.name);
    setEditDesc(selected.description);
    setEditPersona(selected.personaSystemPrompt);
    setEditPrimaryTier(selected.modelPolicy.primaryTier);
    setEditRuntimeType(selected.runtime.type);
    setEditMaxSteps(selected.runtime.maxReActSteps);
    setEditCritique(selected.runtime.enableIndependentCritique);
    setEditAcpCommand(selected.runtime.acpCommand ?? '');
    setEditKbIds([...selected.knowledgeBaseIds]);
    setEditSkillIds([...selected.skillIds]);
    setEditPluginIds([...(selected.pluginIds ?? [])]);
    setPgResult(null);
    setMcpToolsHint(null);
  }, [selected]);

  const handleCreateAgent = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!newAgentId.trim() || !newAgentName.trim()) {
      onBanner('请填写新 Agent 的标识 ID 与展示名称', 'error');
      return;
    }
    try {
      const created = await apiClient.saveAgent({
        agentId: newAgentId.trim(),
        name: newAgentName.trim(),
        personaSystemPrompt: `你是专职智能体【${newAgentName.trim()}】，请严格依据专属知识库与 Skill 规范完成任务。`,
      });
      setNewAgentId('');
      setNewAgentName('');
      setSelectedId(created.agentId);
      await loadAll();
      await onRefreshState();
      onBanner(`已创建独立 Agent [${created.name}]`, 'success');
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '创建 Agent 失败', 'error');
    }
  };

  const handleSaveSelected = async () => {
    if (!selected) {
      return;
    }
    try {
      await apiClient.saveAgent({
        agentId: selected.agentId,
        name: editName.trim(),
        description: editDesc.trim(),
        personaSystemPrompt: editPersona.trim(),
        modelPolicy: {
          ...selected.modelPolicy,
          primaryTier: editPrimaryTier,
        },
        runtime: {
          ...selected.runtime,
          type: editRuntimeType,
          maxReActSteps: editMaxSteps,
          enableIndependentCritique: editCritique,
          acpCommand: editRuntimeType === 'acp' ? editAcpCommand.trim() : undefined,
          enforceLocalGateway: true,
        },
        knowledgeBaseIds: editKbIds,
        skillIds: editSkillIds,
        pluginIds: editPluginIds,
        mcpServers: selected.mcpServers,
      });
      await loadAll();
      await onRefreshState();
      onBanner(`已保存 Agent [${editName.trim()}] 配置`, 'success');
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '保存失败', 'error');
    }
  };

  const handleAddMcp = async () => {
    if (!selected || !mcpServerId.trim() || !mcpUrl.trim()) {
      onBanner('请填写 MCP serverId 与 JSON-RPC 端点地址', 'error');
      return;
    }
    const nextServers = [
      ...selected.mcpServers.filter((m) => m.serverId !== mcpServerId.trim()),
      {
        serverId: mcpServerId.trim(),
        name: mcpName.trim() || mcpServerId.trim(),
        transport: 'http' as const,
        endpointOrCommand: mcpUrl.trim(),
        readOnlyOnly: mcpReadOnly,
      },
    ];
    try {
      await apiClient.saveAgent({ agentId: selected.agentId, mcpServers: nextServers });
      setMcpServerId('');
      setMcpName('');
      setMcpUrl('');
      await loadAll();
      onBanner('已为该 Agent 独立绑定 MCP Server', 'success');
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '绑定 MCP 失败', 'error');
    }
  };

  const handleCreateKb = async () => {
    if (!newKbName.trim()) {
      return;
    }
    try {
      const kb = await apiClient.createKnowledgeBase({
        name: newKbName.trim(),
        ownerAgentId: selected?.agentId ?? null,
      });
      setNewKbName('');
      setDocKbId(kb.kbId);
      if (selected && !editKbIds.includes(kb.kbId)) {
        setEditKbIds([...editKbIds, kb.kbId]);
      }
      await loadAll();
      onBanner(`已创建知识库 [${kb.name}]`, 'success');
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '创建知识库失败', 'error');
    }
  };

  const handleIngestDoc = async () => {
    if (!docKbId || !docTitle.trim() || !docContent.trim()) {
      onBanner('请选择知识库并填写文档标题与正文', 'error');
      return;
    }
    try {
      const res = await apiClient.ingestKnowledgeDocument(docKbId, {
        title: docTitle.trim(),
        content: docContent.trim(),
      });
      setDocTitle('');
      setDocContent('');
      await loadAll();
      onBanner(`文档已脱敏切块入库（共 ${res.chunkCount} 块）`, 'success');
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '文档入库失败', 'error');
    }
  };

  const handleCreateSkill = async () => {
    if (!newSkillId.trim() || !newSkillName.trim()) {
      onBanner('请填写 Skill ID 与名称', 'error');
      return;
    }
    try {
      const sk = await apiClient.saveSkill({
        skillId: newSkillId.trim(),
        name: newSkillName.trim(),
        summary: newSkillName.trim(),
        loadMode: 'ON_DEMAND',
        instructionMarkdown: newSkillBody.trim() || '请按规范逐步执行并输出完整证据。',
        acceptanceChecklist: ['核心需求全部覆盖', '无占位符'],
      });
      setNewSkillId('');
      setNewSkillName('');
      setNewSkillBody('');
      if (!editSkillIds.includes(sk.skillId)) {
        setEditSkillIds([...editSkillIds, sk.skillId]);
      }
      await loadAll();
      onBanner(`已创建渐进式 Skill [${sk.name}]`, 'success');
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '创建 Skill 失败', 'error');
    }
  };

  const handleRunPlayground = async () => {
    if (!selected) {
      return;
    }
    setPgLoading(true);
    try {
      const res = await apiClient.runAgentPlayground(selected.agentId, {
        title: pgTitle.trim() || '试跑测试',
        summary: pgSummary.trim() || pgTitle.trim(),
        requirements: { REQ_TEST: pgReqText.trim() || '完成专项输出' },
      });
      setPgResult(res);
      onBanner(
        res.ok ? 'Playground 试跑完成' : `试跑报错：${res.error ?? ''}`,
        res.ok ? 'success' : 'error',
      );
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '试跑异常', 'error');
    } finally {
      setPgLoading(false);
    }
  };

  const handleRunEval = async () => {
    if (!selected) {
      return;
    }
    try {
      const report = await apiClient.runAgentEval(selected.agentId);
      setEvalReports((prev) => ({ ...prev, [selected.agentId]: report }));
      onBanner(
        `上岗评测完成：通过 ${report.passedCases}/${report.totalCases}（通过率 ${Math.round(report.passRate * 100)}%）`,
        report.readyRecommended ? 'success' : 'error',
      );
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '上岗评测失败', 'error');
    }
  };

  const latestReport = selected ? evalReports[selected.agentId] : undefined;

  return (
    <Stack gap="loose">
      <Panel
        title="独立 Agent 配置与培训工坊"
        actions={
          <StatusChip tone="brand">
            100% 脱敏自建多轮 ReAct 内核 · 独立挂载知识库 / 渐进式 Skill / MCP
          </StatusChip>
        }
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '260px minmax(0, 1.35fr) minmax(300px, 1fr)',
            gap: 16,
            alignItems: 'start',
          }}
        >
          {/* 左栏：Agent 资产列表 + 新建 */}
          <Stack gap="tight">
            <SectionLabel>Agent 资产库 ({agents.length})</SectionLabel>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {agents.map((a) => (
                <button
                  key={a.agentId}
                  type="button"
                  onClick={() => setSelectedId(a.agentId)}
                  style={{
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: 10,
                    border:
                      selectedId === a.agentId
                        ? '1.5px solid var(--brand-primary, #0284c7)'
                        : '1px solid var(--border-subtle)',
                    background: selectedId === a.agentId ? 'var(--bg-subtle)' : 'var(--bg-surface)',
                    cursor: 'pointer',
                  }}
                >
                  <div style={ROW_BETWEEN_STYLE}>
                    <strong>
                      {a.avatar.emoji} {a.name}
                    </strong>
                    <StatusChip
                      tone={
                        a.status === 'READY'
                          ? 'success'
                          : a.status === 'TRAINING'
                            ? 'warn'
                            : 'neutral'
                      }
                    >
                      {a.status}
                    </StatusChip>
                  </div>
                  <Text tone="secondary" variant="sm">
                    KB {a.knowledgeBaseIds.length} · Skill {a.skillIds.length} · MCP{' '}
                    {a.mcpServers.length} · {a.runtime.type}
                  </Text>
                </button>
              ))}
            </div>

            <Card>
              <form onSubmit={(e) => void handleCreateAgent(e)}>
                <Stack gap="tight">
                  <SectionLabel>+ 新建自定义 Agent</SectionLabel>
                  <Input
                    value={newAgentId}
                    onChange={setNewAgentId}
                    placeholder="ID 如 agent_legal"
                  />
                  <Input
                    value={newAgentName}
                    onChange={setNewAgentName}
                    placeholder="名称 如 法务审查官"
                  />
                  <Button type="submit" variant="primary">
                    创建独立 Agent
                  </Button>
                </Stack>
              </form>
            </Card>
          </Stack>

          {/* 中栏：单 Agent 独立配置 */}
          {selected ? (
            <Stack gap="normal">
              <Card>
                <Stack gap="tight">
                  <div style={ROW_BETWEEN_STYLE}>
                    <SectionLabel>基础人设与 Runtime 引擎（{selected.agentId}）</SectionLabel>
                    <Inline wrap>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          void apiClient
                            .updateAgentStatus(selected.agentId, 'READY')
                            .then(() => loadAll())
                            .then(() => onBanner('已标记为 READY，可装配到工作流', 'success'))
                        }
                      >
                        标记就绪 READY
                      </Button>
                      <Button variant="primary" onClick={() => void handleSaveSelected()}>
                        保存配置
                      </Button>
                    </Inline>
                  </div>
                  <Input value={editName} onChange={setEditName} placeholder="Agent 名称" />
                  <Input value={editDesc} onChange={setEditDesc} placeholder="职责简介" />
                  <textarea
                    rows={4}
                    value={editPersona}
                    onChange={(e) => setEditPersona(e.target.value)}
                    style={{
                      width: '100%',
                      padding: 10,
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                      fontFamily: 'inherit',
                    }}
                    placeholder="角色系统指令 (System Prompt)"
                  />
                  <Inline wrap>
                    <label style={{ fontSize: 12 }}>
                      模型层：
                      <select
                        value={editPrimaryTier}
                        onChange={(e) => setEditPrimaryTier(e.target.value)}
                      >
                        <option value="HIGH_REASONING_HYBRID">高阶脱敏推理模型</option>
                        <option value="PRIVACY_SENSITIVE_LOCAL">本地私有模型</option>
                      </select>
                    </label>
                    <label style={{ fontSize: 12 }}>
                      执行内核：
                      <select
                        value={editRuntimeType}
                        onChange={(e) => setEditRuntimeType(e.target.value as 'builtin' | 'acp')}
                      >
                        <option value="builtin">Builtin 自建多轮 ReAct（推荐）</option>
                        <option value="acp">ACP 外部协议扩展（强制本地网关）</option>
                      </select>
                    </label>
                    <label style={{ fontSize: 12 }}>
                      最大步数：
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={editMaxSteps}
                        onChange={(e) => setEditMaxSteps(Number(e.target.value))}
                        style={{ width: 56, marginLeft: 4 }}
                      />
                    </label>
                    <label style={{ fontSize: 12 }}>
                      <input
                        type="checkbox"
                        checked={editCritique}
                        onChange={(e) => setEditCritique(e.target.checked)}
                      />{' '}
                      交卷前独立盲审
                    </label>
                  </Inline>
                  {editRuntimeType === 'acp' ? (
                    <Input
                      value={editAcpCommand}
                      onChange={setEditAcpCommand}
                      placeholder="ACP 启动命令（如 npx @xai-official/grok）"
                    />
                  ) : null}
                </Stack>
              </Card>

              <Card>
                <Stack gap="tight">
                  <SectionLabel>扩展角色插件（按需挂载，互不污染）</SectionLabel>
                  <Text variant="xs" tone="secondary">
                    非工程类岗位无需挂载编程插件；勾选后将为本 Agent 注入对应专属工具、SOP
                    与交卷检查闸门。
                  </Text>
                  <Inline wrap>
                    {plugins.map((pl) => {
                      const active = editPluginIds.includes(pl.pluginId);
                      return (
                        <Button
                          key={pl.pluginId}
                          variant={active ? 'primary' : 'ghost'}
                          onClick={() =>
                            setEditPluginIds(
                              active
                                ? editPluginIds.filter((id) => id !== pl.pluginId)
                                : [...editPluginIds, pl.pluginId],
                            )
                          }
                        >
                          {active ? '✓ ' : '+ '}
                          {pl.name} ({pl.category})
                        </Button>
                      );
                    })}
                  </Inline>
                  {editPluginIds.length > 0 ? (
                    <Stack gap="tight">
                      {plugins
                        .filter((pl) => editPluginIds.includes(pl.pluginId))
                        .map((pl) => (
                          <Text key={pl.pluginId} variant="xs" tone="secondary">
                            • {pl.name}：工具 [{pl.providedToolNames.join(', ') || '无'}] · 必跑验收
                            [{pl.requiredVerificationTools.join(', ') || '无'}]
                          </Text>
                        ))}
                    </Stack>
                  ) : null}
                </Stack>
              </Card>

              <Card>
                <Stack gap="tight">
                  <SectionLabel>专属正向知识库（按 Agent 严格隔离）</SectionLabel>
                  <Inline wrap>
                    {kbs.map((kb) => {
                      const active = editKbIds.includes(kb.kbId);
                      return (
                        <Button
                          key={kb.kbId}
                          variant={active ? 'primary' : 'ghost'}
                          onClick={() =>
                            setEditKbIds(
                              active
                                ? editKbIds.filter((id) => id !== kb.kbId)
                                : [...editKbIds, kb.kbId],
                            )
                          }
                        >
                          {active ? '✓ ' : '+ '}
                          {kb.name} ({kb.chunkCount}块)
                        </Button>
                      );
                    })}
                  </Inline>
                  <Inline>
                    <Input value={newKbName} onChange={setNewKbName} placeholder="新建知识库名称" />
                    <Button onClick={() => void handleCreateKb()}>创建知识库</Button>
                  </Inline>
                  {kbs.length > 0 ? (
                    <Stack gap="tight">
                      <Inline>
                        <select value={docKbId} onChange={(e) => setDocKbId(e.target.value)}>
                          {kbs.map((kb) => (
                            <option key={kb.kbId} value={kb.kbId}>
                              导入至：{kb.name}
                            </option>
                          ))}
                        </select>
                        <Input
                          value={docTitle}
                          onChange={setDocTitle}
                          placeholder="制度/规范文档标题"
                        />
                      </Inline>
                      <textarea
                        rows={3}
                        value={docContent}
                        onChange={(e) => setDocContent(e.target.value)}
                        style={{
                          width: '100%',
                          padding: 8,
                          borderRadius: 8,
                          border: '1px solid var(--border-subtle)',
                        }}
                        placeholder="粘贴 Markdown / 纯文本知识正文（自动脱敏切块向量化）"
                      />
                      <Button onClick={() => void handleIngestDoc()}>灌输文档入库</Button>
                    </Stack>
                  ) : null}
                </Stack>
              </Card>

              <Card>
                <Stack gap="tight">
                  <SectionLabel>渐进式 Skills（ON_DEMAND 按需加载 / ALWAYS 常驻）</SectionLabel>
                  <Inline wrap>
                    {skills.map((sk) => {
                      const active = editSkillIds.includes(sk.skillId);
                      return (
                        <Button
                          key={sk.skillId}
                          variant={active ? 'primary' : 'ghost'}
                          onClick={() =>
                            setEditSkillIds(
                              active
                                ? editSkillIds.filter((id) => id !== sk.skillId)
                                : [...editSkillIds, sk.skillId],
                            )
                          }
                        >
                          {active ? '✓ ' : '+ '}
                          {sk.name} [{sk.loadMode}]
                        </Button>
                      );
                    })}
                  </Inline>
                  <Inline>
                    <Input value={newSkillId} onChange={setNewSkillId} placeholder="skill_id" />
                    <Input value={newSkillName} onChange={setNewSkillName} placeholder="技能名称" />
                  </Inline>
                  <textarea
                    rows={2}
                    value={newSkillBody}
                    onChange={(e) => setNewSkillBody(e.target.value)}
                    style={{
                      width: '100%',
                      padding: 8,
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                    }}
                    placeholder="填写 SOP 操作步骤与避坑反例"
                  />
                  <Button onClick={() => void handleCreateSkill()}>新建 Skill</Button>
                </Stack>
              </Card>

              <Card>
                <Stack gap="tight">
                  <div style={ROW_BETWEEN_STYLE}>
                    <SectionLabel>专属 MCP Server（{selected.mcpServers.length} 个）</SectionLabel>
                    <Button
                      variant="ghost"
                      onClick={() =>
                        void apiClient
                          .discoverAgentMcpTools(selected.agentId)
                          .then((r) =>
                            setMcpToolsHint(
                              `已发现 ${r.tools.length} 个工具${r.warnings.length > 0 ? `；提示：${r.warnings.join('；')}` : ''}`,
                            ),
                          )
                      }
                    >
                      探测 MCP 工具
                    </Button>
                  </div>
                  {selected.mcpServers.map((m) => (
                    <div key={m.serverId} style={ROW_BETWEEN_STYLE}>
                      <Text variant="sm">
                        🔌 <strong>{m.name}</strong> ({m.endpointOrCommand})
                        {m.readOnlyOnly ? ' · 只读' : ''}
                      </Text>
                    </div>
                  ))}
                  {mcpToolsHint ? <Callout tone="info">{mcpToolsHint}</Callout> : null}
                  <Inline wrap>
                    <Input
                      value={mcpServerId}
                      onChange={setMcpServerId}
                      placeholder="serverId 如 mcp_jira"
                    />
                    <Input value={mcpName} onChange={setMcpName} placeholder="名称" />
                    <Input
                      value={mcpUrl}
                      onChange={setMcpUrl}
                      placeholder="http://127.0.0.1:9000/mcp"
                    />
                    <label style={{ fontSize: 12 }}>
                      <input
                        type="checkbox"
                        checked={mcpReadOnly}
                        onChange={(e) => setMcpReadOnly(e.target.checked)}
                      />{' '}
                      只读保护
                    </label>
                    <Button onClick={() => void handleAddMcp()}>挂载 MCP</Button>
                  </Inline>
                </Stack>
              </Card>
            </Stack>
          ) : (
            <EmptyState title="请选择或创建一个独立 Agent" />
          )}

          {/* 右栏：独立 Playground 试跑与上岗评测 */}
          <Stack gap="normal">
            <Card>
              <Stack gap="tight">
                <SectionLabel>单 Agent 独立试跑台（Playground）</SectionLabel>
                <Input value={pgTitle} onChange={setPgTitle} placeholder="测试任务标题" />
                <Input value={pgSummary} onChange={setPgSummary} placeholder="测试背景说明" />
                <Input value={pgReqText} onChange={setPgReqText} placeholder="测试核心要求" />
                <Inline wrap>
                  <Button
                    variant="primary"
                    disabled={!selected || pgLoading}
                    onClick={() => void handleRunPlayground()}
                  >
                    {pgLoading ? '运行中…' : '▶ 独立试跑'}
                  </Button>
                  <Button disabled={!selected} onClick={() => void handleRunEval()}>
                    🎓 上岗评测 (Eval)
                  </Button>
                  <Button
                    disabled={!selected || editSkillIds.length === 0}
                    onClick={() => {
                      if (!selected || editSkillIds.length === 0) {
                        return;
                      }
                      void apiClient
                        .autoOptimizeAgentSkill(selected.agentId, editSkillIds[0], true)
                        .then(async (r) => {
                          await loadAll();
                          onBanner(
                            `A/B 自动调优完成：${r.diagnosis}（通过率变化 ${r.deltaPassRate >= 0 ? '+' : ''}${Math.round(r.deltaPassRate * 100)}%）`,
                            r.accepted ? 'success' : 'error',
                          );
                        })
                        .catch((err) =>
                          onBanner(err instanceof Error ? err.message : '自动调优失败', 'error'),
                        );
                    }}
                  >
                    🧬 自动 A/B 优化 Skill
                  </Button>
                </Inline>

                {latestReport ? (
                  <Callout tone={latestReport.readyRecommended ? 'success' : 'warn'}>
                    最近上岗评测：通过 {latestReport.passedCases}/{latestReport.totalCases}（
                    {Math.round(latestReport.passRate * 100)}%）·{' '}
                    {latestReport.readyRecommended ? '建议晋升 READY' : '建议补充知识库或 Skill'}
                  </Callout>
                ) : null}

                {pgResult ? (
                  <Stack gap="tight">
                    <Inline wrap>
                      <StatusChip tone={pgResult.ok ? 'success' : 'danger'}>
                        {pgResult.ok ? '执行成功' : '执行失败'}
                      </StatusChip>
                      <StatusChip tone="neutral">KB 命中 {pgResult.kbHitsCount}</StatusChip>
                      <StatusChip tone="neutral">Skill {pgResult.loadedSkills.length}</StatusChip>
                      <StatusChip tone="neutral">{pgResult.durationMs}ms</StatusChip>
                    </Inline>
                    <SectionLabel>执行轨迹 (Trace)</SectionLabel>
                    {pgResult.trace.map((st) => (
                      <Text key={st.stepIndex} variant="sm" tone="secondary">
                        #{st.stepIndex} [{st.kind}] {st.title}
                      </Text>
                    ))}
                    <SectionLabel>结构化交付物 JSON</SectionLabel>
                    <pre
                      style={{
                        maxHeight: 240,
                        overflow: 'auto',
                        fontSize: 11.5,
                        padding: 10,
                        borderRadius: 8,
                        background: 'var(--bg-subtle)',
                      }}
                    >
                      {JSON.stringify(pgResult.artifact ?? { error: pgResult.error }, null, 2)}
                    </pre>
                  </Stack>
                ) : null}
              </Stack>
            </Card>
          </Stack>
        </div>
      </Panel>
    </Stack>
  );
}
