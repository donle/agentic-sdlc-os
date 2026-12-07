/**
 * @file ArtifactReviewWorkbench.tsx
 * @description 审核时直接看这次运行的沙箱：代码可在编辑器里改，原型用 iframe 显示真实 HTML。
 */

import { useEffect, useState } from 'react';
import { Button, Callout, EmptyState, Stack, Text, Textarea } from '../../kit/index.ts';
import type { WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import { resolvePrototypeFileRequest, type ReviewSurfaceId } from '../lib/reviewSurfaces.ts';

export function ArtifactReviewWorkbench({
  apiClient,
  runId,
  branchId,
  surface,
  mode = 'edit',
}: {
  apiClient: WorkbenchApiClient;
  runId: string;
  branchId: string;
  surface: ReviewSurfaceId;
  /** preview 只读看代码；edit 可以改并保存 */
  mode?: 'preview' | 'edit';
}) {
  const [files, setFiles] = useState<ReadonlyArray<{ relativePath: string; sizeBytes: number }>>(
    [],
  );
  const [activePath, setActivePath] = useState<string | null>(null);
  const [savedContent, setSavedContent] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [diffText, setDiffText] = useState<string | null>(null);
  const [showDiff, setShowDiff] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setShowDiff(false);
    setDiffText(null);
    void apiClient
      .listSandboxFiles(runId, branchId)
      .then((listed) => {
        if (cancelled) {
          return;
        }
        setFiles(listed.files);
        if (surface === 'html_preview') {
          const request = resolvePrototypeFileRequest({
            runId,
            branchId,
            files: listed.files,
          });
          setActivePath(request?.path ?? null);
          return;
        }
        const first = listed.files[0]?.relativePath ?? null;
        setActivePath(first);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '读取这次运行的文件失败');
          setFiles([]);
          setActivePath(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [apiClient, runId, branchId, surface]);

  useEffect(() => {
    if (!activePath) {
      setSavedContent('');
      setDraftContent('');
      return;
    }
    let cancelled = false;
    void apiClient
      .fetchSandboxFileContent(activePath, runId, branchId)
      .then((file) => {
        if (cancelled) {
          return;
        }
        setSavedContent(file.content);
        setDraftContent(file.content);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '读取文件失败');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [apiClient, activePath, runId, branchId]);

  const save = async (runTests: boolean) => {
    if (!activePath) {
      return;
    }
    setSaving(true);
    try {
      await apiClient.saveSandboxFileContent({
        relativePath: activePath,
        content: draftContent,
        runId,
        branchId,
        runTests,
      });
      setSavedContent(draftContent);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const loadDiff = async () => {
    setShowDiff(true);
    try {
      const result = await apiClient.fetchSandboxBranchDiff({ runId, branchId });
      const text = result.diff.files.map((file) => file.patch).join('\n\n');
      setDiffText(text.length > 0 ? text : '相对上一分支没有文件差异。');
    } catch (err) {
      setDiffText(err instanceof Error ? err.message : '读取差异失败');
    }
  };

  if (loading) {
    return <Text variant="sm">正在读取这次运行的工作区…</Text>;
  }
  if (error && files.length === 0) {
    return (
      <Callout tone="warn" title="还打不开这次运行的文件">
        {error}
      </Callout>
    );
  }

  if (surface === 'html_preview') {
    const request = resolvePrototypeFileRequest({ runId, branchId, files });
    if (!request || !activePath) {
      return (
        <EmptyState
          compact
          icon="eye"
          title="这版还没写出原型"
          description="原型页读取的是该次运行目录里的 prototype/index.html（没有则取第一个 HTML），不是交付摘要里的线框。"
        />
      );
    }
    return (
      <Stack gap="tight">
        <Callout tone="info">
          正在预览这次运行（{runId} / {branchId}）里的 <code>{activePath}</code>
          ，看到的是页面真实样子。
        </Callout>
        <iframe title="原型真实预览" sandbox="allow-scripts" srcDoc={draftContent} className="mk-preview-frame" />
      </Stack>
    );
  }

  if (files.length === 0) {
    return (
      <EmptyState
        compact
        icon="code"
        title="这次运行还没有代码文件"
        description="工程师交出代码后，可以在这里按文件查看、修改，并对照分支差异。"
      />
    );
  }

  return (
    <Stack gap="tight">
      {error ? (
        <Callout tone="warn" title="编辑器提示">
          {error}
        </Callout>
      ) : null}
      <div className="mk-workbench">
        <div className="mk-workbench-files">
          {files.map((file) => (
            <button
              key={file.relativePath}
              type="button"
              className={`mk-file ${file.relativePath === activePath ? 'is-active' : ''}`}
              onClick={() => {
                setShowDiff(false);
                setActivePath(file.relativePath);
              }}
            >
              {file.relativePath}
            </button>
          ))}
        </div>
        <div className="mk-workbench-editor">
          <div className="mk-workbench-actions">
            {mode === 'edit' ? (
              <Button size="sm" variant="outline" loading={saving} onClick={() => void save(false)}>
                保存修改
              </Button>
            ) : (
              <Text variant="sm">正在预览，不能直接改。要改请切换到编辑。</Text>
            )}
            <Button size="sm" variant="ghost" onClick={() => void loadDiff()}>
              查看差异
            </Button>
          </div>
          {showDiff ? (
            <pre className="mk-log">{diffText ?? '正在计算差异…'}</pre>
          ) : mode === 'preview' ? (
            <pre className="mk-log mk-code-preview">{draftContent || '这个文件是空的。'}</pre>
          ) : (
            <Textarea value={draftContent} rows={16} onChange={setDraftContent} ariaLabel="编辑代码" />
          )}
          {draftContent !== savedContent ? (
            <Text variant="sm" tone="secondary">
              有未保存的修改
            </Text>
          ) : null}
        </div>
      </div>
    </Stack>
  );
}
