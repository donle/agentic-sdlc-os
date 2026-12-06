/**
 * @file PmCoordinationLedger.ts
 * @description 产品经理中心协调（Hub-and-Spoke）工作节点账本与对话记忆服务。
 *
 * 设计理念：
 * 1. 所有跨职能协作均以产品经理（陈工）为中心枢纽，清晰记录三大核心内容：
 *    - 成员之间交流了什么（派单 / 回传 / 验收）
 *    - 产生了什么矛盾、矛盾点在哪里（反馈 / 协调 / 分歧）
 *    - 最后需要人类审核和确认的是什么（待拍板方案对比）
 * 2. 面向前端展示的全部文案使用自然中文，隐藏底层工程标识、数据结构与英文角色代号。
 */

import {
  AgentRole,
  DecisionVerdict,
  SnapshotLifecycleState,
  WorkflowStageId,
} from '../domain/enums.ts';
import type {
  AgentUserNotification,
  HumanDecisionRecord,
  NegotiationTurnRecord,
  StageSnapshotMemento,
} from '../domain/models.ts';
import type { WorkflowRunState } from './DagWorkflowStateEngine.ts';

export type PmNodeKind =
  | 'PROPOSAL_INTAKE'
  | 'DISPATCH'
  | 'RETURN'
  | 'REVIEW_PASS'
  | 'FEEDBACK'
  | 'RELAY'
  | 'ESCALATE'
  | 'HUMAN_DECISION';

export type PmNodeStatus = 'completed' | 'active' | 'waiting_human' | 'feedback_loop';

export interface PmCoordinationNodeRecord {
  readonly nodeId: string;
  readonly sequence: number;
  readonly runId: string;
  readonly branchId: string;
  readonly stageId: string;
  readonly kind: PmNodeKind;
  readonly fromRole: string;
  readonly toRole: string;
  readonly headline: string;
  readonly detail: string;
  readonly conflictPoint?: string;
  readonly optionALabel?: string;
  readonly optionBLabel?: string;
  readonly chosenOptionTitle?: string;
  readonly chosenOptionDetail?: string;
  readonly alternativeOptionDetail?: string;
  readonly userComment?: string;
  readonly deliverableLabel: string;
  readonly status: PmNodeStatus;
  readonly snapshotId?: string;
  readonly negotiationId?: string;
  readonly riskScore?: number;
  readonly tokensConsumed?: number;
  readonly timestampIso: string;
}

export interface PmChatMessageRecord {
  readonly messageId: string;
  readonly runId: string;
  readonly sender: 'USER' | 'PM_AGENT';
  readonly actorLabel: string;
  readonly content: string;
  readonly actionSummary?: string;
  readonly referencedNodeIds: ReadonlyArray<string>;
  readonly referencedStageId?: string;
  readonly createdAtIso: string;
}

interface StageRoleMeta {
  readonly role: AgentRole;
  readonly personName: string;
  readonly title: string;
  readonly deliverable: string;
  readonly dispatchPrompt: string;
}

const STAGE_META_MAP: Record<string, StageRoleMeta> = {
  [WorkflowStageId.STAGE_1_PM]: {
    role: AgentRole.PRODUCT_MANAGER,
    personName: '陈工（产品经理）',
    title: '需求梳理',
    deliverable: '需求说明文档',
    dispatchPrompt: '梳理项目目标、核心功能边界和验收标准',
  },
  [WorkflowStageId.STAGE_2_PD]: {
    role: AgentRole.PRODUCT_DESIGNER,
    personName: '林工（界面设计师）',
    title: '界面与交互设计',
    deliverable: '界面设计方案',
    dispatchPrompt: '根据需求文档设计页面布局、交互流程与界面细节',
  },
  [WorkflowStageId.STAGE_3A_TECH_SPEC]: {
    role: AgentRole.TECH_LEAD,
    personName: '赵工（技术架构师）',
    title: '技术方案设计',
    deliverable: '技术实现方案',
    dispatchPrompt: '结合已确认的需求与界面稿，规划整体实现方案与数据安全边界',
  },
  [WorkflowStageId.STAGE_3B_ENGINEER]: {
    role: AgentRole.SOFTWARE_ENGINEER,
    personName: '刘工（研发工程师）',
    title: '功能开发实现',
    deliverable: '开发实现成果',
    dispatchPrompt: '按照设计方案和技术规划完成功能开发与自测',
  },
  [WorkflowStageId.STAGE_4_QA]: {
    role: AgentRole.QUALITY_ASSURANCE,
    personName: '孙工（测试工程师）',
    title: '质量测试验收',
    deliverable: '质量验收结论',
    dispatchPrompt: '对照需求目标全面核验功能体验、边界情况与安全隐患',
  },
  [WorkflowStageId.STAGE_5_DA]: {
    role: AgentRole.DATA_ANALYST,
    personName: '周工（数据分析师）',
    title: '上线效果复盘',
    deliverable: '上线复盘报告',
    dispatchPrompt: '核对核心效果指标并整理项目交付复盘结论',
  },
};

function metaForStage(stageId: string): StageRoleMeta {
  return (
    STAGE_META_MAP[stageId] ?? {
      role: AgentRole.SUPERVISOR,
      personName: '陈工（产品经理）',
      title: '团队协作',
      deliverable: '阶段成果',
      dispatchPrompt: '推进当前协作任务',
    }
  );
}

function roleLabel(role: string): string {
  switch (role) {
    case AgentRole.PRODUCT_MANAGER:
    case 'PM_AGENT':
    case AgentRole.SUPERVISOR:
    case 'SUPERVISOR_AGENT':
      return '陈工（产品经理）';
    case AgentRole.PRODUCT_DESIGNER:
    case 'PD_AGENT':
      return '林工（界面设计师）';
    case AgentRole.TECH_LEAD:
    case 'TECH_LEAD_AGENT':
      return '赵工（技术架构师）';
    case AgentRole.SOFTWARE_ENGINEER:
    case 'ENGINEER_AGENT':
      return '刘工（研发工程师）';
    case AgentRole.QUALITY_ASSURANCE:
    case 'QA_AGENT':
      return '孙工（测试工程师）';
    case AgentRole.DATA_ANALYST:
    case 'DA_AGENT':
      return '周工（数据分析师）';
    case 'HUMAN':
      return '你';
    default:
      return role;
  }
}

function stageForRole(role: string): string {
  switch (role) {
    case AgentRole.PRODUCT_MANAGER:
      return WorkflowStageId.STAGE_1_PM;
    case AgentRole.PRODUCT_DESIGNER:
      return WorkflowStageId.STAGE_2_PD;
    case AgentRole.TECH_LEAD:
      return WorkflowStageId.STAGE_3A_TECH_SPEC;
    case AgentRole.SOFTWARE_ENGINEER:
      return WorkflowStageId.STAGE_3B_ENGINEER;
    case AgentRole.QUALITY_ASSURANCE:
      return WorkflowStageId.STAGE_4_QA;
    case AgentRole.DATA_ANALYST:
      return WorkflowStageId.STAGE_5_DA;
    default:
      return WorkflowStageId.STAGE_1_PM;
  }
}

function cleanPlainChinese(raw: string): string {
  return raw
    .replace(/\[第\s*\d+\/\d+\s*轮分歧\]\s*/g, '')
    .replace(/\[?PD_AGENT\]?/g, '界面设计师林工')
    .replace(/\[?PM_AGENT\]?/g, '产品经理陈工')
    .replace(/\[?TECH_LEAD_AGENT\]?/g, '技术架构师赵工')
    .replace(/\[?ENGINEER_AGENT\]?/g, '研发工程师刘工')
    .replace(/\[?QA_AGENT\]?/g, '测试工程师孙工')
    .replace(/\[?DA_AGENT\]?/g, '数据分析师周工')
    .replace(/\[?SUPERVISOR_AGENT\]?/g, '产品经理陈工')
    .replace(/PD\s*Agent/gi, '界面设计师林工')
    .replace(/PM\s*Agent/gi, '产品经理陈工')
    .replace(/Tech\s*Lead\s*Agent/gi, '技术架构师赵工')
    .replace(/Engineer\s*Agent/gi, '研发工程师刘工')
    .replace(/QA\s*Agent/gi, '测试工程师孙工')
    .replace(/DA\s*Agent/gi, '数据分析师周工')
    .replace(/(?<![A-Za-z0-9_])PD(?![A-Za-z0-9_])/g, '设计师')
    .replace(/(?<![A-Za-z0-9_])PM(?![A-Za-z0-9_])/g, '产品经理')
    .replace(/(?<![A-Za-z0-9_])QA(?![A-Za-z0-9_])/g, '测试师')
    .replace(/(?<![A-Za-z0-9_])DA(?![A-Za-z0-9_])/g, '数据分析师')
    .replace(/(?<![A-Za-z0-9_])PRD(?![A-Za-z0-9_])/g, '需求文档')
    .replace(/UI\/UX/gi, '界面与交互')
    .replace(/(?<![A-Za-z0-9_])UI(?![A-Za-z0-9_])/g, '界面')
    .replace(/Design\s*System/gi, '现有界面规范')
    .replace(/WebGL/gi, '三维动态')
    .replace(/(?<![A-Za-z0-9_])DDL(?![A-Za-z0-9_])/g, '数据表结构')
    .replace(/OpenAPI/gi, '接口')
    .replace(/(?<![A-Za-z0-9_])API(?![A-Za-z0-9_])/g, '接口')
    .replace(/Git\s*Worktree/gi, '隔离开发环境')
    .replace(/Worktree/gi, '隔离开发环境')
    .replace(/(?<![A-Za-z0-9_])RBAC(?![A-Za-z0-9_])/g, '角色权限')
    .replace(/Scope\s*Diff/gi, '需求范围变动')
    .replace(/方案\s*A/g, '方案一')
    .replace(/方案\s*B/g, '方案二')
    .replace(/\s+/g, ' ')
    .trim();
}

function trimSnippet(text: string, maxLen = 130): string {
  const clean = cleanPlainChinese(text);
  if (clean.length <= maxLen) {
    return clean;
  }
  return `${clean.slice(0, maxLen)}…`;
}

/**
 * 产品经理中心协调节点投影器与对话记忆账本
 */
export class PmCoordinationLedger {
  private readonly chatHistoryByRun = new Map<string, PmChatMessageRecord[]>();

  /**
   * 为指定运行实例投影完整的「产品经理中心协调」工作节点时间流。
   * 全部数据均来源于真实快照、协商记录、人工裁决与实时通知，并用自然中文呈现。
   */
  public buildCoordinationNodes(params: {
    runState: WorkflowRunState;
    negotiationLogs: ReadonlyArray<NegotiationTurnRecord>;
    humanDecisions: ReadonlyArray<HumanDecisionRecord>;
    notifications: ReadonlyArray<AgentUserNotification>;
  }): ReadonlyArray<PmCoordinationNodeRecord> {
    const { runState, negotiationLogs, humanDecisions, notifications } = params;
    const rawNodes: Array<Omit<PmCoordinationNodeRecord, 'sequence'>> = [];

    const reqValues = Object.values(runState.proposal.requirementDescriptions ?? {});
    const reqReadable =
      reqValues.length > 0 ? `核心目标包括：${reqValues.slice(0, 3).join('；')}。` : '';

    // 1. 需求立项入场节点：人类 -> 产品经理
    rawNodes.push({
      nodeId: `PMN-INTAKE-${runState.runId}`,
      runId: runState.runId,
      branchId: 'branch-v1',
      stageId: WorkflowStageId.STAGE_1_PM,
      kind: 'PROPOSAL_INTAKE',
      fromRole: 'HUMAN',
      toRole: AgentRole.PRODUCT_MANAGER,
      headline: `收到新项目《${runState.proposal.title}》，陈工开始统筹拆解需求`,
      detail: cleanPlainChinese(`${runState.proposal.summary}。${reqReadable}`),
      deliverableLabel: '项目立项',
      status: 'completed',
      timestampIso: runState.createdAtIso,
    });

    // 2. 遍历全部真实快照（按创建时间正序，包含返工重做轨迹）
    const snapshots = [...runState.getAllSnapshots()].sort((a, b) =>
      a.createdAtIso.localeCompare(b.createdAtIso),
    );
    const seenBranches = new Set<string>(['branch-v1']);

    for (const snap of snapshots) {
      const meta = metaForStage(snap.stageId);
      const isPmSelf = snap.stageId === WorkflowStageId.STAGE_1_PM;
      const isNewBranch = !seenBranches.has(snap.branchId);
      if (isNewBranch) {
        seenBranches.add(snap.branchId);
      }

      if (isPmSelf) {
        rawNodes.push({
          nodeId: `PMN-PRD-${snap.snapshotId}`,
          runId: snap.runId,
          branchId: snap.branchId,
          stageId: snap.stageId,
          kind: 'RETURN',
          fromRole: AgentRole.PRODUCT_MANAGER,
          toRole: AgentRole.PRODUCT_MANAGER,
          headline: isNewBranch
            ? `陈工根据最新意见修订完成了需求说明文档`
            : `陈工梳理完成了需求说明文档，准备交给团队各成员推进`,
          detail: cleanPlainChinese(snap.artifact.summary),
          deliverableLabel: meta.deliverable,
          status:
            snap.getState() === SnapshotLifecycleState.PENDING_HUMAN_GATE
              ? 'waiting_human'
              : 'completed',
          snapshotId: snap.snapshotId,
          riskScore: snap.riskScore,
          tokensConsumed: snap.tokensConsumed,
          timestampIso: snap.createdAtIso,
        });
      } else {
        // 产品经理派单 -> 团队成员
        rawNodes.push({
          nodeId: `PMN-DISP-${snap.snapshotId}`,
          runId: snap.runId,
          branchId: snap.branchId,
          stageId: snap.stageId,
          kind: isNewBranch ? 'RELAY' : 'DISPATCH',
          fromRole: AgentRole.PRODUCT_MANAGER,
          toRole: meta.role,
          headline: isNewBranch
            ? `陈工带着最新修改意见，再次找到${meta.personName}重新调整`
            : `陈工把上游资料交给了${meta.personName}，请对方开始「${meta.title}」`,
          detail: meta.dispatchPrompt,
          deliverableLabel: `交给 ${meta.personName.split('（')[0]}`,
          status: isNewBranch ? 'feedback_loop' : 'completed',
          snapshotId: snap.snapshotId,
          timestampIso: snap.createdAtIso,
        });

        // 团队成员回传 -> 产品经理审核
        const snapState = snap.getState();
        const isPending = snapState === SnapshotLifecycleState.PENDING_HUMAN_GATE;
        const isRejected = snapState === SnapshotLifecycleState.REJECTED;
        const isAutoPassed =
          snapState === SnapshotLifecycleState.AUTO_APPROVED_LOW_RISK ||
          snapState === SnapshotLifecycleState.APPROVED;

        const conflictHint = snap.scopeDiffReport.hasUnauthorizedScopeReduction
          ? '检测到方案缩减了原始核心需求，需要你核对是否接受降级'
          : isPending && snap.riskReasons.length > 0
            ? cleanPlainChinese(snap.riskReasons.join('；'))
            : undefined;

        rawNodes.push({
          nodeId: `PMN-RET-${snap.snapshotId}`,
          runId: snap.runId,
          branchId: snap.branchId,
          stageId: snap.stageId,
          kind: isRejected ? 'FEEDBACK' : isAutoPassed ? 'REVIEW_PASS' : 'RETURN',
          fromRole: meta.role,
          toRole: AgentRole.PRODUCT_MANAGER,
          headline: isPending
            ? `${meta.personName}提交了「${meta.deliverable}」，存在待确认事项需要你把关`
            : isRejected
              ? `${meta.personName}的「${meta.deliverable}」未通过确认，已退回调整`
              : `${meta.personName}完成「${meta.deliverable}」交回陈工，陈工复核通过`,
          detail: cleanPlainChinese(snap.artifact.summary),
          conflictPoint: conflictHint,
          deliverableLabel: meta.deliverable,
          status: isPending ? 'waiting_human' : isRejected ? 'feedback_loop' : 'completed',
          snapshotId: snap.snapshotId,
          riskScore: snap.riskScore,
          tokensConsumed: snap.tokensConsumed,
          timestampIso: snap.createdAtIso,
        });
      }
    }

    // 3. 跨岗位矛盾与沟通记录（明确标注出「矛盾点」和双方主张）
    for (const turn of negotiationLogs) {
      const challenger = turn.challengerRole;
      const responder = turn.responderRole;
      const turnStageId =
        turn.topic === 'QA_REPAIR'
          ? WorkflowStageId.STAGE_4_QA
          : turn.topic === 'TECH_SPEC_REVIEW'
            ? WorkflowStageId.STAGE_3A_TECH_SPEC
            : turn.topic === 'PRD_TRACKING_ALIGNMENT'
              ? WorkflowStageId.STAGE_1_PM
              : WorkflowStageId.STAGE_2_PD;

      const cleanConflict = cleanPlainChinese(turn.challengePoint);
      const cleanResolution = cleanPlainChinese(turn.responseResolution);
      const cleanOptA = cleanPlainChinese(turn.optionAProposal);
      const cleanOptB = cleanPlainChinese(turn.optionBProposal);

      rawNodes.push({
        nodeId: `PMN-NEG-FB-${turn.negotiationId}-${turn.turnIndex}`,
        runId: turn.runId,
        branchId: turn.branchId,
        stageId: turnStageId,
        kind: 'FEEDBACK',
        fromRole: challenger,
        toRole: AgentRole.PRODUCT_MANAGER,
        headline: `${roleLabel(challenger)}向陈工提出了第 ${turn.turnIndex} 轮异议`,
        detail: cleanConflict,
        conflictPoint: cleanConflict,
        deliverableLabel: `产生分歧 · 第 ${turn.turnIndex} 轮`,
        status: 'feedback_loop',
        negotiationId: turn.negotiationId,
        timestampIso: turn.createdAtIso,
      });

      if (turn.escalatedToSupervisor) {
        rawNodes.push({
          nodeId: `PMN-NEG-ESC-${turn.negotiationId}-${turn.turnIndex}`,
          runId: turn.runId,
          branchId: turn.branchId,
          stageId: turnStageId,
          kind: 'ESCALATE',
          fromRole: AgentRole.PRODUCT_MANAGER,
          toRole: 'HUMAN',
          headline: `陈工与${roleLabel(challenger)}经过 ${turn.maxTurnsAllowed} 轮沟通仍有分歧，请你最终拍板`,
          detail: `双方已整理好两个备选方案等你选择，确认后团队会立刻按你的决定往下推进。`,
          conflictPoint: cleanConflict,
          optionALabel: cleanOptA,
          optionBLabel: cleanOptB,
          deliverableLabel: '等你审核确认',
          status: 'waiting_human',
          negotiationId: turn.negotiationId,
          timestampIso: turn.createdAtIso,
        });
      } else {
        const relayTarget = responder === AgentRole.PRODUCT_MANAGER ? challenger : responder;
        rawNodes.push({
          nodeId: `PMN-NEG-REL-${turn.negotiationId}-${turn.turnIndex}`,
          runId: turn.runId,
          branchId: turn.branchId,
          stageId: turnStageId,
          kind: 'RELAY',
          fromRole: AgentRole.PRODUCT_MANAGER,
          toRole: relayTarget,
          headline: turn.consensusReached
            ? `陈工与${roleLabel(relayTarget)}沟通达成一致，分歧已解决`
            : `陈工回应了第 ${turn.turnIndex} 轮分歧，继续和${roleLabel(relayTarget)}商讨`,
          detail: cleanResolution,
          conflictPoint: turn.consensusReached ? undefined : cleanConflict,
          deliverableLabel: turn.consensusReached ? '已达成一致' : '沟通协调中',
          status: turn.consensusReached ? 'completed' : 'feedback_loop',
          negotiationId: turn.negotiationId,
          timestampIso: turn.createdAtIso,
        });
      }
    }

    // 4. 人类真实拍板 / 调整指示（完整关联当时所选方案的具体内容，便于回看历史）
    for (const dec of humanDecisions) {
      if (dec.verdict === DecisionVerdict.AUTO_PASS_LOW_RISK) {
        continue;
      }
      const isRollback = dec.verdict === DecisionVerdict.SUPERVISOR_ROLLBACK;
      const isReject = dec.verdict === DecisionVerdict.REJECT;
      const targetMeta = metaForStage(dec.stageId);

      // 匹配同一阶段对应的协商方案记录，还原用户当时选择的具体方案内容
      const relatedTurn = [...negotiationLogs].reverse().find((t) => {
        const turnStage =
          t.topic === 'QA_REPAIR'
            ? WorkflowStageId.STAGE_4_QA
            : t.topic === 'TECH_SPEC_REVIEW'
              ? WorkflowStageId.STAGE_3A_TECH_SPEC
              : t.topic === 'PRD_TRACKING_ALIGNMENT'
                ? WorkflowStageId.STAGE_1_PM
                : WorkflowStageId.STAGE_2_PD;
        return (
          turnStage === dec.stageId && (t.branchId === dec.branchId || t.escalatedToSupervisor)
        );
      });

      const relatedSnap = snapshots.find((s) => s.snapshotId === dec.snapshotId);
      const optA = relatedTurn ? cleanPlainChinese(relatedTurn.optionAProposal) : undefined;
      const optB = relatedTurn ? cleanPlainChinese(relatedTurn.optionBProposal) : undefined;

      let chosenOptionTitle: string | undefined;
      let chosenOptionDetail: string | undefined;
      let alternativeOptionDetail: string | undefined;

      if (dec.verdict === DecisionVerdict.ARBITRATE_OPTION_A) {
        chosenOptionTitle = '已采纳 · 方案一';
        chosenOptionDetail =
          optA ?? (relatedSnap ? cleanPlainChinese(relatedSnap.artifact.summary) : undefined);
        alternativeOptionDetail = optB;
      } else if (dec.verdict === DecisionVerdict.ARBITRATE_OPTION_B) {
        chosenOptionTitle = '已采纳 · 方案二';
        chosenOptionDetail =
          optB ?? (relatedSnap ? cleanPlainChinese(relatedSnap.artifact.summary) : undefined);
        alternativeOptionDetail = optA;
      } else if (dec.verdict === DecisionVerdict.APPROVE) {
        chosenOptionTitle = '已审核通过当前方案';
        chosenOptionDetail = relatedSnap
          ? cleanPlainChinese(relatedSnap.artifact.summary)
          : `确认「${targetMeta.title}」产出内容符合预期，放行进入下一环节`;
      } else if (isReject) {
        chosenOptionTitle = '已退回要求重新调整';
        chosenOptionDetail = cleanPlainChinese(dec.comment);
      } else if (isRollback) {
        chosenOptionTitle = '已安排重新调整方案';
        chosenOptionDetail = cleanPlainChinese(dec.comment);
      }

      const verdictText =
        dec.verdict === DecisionVerdict.ARBITRATE_OPTION_A
          ? '采纳方案一'
          : dec.verdict === DecisionVerdict.ARBITRATE_OPTION_B
            ? '采纳方案二'
            : dec.verdict === DecisionVerdict.APPROVE
              ? '确认通过'
              : '退回调整';
      rawNodes.push({
        nodeId: `PMN-DEC-${dec.decisionId}`,
        runId: dec.runId,
        branchId: dec.branchId,
        stageId: dec.stageId,
        kind: isRollback ? 'RELAY' : 'HUMAN_DECISION',
        fromRole: isRollback ? AgentRole.PRODUCT_MANAGER : 'HUMAN',
        toRole: isRollback ? targetMeta.role : AgentRole.PRODUCT_MANAGER,
        headline: isRollback
          ? `陈工收到你的修改意见，已转达给${targetMeta.personName}重新调整`
          : isReject
            ? `你退回了「${targetMeta.title}」的方案，陈工正在安排重新修改`
            : `你已确认「${targetMeta.title}」（${verdictText}），陈工继续安排下一步`,
        detail: chosenOptionDetail ?? cleanPlainChinese(dec.comment),
        conflictPoint: relatedTurn ? cleanPlainChinese(relatedTurn.challengePoint) : undefined,
        optionALabel: optA,
        optionBLabel: optB,
        chosenOptionTitle,
        chosenOptionDetail,
        alternativeOptionDetail,
        userComment: cleanPlainChinese(dec.comment),
        deliverableLabel: isRollback ? '安排返工调整' : `已确认 · ${verdictText}`,
        status: isRollback || isReject ? 'feedback_loop' : 'completed',
        snapshotId: dec.snapshotId !== 'ROOT' ? dec.snapshotId : undefined,
        timestampIso: dec.createdAtIso,
      });
    }

    // 5. 若存在未解决的待审核事项，确保末尾有清晰的等待确认节点
    const unresolvedPending = notifications.filter((n) => n.requiresHumanAction && !n.isResolved());
    for (const notif of unresolvedPending) {
      const alreadyEscalated = rawNodes.some(
        (n) =>
          n.kind === 'ESCALATE' && n.stageId === notif.stageId && n.branchId === notif.branchId,
      );
      if (!alreadyEscalated) {
        rawNodes.push({
          nodeId: `PMN-WAIT-${notif.notificationId}`,
          runId: notif.runId,
          branchId: notif.branchId,
          stageId: notif.stageId,
          kind: 'ESCALATE',
          fromRole: AgentRole.PRODUCT_MANAGER,
          toRole: 'HUMAN',
          headline: `陈工汇总了「${metaForStage(notif.stageId).title}」的审核要点，等你确认后继续推进`,
          detail: trimSnippet(notif.message, 160),
          conflictPoint: trimSnippet(notif.message, 120),
          deliverableLabel: '等你审核确认',
          status: 'waiting_human',
          snapshotId: notif.relatedSnapshotId.startsWith('RETRY:')
            ? undefined
            : notif.relatedSnapshotId,
          timestampIso: notif.createdAtIso,
        });
      }
    }

    // 稳定时间序排列：立项节点始终固定为第 1 步，其余节点按时间戳升序（相同时间戳保持逻辑因果）
    const [intakeNode, ...restNodes] = rawNodes;
    const indexed = restNodes.map((item, idx) => ({ item, idx }));
    indexed.sort((a, b) => {
      const cmp = a.item.timestampIso.localeCompare(b.item.timestampIso);
      return cmp !== 0 ? cmp : a.idx - b.idx;
    });

    const ordered = intakeNode ? [intakeNode, ...indexed.map(({ item }) => item)] : [];
    return ordered.map((item, seq) => ({
      ...item,
      sequence: seq + 1,
    }));
  }

  public getChatHistory(runId: string): ReadonlyArray<PmChatMessageRecord> {
    return [...(this.chatHistoryByRun.get(runId) ?? [])];
  }

  public appendChatMessage(message: PmChatMessageRecord): void {
    const list = this.chatHistoryByRun.get(message.runId) ?? [];
    list.push(message);
    if (list.length > 60) {
      list.splice(0, list.length - 60);
    }
    this.chatHistoryByRun.set(message.runId, list);
  }

  /**
   * 构造产品经理全量上下文摘要（供在线 LLM 或离线上下文问答引擎使用）
   */
  public buildPmContextBrief(params: {
    runState: WorkflowRunState;
    nodes: ReadonlyArray<PmCoordinationNodeRecord>;
    negotiationLogs: ReadonlyArray<NegotiationTurnRecord>;
    notifications: ReadonlyArray<AgentUserNotification>;
    sandboxFiles: ReadonlyArray<{ readonly relativePath: string; readonly sizeBytes: number }>;
  }): string {
    const { runState, nodes, negotiationLogs, notifications, sandboxFiles } = params;
    const activeSnapshots = runState.getActiveBranchSnapshots();
    const pendingNotifs = notifications.filter((n) => n.requiresHumanAction && !n.isResolved());

    const lines: string[] = [
      `项目名称：${runState.proposal.title}`,
      `项目目标：${cleanPlainChinese(runState.proposal.summary)}`,
      `当前进展：已完成 ${activeSnapshots.length}/${runState.getStagePipeline().length} 个环节`,
      ...activeSnapshots.map(
        (s) =>
          `- [${metaForStage(s.stageId).personName}] ${metaForStage(s.stageId).deliverable}：${cleanPlainChinese(s.artifact.summary)}`,
      ),
    ];

    if (negotiationLogs.length > 0) {
      lines.push(`团队分歧与沟通记录（共 ${negotiationLogs.length} 轮）：`);
      for (const turn of negotiationLogs.slice(-6)) {
        lines.push(
          `- 第${turn.turnIndex}轮 ${roleLabel(turn.challengerRole)}提出矛盾点：${trimSnippet(turn.challengePoint, 90)} ｜ 陈工回应：${trimSnippet(turn.responseResolution, 90)}`,
        );
      }
    }

    if (pendingNotifs.length > 0) {
      lines.push(`当前等待人类审核确认（${pendingNotifs.length} 项）：`);
      for (const n of pendingNotifs) {
        lines.push(`- ${metaForStage(n.stageId).title}：${trimSnippet(n.message, 110)}`);
      }
    }

    if (sandboxFiles.length > 0) {
      lines.push(`工程师已完成 ${sandboxFiles.length} 个功能代码文件的开发。`);
    }

    lines.push(`产品经理记录的协作节点总数：${nodes.length} 条。`);
    return lines.join('\n');
  }

  /**
   * 离线/兜底场景下的拟人化全上下文回答器：全自然中文回答进度、矛盾点、方案与成员成果。
   */
  public buildGroundedOfflineReply(params: {
    question: string;
    runState: WorkflowRunState;
    nodes: ReadonlyArray<PmCoordinationNodeRecord>;
    negotiationLogs: ReadonlyArray<NegotiationTurnRecord>;
    humanDecisions: ReadonlyArray<HumanDecisionRecord>;
    notifications: ReadonlyArray<AgentUserNotification>;
    sandboxFiles: ReadonlyArray<{ readonly relativePath: string; readonly sizeBytes: number }>;
  }): {
    readonly replyText: string;
    readonly referencedNodeIds: ReadonlyArray<string>;
    readonly referencedStageId?: string;
  } {
    const {
      question,
      runState,
      nodes,
      negotiationLogs,
      humanDecisions,
      notifications,
      sandboxFiles,
    } = params;
    const q = question.trim();
    const lower = q.toLowerCase();
    const activeSnapshots = runState.getActiveBranchSnapshots();
    const pendingNotifs = notifications.filter((n) => n.requiresHumanAction && !n.isResolved());
    const currentStageId = runState.getCurrentStageId();

    const findSnap = (stageId: WorkflowStageId): StageSnapshotMemento | undefined =>
      activeSnapshots.find((s) => s.stageId === stageId);

    // 1. 询问矛盾 / 分歧 / 问题 / 卡点 / 需要我确认什么
    if (
      q.includes('矛盾') ||
      q.includes('分歧') ||
      q.includes('问题') ||
      q.includes('卡') ||
      q.includes('确认') ||
      q.includes('审核') ||
      q.includes('为什么') ||
      q.includes('冲突') ||
      q.includes('拍板')
    ) {
      const latestTurn = negotiationLogs[negotiationLogs.length - 1];
      const latestPending = pendingNotifs[0];
      const parts: string[] = [];
      if (latestTurn) {
        parts.push(
          `我和${roleLabel(latestTurn.challengerRole)}沟通了 ${negotiationLogs.length} 轮，核心情况如下：`,
        );
        parts.push(`• ⚡ 矛盾点：${cleanPlainChinese(latestTurn.challengePoint)}`);
        parts.push(`• 我的沟通意见：${cleanPlainChinese(latestTurn.responseResolution)}`);
        if (latestTurn.escalatedToSupervisor) {
          parts.push(
            `• ✋ 需要你审核并二选一：\n  1）${cleanPlainChinese(latestTurn.optionAProposal)}\n  2）${cleanPlainChinese(latestTurn.optionBProposal)}`,
          );
        }
      } else if (latestPending) {
        parts.push(
          `目前停在「${metaForStage(latestPending.stageId).title}」等你审核确认：${trimSnippet(latestPending.message, 130)}`,
        );
      }
      if (latestPending) {
        parts.push(
          `你可以直接点击左侧的确认按钮，或者直接对我说「采纳方案一通过」或「让设计师把弹窗改成侧边抽屉重新设计」。`,
        );
      }
      if (parts.length === 0) {
        parts.push(`目前《${runState.proposal.title}》团队协作很顺畅，没有未解决的矛盾分歧。`);
      }
      const refIds = nodes
        .filter((n) => n.kind === 'FEEDBACK' || n.kind === 'ESCALATE' || n.kind === 'RELAY')
        .slice(-3)
        .map((n) => n.nodeId);
      return {
        replyText: parts.join('\n'),
        referencedNodeIds: refIds,
        referencedStageId: latestPending?.stageId ?? currentStageId ?? undefined,
      };
    }

    // 2. 询问特定成员的成果
    const roleQueries: Array<{ keys: string[]; stageId: WorkflowStageId }> = [
      { keys: ['pd', '设计', '林工', '界面', '交互'], stageId: WorkflowStageId.STAGE_2_PD },
      {
        keys: ['架构', '赵工', '技术方案', '表结构', '接口'],
        stageId: WorkflowStageId.STAGE_3A_TECH_SPEC,
      },
      {
        keys: ['工程', '研发', '开发', '刘工', '代码', '源码'],
        stageId: WorkflowStageId.STAGE_3B_ENGINEER,
      },
      { keys: ['qa', '测试', '孙工', '安全', '验收', '质量'], stageId: WorkflowStageId.STAGE_4_QA },
      { keys: ['da', '数据', '周工', '复盘', '指标'], stageId: WorkflowStageId.STAGE_5_DA },
      { keys: ['需求', '文档'], stageId: WorkflowStageId.STAGE_1_PM },
    ];

    for (const rq of roleQueries) {
      if (rq.keys.some((k) => lower.includes(k))) {
        const meta = metaForStage(rq.stageId);
        const snap = findSnap(rq.stageId);
        const stageNodes = nodes.filter((n) => n.stageId === rq.stageId).slice(-3);
        if (!snap) {
          return {
            replyText: `我还没把任务交给${meta.personName}。目前正推进到「${currentStageId ? metaForStage(currentStageId).title : '收尾'}」，等前面确认完我就会马上交接给对方。`,
            referencedNodeIds: nodes.slice(-2).map((n) => n.nodeId),
            referencedStageId: rq.stageId,
          };
        }
        const extraFiles =
          rq.stageId === WorkflowStageId.STAGE_3B_ENGINEER && sandboxFiles.length > 0
            ? `\n• 开发进度：已完成 ${sandboxFiles.length} 个功能代码文件并跑完自测`
            : '';
        const rationale = snap.artifact.agentRationale
          ? `\n• 对方的考虑思路：${cleanPlainChinese(snap.artifact.agentRationale)}`
          : '';
        return {
          replyText: `这是${meta.personName}刚交回给我的「${meta.deliverable}」要点：\n• 完成内容：${cleanPlainChinese(snap.artifact.summary)}${rationale}${extraFiles}\n\n如果有想改的地方直接告诉我，我去和对方沟通调整。`,
          referencedNodeIds: stageNodes.map((n) => n.nodeId),
          referencedStageId: rq.stageId,
        };
      }
    }

    // 3. 询问全盘进度 / 总结
    const completedNames = activeSnapshots.map((s) => metaForStage(s.stageId).personName);
    const pendingLine =
      pendingNotifs.length > 0
        ? `目前停在「${metaForStage(pendingNotifs[0].stageId).title}」等你审核确认。`
        : runState.getStatus() === 'COMPLETED'
          ? '团队已经全部交付验收完成啦！'
          : `正在推进「${currentStageId ? metaForStage(currentStageId).title : '收尾'}」。`;

    const conflictCount = negotiationLogs.length;
    const conflictSummary =
      conflictCount > 0 ? `期间团队就方案可行性沟通了 ${conflictCount} 轮分歧。` : '';

    const humanCount = humanDecisions.filter(
      (d) => d.verdict !== DecisionVerdict.AUTO_PASS_LOW_RISK,
    ).length;
    const decisionNote = humanCount > 0 ? `已落实你的 ${humanCount} 次确认/调整。` : '';

    return {
      replyText: `《${runState.proposal.title}》的全部沟通我都记着（共 ${nodes.length} 条协作交流）：\n• 已参与推进：${completedNames.length > 0 ? completedNames.join(' → ') : '正在启动'}\n• 当前状态：${pendingLine}${conflictSummary}${decisionNote}\n\n你可以直接问我「现在有什么矛盾点？」「需要我确认什么？」，或者直接说「让设计师把弹窗改成侧边抽屉重新设计」。`,
      referencedNodeIds: nodes.slice(-3).map((n) => n.nodeId),
      referencedStageId: currentStageId ?? stageForRole(AgentRole.PRODUCT_MANAGER),
    };
  }
}
