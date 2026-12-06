/**
 * @file SandboxExplorerView.tsx
 * @description 「成果 › 交付工作区与代码测试」第 2 级视图：
 * 支持浏览隔离沙箱生成的所有文件、在线编辑并保存到原分支、实时预览 HTML 原型、查看分支 Diff 与一键下载 ZIP 交付包。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Callout,
  EmptyState,
  Inline,
  ListRow,
  Panel,
  SectionLabel,
  Stack,
  StatusChip,
  Text,
} from '../../kit/index.ts';
import { Buddy } from '../components/Buddy.tsx';
import type { WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import type { DashboardStateDto, SandboxBranchDiffDto } from '../types.ts';

type WorkspaceTabMode = 'edit' | 'preview' | 'diff';

function isHtmlDeliverablePath(filePath: string | null): boolean {
  if (!filePath) {
    return false;
  }
  const lower = filePath.toLowerCase();
  return lower.endsWith('.html') || lower.endsWith('.htm');
}

function classifyFileBadge(filePath: string): {
  label: string;
  tone: 'brand' | 'cyan' | 'success' | 'neutral';
} {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    return { label: 'HTML 原型', tone: 'brand' };
  }
  if (lower.includes('.spec.') || lower.includes('.test.')) {
    return { label: '测试套件', tone: 'success' };
  }
  if (
    lower.endsWith('.ts') ||
    lower.endsWith('.tsx') ||
    lower.endsWith('.js') ||
    lower.endsWith('.mjs') ||
    lower.endsWith('.css')
  ) {
    return { label: '源码', tone: 'cyan' };
  }
  return { label: '文档', tone: 'neutral' };
}

export function SandboxExplorerView({
  state,
  apiClient,
  onApplyState,
  onBanner,
}: {
  state: DashboardStateDto;
  apiClient: WorkbenchApiClient;
  onApplyState: (nextState: DashboardStateDto) => void;
  onBanner: (message: string, type: 'error' | 'success') => void;
}) {
  const sandbox = state.sandboxWorkspaceSummary;
  const [activePath, setActivePath] = useState<string | null>(null);
  const [savedContent, setSavedContent] = useState<string>('');
  const [draftContent, setDraftContent] = useState<string>('');
  const [viewMode, setViewMode] = useState<WorkspaceTabMode>('edit');
  const [terminal, setTerminal] = useState<string>(sandbox?.latestTestCommandOutput ?? '');
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [diffLoading, setDiffLoading] = useState(false);
  const [branchDiff, setBranchDiff] = useState<SandboxBranchDiffDto | null>(null);
  const [branches, setBranches] = useState<ReadonlyArray<string>>([]);
  const [baseBranchId, setBaseBranchId] = useState<string>('');

  const isDirty = activePath !== null && draftContent !== savedContent;
  const canPreviewHtml = isHtmlDeliverablePath(activePath);

  const firstHtmlPath = useMemo(() => {
    return (
      sandbox?.generatedFiles.find((f) => isHtmlDeliverablePath(f.relativePath))?.relativePath ??
      null
    );
  }, [sandbox?.generatedFiles]);

  const loadFile = useCallback(
    async (relativePath: string, fallbackSnippet = '') => {
      setActivePath(relativePath);
      try {
        const res = await apiClient.fetchSandboxFileContent(relativePath, state.run?.runId);
        setSavedContent(res.content);
        setDraftContent(res.content);
        if (!isHtmlDeliverablePath(relativePath) && viewMode === 'preview') {
          setViewMode('edit');
        }
      } catch {
        setSavedContent(fallbackSnippet);
        setDraftContent(fallbackSnippet);
      }
    },
    [apiClient, state.run?.runId, viewMode],
  );

  const loadDiff = useCallback(
    async (overrideBase?: string) => {
      setDiffLoading(true);
      try {
        const res = await apiClient.fetchSandboxBranchDiff({
          runId: state.run?.runId,
          baseBranchId:
            overrideBase !== undefined ? overrideBase || undefined : baseBranchId || undefined,
        });
        setBranchDiff(res.diff);
        setBranches(res.branches);
        if (!overrideBase && res.diff.compareBranchId) {
          setBaseBranchId(res.diff.compareBranchId);
        }
      } catch (err) {
        onBanner(err instanceof Error ? err.message : '加载分支 Diff 失败', 'error');
      } finally {
        setDiffLoading(false);
      }
    },
    [apiClient, baseBranchId, onBanner, state.run?.runId],
  );

  useEffect(() => {
    setTerminal(sandbox?.latestTestCommandOutput ?? '');
  }, [sandbox?.latestTestCommandOutput, state.run?.runId]);

  useEffect(() => {
    if (!sandbox || sandbox.generatedFiles.length === 0) {
      setActivePath(null);
      setSavedContent('');
      setDraftContent('');
      return;
    }
    const stillExists =
      activePath && sandbox.generatedFiles.some((f) => f.relativePath === activePath);
    const targetFile = stillExists
      ? sandbox.generatedFiles.find((f) => f.relativePath === activePath)!
      : sandbox.generatedFiles[0];
    void loadFile(targetFile.relativePath, targetFile.previewSnippet);
  }, [sandbox?.activeWorktreeBranch, sandbox?.generatedFiles.length, state.run?.runId]);

  if (!sandbox) {
    return (
      <Panel title="交付工作区与代码沙箱">
        <div className="cz-empty-hero">
          <Buddy roleOrStage="ENGINEER_AGENT" mood="idle" size={88} />
          <h2>当前尚未产生工作区交付文件</h2>
          <p>
            产品原型设计或全栈工程师写入源码与测试后，您可以在此直接查看、在线编辑、实时预览及打包下载。
          </p>
        </div>
      </Panel>
    );
  }

  const runTests = async () => {
    setRunning(true);
    setTerminal('正在运行自动检查与安全扫描，请稍等几秒…');
    try {
      const res = await apiClient.triggerLiveSandboxVerification(state.run?.runId);
      setTerminal(res.executionLog);
      onApplyState(res.dashboardState);
      const { totalTestCases, passedTestCases, failedTestCases, securityIssuesFound } =
        res.verification;
      const passRate =
        totalTestCases > 0 ? Math.round((passedTestCases / totalTestCases) * 100) : 0;
      const clean = failedTestCases === 0 && securityIssuesFound === 0 && totalTestCases > 0;
      onBanner(
        `自动检查完成：${passedTestCases}/${totalTestCases} 项通过（${passRate}%），安全问题 ${securityIssuesFound} 处`,
        clean ? 'success' : 'error',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '自动检查执行失败';
      setTerminal(msg);
      onBanner(msg, 'error');
    } finally {
      setRunning(false);
    }
  };

  const handleSaveFile = async (andRunTests: boolean) => {
    if (!activePath) {
      return;
    }
    setSaving(true);
    try {
      const res = await apiClient.saveSandboxFileContent({
        relativePath: activePath,
        content: draftContent,
        runId: state.run?.runId,
        runTests: andRunTests,
      });
      setSavedContent(draftContent);
      onApplyState(res.dashboardState);
      if (res.verification) {
        setTerminal(res.verification.executionLog);
        const { passedTestCases, totalTestCases, failedTestCases } = res.verification;
        onBanner(
          `已保存 ${res.saved.relativePath}（${res.saved.lineCount} 行），并重跑测试：${passedTestCases}/${totalTestCases} 通过`,
          failedTestCases === 0 && totalTestCases > 0 ? 'success' : 'error',
        );
      } else {
        onBanner(
          `已保存人工编辑：${res.saved.relativePath}（${res.saved.sizeBytes} 字节）`,
          'success',
        );
      }
      if (viewMode === 'diff') {
        void loadDiff();
      }
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '保存文件失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadZip = async () => {
    setDownloadingZip(true);
    try {
      const { blob, filename } = await apiClient.downloadSandboxWorkspaceZip(state.run?.runId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      onBanner(`已打包下载工作区交付物：${filename}`, 'success');
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '打包下载 ZIP 失败', 'error');
    } finally {
      setDownloadingZip(false);
    }
  };

  return (
    <Panel
      title="交付工作区 · 代码编辑器与多文件导出"
      subtitle={`工作目录：${sandbox.worktreePath} · 当前分支：${sandbox.activeWorktreeBranch}`}
      actions={
        <Inline>
          <StatusChip tone="brand" dot>
            {sandbox.generatedFiles.length} 个文件
          </StatusChip>
          {isDirty ? (
            <StatusChip tone="warn" dot>
              有未保存编辑
            </StatusChip>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            icon="download"
            loading={downloadingZip}
            disabled={sandbox.generatedFiles.length === 0}
            onClick={() => void handleDownloadZip()}
          >
            一键下载 ZIP 交付包
          </Button>
          <Button
            variant="success"
            size="sm"
            loading={running}
            icon="play"
            onClick={() => void runTests()}
          >
            再跑一遍自动检查
          </Button>
        </Inline>
      }
    >
      <div className="sandbox-explorer-layout">
        <Stack gap="tight">
          <SectionLabel>工作区文件清单 ({sandbox.generatedFiles.length})</SectionLabel>
          {sandbox.generatedFiles.length === 0 ? (
            <EmptyState
              compact
              icon="folder"
              title="还没有生成文件"
              description="当交互原型或研发实现落盘后，所有交付文件都会出现在这里供在线编辑与 ZIP 导出。"
            />
          ) : (
            <Stack gap="tight">
              {sandbox.generatedFiles.map((file) => {
                const badge = classifyFileBadge(file.relativePath);
                return (
                  <ListRow
                    key={file.relativePath}
                    className={
                      activePath === file.relativePath ? 'gate-queue-item-active' : undefined
                    }
                    onClick={() => void loadFile(file.relativePath, file.previewSnippet)}
                    title={<code>{file.relativePath}</code>}
                    trailing={
                      <Inline wrap>
                        <StatusChip tone={badge.tone}>{badge.label}</StatusChip>
                        <StatusChip tone="neutral">{file.sizeBytes}B</StatusChip>
                      </Inline>
                    }
                  />
                );
              })}
            </Stack>
          )}
        </Stack>

        <Stack gap="normal">
          <div id="sandboxActiveFileHeader">
            <Stack gap="tight">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <SectionLabel>当前文件：{activePath ?? '请在左侧选择文件'}</SectionLabel>
                <Inline wrap>
                  <Button
                    size="sm"
                    variant={viewMode === 'edit' ? 'primary' : 'outline'}
                    icon="code"
                    onClick={() => setViewMode('edit')}
                  >
                    在线编辑
                  </Button>
                  <Button
                    size="sm"
                    variant={viewMode === 'preview' ? 'primary' : 'outline'}
                    icon="eye"
                    disabled={!canPreviewHtml && !firstHtmlPath}
                    onClick={() => {
                      if (!canPreviewHtml && firstHtmlPath) {
                        const target = sandbox.generatedFiles.find(
                          (f) => f.relativePath === firstHtmlPath,
                        );
                        void loadFile(firstHtmlPath, target?.previewSnippet ?? '');
                      }
                      setViewMode('preview');
                    }}
                  >
                    实时预览 HTML
                  </Button>
                  <Button
                    size="sm"
                    variant={viewMode === 'diff' ? 'primary' : 'outline'}
                    icon="git-branch"
                    onClick={() => {
                      setViewMode('diff');
                      void loadDiff();
                    }}
                  >
                    分支变更 Diff
                  </Button>
                </Inline>
              </div>

              {viewMode === 'edit' ? (
                <Stack gap="tight">
                  <textarea
                    aria-label="工作区文件编辑器"
                    value={draftContent}
                    onChange={(e) => setDraftContent(e.target.value)}
                    disabled={!activePath}
                    spellCheck={false}
                    rows={16}
                    style={{
                      width: '100%',
                      padding: 12,
                      borderRadius: 10,
                      border: '1px solid var(--cz-line, #cbd5e1)',
                      background: '#0f172a',
                      color: '#e2e8f0',
                      fontFamily:
                        'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                      fontSize: 12.5,
                      lineHeight: 1.55,
                      resize: 'vertical',
                    }}
                  />
                  <Inline wrap>
                    <Button
                      size="sm"
                      variant="primary"
                      icon="check"
                      loading={saving}
                      disabled={!activePath || !isDirty}
                      onClick={() => void handleSaveFile(false)}
                    >
                      保存修改
                    </Button>
                    <Button
                      size="sm"
                      variant="success"
                      icon="play"
                      loading={saving}
                      disabled={!activePath}
                      onClick={() => void handleSaveFile(true)}
                    >
                      保存并重跑测试
                    </Button>
                    {isDirty ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDraftContent(savedContent)}
                      >
                        撤销未保存更改
                      </Button>
                    ) : null}
                  </Inline>
                </Stack>
              ) : null}

              {viewMode === 'preview' ? (
                <Stack gap="tight">
                  {canPreviewHtml ? (
                    <>
                      <Callout tone="info">
                        正在使用严格隔离沙箱（<code>sandbox=&quot;allow-scripts&quot;</code>）渲染{' '}
                        <code>{activePath}</code> 的实时内容，修改代码后无需打包即可即时预览效果。
                      </Callout>
                      <iframe
                        title="交付产物实时预览"
                        sandbox="allow-scripts"
                        srcDoc={draftContent}
                        style={{
                          width: '100%',
                          height: 420,
                          border: '1px solid var(--cz-line, #cbd5e1)',
                          borderRadius: 10,
                          background: '#ffffff',
                        }}
                      />
                    </>
                  ) : (
                    <EmptyState
                      compact
                      icon="eye"
                      title="请选择 .html / .htm 文件预览"
                      description="左侧选中产品原型或前端 HTML 页面即可在此实时渲染交互视图。"
                    />
                  )}
                </Stack>
              ) : null}

              {viewMode === 'diff' ? (
                <Stack gap="tight">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <Inline wrap>
                      <StatusChip tone="cyan">
                        当前分支：{branchDiff?.branchId ?? sandbox.activeWorktreeBranch}
                      </StatusChip>
                      <StatusChip tone="success">+{branchDiff?.totalAddedLines ?? 0} 行</StatusChip>
                      <StatusChip tone="warn">-{branchDiff?.totalRemovedLines ?? 0} 行</StatusChip>
                    </Inline>
                    {branches.length > 1 ? (
                      <Inline wrap>
                        <Text variant="xs" tone="secondary">
                          对比基准：
                        </Text>
                        <select
                          aria-label="对比基准分支"
                          value={baseBranchId}
                          onChange={(e) => {
                            setBaseBranchId(e.target.value);
                            void loadDiff(e.target.value);
                          }}
                        >
                          <option value="">空白基线（全部新增）</option>
                          {branches
                            .filter((b) => b !== (branchDiff?.branchId ?? ''))
                            .map((b) => (
                              <option key={b} value={b}>
                                {b}
                              </option>
                            ))}
                        </select>
                      </Inline>
                    ) : null}
                  </div>

                  {diffLoading ? (
                    <Text variant="xs" tone="secondary">
                      正在计算分支 Diff…
                    </Text>
                  ) : !branchDiff || branchDiff.files.length === 0 ? (
                    <EmptyState
                      compact
                      icon="git-branch"
                      title="当前分支与基准之间无文件差异"
                      description="尝试切换对比基准或先在编辑器中修改保存文件。"
                    />
                  ) : (
                    <Stack gap="tight">
                      {branchDiff.files.map((entry) => (
                        <div
                          key={entry.filePath}
                          style={{
                            border: '1px solid var(--cz-line, #e2e8f0)',
                            borderRadius: 10,
                            padding: 10,
                          }}
                        >
                          <Inline wrap>
                            <StatusChip
                              tone={
                                entry.status === 'deleted'
                                  ? 'danger'
                                  : entry.status === 'modified'
                                    ? 'warn'
                                    : 'success'
                              }
                            >
                              {entry.status.toUpperCase()}
                            </StatusChip>
                            <code>{entry.filePath}</code>
                            <Text variant="xs" tone="secondary">
                              +{entry.addedLines} / -{entry.removedLines}
                            </Text>
                          </Inline>
                          <pre className="code-preview-block" style={{ marginTop: 8 }}>
                            {entry.patch}
                          </pre>
                        </div>
                      ))}
                    </Stack>
                  )}
                </Stack>
              ) : null}
            </Stack>
          </div>

          <Stack gap="tight">
            <SectionLabel>自动检查与安全扫描结果</SectionLabel>
            <pre className="code-preview-block">{terminal || '暂无检查日志'}</pre>
          </Stack>
        </Stack>
      </div>
    </Panel>
  );
}
