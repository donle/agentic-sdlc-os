/**
 * @file agentPersona.ts
 * @description 暖光多角色协同工作室成员档案：
 * 全中文自然职衔、统一手绘工作室插画、生活化待机与工作态描述（无英文角色代号）。
 */

import type { DeskCraft } from '../../kit/World.tsx';
import type { AgentProfileDto, WorkflowBlueprintDto } from '../types.ts';
import { registerDynamicStageAndRoleLabels } from './plainLanguage.ts';

const DYNAMIC_PERSONAS = new Map<string, AgentPersona>();

const STUDIO_AVATAR_POOL: ReadonlyArray<string> = [
  '/assets/agents/pm-studio.jpg',
  '/assets/agents/pd-studio.jpg',
  '/assets/agents/tech-lead-studio.jpg',
  '/assets/agents/engineer-studio.jpg',
  '/assets/agents/qa-studio.jpg',
  '/assets/agents/da-studio.jpg',
];

function avatarFromSeed(seed: string): string {
  if (seed.includes('research') || seed.includes('INTEL')) {
    return '/assets/agents/da-studio.jpg';
  }
  if (seed.includes('strateg') || seed.includes('PROPOSAL') || seed.includes('STRATEGY')) {
    return '/assets/agents/tech-lead-studio.jpg';
  }
  if (seed.includes('creat') || seed.includes('EXECUTION')) {
    return '/assets/agents/pd-studio.jpg';
  }
  if (seed.includes('review') || seed.includes('REVIEW')) {
    return '/assets/agents/qa-studio.jpg';
  }
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 997;
  }
  return STUDIO_AVATAR_POOL[hash % STUDIO_AVATAR_POOL.length];
}

/**
 * Phase 6：用后端下发的自定义 AgentProfile 与 WorkflowBlueprint 动态注册角色名片，
 * 使自定义岗位与 Agent 在画布与抽屉中展示真实名称、职责与配色，彻底去 6 角色硬编码。
 */
export function syncDynamicPersonas(
  profiles?: ReadonlyArray<AgentProfileDto>,
  blueprint?: WorkflowBlueprintDto | null,
): void {
  DYNAMIC_PERSONAS.clear();
  const profileById = new Map((profiles ?? []).map((p) => [p.agentId, p]));
  const dynStages: Record<string, string> = {};
  const dynRoles: Record<string, string> = {};

  for (const p of profiles ?? []) {
    const accent = p.avatar?.accentColor || '#0284c7';
    const personName = p.avatar?.personName || p.name;
    const roleTitle = p.avatar?.roleTitle || p.description;
    dynRoles[p.agentId] = personName === p.name ? p.name : `${personName}（${p.name}）`;
    const persona: AgentPersona = {
      role: p.agentId,
      codename: p.name,
      personName,
      roleTitle,
      avatarSrc: avatarFromSeed(p.agentId),
      accentColor: accent,
      softBg: 'rgba(2, 132, 199, 0.11)',
      deskTint: '#f0f9ff',
      propEmoji: p.avatar?.emoji || '🤖',
      craft: 'ledger',
      doingLine: `正在执行${p.name}任务`,
      didLine: `已完成${p.name}交付`,
      clashLine: '提出风险或可行性异议',
      paperLabel: p.name.slice(0, 4),
      idleActivity: `${p.name} 待命中 ${p.avatar?.emoji || '🤖'}`,
      workingActivity: `正在调用知识库与工具推进任务`,
      handoffLabel: `${p.name}结论`,
      catchphrase: p.description || `我是 ${p.name}，已就绪接收工作流分工。`,
    };
    DYNAMIC_PERSONAS.set(p.agentId, persona);
  }

  const builtinRoleByStage: Record<string, string> = {
    STAGE_1_PM: 'PM_AGENT',
    STAGE_2_PD: 'PD_AGENT',
    STAGE_3A_TECH_SPEC: 'TECH_LEAD_AGENT',
    STAGE_3B_ENGINEER: 'ENGINEER_AGENT',
    STAGE_4_QA: 'QA_AGENT',
    STAGE_5_DA: 'DA_AGENT',
  };
  for (const node of blueprint?.nodes ?? []) {
    dynStages[node.nodeId] = node.slotName;
    const bound = node.boundAgentId ? profileById.get(node.boundAgentId) : undefined;
    const builtinStageRole = builtinRoleByStage[node.nodeId];
    if (bound && DYNAMIC_PERSONAS.has(bound.agentId)) {
      const base = DYNAMIC_PERSONAS.get(bound.agentId)!;
      DYNAMIC_PERSONAS.set(node.nodeId, {
        ...base,
        stageId: node.nodeId,
        codename: node.slotName,
        paperLabel: node.slotName.slice(0, 4),
      });
    } else if (
      !(builtinStageRole && AGENT_PERSONAS[builtinStageRole]) &&
      !AGENT_PERSONAS[node.nodeId]
    ) {
      DYNAMIC_PERSONAS.set(node.nodeId, {
        role: node.nodeId,
        stageId: node.nodeId,
        codename: node.slotName,
        personName: node.slotName || '待装配空位',
        roleTitle: node.responsibilityPrompt.slice(0, 28) || node.slotName,
        avatarSrc: avatarFromSeed(node.nodeId),
        accentColor: '#64748b',
        softBg: 'rgba(100, 116, 139, 0.12)',
        deskTint: '#f1f5f9',
        propEmoji: '🧩',
        craft: 'ledger',
        doingLine: `正在推进${node.slotName}`,
        didLine: `已完成${node.slotName}`,
        clashLine: '发现待确认问题',
        paperLabel: node.slotName.slice(0, 4),
        idleActivity: '空位等待装配 Agent 🧩',
        workingActivity: `推进 ${node.slotName}`,
        handoffLabel: `${node.slotName}成果`,
        catchphrase: node.responsibilityPrompt || '等待装配专职 Agent',
      });
    }
  }

  registerDynamicStageAndRoleLabels(dynStages, dynRoles);
}

export type AgentMood =
  | 'idle'
  | 'thinking'
  | 'working'
  | 'cache'
  | 'talking'
  | 'retrying'
  | 'waiting'
  | 'celebrating'
  | 'alert'
  | 'archived';

export interface AgentPersona {
  readonly role: string;
  readonly stageId?: string;
  readonly codename: string;
  readonly personName: string;
  readonly roleTitle: string;
  readonly avatarSrc: string;
  readonly accentColor: string;
  readonly softBg: string;
  readonly deskTint: string;
  readonly propEmoji: string;
  readonly craft: DeskCraft;
  /** 接到任务后正在做的那一件事（现在时，短句）。 */
  readonly doingLine: string;
  /** 做完之后的那一件事（过去时，短句）。 */
  readonly didLine: string;
  /** 起争执时这一岗具体在争什么。 */
  readonly clashLine: string;
  readonly idleActivity: string;
  readonly workingActivity: string;
  readonly handoffLabel: string;
  /** 桌上那张纸的短称呼，两到三字。 */
  readonly paperLabel: string;
  readonly catchphrase: string;
}

export const AGENT_PERSONAS: Record<string, AgentPersona> = {
  SUPERVISOR_AGENT: {
    role: 'SUPERVISOR_AGENT',
    stageId: 'STAGE_1_PM',
    codename: '产品经理',
    personName: '陈工',
    roleTitle: '项目统筹与全流程协调',
    avatarSrc: '/assets/agents/pm-studio.jpg',
    accentColor: '#d97706',
    softBg: 'rgba(217, 119, 6, 0.12)',
    deskTint: '#fef3e2',
    propEmoji: '📒',
    craft: 'ledger',
    doingLine: '梳理需求和边界',
    didLine: '理清了需求和边界',
    clashLine: '对需求边界提出异议',
    paperLabel: '需求',
    idleActivity: '泡着美式整理需求清单 ☕',
    workingActivity: '正在统筹派单与同步进展 📒',
    handoffLabel: '需求与调整说明',
    catchphrase: '大家每次沟通和分歧我都记在本子里了，想了解什么直接问我就行～',
  },
  PM_AGENT: {
    role: 'PM_AGENT',
    stageId: 'STAGE_1_PM',
    codename: '产品经理',
    personName: '陈工',
    roleTitle: '项目统筹与需求负责',
    avatarSrc: '/assets/agents/pm-studio.jpg',
    accentColor: '#d97706',
    softBg: 'rgba(217, 119, 6, 0.12)',
    deskTint: '#fef3e2',
    propEmoji: '📋',
    craft: 'ledger',
    doingLine: '梳理需求和边界',
    didLine: '理清了需求和边界',
    clashLine: '对需求边界提出异议',
    paperLabel: '需求',
    idleActivity: '在白板前梳理优先级 📋',
    workingActivity: '整理需求文档与验收目标 ✍️',
    handoffLabel: '需求文档',
    catchphrase: '我先把需求目标和边界理清楚，再依次交给团队推进！',
  },
  PD_AGENT: {
    role: 'PD_AGENT',
    stageId: 'STAGE_2_PD',
    codename: '界面设计师',
    personName: '林工',
    roleTitle: '交互与界面体验设计',
    avatarSrc: '/assets/agents/pd-studio.jpg',
    accentColor: '#e11d48',
    softBg: 'rgba(225, 29, 72, 0.11)',
    deskTint: '#fce7f3',
    propEmoji: '🎨',
    craft: 'sketch',
    doingLine: '画页面和交互',
    didLine: '画出了页面和交互',
    clashLine: '觉得界面和需求对不上',
    paperLabel: '界面稿',
    idleActivity: '翻配色卡、逛灵感画册 🎨',
    workingActivity: '绘制页面布局与交互方案 ✏️',
    handoffLabel: '界面设计方案',
    catchphrase: '收到需求文档啦，每个操作细节和体验边界我都会把好关～',
  },
  TECH_LEAD_AGENT: {
    role: 'TECH_LEAD_AGENT',
    stageId: 'STAGE_3A_TECH_SPEC',
    codename: '技术架构师',
    personName: '赵工',
    roleTitle: '技术方案与数据规划',
    avatarSrc: '/assets/agents/tech-lead-studio.jpg',
    accentColor: '#0284c7',
    softBg: 'rgba(2, 132, 199, 0.11)',
    deskTint: '#e0f2fe',
    propEmoji: '🏛️',
    craft: 'blueprint',
    doingLine: '定实现路径',
    didLine: '定好了实现路径',
    clashLine: '觉得方案和设计对不上',
    paperLabel: '方案',
    idleActivity: '喝清茶画系统方案草图 🍵',
    workingActivity: '评估技术实现路径与风险 📐',
    handoffLabel: '技术实现方案',
    catchphrase: '先把技术难点和数据安全边界定稳，后面开发就不会返工。',
  },
  ENGINEER_AGENT: {
    role: 'ENGINEER_AGENT',
    stageId: 'STAGE_3B_ENGINEER',
    codename: '研发工程师',
    personName: '刘工',
    roleTitle: '功能开发与自测实现',
    avatarSrc: '/assets/agents/engineer-studio.jpg',
    accentColor: '#059669',
    softBg: 'rgba(5, 150, 105, 0.12)',
    deskTint: '#dcfce7',
    propEmoji: '💻',
    craft: 'code',
    doingLine: '写功能并自测',
    didLine: '写完了功能并自测',
    clashLine: '觉得实现和方案对不上',
    paperLabel: '代码',
    idleActivity: '戴着耳机喝手冲待命中 ☕',
    workingActivity: '专注编写功能代码与自测 ⚡',
    handoffLabel: '开发实现成果',
    catchphrase: '设计稿和方案明确后我就马上动工，遇到问题会第一时间反馈给陈工！',
  },
  QA_AGENT: {
    role: 'QA_AGENT',
    stageId: 'STAGE_4_QA',
    codename: '测试工程师',
    personName: '孙工',
    roleTitle: '质量测试与安全把关',
    avatarSrc: '/assets/agents/qa-studio.jpg',
    accentColor: '#ca8a04',
    softBg: 'rgba(202, 138, 4, 0.12)',
    deskTint: '#fef3c7',
    propEmoji: '🛡️',
    craft: 'check',
    doingLine: '验质量和隐患',
    didLine: '验完了质量和隐患',
    clashLine: '验出一处过不了',
    paperLabel: '验收',
    idleActivity: '整理验收检查清单 🔍',
    workingActivity: '逐项核验功能质量与隐患 🛡️',
    handoffLabel: '质量验收结论',
    catchphrase: '发现任何体验问题或隐患，我都会立刻报给陈工协调修复！',
  },
  DA_AGENT: {
    role: 'DA_AGENT',
    stageId: 'STAGE_5_DA',
    codename: '数据分析师',
    personName: '周工',
    roleTitle: '效果追踪与上线复盘',
    avatarSrc: '/assets/agents/da-studio.jpg',
    accentColor: '#7c3aed',
    softBg: 'rgba(124, 58, 237, 0.11)',
    deskTint: '#ede9fe',
    propEmoji: '📊',
    craft: 'chart',
    doingLine: '整理上线效果',
    didLine: '汇总了上线效果',
    clashLine: '觉得效果和预期对不上',
    paperLabel: '复盘',
    idleActivity: '泡果茶看历史效果曲线 📈',
    workingActivity: '整理上线指标与复盘结论 📊',
    handoffLabel: '上线复盘报告',
    catchphrase: '用真实上线效果说话，帮团队看清这次改动带来的价值。',
  },
};

const STAGE_TO_ROLE: Record<string, string> = {
  STAGE_0_INITIATION: 'PM_AGENT',
  STAGE_1_PM: 'PM_AGENT',
  STAGE_2_PD: 'PD_AGENT',
  STAGE_3A_TECH_SPEC: 'TECH_LEAD_AGENT',
  STAGE_3B_ENGINEER: 'ENGINEER_AGENT',
  STAGE_4_QA: 'QA_AGENT',
  STAGE_5_DA: 'DA_AGENT',
};

export function personaFor(roleOrStage?: string | null): AgentPersona {
  if (!roleOrStage) {
    return AGENT_PERSONAS.PM_AGENT;
  }
  const normalized = roleOrStage.trim();
  const dynamic = DYNAMIC_PERSONAS.get(normalized);
  if (dynamic) {
    return dynamic;
  }
  if (AGENT_PERSONAS[normalized]) {
    return AGENT_PERSONAS[normalized];
  }
  const mappedRole = STAGE_TO_ROLE[normalized];
  if (mappedRole && AGENT_PERSONAS[mappedRole]) {
    return AGENT_PERSONAS[mappedRole];
  }
  const upper = normalized.toUpperCase();
  if (upper.includes('PD')) {
    return AGENT_PERSONAS.PD_AGENT;
  }
  if (upper.includes('TECH') || upper.includes('3A')) {
    return AGENT_PERSONAS.TECH_LEAD_AGENT;
  }
  if (upper.includes('ENG') || upper.includes('3B')) {
    return AGENT_PERSONAS.ENGINEER_AGENT;
  }
  if (upper.includes('QA')) {
    return AGENT_PERSONAS.QA_AGENT;
  }
  if (upper.includes('DA')) {
    return AGENT_PERSONAS.DA_AGENT;
  }
  return AGENT_PERSONAS.PM_AGENT;
}

export function moodFromState(state?: string | null): AgentMood {
  switch (state) {
    case 'RECOGNIZING_INTENT':
      return 'thinking';
    case 'EXECUTING':
      return 'working';
    case 'CACHE_HIT':
      return 'cache';
    case 'NEGOTIATING':
      return 'talking';
    case 'RETRYING':
      return 'retrying';
    case 'PENDING_HUMAN_GATE':
      return 'waiting';
    case 'APPROVED':
    case 'AUTO_APPROVED_LOW_RISK':
      return 'celebrating';
    case 'REJECTED':
      return 'alert';
    case 'SUPERSEDED':
      return 'archived';
    default:
      return 'idle';
  }
}

export interface TalkFace {
  readonly name: string;
  readonly emoji: string;
  readonly accent: string;
  readonly wash: string;
}

export function talkFace(role: string): TalkFace {
  if (role === 'HUMAN') {
    return { name: '你', emoji: '👤', accent: '#44403c', wash: '#f4f4f5' };
  }
  const person = personaFor(role);
  return {
    name: person.personName,
    emoji: person.propEmoji,
    accent: person.accentColor,
    wash: person.deskTint,
  };
}

export function moodActionCue(mood: AgentMood, customHeadline?: string): string {
  if (customHeadline) {
    return customHeadline;
  }
  switch (mood) {
    case 'thinking':
      return '正在仔细阅读资料…';
    case 'working':
      return '正在准备方案中…';
    case 'cache':
      return '参考了历史成熟方案 ✨';
    case 'talking':
      return '正在与产品经理沟通方案 💬';
    case 'retrying':
      return '正在根据反馈调整中 🔄';
    case 'waiting':
      return '已提交方案，等你审核确认 ✋';
    case 'celebrating':
      return '本环节已确认通过 ✓';
    case 'alert':
      return '已退回修改，准备重新沟通';
    case 'archived':
      return '旧方案已归档留痕';
    default:
      return '在工位轻松待命中 ☕';
  }
}
