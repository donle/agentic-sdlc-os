/**
 * @file studioStory.ts
 * @description 首页「讲故事」用的轻量数据翻译层：
 * - 把一串工作流环节翻译成「谁 · 干什么 · 现在到哪一步」的短句；
 * - 把后端的方案长文本拆成「推荐人 / 一句话主张 / 代价标签」，供可视化方案卡使用；
 * - 只做纯展示派生，不改变任何业务数据与裁决行为。
 */

import { humanizeText } from './plainLanguage.ts';

/** 每个环节用三个字说清楚这一棒在做什么（非工程师也能一眼看懂）。 */
export function stageDutyShort(stageId: string, fallback: string): string {
  switch (stageId) {
    case 'STAGE_0_INITIATION':
      return '定目标';
    case 'STAGE_1_PM':
      return '理需求';
    case 'STAGE_2_PD':
      return '画界面';
    case 'STAGE_3A_TECH_SPEC':
      return '定方案';
    case 'STAGE_3B_ENGINEER':
      return '写代码';
    case 'STAGE_4_QA':
      return '做验收';
    case 'STAGE_5_DA':
      return '看效果';
    default:
      return fallback.slice(0, 4) || '推进中';
  }
}

/** 环节在「今天是第几站」里的状态。 */
export type RelayStopState = 'done' | 'waiting' | 'working' | 'queued';

export interface RelayStopView {
  readonly stageId: string;
  readonly index: number;
  readonly state: RelayStopState;
  readonly stateLabel: string;
}

const RELAY_STATE_LABEL: Readonly<Record<RelayStopState, string>> = {
  done: '已交卷',
  waiting: '等你点头',
  working: '正在做',
  queued: '排队中',
};

export function relayStateLabel(state: RelayStopState): string {
  return RELAY_STATE_LABEL[state];
}

export interface OptionCardModel {
  /** 「方案一」这类序号标签。 */
  readonly planLabel: string;
  /** 推荐这件事的人，例如「设计师」；没有就为空串。 */
  readonly recommender: string;
  /** 一句话主张（已去掉序号与猜测性长句）。 */
  readonly headline: string;
  /** 「零额外工期」「符合现有界面规范」这类短标签。 */
  readonly notes: ReadonlyArray<string>;
  /** 从文本里识别出的工期代价，例如「多 2 人日」；没有则为空串。 */
  readonly costLabel: string;
  /** 视觉色板：0 偏「稳」，1 偏「完整」。 */
  readonly tone: 'sage' | 'sky';
}

const CN_NUMERALS: Readonly<Record<string, string>> = {
  '1': '一',
  '2': '二',
  '3': '三',
  '4': '四',
  A: '一',
  B: '二',
  C: '三',
  D: '四',
};

function splitNotes(tail: string): string[] {
  return tail
    .split(/[，,、；;]/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .slice(0, 3);
}

function detectCost(notes: ReadonlyArray<string>, headline: string): string {
  const pool = `${notes.join(' ')} ${headline}`;
  if (/零额外工期|不增加工期|无额外工期|不占工期|不加工期/.test(pool)) {
    return '不加工期';
  }
  const days = pool.match(/(\d+(?:\.\d+)?)\s*人日/);
  if (days) {
    return `多 ${days[1]} 人日`;
  }
  const workdays = pool.match(/(\d+(?:\.\d+)?)\s*(?:个)?工作日/);
  if (workdays) {
    return `多 ${workdays[1]} 个工作日`;
  }
  if (/需前端架构师协审|需架构师协审|需评审/.test(pool)) {
    return '需先评审';
  }
  return '';
}

/**
 * 把「方案 A（设计师 推荐）：采用……（零额外工期，符合现有界面规范）」这类长文本
 * 拆成适合方案卡片的短结构。解析失败时退化为截断的原文，信息不丢。
 */
export function readOptionCard(raw: string, index: number): OptionCardModel {
  const clean = humanizeText(raw).replace(/\s+/g, ' ').trim();
  const tone: OptionCardModel['tone'] = index % 2 === 0 ? 'sage' : 'sky';
  const withNote = clean.match(
    /^方案\s*([一二三四1-4A-D])?\s*[（(]([^）)]*)[）)]\s*[：:]\s*([\s\S]*)$/,
  );
  const plainPlan = clean.match(/^方案\s*([一二三四1-4A-D])?\s*[：:]\s*([\s\S]*)$/);

  let planKey = '';
  let recommender = '';
  let body = clean;
  if (withNote) {
    planKey = withNote[1] ?? '';
    recommender = withNote[2].replace(/推荐/g, '').replace(/建议/g, '').replace(/\s+/g, '').trim();
    if (recommender.length > 6 || recommender.includes('方案')) {
      recommender = '';
    }
    body = withNote[3].trim();
  } else if (plainPlan) {
    planKey = plainPlan[1] ?? '';
    body = plainPlan[2].trim();
  }

  let headline = body;
  let notes: string[] = [];
  const tail = body.match(/^([\s\S]*?)[（(]([^）)]*)[）)]\s*$/);
  if (tail && tail[1].trim()) {
    headline = tail[1].trim();
    notes = splitNotes(tail[2]);
  }
  headline = headline.replace(/[。；;]\s*$/, '').trim();

  const numeral = planKey ? (CN_NUMERALS[planKey] ?? planKey) : String(index + 1);
  return {
    planLabel: `方案${numeral}`,
    recommender,
    headline,
    notes,
    costLabel: detectCost(notes, headline),
    tone,
  };
}

/**
 * 把后端的风险原因翻成一句「会影响到什么」的短标签：
 * 不展示 DDL / Schema / RBAC 这类工程术语，只保留普通人关心的后果。
 */
export function plainRiskReason(raw: string): string {
  const text = humanizeText(raw).replace(/\s+/g, ' ').trim();
  if (!text) {
    return '';
  }
  if (/强制人工|人工签核|签核|门禁|人工审核/.test(text)) {
    return '上线前需要你签字确认';
  }
  if (/数据表|数据库|DDL|Schema|迁移|字段/i.test(text)) {
    return '会改动数据表结构';
  }
  if (/权限|支付|安全|鉴权|敏感/i.test(text)) {
    return '涉及权限/支付等敏感部分';
  }
  if (/接口|契约|API/i.test(text)) {
    return '会影响对外接口';
  }
  if (/依赖|组件库|升级/i.test(text)) {
    return '会调整依赖组件';
  }
  if (/工期|排期|人日/.test(text)) {
    return '会影响工期';
  }
  return text.length > 14 ? `${text.slice(0, 13)}…` : text;
}

export function plainRiskReasons(reasons: ReadonlyArray<string>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const reason of reasons) {
    const plain = plainRiskReason(reason);
    if (!plain || seen.has(plain)) {
      continue;
    }
    seen.add(plain);
    result.push(plain);
  }
  return result.slice(0, 3);
}
