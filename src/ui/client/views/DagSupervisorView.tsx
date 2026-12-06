/**
 * @file DagSupervisorView.tsx
 * @description 「项目 › 改过几版」第 2 级视图：用大白话告诉陈工退回哪一步重做，以及每次改版的完整备份记录。
 */

import { useState } from 'react';
import {
  Button,
  Card,
  ChoiceRow,
  Inline,
  Input,
  Panel,
  SectionLabel,
  Stack,
  StatusChip,
} from '../../kit/index.ts';
import { AgentAvatar } from '../components/AgentAvatar.tsx';
import { BranchEvolution } from '../components/BranchEvolution.tsx';
import { DecisionTimeline } from '../components/DecisionTimeline.tsx';
import type { DashboardStateDto } from '../types.ts';

const STAGE_ROLLBACK_OPTIONS = [
  { value: '', label: '让陈工自己判断要退回给哪位同事' },
  { value: 'STAGE_1_PM', label: '退回第 1 步：产品经理陈工（重写需求）' },
  { value: 'STAGE_2_PD', label: '退回第 2 步：设计师林工（重画界面）' },
  { value: 'STAGE_3A_TECH_SPEC', label: '退回第 3 步：架构师赵工（重定技术方案）' },
  { value: 'STAGE_3B_ENGINEER', label: '退回第 4 步：工程师刘工（重写代码）' },
  { value: 'STAGE_4_QA', label: '退回第 5 步：测试师孙工（重新验收）' },
] as const;

export function DagSupervisorView({
  state,
  onSendRollback,
}: {
  state: DashboardStateDto;
  onSendRollback: (targetStageId: string, instruction: string) => void;
}) {
  const [stageId, setStageId] = useState('');
  const [instruction, setInstruction] = useState('按当前评审反馈补充调整并重新走完后续流程');
  const bpNodes = state.run?.blueprintSnapshot?.nodes;
  const rollbackOptions =
    bpNodes && bpNodes.length > 0
      ? [
          { value: '', label: '让总控自己判断要退回给哪位同事' },
          ...bpNodes.map((n, idx) => ({
            value: n.nodeId,
            label: `退回第 ${idx + 1} 步：${n.slotName}`,
          })),
        ]
      : [...STAGE_ROLLBACK_OPTIONS];

  return (
    <Panel
      title={
        <Inline>
          <AgentAvatar roleOrStage="SUPERVISOR_AGENT" size="sm" mood="working" showSpeakingWaves />
          <span>改过几版 · 想返工随时回退</span>
        </Inline>
      }
      subtitle="每次让团队重改都会留好老版本的完整备份，随时可以对比或切回去"
      actions={
        <StatusChip tone="success" dot>
          老版本永远保留 · 不会弄丢
        </StatusChip>
      }
    >
      <Stack gap="loose">
        <Card inset title="告诉陈工怎么返工调整（用大白话直接说就行）">
          <div className="form-row">
            <ChoiceRow
              ariaLabel="选择想退回到哪一步"
              value={stageId}
              options={rollbackOptions}
              onChange={setStageId}
              layout="stack"
            />
            <Input
              ariaLabel="修改要求"
              value={instruction}
              onChange={setInstruction}
              placeholder="比如：让设计师把按钮放大一点，并重新走后面的流程…"
            />
            <Button
              variant="primary"
              disabled={!instruction.trim()}
              onClick={() => instruction.trim() && onSendRollback(stageId, instruction.trim())}
            >
              安排团队按这个要求重改
            </Button>
          </div>
        </Card>

        <div className="dag-history-layout">
          <Stack gap="tight">
            <SectionLabel>历次改版记录（老版本默认收起）</SectionLabel>
            <BranchEvolution
              snapshots={state.run?.snapshots ?? []}
              branches={state.run?.branches ?? []}
            />
          </Stack>
          <Stack gap="tight">
            <SectionLabel>你的每一次拍板与返工记录</SectionLabel>
            <DecisionTimeline decisions={state.humanDecisions ?? []} />
          </Stack>
        </div>
      </Stack>
    </Panel>
  );
}
