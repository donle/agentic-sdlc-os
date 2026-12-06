/**
 * @file Topbar.tsx
 * @description 极简暖光工作室顶部栏：
 * - 首页只露出品牌标识、项目切换、发起新项目与右上角「更多工具 ▾」折叠菜单；
 * - 其余 7 个后台工程/治理视图、视角切换、流程模板、主题与账号操作均收纳进折叠抽屉菜单中。
 */

import { useEffect, useRef, useState } from 'react';
import { ChoiceRow, StatusChip } from '../../kit/index.ts';
import type { PerspectiveState } from '../lib/perspective.ts';
import { humanizeText } from '../lib/plainLanguage.ts';
import type { AuthUserDto, DashboardStateDto, WorkflowTemplateItemDto } from '../types.ts';
import { AgentAvatar } from './AgentAvatar.tsx';
import type { RouteKey } from './Sidebar.tsx';

const TEMPLATE_LABELS: Record<string, string> = {
  'enterprise_sdlc.yaml': '完整 6 角色协作流程',
  'backend_api_only.yaml': '仅后端 4 角色协作流程',
};

const TOOL_MENU_ROUTES: ReadonlyArray<{
  readonly route: RouteKey;
  readonly icon: string;
  readonly label: string;
  readonly desc: string;
}> = [
  {
    route: 'agent-studio',
    icon: '🤖',
    label: 'Agent 培训工坊',
    desc: '独立配置知识库、Skill、MCP 与 Playground 试跑',
  },
  {
    route: 'workflow-builder',
    icon: '🧭',
    label: '自定义工作流编排',
    desc: 'AI 自动编排蓝图、先留空位再模块化装配 Agent',
  },
  { route: 'projects', icon: '🗂️', label: '全部项目总览', desc: '切换与浏览全部协作项目' },
  {
    route: 'gate-center',
    icon: '⚖️',
    label: '审核与确认中心',
    desc: '集中处理全部待确认与分歧事项',
  },
  {
    route: 'dag-supervisor',
    icon: '🌿',
    label: '方案修改历史',
    desc: '查看历次返工调整与版本脉络',
  },
  {
    route: 'sandbox-explorer',
    icon: '💻',
    label: '开发代码与测试',
    desc: '查看工程师代码成果与验收测试',
  },
  {
    route: 'audit-rag',
    icon: '📚',
    label: '团队经验库与日志',
    desc: '回顾历史避坑经验与操作记录',
  },
  {
    route: 'admin-governance',
    icon: '⚙️',
    label: '成员与协作规则',
    desc: '管理成员权限、审核规则与模板',
  },
  { route: 'gallery', icon: '🧩', label: '界面组件预览', desc: '查看系统视觉组件规范' },
];

export function Topbar({
  state,
  route,
  theme,
  sseConnected,
  authMode,
  authUser,
  impersonatingAdmin,
  templates,
  perspective,
  onRouteChange,
  onActorChange,
  onRunChange,
  onTemplateChange,
  onOpenNewProposal,
  onOpenProfile,
  onToggleTheme,
  onOpenLogin,
  onOpenChangePassword,
  onLogout,
  onExitActAs,
}: {
  state: DashboardStateDto | null;
  route: RouteKey;
  theme: 'light' | 'dark';
  sseConnected: boolean;
  authMode: 'loading' | 'authenticated' | 'unauthenticated' | 'demo_mode';
  authUser: AuthUserDto | null;
  impersonatingAdmin: AuthUserDto | null;
  templates: ReadonlyArray<WorkflowTemplateItemDto>;
  perspective: PerspectiveState;
  onRouteChange: (next: RouteKey) => void;
  onActorChange: (userId: string) => void;
  onRunChange: (runId: string) => void;
  onTemplateChange: (fileName: string) => void;
  onOpenNewProposal: () => void;
  onOpenProfile: () => void;
  onToggleTheme: () => void;
  onOpenLogin: () => void;
  onOpenChangePassword: () => void;
  onLogout: () => void;
  onExitActAs: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const handleOutside = (ev: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(ev.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  const currentActor = state?.rbacContext?.currentUser;
  const roster = state?.rbacContext?.roster ?? [];
  const runs = state?.allRunsList ?? [];
  const currentRunId = state?.run?.runId;
  const rawActiveTemplate = state?.workflowDslSummary?.activeTemplateFile ?? 'enterprise_sdlc.yaml';
  const activeTemplateName = rawActiveTemplate.split(/[\\/]/).pop() ?? 'enterprise_sdlc.yaml';
  const templateOptions: ReadonlyArray<WorkflowTemplateItemDto> =
    templates.length > 0 ? templates : [{ fileName: activeTemplateName }];
  const canSwitchActor =
    authMode === 'demo_mode' ||
    authUser?.tier === 'PROJECT_ADMIN' ||
    impersonatingAdmin?.tier === 'PROJECT_ADMIN';
  const pendingCount = (state?.notifications ?? []).filter(
    (n) => n.requiresHumanAction && !n.resolved,
  ).length;

  const isStudioHome = route === 'workspace';
  const activeToolInfo = TOOL_MENU_ROUTES.find((t) => t.route === route);

  return (
    <header className="studio-topbar">
      <div className="studio-topbar-left">
        <button
          type="button"
          className="studio-brand-btn"
          onClick={() => onRouteChange('workspace')}
          title="返回多 Agent 协同工作室首页"
        >
          <span className="studio-brand-mark" aria-hidden="true">
            ☀
          </span>
          <span className="studio-brand-text">
            <strong>暖光协同工作室</strong>
            <span>多角色智能协作面板</span>
          </span>
        </button>

        {!isStudioHome ? (
          <button
            type="button"
            className="studio-back-pill"
            onClick={() => onRouteChange('workspace')}
          >
            ← 返回工作室首页
          </button>
        ) : null}

        {runs.length > 0 ? (
          <ChoiceRow
            ariaLabel="切换当前协作项目"
            value={currentRunId ?? ''}
            onChange={onRunChange}
            options={runs.map((item) => ({ value: item.runId, label: item.title }))}
          />
        ) : null}

        <button type="button" className="studio-primary-pill" onClick={onOpenNewProposal}>
          + 发起新项目
        </button>

        <button
          type="button"
          className="studio-back-pill"
          onClick={() => onRouteChange('agent-studio')}
          style={
            route === 'agent-studio'
              ? { borderColor: 'var(--accent)', color: 'var(--accent)', fontWeight: 600 }
              : undefined
          }
        >
          🤖 Agent 培训工坊
        </button>
        <button
          type="button"
          className="studio-back-pill"
          onClick={() => onRouteChange('workflow-builder')}
          style={
            route === 'workflow-builder'
              ? { borderColor: 'var(--accent)', color: 'var(--accent)', fontWeight: 600 }
              : undefined
          }
        >
          🧭 工作流编排
        </button>
      </div>

      <div className="studio-topbar-right">
        {!isStudioHome && activeToolInfo ? (
          <span className="studio-current-tool-tag">
            {activeToolInfo.icon} {activeToolInfo.label}
          </span>
        ) : null}

        {pendingCount > 0 ? (
          <button
            type="button"
            className="studio-pending-pill"
            onClick={() => onRouteChange(isStudioHome ? 'gate-center' : 'workspace')}
            title="有等待你拍板的协作节点"
          >
            <span className="studio-pending-dot" />
            <span>{pendingCount} 项待拍板</span>
          </button>
        ) : null}

        <StatusChip tone={sseConnected ? 'success' : 'neutral'} dot>
          {sseConnected ? '协同在线' : '就绪'}
        </StatusChip>

        <div className="studio-tools-menu-wrap" ref={menuRef}>
          <button
            type="button"
            className={`studio-tools-trigger ${menuOpen ? 'is-open' : ''}`}
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
          >
            {currentActor ? (
              <AgentAvatar roleOrStage={currentActor.counterpartAgentRole} size="xs" />
            ) : null}
            <span>更多工具</span>
            <span className="studio-caret" aria-hidden="true">
              ▾
            </span>
          </button>

          {menuOpen ? (
            <div className="studio-tools-popover" role="menu">
              <div className="studio-popover-section">
                <div className="studio-popover-label">工程与管理视图</div>
                <div className="studio-popover-grid">
                  {TOOL_MENU_ROUTES.map((item) => (
                    <button
                      key={item.route}
                      type="button"
                      role="menuitem"
                      className={`studio-popover-item ${route === item.route ? 'is-active' : ''}`}
                      onClick={() => {
                        onRouteChange(item.route);
                        setMenuOpen(false);
                      }}
                    >
                      <span className="studio-popover-icon">{item.icon}</span>
                      <span className="studio-popover-meta">
                        <strong>{item.label}</strong>
                        <small>{item.desc}</small>
                      </span>
                    </button>
                  ))}
                  <button
                    type="button"
                    role="menuitem"
                    className="studio-popover-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenProfile();
                    }}
                  >
                    <span className="studio-popover-icon">📋</span>
                    <span className="studio-popover-meta">
                      <strong>项目档案与决策轴</strong>
                      <small>查看目标、流程参数与审批记录</small>
                    </span>
                  </button>
                </div>
              </div>

              {canSwitchActor && roster.length > 0 ? (
                <div className="studio-popover-section">
                  <div className="studio-popover-label">
                    当前身份：{humanizeText(currentActor?.displayName ?? '默认')}（
                    {perspective.isAdmin ? '项目总负责人' : '岗位负责人'}）
                  </div>
                  <div className="studio-actor-chips">
                    {roster.map((member) => (
                      <button
                        key={member.userId}
                        type="button"
                        className={`studio-actor-chip ${currentActor?.userId === member.userId ? 'is-active' : ''}`}
                        onClick={() => {
                          onActorChange(member.userId);
                          setMenuOpen(false);
                        }}
                      >
                        <AgentAvatar roleOrStage={member.counterpartAgentRole} size="xs" />
                        <span>{humanizeText(member.displayName)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="studio-popover-section studio-popover-controls">
                <div className="studio-popover-row">
                  <span className="studio-popover-label-inline">流程模板</span>
                  <ChoiceRow
                    ariaLabel="研发流程模板"
                    layout="stack"
                    value={activeTemplateName}
                    onChange={(fileName) => {
                      onTemplateChange(fileName);
                      setMenuOpen(false);
                    }}
                    options={templateOptions.map((tpl) => ({
                      value: tpl.fileName,
                      label: TEMPLATE_LABELS[tpl.fileName] ?? tpl.fileName,
                    }))}
                  />
                </div>

                <div className="studio-popover-footer-actions">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      onToggleTheme();
                    }}
                  >
                    {theme === 'dark' ? '☀️ 暖光浅色' : '🌙 护眼深色'}
                  </button>

                  {authMode === 'authenticated' && authUser ? (
                    <>
                      {impersonatingAdmin ? (
                        <button
                          type="button"
                          className="btn btn-warning"
                          onClick={() => {
                            setMenuOpen(false);
                            onExitActAs();
                          }}
                        >
                          退出代班
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenChangePassword();
                        }}
                      >
                        改密
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          setMenuOpen(false);
                          onLogout();
                        }}
                      >
                        退出 ({authUser.username})
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenLogin();
                      }}
                    >
                      账号登录
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
