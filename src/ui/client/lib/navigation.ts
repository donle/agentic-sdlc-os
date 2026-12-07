/**
 * @file navigation.ts
 * @description 严格 ≤ 3 级的导航模型（面向全 Team 成员与业务负责人）：
 *
 *   第 1 级：左侧 5 个核心入口（今天 / Agent 对话 / 等我确认 / 项目与成果 / 团队与管理）
 *   第 2 级：入口内的页签（例如「项目与成果 › 交付文档」）
 *   第 3 级：点开后弹出的详情抽屉 / 弹窗 / 完整 Prompt 展开
 */

export type SectionKey = 'home' | 'dialogues' | 'inbox' | 'projects' | 'team';

export interface TabSpec {
  readonly key: string;
  readonly label: string;
  readonly hint: string;
}

export interface SectionSpec {
  readonly key: SectionKey;
  readonly label: string;
  readonly hint: string;
  readonly tabs: ReadonlyArray<TabSpec>;
}

export const SECTIONS: ReadonlyArray<SectionSpec> = [
  {
    key: 'home',
    label: '今天',
    hint: '动漫工作室与当前待办',
    tabs: [],
  },
  {
    key: 'dialogues',
    label: 'Agent 对话',
    hint: '总控派单、AI 沟通与产出',
    tabs: [],
  },
  {
    key: 'inbox',
    label: '等我确认',
    hint: '等你拍板的交付项',
    tabs: [],
  },
  {
    key: 'projects',
    label: '项目与成果',
    hint: '本 Team 项目、文档与源码',
    tabs: [
      { key: 'all', label: '团队项目', hint: '看自己 Team 的全部项目' },
      { key: 'docs', label: '交付文档', hint: '每个环节交出的成果' },
      { key: 'code', label: '代码与测试', hint: '源码与验收测试结果' },
      { key: 'process', label: '协作回放', hint: '团队交流与矛盾记录' },
      { key: 'history', label: '改过几版', hint: '返工版本与回退历史' },
    ],
  },
  {
    key: 'team',
    label: '团队与管理',
    hint: '成员权限、AI 工坊与规矩',
    tabs: [
      { key: 'members', label: 'Team 与成员', hint: '各团队账号与权限' },
      { key: 'agents', label: 'AI 同事工坊', hint: '配置知识库、技能与试跑' },
      { key: 'market', label: '配置市集', hint: '安装现成小队与 Agent，再调整上场人选' },
      { key: 'flows', label: '工作流编排', hint: '自定义协作步骤与槽位' },
      { key: 'notes', label: '经验与记录', hint: '团队避坑笔记与操作日志' },
    ],
  },
];

export interface NavLocation {
  readonly section: SectionKey;
  readonly tab: string | null;
}

/** 兼容所有旧版 hash 路由 */
const LEGACY_MAP: Readonly<Record<string, NavLocation>> = {
  workspace: { section: 'home', tab: null },
  'gate-center': { section: 'inbox', tab: null },
  projects: { section: 'projects', tab: 'all' },
  'dag-supervisor': { section: 'projects', tab: 'history' },
  'sandbox-explorer': { section: 'projects', tab: 'code' },
  'audit-rag': { section: 'team', tab: 'notes' },
  'agent-studio': { section: 'team', tab: 'agents' },
  marketplace: { section: 'team', tab: 'market' },
  'workflow-builder': { section: 'team', tab: 'flows' },
  'admin-governance': { section: 'team', tab: 'members' },
  'deliver/docs': { section: 'projects', tab: 'docs' },
  'deliver/code': { section: 'projects', tab: 'code' },
  'deliver/notes': { section: 'team', tab: 'notes' },
};

export function sectionSpec(key: SectionKey): SectionSpec {
  return SECTIONS.find((s) => s.key === key) ?? SECTIONS[0];
}

export function normalizeLocation(loc: NavLocation): NavLocation {
  const spec = sectionSpec(loc.section);
  if (spec.tabs.length === 0) {
    return { section: spec.key, tab: null };
  }
  const tab = spec.tabs.find((t) => t.key === loc.tab) ? loc.tab : spec.tabs[0].key;
  return { section: spec.key, tab };
}

export function parseHash(hash: string): NavLocation | 'gallery' {
  const raw = hash.replace(/^#\/?/, '').trim();
  if (raw === 'gallery') {
    return 'gallery';
  }
  if (LEGACY_MAP[raw]) {
    return LEGACY_MAP[raw];
  }
  const [section, tab] = raw.split('/');
  if (SECTIONS.some((s) => s.key === section)) {
    return normalizeLocation({ section: section as SectionKey, tab: tab ?? null });
  }
  return { section: 'home', tab: null };
}

export function toHash(loc: NavLocation): string {
  return loc.tab ? `#/${loc.section}/${loc.tab}` : `#/${loc.section}`;
}
