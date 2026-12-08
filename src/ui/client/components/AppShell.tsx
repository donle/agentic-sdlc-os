/**
 * @file AppShell.tsx
 * @description 新版应用外壳：
 * - 左侧 5 个大入口（第 1 级），每个入口带一句白话说明；「等我确认」带跳动的数字；
 * - 顶部只放：面包屑（你在哪）+ 当前项目切换 + 一个大大的「新项目」；
 * - 入口内的页签（第 2 级）；详情统一走抽屉（第 3 级）；
 * - 账号、身份切换、主题、流程模板全部收进左下角「我」的小菜单。
 * 窄屏（≤ 860px）时左侧入口自动变成底部 Tab 栏。
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PerspectiveState } from '../lib/perspective.ts';
import { humanizeText } from '../lib/plainLanguage.ts';
import { SECTIONS, sectionSpec, type NavLocation, type SectionKey } from '../lib/navigation.ts';
import type {
  AuthUserDto,
  DashboardStateDto,
  RunListItemDto,
  WorkflowTemplateItemDto,
} from '../types.ts';
import { AgentAvatar } from './AgentAvatar.tsx';
import { Buddy } from './Buddy.tsx';

const TEMPLATE_LABELS: Record<string, string> = {
  'enterprise_sdlc.yaml': '完整流程（6 位同事）',
  'backend_api_only.yaml': '只做后端（4 位同事）',
};

function SectionIcon({ section }: { section: SectionKey }) {
  const common = {
    viewBox: '0 0 32 32',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2.2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  switch (section) {
    case 'home':
      return (
        <svg {...common}>
          <path d="M5 15.5 L16 6 L27 15.5" />
          <path d="M8.5 13 V26 H23.5 V13" />
          <path d="M13.5 26 V19.5 H18.5 V26" />
        </svg>
      );
    case 'dialogues':
      return (
        <svg {...common}>
          <path d="M5 8.5 a3 3 0 0 1 3 -3 H24 a3 3 0 0 1 3 3 V19.5 a3 3 0 0 1 -3 3 H13 l-5.5 4.2 V22.5 H8 a3 3 0 0 1 -3 -3 Z" />
          <path d="M10.5 12.5 H21.5" />
          <path d="M10.5 16.8 H17.5" />
        </svg>
      );
    case 'inbox':
      return (
        <svg {...common}>
          <path d="M11 17 V8.5 a2 2 0 0 1 4 0 V15" />
          <path d="M15 14 V6.5 a2 2 0 0 1 4 0 V15" />
          <path d="M19 14.5 V8.5 a2 2 0 0 1 4 0 V18 c0 5 -3.5 8.5 -8 8.5 c-3.5 0 -5.5 -1.5 -7.5 -4.5 L5 17.5 a2 2 0 0 1 3.2 -2.3 L11 18" />
        </svg>
      );
    case 'projects':
      return (
        <svg {...common}>
          <path d="M4.5 9.5 a2 2 0 0 1 2 -2 H12.5 L15 10.5 H25.5 a2 2 0 0 1 2 2 V24 a2 2 0 0 1 -2 2 H6.5 a2 2 0 0 1 -2 -2 Z" />
          <path d="M10 18.5 H22" />
        </svg>
      );
    case 'team':
      return (
        <svg {...common}>
          <circle cx="11.5" cy="11" r="4" />
          <circle cx="22" cy="12.5" r="3.2" />
          <path d="M4 25.5 c0.5 -5 3.5 -7.5 7.5 -7.5 s7 2.5 7.5 7.5" />
          <path d="M19.5 19.2 c1 -0.6 1.8 -0.8 2.8 -0.8 c3 0 5.2 2.2 5.6 6" />
        </svg>
      );
  }
}

function statusWord(status: string): { text: string; tone: 'ok' | 'wait' | 'bad' | 'busy' } {
  switch (status) {
    case 'COMPLETED':
      return { text: '做完了', tone: 'ok' };
    case 'PAUSED_AT_HUMAN_GATE':
      return { text: '等你确认', tone: 'wait' };
    case 'ABORTED':
    case 'ABORTED_TOKEN_BUDGET':
      return { text: '卡住了', tone: 'bad' };
    default:
      return { text: '进行中', tone: 'busy' };
  }
}

function ProjectSwitcher({
  runs,
  currentRunId,
  onRunChange,
  onSeeAll,
}: {
  runs: ReadonlyArray<RunListItemDto>;
  currentRunId?: string;
  onRunChange: (runId: string) => void;
  onSeeAll: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useOutsideClose(open, ref, () => setOpen(false));
  const current = runs.find((r) => r.runId === currentRunId);
  if (runs.length === 0) {
    return null;
  }
  return (
    <div className="cz-switcher" ref={ref}>
      <button
        type="button"
        className={`cz-switcher-btn ${open ? 'is-open' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="cz-switcher-kicker">当前项目</span>
        <span className="cz-switcher-title">{current?.title ?? '选择一个项目'}</span>
        <svg className="cz-caret" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M2.5 4.5 L6 8 L9.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      </button>
      {open ? (
        <div className="cz-pop cz-switcher-pop" role="listbox">
          {runs.map((r) => {
            const s = statusWord(r.status);
            const done = r.completedStagesCount ?? 0;
            const total = r.totalStagesCount ?? 6;
            return (
              <button
                key={r.runId}
                type="button"
                role="option"
                aria-selected={r.runId === currentRunId}
                className={`cz-switcher-item ${r.runId === currentRunId ? 'is-active' : ''}`}
                onClick={() => {
                  onRunChange(r.runId);
                  setOpen(false);
                }}
              >
                <AgentAvatar
                  roleOrStage={r.currentStageId ?? 'PM_AGENT'}
                  size="sm"
                  mood={s.tone === 'wait' ? 'waiting' : s.tone === 'ok' ? 'celebrating' : 'working'}
                />
                <span className="cz-switcher-meta">
                  <strong>{r.title}</strong>
                  <small>
                    {done}/{total} 步 · <i className={`cz-dot is-${s.tone}`} /> {s.text}
                  </small>
                </span>
              </button>
            );
          })}
          <button
            type="button"
            className="cz-pop-link"
            onClick={() => {
              setOpen(false);
              onSeeAll();
            }}
          >
            查看全部项目 →
          </button>
        </div>
      ) : null}
    </div>
  );
}

function useOutsideClose(
  open: boolean,
  ref: React.RefObject<HTMLElement | null>,
  close: () => void,
): void {
  useEffect(() => {
    if (!open) {
      return;
    }
    const onDown = (ev: MouseEvent) => {
      if (ref.current && !ref.current.contains(ev.target as Node)) {
        close();
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        close();
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, ref, close]);
}

export interface AppShellProps {
  readonly state: DashboardStateDto | null;
  readonly location: NavLocation;
  readonly theme: 'light' | 'dark';
  readonly sseConnected: boolean;
  readonly authMode: 'loading' | 'authenticated' | 'unauthenticated' | 'demo_mode';
  readonly authUser: AuthUserDto | null;
  readonly impersonatingAdmin: AuthUserDto | null;
  readonly templates: ReadonlyArray<WorkflowTemplateItemDto>;
  readonly perspective: PerspectiveState;
  readonly onNavigate: (loc: NavLocation) => void;
  readonly onActorChange: (userId: string) => void;
  readonly onRunChange: (runId: string) => void;
  readonly onTemplateChange: (fileName: string) => void;
  readonly onOpenNewProposal: () => void;
  readonly onOpenProfile: () => void;
  readonly onToggleTheme: () => void;
  readonly onOpenLogin: () => void;
  readonly onOpenChangePassword: () => void;
  readonly onLogout: () => void;
  readonly onExitActAs: () => void;
  readonly onOpenGallery: () => void;
  readonly children: ReactNode;
}

export function AppShell(props: AppShellProps) {
  const {
    state,
    location,
    theme,
    sseConnected,
    authMode,
    authUser,
    impersonatingAdmin,
    templates,
    perspective,
    onNavigate,
  } = props;
  const [meOpen, setMeOpen] = useState(false);
  const meRef = useRef<HTMLDivElement | null>(null);
  useOutsideClose(meOpen, meRef, () => setMeOpen(false));

  const pendingCount = (state?.notifications ?? []).filter(
    (n) => n.requiresHumanAction && !n.resolved,
  ).length;
  const currentActor = state?.rbacContext?.currentUser;
  const roster = state?.rbacContext?.roster ?? [];
  const canSwitchActor =
    authMode === 'demo_mode' || authUser?.tier === 'ADMIN' || impersonatingAdmin?.tier === 'ADMIN';
  const rawActiveTemplate = state?.workflowDslSummary?.activeTemplateFile ?? 'enterprise_sdlc.yaml';
  const activeTemplateName = rawActiveTemplate.split(/[\\/]/).pop() ?? 'enterprise_sdlc.yaml';
  const templateOptions: ReadonlyArray<WorkflowTemplateItemDto> =
    templates.length > 0 ? templates : [{ fileName: activeTemplateName }];

  const section = sectionSpec(location.section);
  const activeTab = section.tabs.find((t) => t.key === location.tab) ?? null;
  const activeIndex = SECTIONS.findIndex((s) => s.key === location.section);

  return (
    <div className="cz-app">
      <aside className="cz-rail" aria-label="主导航">
        <button
          type="button"
          className="cz-brand"
          onClick={() => onNavigate({ section: 'home', tab: null })}
          title="回到「今天」"
        >
          <span className="cz-brand-mark" aria-hidden="true">
            <img src="/assets/agents/pm-studio.jpg" alt="" />
          </span>
          <span className="cz-brand-text">
            <strong>暖光工作室</strong>
            <small>你的 AI 研发小队</small>
          </span>
        </button>

        {perspective.isAdmin ? (
          <button type="button" className="cz-new-btn" onClick={props.onOpenNewProposal}>
            <span aria-hidden="true">＋</span> 创建项目
          </button>
        ) : null}

        <nav className="cz-nav" style={{ '--cz-active': activeIndex } as React.CSSProperties}>
          <span className="cz-nav-blob" aria-hidden="true" />
          {SECTIONS.map((s) => {
            const isActive = s.key === location.section;
            return (
              <button
                key={s.key}
                type="button"
                className={`cz-nav-item ${isActive ? 'is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onNavigate({ section: s.key, tab: null })}
              >
                <span className="cz-nav-icon" aria-hidden="true">
                  <SectionIcon section={s.key} />
                </span>
                <span className="cz-nav-text">
                  <strong>{s.label}</strong>
                  <small>{s.hint}</small>
                </span>
                {s.key === 'inbox' && pendingCount > 0 ? (
                  <span className="cz-nav-badge" aria-label={`${pendingCount} 件等你确认`}>
                    {pendingCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="cz-me" ref={meRef}>
          {meOpen ? (
            <div className="cz-pop cz-me-pop" role="menu">
              {canSwitchActor && roster.length > 0 ? (
                <div className="cz-pop-section">
                  <div className="cz-pop-label">换个身份看看</div>
                  <div className="cz-actor-grid">
                    {roster.map((member) => (
                      <button
                        key={member.userId}
                        type="button"
                        className={`cz-actor ${currentActor?.userId === member.userId ? 'is-active' : ''}`}
                        onClick={() => {
                          props.onActorChange(member.userId);
                          setMeOpen(false);
                        }}
                      >
                        <Buddy look="human" size={26} mood="idle" title={member.displayName} />
                        <span>{humanizeText(member.displayName)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="cz-pop-section">
                <div className="cz-pop-label">新项目默认用哪套流程</div>
                <div className="cz-template-row">
                  {templateOptions.map((tpl) => (
                    <button
                      key={tpl.fileName}
                      type="button"
                      className={`cz-template ${tpl.fileName === activeTemplateName ? 'is-active' : ''}`}
                      onClick={() => {
                        props.onTemplateChange(tpl.fileName);
                        setMeOpen(false);
                      }}
                    >
                      {TEMPLATE_LABELS[tpl.fileName] ?? tpl.fileName.replace(/\.ya?ml$/, '')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="cz-pop-section cz-pop-list">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMeOpen(false);
                    props.onOpenProfile();
                  }}
                >
                  项目档案与拍板记录
                </button>
                <button type="button" role="menuitem" onClick={props.onToggleTheme}>
                  {theme === 'dark' ? '切换到白天模式' : '切换到夜间模式'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMeOpen(false);
                    props.onOpenGallery();
                  }}
                >
                  界面组件预览
                </button>
                {authMode === 'authenticated' && authUser ? (
                  <>
                    {impersonatingAdmin ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMeOpen(false);
                          props.onExitActAs();
                        }}
                      >
                        退出代班，回到我自己
                      </button>
                    ) : null}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMeOpen(false);
                        props.onOpenChangePassword();
                      }}
                    >
                      修改密码
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="is-danger"
                      onClick={() => {
                        setMeOpen(false);
                        props.onLogout();
                      }}
                    >
                      退出登录
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMeOpen(false);
                      props.onOpenLogin();
                    }}
                  >
                    登录账号
                  </button>
                )}
              </div>
            </div>
          ) : null}
          <button
            type="button"
            className={`cz-me-btn ${meOpen ? 'is-open' : ''}`}
            onClick={() => setMeOpen((o) => !o)}
            aria-haspopup="menu"
            aria-expanded={meOpen}
          >
            <span className="cz-me-face">
              <Buddy look="human" size={36} mood="idle" title="我" />
            </span>
            <span className="cz-me-text">
              <strong>
                {humanizeText(currentActor?.displayName ?? authUser?.displayName ?? '访客')}
              </strong>
              <small>
                {currentActor?.teamName
                  ? `${currentActor.teamName}`
                  : perspective.isAdmin
                    ? '全部 Team 总管'
                    : (currentActor?.jobTitle ?? '团队成员')}
              </small>
            </span>
            <span
              className={`cz-live ${sseConnected ? 'is-on' : ''}`}
              title={sseConnected ? '实时同步中' : '未连接实时同步'}
            />
          </button>
        </div>
      </aside>

      <div className="cz-main">
        {impersonatingAdmin && authUser ? (
          <div className="cz-impersonate">
            你正在以 <strong>{authUser.displayName}</strong> 的身份操作（由{' '}
            {impersonatingAdmin.displayName} 代班）， 所有确认都会记在 TA 名下。
            <button type="button" onClick={props.onExitActAs}>
              回到我自己
            </button>
          </div>
        ) : null}

        <header className="cz-header">
          <div className="cz-crumbs" aria-label="你在这里">
            <button type="button" onClick={() => onNavigate({ section: section.key, tab: null })}>
              {section.label}
            </button>
            {activeTab ? (
              <>
                <span aria-hidden="true">›</span>
                <span className="is-here">{activeTab.label}</span>
              </>
            ) : null}
            {currentActor?.teamName ? (
              <span className="cz-team-badge">
                {perspective.isAdmin ? '全部 Team 视角' : currentActor.teamName}
              </span>
            ) : null}
          </div>
          <div className="cz-header-right">
            <ProjectSwitcher
              runs={state?.allRunsList ?? []}
              currentRunId={state?.run?.runId}
              onRunChange={props.onRunChange}
              onSeeAll={() => onNavigate({ section: 'projects', tab: 'all' })}
            />
          </div>
        </header>

        {section.tabs.length > 0 ? (
          <div className="cz-tabs" role="tablist">
            {section.tabs.map((t) => {
              const isActive = t.key === location.tab;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`cz-tab ${isActive ? 'is-active' : ''}`}
                  onClick={() => onNavigate({ section: section.key, tab: t.key })}
                >
                  <strong>{t.label}</strong>
                  <small>{t.hint}</small>
                </button>
              );
            })}
          </div>
        ) : null}

        <main className="cz-content" key={`${location.section}/${location.tab ?? ''}`}>
          {props.children}
        </main>
      </div>
    </div>
  );
}
