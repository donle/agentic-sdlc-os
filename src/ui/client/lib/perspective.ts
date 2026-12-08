/**
 * @file perspective.ts
 * @description §12 视角分级信息模型状态机（L1 摘要 / L2 评审 / L3 全局管理），完全基于后端 rbacContext 推导。
 */

import type { RbacContextDto, StageAccessEvaluationDto } from '../types.ts';

export type PerspectiveLevel = 'ADMIN' | 'MEMBER';
export type StageDensity = 'L2' | 'L1';

export interface PerspectiveState {
  readonly level: PerspectiveLevel;
  readonly isAdmin: boolean;
  readonly badgeText: string;
  readonly summaryText: string;
  readonly getStageDensity: (stageId: string) => StageDensity;
  readonly isStageAdminOverride: (stageId: string) => boolean;
  readonly canApproveStage: (stageId: string) => boolean;
  readonly getDenialReason: (stageId: string) => string | null;
}

export function derivePerspective(rbacContext?: RbacContextDto): PerspectiveState {
  const isAdmin = Boolean(rbacContext?.currentUser.isAdmin);
  const matrix: Readonly<Record<string, StageAccessEvaluationDto>> =
    rbacContext?.stageAccessMatrix ?? {};
  const level: PerspectiveLevel = isAdmin ? 'ADMIN' : 'MEMBER';

  // 普通成员也可以查看全部阶段的交付物与运行记录；限制只发生在“参与门禁”，
  // 由项目级 Agent 认领决定。因此不再按用户岗位把阶段收敛成 L1 摘要。
  const getStageDensity = (_stageId: string): StageDensity => 'L2';

  const isStageAdminOverride = (stageId: string): boolean => {
    return Boolean(matrix[stageId]?.isAdminOverride);
  };

  const canApproveStage = (stageId: string): boolean => {
    return isAdmin || Boolean(matrix[stageId]?.canApproveOrArbitrate);
  };

  const getDenialReason = (stageId: string): string | null => {
    if (isAdmin) {
      return null;
    }
    return matrix[stageId]?.denialReason ?? null;
  };

  return {
    level,
    isAdmin,
    badgeText: isAdmin ? '管理员 · 全阶段查看与审批' : '普通成员 · 可查看全部阶段',
    summaryText: isAdmin
      ? '可处理任意环节的门禁、留言与 Approve / Reject'
      : '认领项目内 Agent 后，可管理其配置并参与对应门禁；未认领时只读',
    getStageDensity,
    isStageAdminOverride,
    canApproveStage,
    getDenialReason,
  };
}
