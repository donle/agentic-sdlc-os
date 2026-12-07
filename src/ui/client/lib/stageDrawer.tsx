/**
 * @file stageDrawer.tsx
 * @description 第 3 级：打开某位同事某一步的详情抽屉（结论文档 + 交流 + 决策）。
 * 首页、协作过程、成果页共用，保证"任何人点任何一位同事都看到同一个样子的详情"。
 */

import type { WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import type { DrawerContent } from '../components/DetailDrawer.tsx';
import { StudioColleagueDrawer } from '../components/StudioColleagueDrawer.tsx';
import { personaFor } from './agentPersona.ts';
import type { PerspectiveState } from './perspective.ts';
import { chineseStageTitle } from './plainLanguage.ts';
import type { DashboardStateDto, NotificationDto } from '../types.ts';

export interface StageDrawerDeps {
  readonly state: DashboardStateDto;
  readonly perspective: PerspectiveState;
  readonly openDrawer: (content: DrawerContent | null) => void;
  readonly submitDecision: (
    notif: NotificationDto,
    verdict: string,
    label: string,
    reason: string,
  ) => void;
  readonly postComment: (stageId: string, content: string) => void;
  readonly apiClient?: WorkbenchApiClient;
}

export function openStageDrawer(deps: StageDrawerDeps, stageId: string, snapshotId?: string): void {
  const run = deps.state.run;
  if (!run) {
    return;
  }
  const persona = personaFor(stageId);
  deps.openDrawer({
    title: `${persona.personName} · ${persona.codename}`,
    subtitle: `${chineseStageTitle(stageId)} · 交出的成果、聊了什么、怎么定的`,
    size: 'lg',
    body: (
      <StudioColleagueDrawer
        key={`${run.runId}-${stageId}-${snapshotId ?? 'latest'}`}
        state={deps.state}
        stageId={stageId}
        snapshotId={snapshotId}
        perspective={deps.perspective}
        onSubmitDecision={deps.submitDecision}
        onPostComment={deps.postComment}
        apiClient={deps.apiClient}
        onClose={() => deps.openDrawer(null)}
      />
    ),
  });
}
