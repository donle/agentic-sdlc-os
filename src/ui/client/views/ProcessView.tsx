/**
 * @file ProcessView.tsx
 * @description 「项目 › 协作过程」第 2 级视图：
 * 在这里可以看到暖光工作室的星型工位画布（支持点「回放交流过程」看动画飞信）和完整的成员交流时间流。
 */

import { useEffect, useMemo, useState } from 'react';
import { Callout, Stack } from '../../kit/index.ts';
import type { DrawerContent } from '../components/DetailDrawer.tsx';
import { PmCoordinationFeed } from '../components/PmCoordinationFeed.tsx';
import { PmHubStudioCanvas } from '../components/PmHubStudioCanvas.tsx';
import type { PerspectiveState } from '../lib/perspective.ts';
import { openStageDrawer } from '../lib/stageDrawer.tsx';
import type { WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import type { DashboardStateDto, NotificationDto } from '../types.ts';

export function ProcessView({
  state,
  apiClient,
  perspective,
  submitDecision,
  postComment,
  openDrawer,
}: {
  state: DashboardStateDto;
  apiClient?: WorkbenchApiClient;
  perspective: PerspectiveState;
  submitDecision: (notif: NotificationDto, verdict: string, label: string, reason: string) => void;
  postComment: (stageId: string, content: string) => void;
  openDrawer: (content: DrawerContent | null) => void;
}) {
  const run = state.run;
  const nodes = useMemo(() => state.pmCoordinationNodes ?? [], [state.pmCoordinationNodes]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedNodeId(nodes.length > 0 ? nodes[nodes.length - 1].nodeId : null);
  }, [run?.runId, run?.activeBranchId, nodes.length]);

  if (!run) {
    return null;
  }

  const inspectStage = (stageId: string, snapshotId?: string) =>
    openStageDrawer(
      { state, perspective, openDrawer, submitDecision, postComment, apiClient },
      stageId,
      snapshotId,
    );

  return (
    <Stack gap="normal">
      <Callout tone="info" title="大家是怎么一步步合作出来的">
        点「▶ 回放交流过程」可以看小队从头到尾怎么沟通和交接；点上面任意一位同事的工位，就能打开 TA
        交出来的完整成果。
      </Callout>

      <PmHubStudioCanvas
        state={state}
        nodes={nodes}
        selectedNodeId={selectedNodeId}
        onSelectNode={setSelectedNodeId}
        onInspectStage={inspectStage}
      />

      <PmCoordinationFeed
        nodes={nodes}
        state={state}
        perspective={perspective}
        selectedNodeId={selectedNodeId}
        onSelectNode={setSelectedNodeId}
        onSubmitDecision={submitDecision}
        onPostComment={postComment}
      />
    </Stack>
  );
}
