/**
 * @file AuditRagView.tsx
 * @description 「成果 › 经验与记录」第 2 级视图：白话展示操作全记录 + 团队避坑经验笔记。
 */

import { useState } from 'react';
import {
  Button,
  Card,
  ChoiceRow,
  EmptyState,
  Inline,
  Input,
  ListRow,
  Panel,
  Stack,
  StatusChip,
  Text,
} from '../../kit/index.ts';
import type { WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import { auditActorIcon, formatRelativeTime } from '../lib/display.ts';
import { personaFor } from '../lib/agentPersona.ts';
import { chineseStageTitle, humanizeText } from '../lib/plainLanguage.ts';
import type { DashboardStateDto, RagQueryMatchDto } from '../types.ts';

const AUDIT_LIMIT = 8;

const RAG_STAGE_OPTIONS = [
  { value: 'STAGE_1_PM', label: '第 1 步：陈工（需求梳理）' },
  { value: 'STAGE_2_PD', label: '第 2 步：林工（界面设计）' },
  { value: 'STAGE_3A_TECH_SPEC', label: '第 3 步：赵工（技术方案）' },
  { value: 'STAGE_3B_ENGINEER', label: '第 4 步：刘工（代码编写）' },
  { value: 'STAGE_4_QA', label: '第 5 步：孙工（测试验收）' },
] as const;

export function AuditRagView({
  state,
  apiClient,
  expanded,
  onExpandedChange,
  onRefreshState,
  onBanner,
}: {
  state: DashboardStateDto;
  apiClient: WorkbenchApiClient;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onRefreshState: () => Promise<void>;
  onBanner: (message: string, type: 'error' | 'success') => void;
}) {
  const [ragResults, setRagResults] = useState<ReadonlyArray<RagQueryMatchDto> | null>(null);
  const [ragStage, setRagStage] = useState('STAGE_3A_TECH_SPEC');
  const [ragText, setRagText] = useState('数据库分布式乐观锁与幂等键设计');

  const auditEntries = state.auditTimeline ?? [];
  const visible = expanded ? auditEntries : auditEntries.slice(0, AUDIT_LIMIT);
  const ragRecords = ragResults ?? [...(state.negativeExperienceRecords ?? [])].reverse();

  return (
    <div className="main-grid">
      <Panel
        title="谁做过什么（全过程记录）"
        actions={
          <StatusChip tone="brand" dot>
            共 {auditEntries.length} 条记录
          </StatusChip>
        }
      >
        <Stack gap="tight">
          {visible.length === 0 ? (
            <EmptyState compact title="暂时还没有操作记录" />
          ) : (
            visible.map((entry) => (
              <ListRow
                key={entry.entryId}
                leading={<span>{auditActorIcon(entry.actionType)}</span>}
                title={humanizeText(entry.summary)}
                meta={`${entry.actorType === 'AGENT' ? 'Agent' : entry.actorType === 'ADMIN' ? '管理员' : entry.actorType === 'USER' ? '用户' : '系统'} · ${entry.actorType === 'AGENT' ? personaFor(entry.agentId ?? entry.actor).personName : humanizeText(entry.actor)} · ${formatRelativeTime(entry.timestampIso)}`}
              />
            ))
          )}
          {auditEntries.length > AUDIT_LIMIT ? (
            <button
              type="button"
              className="link-toggle"
              onClick={() => onExpandedChange(!expanded)}
            >
              {expanded
                ? '收起更早记录 ▴'
                : `展开更早的 ${auditEntries.length - visible.length} 条记录 ▾`}
            </button>
          ) : null}
        </Stack>
      </Panel>

      <Panel
        title="团队踩过的坑（下次自动避开）"
        actions={
          <StatusChip tone="success" dot>
            自动提醒对应同事
          </StatusChip>
        }
      >
        <Stack gap="normal">
          <Card inset title="搜一搜以前的教训，或记一条新提醒">
            <Stack gap="tight">
              <div className="form-row">
                <ChoiceRow
                  ariaLabel="给哪一步看的提醒"
                  value={ragStage}
                  options={[...RAG_STAGE_OPTIONS]}
                  onChange={setRagStage}
                />
                <Input
                  ariaLabel="经验关键词或提醒内容"
                  value={ragText}
                  onChange={setRagText}
                  placeholder="输入关键词查找，或者写一条以后必须注意的规矩…"
                />
              </div>
              <Inline wrap>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={async () => {
                    try {
                      setRagResults(
                        await apiClient.queryNegativeExperienceRag(ragStage, ragText.trim()),
                      );
                    } catch (err) {
                      onBanner(err instanceof Error ? err.message : '搜索失败', 'error');
                    }
                  }}
                >
                  找相关经验
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    if (!ragText.trim()) {
                      return;
                    }
                    try {
                      setRagResults(null);
                      await apiClient.ingestNegativeExperienceLesson(ragStage, ragText.trim());
                      await onRefreshState();
                      onBanner('记下来啦！以后对应同事干活前会自动先看这条提醒', 'success');
                    } catch (err) {
                      onBanner(err instanceof Error ? err.message : '保存失败', 'error');
                    }
                  }}
                >
                  记成团队提醒
                </Button>
              </Inline>
            </Stack>
          </Card>

          {ragRecords.length === 0 ? (
            <EmptyState
              compact
              title="还没有相关经验"
              description="点上面的「记成团队提醒」，就能让团队以后少踩坑。"
            />
          ) : (
            <Stack gap="tight">
              {ragRecords.map((rec) => (
                <Card
                  key={rec.recordId}
                  inset
                  title={
                    <Inline className="m-between" wrap>
                      <Inline>
                        <StatusChip tone="violet">{chineseStageTitle(rec.stageId)}</StatusChip>
                      </Inline>
                      {'similarityScore' in rec ? (
                        <StatusChip tone="success">匹配度 {rec.similarityScore}</StatusChip>
                      ) : (
                        <StatusChip tone="brand">已自动生效</StatusChip>
                      )}
                    </Inline>
                  }
                >
                  <Text variant="sm" tone="secondary">
                    {humanizeText(rec.desensitizedLesson)}
                  </Text>
                </Card>
              ))}
            </Stack>
          )}
        </Stack>
      </Panel>
    </div>
  );
}
