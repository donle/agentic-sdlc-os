/**
 * @file NewProposalModal.tsx
 * @description 「开个新项目」第 3 级弹窗：
 * 先给非技术用户摆出 4 个现成例子（点一下直接启动），下面也可以自己填一个新点子。
 */

import { useEffect, useState } from 'react';
import { PaperLine, PaperNote, Tick } from '../../kit/index.ts';
import type { ProjectTeamDto, WorkflowBlueprintDto } from '../types.ts';
import { Buddy } from './Buddy.tsx';

export interface CustomProposalInput {
  readonly title: string;
  readonly summary: string;
  readonly requirements: Record<string, string>;
  readonly involvesDatabaseMigration: boolean;
  readonly involvesPermissionOrPayment: boolean;
  readonly simulateNegotiationConflict: boolean;
  readonly teamId?: string;
  readonly teamName?: string;
}

export function NewProposalModal({
  open,
  teams,
  blueprints,
  defaultTeamId,
  canChooseTeam,
  onClose,
  onSubmitCustom,
  onSubmitBlueprint,
  onLaunchPreset,
}: {
  open: boolean;
  teams?: ReadonlyArray<ProjectTeamDto>;
  blueprints?: ReadonlyArray<WorkflowBlueprintDto>;
  defaultTeamId?: string;
  canChooseTeam?: boolean;
  onClose: () => void;
  onSubmitCustom: (input: CustomProposalInput) => void;
  onSubmitBlueprint?: (blueprintId: string, input: CustomProposalInput) => void;
  onLaunchPreset: (
    preset: string,
    label: string,
    team?: { teamId?: string; teamName?: string },
  ) => void;
}) {
  const [mode, setMode] = useState<'preset' | 'custom'>('preset');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('sdlc_default');
  const [teamId, setTeamId] = useState(defaultTeamId ?? 'team-core-platform');
  const [title, setTitle] = useState('智能合同审核与审批助手');
  const [summary, setSummary] = useState(
    '自动标出合同里的风险条款，让相关负责人逐级确认并留好记录',
  );
  const [reqsRaw, setReqsRaw] = useState(
    '合同风险识别: 自动扫一遍合同并标出需要注意的条款\n多人会签确认: 按金额大小依次找对应负责人点头\n审批留痕归档: 谁在什么时候点过确认都记下来',
  );
  const [ddl, setDdl] = useState(true);
  const [auth, setAuth] = useState(true);
  const [conflict, setConflict] = useState(false);

  const generalBlueprints = (blueprints ?? []).filter(
    (bp) => bp.status === 'READY' && bp.blueprintId !== 'enterprise_sdlc_v2',
  );
  const DEV_BLUEPRINT_IDS = new Set([
    'sdlc_default',
    'software_dev_squad_v1',
    'fullstack_engineering_harness',
  ]);
  const isBlueprintMode = selectedTemplateId !== 'sdlc_default';
  const isDevSquad = DEV_BLUEPRINT_IDS.has(selectedTemplateId);

  useEffect(() => {
    if (defaultTeamId) {
      setTeamId(defaultTeamId);
    }
  }, [defaultTeamId, open]);

  const handleSelectTemplate = (nextId: string) => {
    setSelectedTemplateId(nextId);
    if (nextId === 'software_dev_squad_v1' || nextId === 'fullstack_engineering_harness') {
      setMode('custom');
      setTitle('全栈团队待办与审批协同应用');
      setSummary(
        '需要完整后端状态接口、交互前端页面与 node:test 自动化测试，产出后支持在工作台直接编辑源码、预览原型及一键 ZIP 打包下载',
      );
      setReqsRaw(
        '核心领域建模与状态流转: 支持任务创建、审批流转与防并发冲突\n可交互前端页面与实时状态展示: 输出完整 HTML/CSS/JS 前端并可实时预览\n自动化测试与交付打包: 编写完整 node:test 验证核心规则并确保通过',
      );
      setDdl(false);
      setAuth(false);
      setConflict(false);
    } else if (nextId !== 'sdlc_default') {
      setMode('custom');
      setTitle('Q3 旗舰新品上市联合策划与推广');
      setSummary('统筹市场调研、核心卖点策划、执行推广包制作与上线合规风险复核');
      setReqsRaw(
        '市场背景洞察: 梳理目标人群痛点与 3 个核心差异化卖点\n联合推广排期: 明确预热期、发布日与首周复盘节奏与分工\n对外传播物料: 输出主视觉文案框架与常见 Q&A 应答口径',
      );
      setDdl(false);
      setAuth(false);
      setConflict(false);
    } else {
      setTitle('智能合同审核与审批助手');
      setSummary('自动标出合同里的风险条款，让相关负责人逐级确认并留好记录');
      setReqsRaw(
        '合同风险识别: 自动扫一遍合同并标出需要注意的条款\n多人会签确认: 按金额大小依次找对应负责人点头\n审批留痕归档: 谁在什么时候点过确认都记下来',
      );
      setDdl(true);
      setAuth(true);
    }
  };

  if (!open) {
    return null;
  }

  const selectedTeam = teams?.find((t) => t.teamId === teamId);
  const teamPayload = selectedTeam
    ? { teamId: selectedTeam.teamId, teamName: selectedTeam.teamName }
    : undefined;

  const submit = () => {
    const requirements: Record<string, string> = {};
    for (const line of reqsRaw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }
      const colonIdx = trimmed.indexOf(':');
      const cnColonIdx = trimmed.indexOf('：');
      const splitIdx =
        colonIdx > 0 && (cnColonIdx < 0 || colonIdx < cnColonIdx) ? colonIdx : cnColonIdx;
      if (splitIdx > 0) {
        requirements[trimmed.slice(0, splitIdx).trim()] = trimmed.slice(splitIdx + 1).trim();
      } else {
        requirements[`需求 ${Object.keys(requirements).length + 1}`] = trimmed;
      }
    }
    const payload: CustomProposalInput = {
      title,
      summary,
      requirements,
      involvesDatabaseMigration: ddl,
      involvesPermissionOrPayment: auth,
      simulateNegotiationConflict: conflict,
      ...teamPayload,
    };
    if (isBlueprintMode && onSubmitBlueprint) {
      onSubmitBlueprint(selectedTemplateId, payload);
      return;
    }
    onSubmitCustom(payload);
  };

  const presets: ReadonlyArray<{
    preset: string;
    title: string;
    desc: string;
    label: string;
  }> = [
    {
      preset: 'CONFLICT_AND_DDL',
      title: '看团队怎么讨论分歧并由你拍板',
      desc: '陈工和林工意见不一致，停下来让你二选一',
      label: '团队讨论分歧示例',
    },
    {
      preset: 'LOW_RISK_FAST_TRACK',
      title: '小改动一路绿灯直接验收',
      desc: '常规需求自动推进，直接交到测试师孙工手里',
      label: '常规快速推进示例',
    },
    {
      preset: 'SCOPE_DIFF_ALERT',
      title: '有人少做了功能被系统拦下',
      desc: '自动抓出遗漏的需求点，提醒你把关确认',
      label: '需求遗漏拦截示例',
    },
    {
      preset: 'CACHE_HIT_REUSE',
      title: '套用以前做过的成熟方案',
      desc: '直接复用老经验，又快又省地完成交付',
      label: '复用老方案示例',
    },
  ];

  return (
    <div
      className="modal-backdrop open"
      onClick={(ev) => ev.target === ev.currentTarget && onClose()}
    >
      <div className="cz-modal-card" role="dialog" aria-modal="true" aria-label="开个新项目">
        <div className="cz-banner-cover cz-banner-cover--modal">
          <img src="/assets/studio/new-project-banner.png" alt="开启新项目灵感" />
        </div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Buddy roleOrStage="PM_AGENT" mood="celebrating" size={44} />
            <div>
              <h3 style={{ fontSize: 18, fontWeight: 800 }}>开个新项目</h3>
              <p style={{ fontSize: 12.5, color: 'var(--cz-ink-2)' }}>
                选个现成例子马上体验，或者用大白话写下你想做的东西
              </p>
            </div>
          </div>
          <button type="button" className="cz-btn-soft" onClick={onClose} aria-label="关闭弹窗">
            关闭
          </button>
        </div>

        {teams && teams.length > 0 ? (
          <div className="cz-modal-team-row">
            <span>归属 Team：</span>
            {canChooseTeam ? (
              <div className="cz-login-team-chips">
                {teams.map((t) => (
                  <button
                    key={t.teamId}
                    type="button"
                    className={teamId === t.teamId ? 'is-active' : ''}
                    onClick={() => setTeamId(t.teamId)}
                  >
                    {t.teamName}
                  </button>
                ))}
              </div>
            ) : (
              <strong>{selectedTeam?.teamName ?? defaultTeamId}</strong>
            )}
          </div>
        ) : null}

        {generalBlueprints.length > 0 ? (
          <div className="cz-modal-team-row">
            <span>协作小队：</span>
            <div className="cz-login-team-chips">
              <button
                type="button"
                className={selectedTemplateId === 'sdlc_default' ? 'is-active' : ''}
                onClick={() => handleSelectTemplate('sdlc_default')}
              >
                💻 软件研发小组（6步）
              </button>
              {generalBlueprints.map((bp) => (
                <button
                  key={bp.blueprintId}
                  type="button"
                  className={selectedTemplateId === bp.blueprintId ? 'is-active' : ''}
                  onClick={() => handleSelectTemplate(bp.blueprintId)}
                >
                  {DEV_BLUEPRINT_IDS.has(bp.blueprintId) ? '🧩 ' : '✨ '}
                  {bp.name.split('（')[0]}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div
          style={{
            padding: '8px 12px',
            borderRadius: 10,
            background: 'var(--cz-surface-2, #f8fafc)',
            border: '1px solid var(--cz-line, #e2e8f0)',
            fontSize: 12,
            color: 'var(--cz-ink-2)',
          }}
        >
          {isDevSquad ? (
            <span>
              <strong>推荐工程工具已就绪：</strong>PD / Engineer 角色自动推荐交互原型与 Coding
              Harness；交付物支持工作台
              <strong>在线代码编辑、HTML 实时预览、Branch Diff 与一键 ZIP 下载</strong>。
            </span>
          ) : (
            <span>
              <strong>纯通用协同小队：</strong>
              零工程插件污染（不注入编码与测试命令），生成文档支持工作区编辑与 ZIP 打包交付。
            </span>
          )}
        </div>

        <div className="cz-btn-row">
          <button
            type="button"
            className={`cz-tab ${mode === 'preset' ? 'is-active' : ''}`}
            onClick={() => setMode('preset')}
          >
            <strong>选个现成例子试试</strong>
            <small>点一下直接开跑，1 秒看到效果</small>
          </button>
          <button
            type="button"
            className={`cz-tab ${mode === 'custom' ? 'is-active' : ''}`}
            onClick={() => setMode('custom')}
          >
            <strong>自己写一个新项目</strong>
            <small>填目标和诉求，对应协作小队立刻分工</small>
          </button>
        </div>

        {mode === 'preset' ? (
          <div className="cz-preset-grid">
            {onSubmitBlueprint &&
            generalBlueprints.some((bp) => bp.blueprintId === 'general_project_delivery') ? (
              <button
                type="button"
                className="cz-preset-card"
                onClick={() =>
                  onSubmitBlueprint('general_project_delivery', {
                    title: '季度新品发布会与整合推广项目',
                    summary: '不写代码也能用：完成市场洞察调研、联合营销策划、宣发执行包与合规复审',
                    requirements: {
                      OBJ_RESEARCH: '分析目标客群核心关注点与 3 个竞品差异化机会',
                      OBJ_PLAN: '产出 4 周预热至发布会当天的跨部门协同排期与预算拆解',
                      OBJ_ASSETS: '生成发布会主议程、对外通稿框架与客服常见问题应答手册',
                    },
                    involvesDatabaseMigration: false,
                    involvesPermissionOrPayment: false,
                    simulateNegotiationConflict: false,
                    ...teamPayload,
                  })
                }
              >
                <strong>✨ 通用协作示例：新品发布会全案策划</strong>
                <small>非技术项目模板（调研 → 策划 → 撰稿 → 合规复核），不局限于写代码</small>
              </button>
            ) : null}
            {presets.map((p) => (
              <button
                key={p.preset}
                type="button"
                className="cz-preset-card"
                onClick={() => onLaunchPreset(p.preset, p.label, teamPayload)}
              >
                <strong>{p.title}</strong>
                <small>{p.desc}</small>
              </button>
            ))}
          </div>
        ) : (
          <div className="supervisor-form">
            <PaperLine
              label="想做什么（项目名称）"
              value={title}
              onChange={setTitle}
              placeholder={
                isDevSquad
                  ? '比如：在线预约与多级审批控制台'
                  : '比如：年度品牌联合推广方案 / 行业政策合规研究'
              }
              ariaLabel="项目名称"
            />
            <PaperLine
              label="一句话说明目标"
              value={summary}
              onChange={setSummary}
              placeholder="说清楚要解决什么问题、期望产出什么成果就行"
              ariaLabel="项目背景"
            />
            <PaperNote
              label={isDevSquad ? '主要功能（一行写一条）' : '核心任务与诉求（一行写一条）'}
              rows={4}
              value={reqsRaw}
              onChange={setReqsRaw}
              placeholder={
                isDevSquad ? '每行写一条想实现的功能' : '每行写一条想让小队共同完成的目标或交付物'
              }
              ariaLabel="核心功能"
            />
            {selectedTemplateId === 'sdlc_default' ? (
              <div className="form-row" style={{ fontSize: 12.5, color: 'var(--cz-ink-2)' }}>
                <Tick checked={ddl} onChange={setDdl}>
                  要调整数据存储结构（会让架构师赵工把把关）
                </Tick>
                <Tick checked={auth} onChange={setAuth}>
                  涉及登录权限或付款安全
                </Tick>
                <Tick checked={conflict} onChange={setConflict}>
                  演示一次设计师和产品经理意见不合，让我来拍板
                </Tick>
              </div>
            ) : null}
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="cz-btn-go" onClick={submit}>
                {selectedTemplateId === 'sdlc_default'
                  ? '交给陈工和小队开始干活 →'
                  : isDevSquad
                    ? '按开发小组编排启动项目 →'
                    : '交给通用协作 Agent 小队开始干活 →'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
