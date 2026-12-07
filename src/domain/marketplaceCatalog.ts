/**
 * @file marketplaceCatalog.ts
 * @description 配置市集只读目录：现成 Agent 与小队条目。
 * 安装时复制成用户自己的配置，不改内置预设。
 */

import type { RecommendedWorkbenchCapabilityId } from './agentPlugin.ts';

export type MarketplaceCategory = 'engineering' | 'design' | 'product' | 'quality';

export type MarketplaceToolSurface = 'code_editor' | 'html_preview' | 'sandbox_test_runner' | 'project_brief';

export interface MarketplaceAgentTool {
  readonly toolId: string;
  readonly name: string;
  readonly summary: string;
  readonly surface: MarketplaceToolSurface;
}

export const MARKETPLACE_CATEGORY_LABELS: Readonly<Record<MarketplaceCategory, string>> = {
  engineering: '工程实现',
  design: '交互设计',
  product: '产品需求',
  quality: '质量验收',
};

export interface MarketplaceAgentListing {
  readonly listingId: string;
  readonly name: string;
  readonly tagline: string;
  readonly description: string;
  readonly category: MarketplaceCategory;
  /** 组小队时放入的槽位 */
  readonly composeSlotId: string;
  readonly composeSlotName: string;
  /** 主推卡片；配套角色仍可单独安装，供小队补位 */
  readonly featured: boolean;
  /** 复制人设时使用的内置 Agent */
  readonly templateAgentId: string;
  readonly pluginIds: ReadonlyArray<string>;
  readonly pluginNames: ReadonlyArray<string>;
  readonly tools: ReadonlyArray<MarketplaceAgentTool>;
  readonly reviewCapabilities: ReadonlyArray<RecommendedWorkbenchCapabilityId>;
}

export interface MarketplaceSquadRoleListing {
  readonly slotId: string;
  readonly slotName: string;
  readonly agentListingId: string;
}

export interface MarketplaceSquadListing {
  readonly listingId: string;
  readonly name: string;
  readonly tagline: string;
  readonly description: string;
  readonly category: MarketplaceCategory;
  readonly blueprintId: string;
  readonly roles: ReadonlyArray<MarketplaceSquadRoleListing>;
}

export const BUILTIN_MARKETPLACE_AGENTS: ReadonlyArray<MarketplaceAgentListing> = [
  {
    listingId: 'listing_agent_coding',
    name: 'Coding 开发 Agent',
    tagline: '写代码、改文件、跑通测试',
    description:
      '工程实现分类。安装后只挂载 Coding Harness。下面的「代码」可以预览源码，也可以改完保存回这次运行。',
    category: 'engineering',
    composeSlotId: 'NODE_DEV_ENGINEER',
    composeSlotName: '全栈工程实现',
    featured: true,
    templateAgentId: 'agent_engineer',
    pluginIds: ['plugin_coding_harness'],
    pluginNames: ['软件工程 Coding Harness'],
    tools: [
      {
        toolId: 'code',
        name: '代码',
        summary: '预览这次运行里的源码，需要改的时候再切到编辑',
        surface: 'code_editor',
      },
    ],
    reviewCapabilities: ['code_editor'],
  },
  {
    listingId: 'listing_agent_pd',
    name: '产品设计 Agent',
    tagline: '写出可打开的交互原型',
    description:
      '交互设计分类。安装后只挂载原型 Harness。下面的设计预览会打开这次运行里的真实页面。',
    category: 'design',
    composeSlotId: 'NODE_DEV_PD',
    composeSlotName: '交互设计原型',
    featured: true,
    templateAgentId: 'agent_pd',
    pluginIds: ['plugin_design_prototype'],
    pluginNames: ['交互原型与前端设计 Harness'],
    tools: [
      {
        toolId: 'design_preview',
        name: '设计预览',
        summary: '看这次运行里的页面长什么样，不是看代码',
        surface: 'html_preview',
      },
    ],
    reviewCapabilities: ['html_preview'],
  },
  {
    listingId: 'listing_agent_pm',
    name: '产品经理 Agent',
    tagline: '拆需求、定验收，不写代码',
    description: '产品需求分类。不挂编码或原型插件，避免和工程职责混在一起。',
    category: 'product',
    composeSlotId: 'NODE_DEV_PM',
    composeSlotName: '产品需求与验收',
    featured: false,
    templateAgentId: 'agent_pm',
    pluginIds: [],
    pluginNames: [],
    tools: [
      {
        toolId: 'project_brief',
        name: '需求要点',
        summary: '看当前项目里已经记下的核心需求',
        surface: 'project_brief',
      },
    ],
    reviewCapabilities: [],
  },
  {
    listingId: 'listing_agent_qa',
    name: '测试工程师 Agent',
    tagline: '对照验收跑测试、看代码',
    description: '质量验收分类。质检 Agent 不改设计稿，也不写业务代码，只重跑这次交付的测试。',
    category: 'quality',
    composeSlotId: 'NODE_DEV_QA',
    composeSlotName: '质量测试与验收',
    featured: false,
    templateAgentId: 'agent_qa',
    pluginIds: [],
    pluginNames: [],
    tools: [
      {
        toolId: 'sandbox_tests',
        name: '测试结果',
        summary: '重跑这次运行目录里的测试，看过没过',
        surface: 'sandbox_test_runner',
      },
    ],
    reviewCapabilities: [],
  },
];

export const BUILTIN_MARKETPLACE_SQUADS: ReadonlyArray<MarketplaceSquadListing> = [
  {
    listingId: 'listing_squad_coding',
    name: 'Coding 开发小队',
    tagline: 'PM → PD → Engineer → QA，各自带着自己的 Harness',
    description:
      '工程实现分类的现成小队。安装时为四个槽位各准备一份 Agent 副本：PD 只有原型插件，工程师只有 Coding Harness，PM 与 QA 不挂编码插件。',
    category: 'engineering',
    blueprintId: 'software_dev_squad_v1',
    roles: [
      {
        slotId: 'NODE_DEV_PM',
        slotName: '产品需求与验收 (PM)',
        agentListingId: 'listing_agent_pm',
      },
      {
        slotId: 'NODE_DEV_PD',
        slotName: '交互设计原型 (PD)',
        agentListingId: 'listing_agent_pd',
      },
      {
        slotId: 'NODE_DEV_ENGINEER',
        slotName: '全栈工程实现 (Engineer)',
        agentListingId: 'listing_agent_coding',
      },
      {
        slotId: 'NODE_DEV_QA',
        slotName: '质量测试与验收 (QA)',
        agentListingId: 'listing_agent_qa',
      },
    ],
  },
];

export function getMarketplaceAgentListing(listingId: string): MarketplaceAgentListing | undefined {
  return BUILTIN_MARKETPLACE_AGENTS.find((item) => item.listingId === listingId);
}

export function getMarketplaceSquadListing(listingId: string): MarketplaceSquadListing | undefined {
  return BUILTIN_MARKETPLACE_SQUADS.find((item) => item.listingId === listingId);
}
