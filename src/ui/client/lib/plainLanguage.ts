/**
 * @file plainLanguage.ts
 * @description 前端大白话表达净化层：
 * 将后端传来的英文角色代号、数据结构标识、工程术语自动转换为自然友好的中文表达，
 * 确保用户在首页与审阅抽屉中只看到「谁和谁交流了什么」「矛盾点是什么」「需要我确认什么」。
 */

const ROLE_CHINESE_NAMES: Record<string, string> = {
  PM_AGENT: '陈工（产品经理）',
  SUPERVISOR_AGENT: '陈工（产品经理）',
  PD_AGENT: '林工（设计师）',
  TECH_LEAD_AGENT: '赵工（架构师）',
  ENGINEER_AGENT: '刘工（工程师）',
  QA_AGENT: '孙工（测试师）',
  DA_AGENT: '周工（数据分析师）',
  HUMAN: '你',
};

const ROLE_SHORT_NAMES: Record<string, string> = {
  PM_AGENT: '产品经理',
  SUPERVISOR_AGENT: '产品经理',
  PD_AGENT: '设计师',
  TECH_LEAD_AGENT: '架构师',
  ENGINEER_AGENT: '工程师',
  QA_AGENT: '测试师',
  DA_AGENT: '数据分析师',
  HUMAN: '你',
};

const STAGE_CHINESE_TITLES: Record<string, string> = {
  STAGE_0_INITIATION: '项目立项',
  STAGE_1_PM: '需求梳理',
  STAGE_2_PD: '界面与交互设计',
  STAGE_3A_TECH_SPEC: '技术方案设计',
  STAGE_3B_ENGINEER: '功能开发实现',
  STAGE_4_QA: '质量测试验收',
  STAGE_5_DA: '上线效果复盘',
};

const DYNAMIC_STAGE_TITLES = new Map<string, string>();
const DYNAMIC_ROLE_NAMES = new Map<string, string>();

export function registerDynamicStageAndRoleLabels(
  stageTitles: Readonly<Record<string, string>>,
  roleNames: Readonly<Record<string, string>>,
): void {
  for (const [k, v] of Object.entries(stageTitles)) {
    if (k && v) {
      DYNAMIC_STAGE_TITLES.set(k, v);
    }
  }
  for (const [k, v] of Object.entries(roleNames)) {
    if (k && v) {
      DYNAMIC_ROLE_NAMES.set(k, v);
    }
  }
}

export function chineseRoleName(roleOrStage?: string | null): string {
  if (!roleOrStage) {
    return '产品经理';
  }
  const key = roleOrStage.trim();
  const dyn = DYNAMIC_ROLE_NAMES.get(key);
  if (dyn) {
    return dyn;
  }
  if (ROLE_CHINESE_NAMES[key]) {
    return ROLE_CHINESE_NAMES[key];
  }
  if (key.includes('PD')) {
    return ROLE_CHINESE_NAMES.PD_AGENT;
  }
  if (key.includes('TECH') || key.includes('3A')) {
    return ROLE_CHINESE_NAMES.TECH_LEAD_AGENT;
  }
  if (key.includes('ENG') || key.includes('3B')) {
    return ROLE_CHINESE_NAMES.ENGINEER_AGENT;
  }
  if (key.includes('QA')) {
    return ROLE_CHINESE_NAMES.QA_AGENT;
  }
  if (key.includes('DA')) {
    return ROLE_CHINESE_NAMES.DA_AGENT;
  }
  if (key.includes('PM') || key.includes('SUPERVISOR')) {
    return ROLE_CHINESE_NAMES.PM_AGENT;
  }
  return key;
}

export function chineseRoleShort(roleOrStage?: string | null): string {
  if (!roleOrStage) {
    return '产品经理';
  }
  const key = roleOrStage.trim();
  if (ROLE_SHORT_NAMES[key]) {
    return ROLE_SHORT_NAMES[key];
  }
  if (key.includes('PD')) {
    return '设计师';
  }
  if (key.includes('TECH') || key.includes('3A')) {
    return '架构师';
  }
  if (key.includes('ENG') || key.includes('3B')) {
    return '工程师';
  }
  if (key.includes('QA')) {
    return '测试师';
  }
  if (key.includes('DA')) {
    return '数据分析师';
  }
  if (key.includes('PM') || key.includes('SUPERVISOR')) {
    return '产品经理';
  }
  return key;
}

export function chineseStageTitle(stageId?: string | null): string {
  if (!stageId) {
    return '全部完成';
  }
  const dyn = DYNAMIC_STAGE_TITLES.get(stageId);
  if (dyn) {
    return dyn;
  }
  return STAGE_CHINESE_TITLES[stageId] ?? stageId;
}

export function chineseActionButtonLabel(
  actionKey: string,
  verdict: string,
  fallback: string,
): string {
  if (actionKey === 'CHOOSE_OPTION_A' || verdict === 'ARBITRATE_OPTION_A') {
    return '采纳方案一并继续';
  }
  if (actionKey === 'CHOOSE_OPTION_B' || verdict === 'ARBITRATE_OPTION_B') {
    return '采纳方案二并继续';
  }
  if (verdict === 'REJECT') {
    return '退回让团队重新调整';
  }
  if (verdict === 'APPROVE') {
    return '确认通过并继续';
  }
  return humanizeText(fallback);
}

export function chineseVerdictLabel(verdict: string): string {
  switch (verdict) {
    case 'APPROVE':
      return '确认通过';
    case 'REJECT':
      return '退回修改';
    case 'ARBITRATE_OPTION_A':
      return '采纳方案一';
    case 'ARBITRATE_OPTION_B':
      return '采纳方案二';
    case 'AUTO_PASS_LOW_RISK':
      return '已自动通过';
    case 'SUPERVISOR_ROLLBACK':
      return '重新调整方案';
    default:
      return humanizeText(verdict);
  }
}

/**
 * 将后端文本中的英文角色代号、工程术语、数据结构代码净化为自然中文表达。
 */
export function humanizeText(raw?: string | null): string {
  if (!raw) {
    return '';
  }
  let text = raw;

  // 1. 清理带方括号的技术标签与熔断前缀
  text = text
    .replace(/【总管熔断接管\s*·\s*待人工拍板】/g, '')
    .replace(/【高风险门禁阻塞\s*·\s*待核验】/g, '')
    .replace(/【防虚假共识告警\s*·\s*待核验】/g, '')
    .replace(/【低风险自动放行\s*·\s*已留痕】/g, '')
    .replace(/【总管回退已执行】/g, '')
    .replace(/\[第\s*\d+\/\d+\s*轮分歧\]\s*/g, '')
    .replace(/\[?SNAP-[A-Z0-9-]+\]?/g, '')
    .replace(/\(快照\s*SNAP-[A-Z0-9-]+[^)]*\)/g, '')
    .replace(/（快照\s*SNAP-[A-Z0-9-]+[^）]*）/g, '')
    .replace(/（分支\s*branch-[a-z0-9-]+）/gi, '')
    .replace(/\(branch-[a-z0-9-]+\)/gi, '')
    .replace(/branch-[a-z0-9-]+/gi, '当前版本')
    .replace(/\(风险分\s*\d+\/100\)/g, '')
    .replace(/（风险分\s*\d+\/100）/g, '')
    .replace(/，风险分\s*\d+\/100/g, '')
    .replace(/（核心需求\s*\d+\s*项：[^）]*REQ_[^）]*）/g, '')
    .replace(/\[REQ_[A-Z0-9_]+\]\s*/g, '')
    .replace(/\bREQ_[A-Z0-9_]+\b/g, '核心功能项');

  // 2. 替换英文阶段 ID 与状态码
  text = text
    .replace(/STAGE_1_PM/g, '需求梳理')
    .replace(/STAGE_2_PD/g, '界面与交互设计')
    .replace(/STAGE_3A_TECH_SPEC/g, '技术方案设计')
    .replace(/STAGE_3B_ENGINEER/g, '功能开发实现')
    .replace(/STAGE_4_QA/g, '质量测试验收')
    .replace(/STAGE_5_DA/g, '上线效果复盘')
    .replace(/ARBITRATE_OPTION_A/g, '采纳方案一')
    .replace(/ARBITRATE_OPTION_B/g, '采纳方案二')
    .replace(/PAUSED_AT_HUMAN_GATE/g, '等待你确认')
    .replace(/PENDING_HUMAN_GATE/g, '等待你确认')
    .replace(/AUTO_APPROVED_LOW_RISK/g, '已自动通过')
    .replace(/DYNAMIC_JSON_ARTIFACT_CONTRACT/g, '阶段专项交付成果')
    .replace(/COMPLETED/g, '已全部完成')
    .replace(/RUNNING/g, '协作推进中');

  // 3. 替换英文角色代号为自然中文称呼
  text = text
    .replace(/\[?PD_AGENT\]?/g, '设计师林工')
    .replace(/\[?PM_AGENT\]?/g, '产品经理陈工')
    .replace(/\[?TECH_LEAD_AGENT\]?/g, '架构师赵工')
    .replace(/\[?ENGINEER_AGENT\]?/g, '工程师刘工')
    .replace(/\[?QA_AGENT\]?/g, '测试师孙工')
    .replace(/\[?DA_AGENT\]?/g, '数据分析师周工')
    .replace(/\[?SUPERVISOR_AGENT\]?/g, '产品经理陈工')
    .replace(/PD\s*Agent/gi, '设计师林工')
    .replace(/PM\s*Agent/gi, '产品经理陈工')
    .replace(/Tech\s*Lead\s*Agent/gi, '架构师赵工')
    .replace(/Engineer\s*Agent/gi, '工程师刘工')
    .replace(/QA\s*Agent/gi, '测试师孙工')
    .replace(/DA\s*Agent/gi, '数据分析师周工')
    .replace(/Supervisor\s*Agent/gi, '产品经理陈工')
    .replace(/\(PD\)/g, '（设计师）')
    .replace(/\(PM\)/g, '（产品经理）')
    .replace(/\(QA\)/g, '（测试师）')
    .replace(/\(DA\)/g, '（数据分析师）')
    .replace(/\(Tech\s*Lead\)/gi, '（架构师）')
    .replace(/\(Engineer\)/gi, '（工程师）')
    .replace(/（PD）/g, '（设计师）')
    .replace(/（PM）/g, '（产品经理）')
    .replace(/（QA）/g, '（测试师）')
    .replace(/（DA）/g, '（数据分析师）')
    .replace(/(?<![A-Za-z0-9_])PD(?![A-Za-z0-9_])/g, '设计师')
    .replace(/(?<![A-Za-z0-9_])PM(?![A-Za-z0-9_])/g, '产品经理')
    .replace(/(?<![A-Za-z0-9_])QA(?![A-Za-z0-9_])/g, '测试师')
    .replace(/(?<![A-Za-z0-9_])DA(?![A-Za-z0-9_])/g, '数据分析师')
    .replace(/Tech\s*Lead/gi, '架构师')
    .replace(/(?<![A-Za-z0-9_])Engineer(?![A-Za-z0-9_])/gi, '工程师');

  // 4. 替换常见工程与数据结构英文专有名词
  text = text
    .replace(
      /Agent\s*间协商超出最大轮次上限\s*\(Max\s*Turns\)\s*未达成共识[，,]?\s*触发总管熔断[，,]?\s*必须由人工裁决方案/gi,
      '团队经过多轮沟通仍未达成一致，需要由你最终拍板',
    )
    .replace(/node:test/gi, '自动化测试')
    .replace(/subprocess\/Docker/gi, '隔离测试环境')
    .replace(/\(\s*host\s*\)/gi, '')
    .replace(
      /Template\s*Method\s*\/\s*Memento\s*\/\s*Chain\s*of\s*Responsibility/gi,
      '标准可扩展架构模式',
    )
    .replace(/RUN-[A-Za-z0-9-]+\/?/g, '当前项目目录/')
    .replace(/\(Max\s*Turns\)/gi, '')
    .replace(/EnterpriseSplitViewWorkbench/g, '标准分栏工作台')
    .replace(/ActionableCardGrid/g, '卡片操作列表')
    .replace(/DagBranchCanvas/g, '协作流程画布')
    .replace(/WCAG\s*2\.1\s*AA/gi, '无障碍可读性')
    .replace(/loading\/empty\/error\/diff/gi, '加载、空态、异常与差异')
    .replace(/UI\/UX/gi, '界面与交互')
    .replace(/\/UX\b/gi, '')
    .replace(/\bUX\b/gi, '体验')
    .replace(/(?<![A-Za-z0-9_])PRD(?![A-Za-z0-9_])/g, '需求文档')
    .replace(/(?<![A-Za-z0-9_])UI(?![A-Za-z0-9_])/g, '界面')
    .replace(/(?<![A-Za-z0-9_])DDL(?![A-Za-z0-9_])/g, '数据表结构')
    .replace(/OpenAPI/gi, '接口')
    .replace(/(?<![A-Za-z0-9_])API(?![A-Za-z0-9_])/g, '接口')
    .replace(/Git\s*Worktree/gi, '隔离开发环境')
    .replace(/Worktree/gi, '隔离开发环境')
    .replace(/Design\s*System\s*规范/gi, '现有界面规范')
    .replace(/Design\s*System/gi, '现有界面规范')
    .replace(/符合\s*Desi[a-z….]*/gi, '符合现有界面规范')
    .replace(/WebGL/gi, '三维动态')
    .replace(/(?<![A-Za-z0-9_])RBAC\s*权限/gi, '角色权限')
    .replace(/(?<![A-Za-z0-9_])RBAC(?![A-Za-z0-9_])/g, '角色权限')
    .replace(/Scope\s*Diff/gi, '需求范围变动')
    .replace(/(?<![A-Za-z0-9_])DAG(?![A-Za-z0-9_])/g, '流程')
    .replace(/User\s*Stories/gi, '用户需求点')
    .replace(/Tracking\s*Plan/gi, '数据统计方案')
    .replace(/proj_[A-Za-z0-9_-]+/g, '')
    .replace(/方案\s*A/g, '方案一')
    .replace(/方案\s*B/g, '方案二')
    .replace(/A\/B/g, '备选方案');

  // 5. 清理重复空白、中英混合括号和重复词
  return text
    .replace(/符合\s*现有界面规范\s*规范/g, '符合现有界面规范')
    .replace(/角色权限\s*权限/g, '角色权限')
    .replace(/设计师林工（设计师）/g, '设计师林工')
    .replace(/产品经理陈工（产品经理）/g, '产品经理陈工')
    .replace(/林工\s*\(\s*设计师\s*\)/g, '林工（界面设计师）')
    .replace(/林工（设计师）\s*与\s*产品经理陈工/g, '设计师林工 与 产品经理陈工')
    .replace(/产品经理\s*·\s*产品经理/g, '产品经理')
    .replace(/界面与交互设计\s*设计/g, '界面与交互设计')
    .replace(/已产出\s*界面与交互\s*组件规范/g, '已完成界面与交互设计方案')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
