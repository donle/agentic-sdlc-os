/**
 * @file PublicHomeView.tsx
 * @description 未登录产品落地页。
 *
 * 这一版把「暖光工作室」当作一个真正的产品来介绍，而不是把工作室里的按钮搬到首页：
 * - 首屏用一句话讲清差异：不是一个 AI 在聊天，是一支小队在交付；
 * - 能力区用「真实原型 / 可运行代码 / 门禁 / 回退 / 权限」五张实物卡片说明价值；
 * - 中间保留可交互的工作室演示，并把设计原型与源码作为独立的「实物证据」摆出来；
 * - 角色区讲清访客、成员、管理员三种视角的边界，最后再落到登录。
 */

import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from 'react';
import { ApiHttpError, type WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import { AnimeStudioStage } from '../components/AnimeStudioStage.tsx';
import { Buddy } from '../components/Buddy.tsx';
import { DeliverablePreviewCard } from '../components/DeliverablePreviewCard.tsx';
import { personaFor } from '../lib/agentPersona.ts';
import type { AuthUserDto, DashboardStateDto, SnapshotRecordDto } from '../types.ts';

interface Showcase {
  readonly title: string;
  readonly summary: string;
  readonly designHtml: string | null;
  readonly designSource?: 'file' | 'artifact' | null;
  readonly codePath: string | null;
  readonly codeText: string | null;
  readonly dashboard: DashboardStateDto | null;
}

interface NavItem {
  readonly href: string;
  readonly label: string;
}

const NAV_ITEMS: ReadonlyArray<NavItem> = [
  { href: '#capabilities', label: '产品能力' },
  { href: '#how', label: '怎么运作' },
  { href: '#demo', label: '现场演示' },
  { href: '#roles', label: '角色权限' },
  { href: '#faq', label: '常见问题' },
];

const HERO_STATS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '06', label: '个专职 Agent' },
  { value: '06', label: '道阶段门禁' },
  { value: '03', label: '级可见视角' },
];

const PIPELINE_STAGES: ReadonlyArray<{ stageId: string; step: string; duty: string }> = [
  { stageId: 'STAGE_1_PM', step: '01', duty: '拆需求' },
  { stageId: 'STAGE_2_PD', step: '02', duty: '画界面' },
  { stageId: 'STAGE_3A_TECH_SPEC', step: '03', duty: '定方案' },
  { stageId: 'STAGE_3B_ENGINEER', step: '04', duty: '写代码' },
  { stageId: 'STAGE_4_QA', step: '05', duty: '做验收' },
  { stageId: 'STAGE_5_DA', step: '06', duty: '看效果' },
];

const AGENT_STAGE_IDS: ReadonlyArray<string> = [
  'PM_AGENT',
  'PD_AGENT',
  'TECH_LEAD_AGENT',
  'ENGINEER_AGENT',
  'QA_AGENT',
  'DA_AGENT',
];

const ROLE_CARDS: ReadonlyArray<{
  key: string;
  eyebrow: string;
  title: string;
  tagline: string;
  points: ReadonlyArray<string>;
  footer: string;
}> = [
  {
    key: 'visitor',
    eyebrow: '访客 · 无需登录',
    title: '先看懂，再决定',
    tagline: '把完整演示摊开给你看',
    points: [
      '浏览落地页与正在运行的工作室演示',
      '打开各环节的交付物，看设计、代码和验收',
      '不能拍板，也不能进入团队的真实项目',
    ],
    footer: '登录后成为团队里的环节成员',
  },
  {
    key: 'member',
    eyebrow: '普通成员 · MEMBER',
    title: '在自己的 Team 里推进',
    tagline: '认领项目内 Agent，管理配置并参与对应门禁',
    points: [
      '进入本 Team 的项目，查看全部阶段与 Agent 运行记录',
      '认领项目内 Agent，管理它的知识库、插件与参数',
      '在对应 Agent 的门禁上留言、Approve / Reject',
      '不能创建项目或 Agent 团队；未认领时只读',
    ],
    footer: 'Team 由管理员分配；项目内 Agent 需自行认领',
  },
  {
    key: 'admin',
    eyebrow: '管理员 · ADMIN',
    title: '看见全局，也守住边界',
    tagline: '跨 Team、跨阶段的最高权限',
    points: [
      '创建 Agent 团队与项目，填写任务描述',
      '管理账号与 Team；可处理任意环节的留言与门禁',
      '跨 Team 查看全部项目；代班视角与全量审计',
    ],
    footer: '建议只授予少数项目负责人',
  },
];

const PERMISSION_ROWS: ReadonlyArray<{
  label: string;
  visitor: string;
  member: string;
  admin: string;
}> = [
  { label: '查看公开演示', visitor: '✓', member: '✓', admin: '✓' },
  { label: '进入本 Team 项目', visitor: '—', member: '✓', admin: '全部 Team' },
  { label: '创建 Agent 团队', visitor: '—', member: '—', admin: '✓' },
  { label: '创建项目与任务描述', visitor: '—', member: '—', admin: '✓' },
  { label: '认领项目内 Agent', visitor: '—', member: '✓', admin: '✓' },
  { label: '管理已认领 Agent 的 KB / 插件', visitor: '—', member: '仅认领', admin: '✓' },
  { label: '门禁留言 / Approve / Reject', visitor: '—', member: '已认领 Agent', admin: '全部环节' },
  { label: '用户与权限管理', visitor: '—', member: '—', admin: '✓' },
  { label: '代班视角', visitor: '—', member: '—', admin: '✓' },
];

const FAQS: ReadonlyArray<{ question: string; answer: string }> = [
  {
    question: '这套系统到底在做什么？',
    answer:
      '它把一次产品研发拆成六个可验收的环节：需求、界面、技术方案、编码、验收、效果复盘。六个专职 Agent 按一条 DAG 流水线依次交付，关键节点由人拍板，最终留下页面、源码、测试报告与完整审计。',
  },
  {
    question: 'AI 会自己决定放行吗？',
    answer:
      '不会全部自己决定。低风险结果可以自动通过并留痕；涉及数据、权限、支付或范围变化的高风险结果，会停在对应负责人或管理员面前，等人确认。被退回的环节会生成新分支，旧版本继续留档。',
  },
  {
    question: '演示里的设计和代码是真的吗？',
    answer:
      '是真的。设计是可直接打开的 HTML 原型，代码是沙箱工作区里的真实文件。演示区可以直接预览；登录后，在权限范围内还可以编辑源码并触发单测与安全扫描。',
  },
  {
    question: '成员和管理员看到的内容差在哪？',
    answer:
      '普通成员可以进入自己 Team 的项目，查看全部阶段与 Agent 运行记录；认领某个项目内 Agent 后，才能管理它的知识库/插件，并在它的门禁上留言、Approve / Reject。管理员负责创建 Agent 团队与项目，并可处理任意环节的门禁和成员管理。',
  },
  {
    question: '数据会被发到外部吗？',
    answer:
      '支持单机私有化部署，项目数据、账号与会话都可以留在自己的机器或内网。模型网关也可以按部署方式接入本地模型或私有网关；具体边界取决于你的部署配置，而不是产品本身强制上云。',
  },
  {
    question: '演示账号怎么用？',
    answer:
      '本地演示环境的初始账号是 admin / admin，首次登录会强制修改口令。正式部署时请替换初始口令，并由管理员为团队成员创建独立账号。',
  },
];

type DemoView = 'design' | 'code';

function Icon({
  name,
  className = '',
}: {
  name:
    | 'arrow'
    | 'browser'
    | 'code'
    | 'shield'
    | 'branch'
    | 'users'
    | 'layers'
    | 'spark'
    | 'check'
    | 'menu'
    | 'close'
    | 'play'
    | 'lock';
  className?: string;
}) {
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    className: `lp-icon ${className}`.trim(),
  };
  switch (name) {
    case 'arrow':
      return (
        <svg {...common}>
          <path d="M4 12h15" />
          <path d="m13 6 6 6-6 6" />
        </svg>
      );
    case 'browser':
      return (
        <svg {...common}>
          <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
          <path d="M3 9h18" />
          <circle cx="6.2" cy="6.8" r=".7" fill="currentColor" stroke="none" />
          <circle cx="8.6" cy="6.8" r=".7" fill="currentColor" stroke="none" />
          <path d="M6 13h7" />
          <path d="M6 16.5h4.5" />
        </svg>
      );
    case 'code':
      return (
        <svg {...common}>
          <path d="m8.5 8-4 4 4 4" />
          <path d="m15.5 8 4 4-4 4" />
          <path d="m13 5-2 14" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...common}>
          <path d="M12 3.5 19 6v5.2c0 4.3-2.8 7.5-7 9.3-4.2-1.8-7-5-7-9.3V6Z" />
          <path d="m9 12 2.1 2.1L15.4 10" />
        </svg>
      );
    case 'branch':
      return (
        <svg {...common}>
          <circle cx="6" cy="6" r="2" />
          <circle cx="6" cy="18" r="2" />
          <circle cx="18" cy="10" r="2" />
          <path d="M6 8v8" />
          <path d="M8 6h4a6 6 0 0 1 6 6" />
          <path d="m16 10 2 2 2-2" />
        </svg>
      );
    case 'users':
      return (
        <svg {...common}>
          <circle cx="9" cy="8" r="3" />
          <path d="M3.5 19c.4-3.5 2.6-5.4 5.5-5.4s5.1 1.9 5.5 5.4" />
          <circle cx="17" cy="9" r="2.2" />
          <path d="M16 13.7c2.4.2 3.9 1.9 4.2 4.5" />
        </svg>
      );
    case 'layers':
      return (
        <svg {...common}>
          <path d="m12 3 8 4.5-8 4.5-8-4.5Z" />
          <path d="m4 12 8 4.5 8-4.5" />
          <path d="m4 16.5 8 4.5 8-4.5" />
        </svg>
      );
    case 'spark':
      return (
        <svg {...common}>
          <path d="M12 3v4" />
          <path d="M12 17v4" />
          <path d="M3 12h4" />
          <path d="M17 12h4" />
          <path d="m5.6 5.6 2.8 2.8" />
          <path d="m15.6 15.6 2.8 2.8" />
          <path d="m18.4 5.6-2.8 2.8" />
          <path d="m8.4 15.6-2.8 2.8" />
        </svg>
      );
    case 'check':
      return (
        <svg {...common}>
          <path d="m5 12.5 4.2 4.2L19 6.8" />
        </svg>
      );
    case 'menu':
      return (
        <svg {...common}>
          <path d="M4 7h16" />
          <path d="M4 12h16" />
          <path d="M4 17h16" />
        </svg>
      );
    case 'close':
      return (
        <svg {...common}>
          <path d="m6 6 12 12" />
          <path d="M18 6 6 18" />
        </svg>
      );
    case 'play':
      return (
        <svg {...common}>
          <path d="M8 5.5v13l10-6.5Z" />
        </svg>
      );
    case 'lock':
      return (
        <svg {...common}>
          <rect x="4.5" y="10" width="15" height="10" rx="2" />
          <path d="M8 10V7.6a4 4 0 0 1 8 0V10" />
        </svg>
      );
  }
}

function SectionHead({
  eyebrow,
  title,
  lead,
  align = 'left',
  invert = false,
}: {
  eyebrow: string;
  title: ReactNode;
  lead?: string;
  align?: 'left' | 'center';
  invert?: boolean;
}) {
  return (
    <div
      className={`lp-section-head ${align === 'center' ? 'is-center' : ''} ${invert ? 'is-invert' : ''}`}
      data-reveal
    >
      <p className="lp-eyebrow">
        <span className="lp-eyebrow-line" aria-hidden="true" />
        {eyebrow}
      </p>
      <h2>{title}</h2>
      {lead ? <p className="lp-section-lead">{lead}</p> : null}
    </div>
  );
}

function useLandingMotion(): void {
  useEffect(() => {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
    if (nodes.length === 0) {
      return;
    }
    if (!('IntersectionObserver' in window)) {
      nodes.forEach((node) => node.classList.add('is-in'));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-in');
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -6% 0px' },
    );
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, []);
}

function useScrollState(): { scrolled: boolean; progress: number } {
  const [scrolled, setScrolled] = useState(false);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const update = () => {
      const scrollTop = window.scrollY;
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      setScrolled(scrollTop > 14);
      setProgress(scrollable > 0 ? Math.min(100, Math.max(0, (scrollTop / scrollable) * 100)) : 0);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  return { scrolled, progress };
}

function countDeliveredStages(
  dashboard: DashboardStateDto | null | undefined,
  pipeline: ReadonlyArray<string>,
): number {
  const run = dashboard?.run;
  if (!run) {
    return 0;
  }
  let done = 0;
  for (const stageId of pipeline) {
    const snap = (run.snapshots ?? []).find(
      (item) =>
        item.stageId === stageId &&
        item.branchId === run.activeBranchId &&
        item.state !== 'SUPERSEDED',
    );
    if (
      run.status === 'COMPLETED' ||
      snap?.state === 'APPROVED' ||
      snap?.state === 'AUTO_APPROVED_LOW_RISK'
    ) {
      done += 1;
    }
  }
  return done;
}

function loginErrorMessage(error: unknown): string {
  if (error instanceof ApiHttpError) {
    if (error.statusCode === 423) {
      return `尝试次数过多，请在 ${error.retryAfterSec ?? 60} 秒后再试。`;
    }
    if (error.statusCode === 403) {
      return '这个账号已被停用，请联系管理员。';
    }
    if (error.statusCode === 401) {
      return '账号或口令不正确，请再试一次。';
    }
    return error.message;
  }
  return error instanceof Error ? error.message : '登录没成功，请稍后再试。';
}

export function PublicHomeView({
  apiClient,
  onLoginSuccess,
}: {
  apiClient: WorkbenchApiClient;
  onLoginSuccess: (user: AuthUserDto) => void;
}) {
  const [showcase, setShowcase] = useState<Showcase | null>(null);
  const [showcaseFailed, setShowcaseFailed] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const { scrolled, progress } = useScrollState();

  useLandingMotion();

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/public/showcase')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('showcase unavailable'))))
      .then((json: { ok?: boolean; data?: Showcase }) => {
        if (!cancelled && json.ok && json.data) {
          setShowcase(json.data);
          if (!json.data.dashboard) {
            setShowcaseFailed(true);
          }
        } else if (!cancelled) {
          setShowcaseFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setShowcaseFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!username.trim() || !password) {
      setErrorMessage('请输入账号和口令');
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const user = await apiClient.login(username.trim(), password);
      onLoginSuccess(user);
    } catch (err) {
      setErrorMessage(loginErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const closeMenu = () => setMenuOpen(false);

  return (
    <div className="lp">
      <header className={`lp-nav ${scrolled ? 'is-scrolled' : ''}`}>
        <div className="lp-shell lp-nav-inner">
          <a className="lp-brand" href="#top" onClick={closeMenu}>
            <span className="lp-brand-mark" aria-hidden="true">
              <img src="/assets/agents/pm-studio.jpg" alt="" />
            </span>
            <span className="lp-brand-text">
              <strong>暖光工作室</strong>
              <small>AGENTIC SDLC OS</small>
            </span>
          </a>

          <nav className={`lp-links ${menuOpen ? 'is-open' : ''}`} aria-label="页面导航">
            {NAV_ITEMS.map((item) => (
              <a key={item.href} href={item.href} onClick={closeMenu}>
                {item.label}
              </a>
            ))}
          </nav>

          <div className="lp-nav-actions">
            <a className="lp-btn lp-btn-quiet lp-nav-demo" href="#demo" onClick={closeMenu}>
              <Icon name="play" />
              看演示
            </a>
            <a className="lp-btn lp-btn-primary" href="#enter" onClick={closeMenu}>
              登录进入
              <Icon name="arrow" />
            </a>
            <button
              type="button"
              className="lp-menu-btn"
              aria-label={menuOpen ? '关闭菜单' : '打开菜单'}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <Icon name={menuOpen ? 'close' : 'menu'} />
            </button>
          </div>
        </div>
        <span className="lp-scroll-progress" style={{ width: `${progress}%` }} aria-hidden="true" />
      </header>

      <main>
        <section className="lp-hero" id="top">
          <div className="lp-hero-wash" aria-hidden="true" />
          <div className="lp-shell lp-hero-grid">
            <div className="lp-hero-copy" data-reveal>
              <p className="lp-eyebrow">
                <span className="lp-pulse" aria-hidden="true" />
                AI 原生研发流水线 · 单机私有化
              </p>
              <h1>
                不是在和 AI 聊天，
                <br />
                <span className="lp-h1-accent">是一支小队在交付。</span>
              </h1>
              <p className="lp-lead">
                暖光工作室把产品、设计、架构、研发、测试和数据装进一条可回滚的研发流水线。
                每一步都有真实交付物、人工门禁和完整审计——你随时能看到进展，也随时能叫停。
              </p>
              <div className="lp-hero-actions">
                <a className="lp-btn lp-btn-primary lp-btn-lg" href="#demo">
                  进入现场演示
                  <Icon name="arrow" />
                </a>
                <a className="lp-btn lp-btn-quiet lp-btn-lg" href="#enter">
                  登录我的工作室
                </a>
              </div>
              <p className="lp-hero-note">
                <Icon name="check" />
                访客无需登录，直接看完整演示
                <span aria-hidden="true">·</span>
                登录后进入自己的 Team
              </p>
              <dl className="lp-stats">
                {HERO_STATS.map((stat) => (
                  <div key={stat.label}>
                    <dt>{stat.value}</dt>
                    <dd>{stat.label}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <HeroVisual showcase={showcase} />
          </div>

          <div className="lp-shell">
            <SquadRibbon />
          </div>
        </section>

        <CapabilitySection />
        <HowSection />
        <DemoSection showcase={showcase} showcaseFailed={showcaseFailed} />
        <RolesSection />
        <SquadSection />
        <FaqSection />
        <EnterSection
          username={username}
          password={password}
          submitting={submitting}
          errorMessage={errorMessage}
          onUsernameChange={setUsername}
          onPasswordChange={setPassword}
          onClearError={() => setErrorMessage(null)}
          onSubmit={handleSubmit}
        />
      </main>

      <LandingFooter />
    </div>
  );
}

function HeroVisual({ showcase }: { showcase: Showcase | null }) {
  const dashboard = showcase?.dashboard ?? null;
  const run = dashboard?.run;
  const pipeline = dashboard?.stagePipelineOrder ?? [];
  const total = pipeline.length > 0 ? pipeline.length : 6;
  const done = run ? countDeliveredStages(dashboard, pipeline) : 0;
  const progressPct = total > 0 ? Math.round((done / total) * 100) : 0;
  const currentPersona = personaFor(run?.currentStageId ?? 'STAGE_4_QA');

  return (
    <div className="lp-hero-art" data-reveal>
      <figure className="lp-photo">
        <img src="/assets/studio/welcome-banner.png" alt="暖光工作室的晨光工作桌" />
        <figcaption>
          <span className="lp-live-chip">
            <i aria-hidden="true" />
            {showcase ? '演示项目实时同步' : '工作室演示'}
          </span>
          <span className="lp-photo-note">给想法一张桌子，也给交付一条路线</span>
        </figcaption>
      </figure>

      <div className="lp-float lp-float-run">
        <div className="lp-float-top">
          <span className="lp-float-kicker">当前项目</span>
          <span className="lp-float-badge">{run ? `${done}/${total} 已交付` : '准备中'}</span>
        </div>
        <strong className="lp-float-title">
          {run?.title ?? '企业统一结算中心与多币种清分服务'}
        </strong>
        <div className="lp-progress" aria-hidden="true">
          <i style={{ width: `${run ? Math.max(progressPct, 6) : 18}%` }} />
        </div>
        <div className="lp-float-meta">
          <span>
            {run
              ? `${currentPersona.personName} · ${currentPersona.doingLine}`
              : '六个岗位依次接力'}
          </span>
          <span>{run ? '等你确认' : '访客可看'}</span>
        </div>
      </div>

      <div className="lp-float lp-float-art">
        <span className="lp-float-kicker">这一轮已经交出</span>
        <ul>
          <li>
            <span className="lp-art-mark is-done">
              <Icon name="check" />
            </span>
            <span>
              <strong>需求文档</strong>
              <small>验收标准与边界</small>
            </span>
          </li>
          <li>
            <span className="lp-art-mark is-done">
              <Icon name="check" />
            </span>
            <span>
              <strong>可交互原型</strong>
              <small>点开就是真实页面</small>
            </span>
          </li>
          <li>
            <span className="lp-art-mark is-hot">
              <Icon name="spark" />
            </span>
            <span>
              <strong>源码与单测</strong>
              <small>沙箱里可读可运行</small>
            </span>
          </li>
        </ul>
      </div>

      <a className="lp-float lp-float-gate" href="#demo">
        <span className="lp-gate-icon" aria-hidden="true">
          ✋
        </span>
        <span>
          <strong>有一份验收在等你</strong>
          <small>孙工交回了测试报告</small>
        </span>
        <Icon name="arrow" />
      </a>
    </div>
  );
}

function SquadRibbon() {
  return (
    <div className="lp-ribbon" data-reveal>
      <div className="lp-ribbon-label">
        <span>一条流水线</span>
        <strong>六次交接</strong>
      </div>
      <ol className="lp-ribbon-track">
        {PIPELINE_STAGES.map((stage, index) => {
          const persona = personaFor(stage.stageId);
          return (
            <li key={stage.stageId}>
              <span className="lp-ribbon-step">{stage.step}</span>
              <Buddy roleOrStage={stage.stageId} mood="idle" size={40} delay={index * 0.2} />
              <span className="lp-ribbon-name">
                <strong>{persona.personName}</strong>
                <small>{stage.duty}</small>
              </span>
              {index < PIPELINE_STAGES.length - 1 ? (
                <span className="lp-ribbon-line" aria-hidden="true" />
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function CapabilitySection() {
  return (
    <section className="lp-section" id="capabilities">
      <div className="lp-shell">
        <SectionHead
          eyebrow="产品能力"
          title={
            <>
              不是一个聊天框，
              <br />
              是一条能交差的流水线。
            </>
          }
          lead="普通 AI 工具给你一段回答；暖光工作室给你可打开、可运行、可退回、可审计的交付物。下面五件事，是它和聊天机器人真正不同的地方。"
        />

        <div className="lp-bento">
          <article className="lp-bento-card lp-bento-wide" data-reveal>
            <div className="lp-bento-copy">
              <p className="lp-card-kicker">
                <Icon name="browser" />
                01 / 可验收的交付
              </p>
              <h3>
                设计稿不是文字描述，
                <br />
                是能打开的页面。
              </h3>
              <p>
                界面设计师交出的原型会直接渲染成可交互
                HTML。拍板之前，你可以点按钮、切状态、检查真实版式。
              </p>
              <div className="lp-tags">
                <span>真实原型</span>
                <span>可交互</span>
                <span>拍板前可预览</span>
              </div>
            </div>
            <div className="lp-browser" aria-hidden="true">
              <div className="lp-browser-bar">
                <i />
                <i />
                <i />
                <span>prototype / settlement-center</span>
                <em>预览</em>
              </div>
              <div className="lp-browser-page">
                <div className="lp-mock-side">
                  <b>暖光</b>
                  <span className="is-on" />
                  <span />
                  <span />
                  <span />
                  <span className="is-short" />
                </div>
                <div className="lp-mock-main">
                  <div className="lp-mock-topline">
                    <span />
                    <span />
                  </div>
                  <div className="lp-mock-hero">
                    <div>
                      <small>今日清分</small>
                      <strong>¥ 2,480,610.00</strong>
                      <span className="lp-mock-cta">查看批次</span>
                    </div>
                    <div className="lp-mock-chart">
                      <i />
                      <i />
                      <i />
                      <i />
                      <i />
                      <i />
                    </div>
                  </div>
                  <div className="lp-mock-cards">
                    <span />
                    <span />
                    <span />
                  </div>
                  <div className="lp-mock-table">
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
              </div>
            </div>
          </article>

          <article className="lp-bento-card lp-bento-wide lp-bento-code" data-reveal>
            <div className="lp-bento-copy">
              <p className="lp-card-kicker">
                <Icon name="code" />
                02 / 可运行的代码
              </p>
              <h3>
                代码在工作区里，
                <br />
                能读、能改、能跑单测。
              </h3>
              <p>
                工程师的产出落在隔离沙箱。权限内可以打开文件、编辑保存，再让测试执行真实单测与安全扫描。
              </p>
              <div className="lp-tags">
                <span>隔离工作区</span>
                <span>可编辑</span>
                <span>真实单测</span>
              </div>
            </div>
            <div className="lp-code-card" aria-hidden="true">
              <div className="lp-code-bar">
                <span>src/clearing/ClearingService.ts</span>
                <em>已保存</em>
              </div>
              <pre>
                <code>
                  <span className="lp-code-dim">export class</span>{' '}
                  <span className="lp-code-name">ClearingService</span> {'{'}
                  {'\n'}
                  {'  '}
                  <span className="lp-code-dim">async</span>{' '}
                  <span className="lp-code-name">settle</span>(
                  <span className="lp-code-arg">batch: SettlementBatch</span>) {'{'}
                  {'\n'}
                  {'    '}
                  <span className="lp-code-dim">const</span> rate ={' '}
                  <span className="lp-code-dim">await</span>{' '}
                  <span className="lp-code-name">this.rates</span>.lock(batch.currency);
                  {'\n'}
                  {'    '}
                  <span className="lp-code-dim">return</span>{' '}
                  <span className="lp-code-name">this.ledger</span>.append({'{'}
                  {'\n'}
                  {'      '}batchId: batch.id,
                  {'\n'}
                  {'      '}amount: batch.amount.mul(rate),
                  {'\n'}
                  {'      '}idempotencyKey: batch.id,
                  {'\n'}
                  {'    '}
                  {'}'});
                  {'\n'}
                  {'  '}
                  {'}'}
                  {'\n'}
                  {'}'}
                </code>
              </pre>
              <div className="lp-code-foot">
                <span>✓ 4 个测试通过</span>
                <span>0 个安全问题</span>
              </div>
            </div>
          </article>

          <article className="lp-bento-card lp-bento-third" data-reveal>
            <p className="lp-card-kicker">
              <Icon name="shield" />
              03 / 风险门禁
            </p>
            <h3>高风险，必须有人点头。</h3>
            <p>低风险结果自动通过并留痕；高风险停在对应负责人面前，不让 AI 自己拍板。</p>
            <ul className="lp-gate-list">
              <li>
                <span className="lp-gate-dot is-ok" />
                <span>
                  <strong>低风险</strong>
                  <small>自动通过，记录理由</small>
                </span>
                <em>已放行</em>
              </li>
              <li>
                <span className="lp-gate-dot is-wait" />
                <span>
                  <strong>高风险</strong>
                  <small>停下等人工确认</small>
                </span>
                <em>等你</em>
              </li>
              <li>
                <span className="lp-gate-dot is-bad" />
                <span>
                  <strong>被退回</strong>
                  <small>生成新分支再返工</small>
                </span>
                <em>留档</em>
              </li>
            </ul>
          </article>

          <article className="lp-bento-card lp-bento-third" data-reveal>
            <p className="lp-card-kicker">
              <Icon name="branch" />
              04 / 版本与回退
            </p>
            <h3>退回不是删掉，是长出新分支。</h3>
            <p>每次返工都会留下快照。旧版本不消失，随时可以对比、回看、改主意。</p>
            <div className="lp-branch-graphic" aria-hidden="true">
              <span className="lp-branch-node is-main">初版</span>
              <span className="lp-branch-node is-fork">退回</span>
              <span className="lp-branch-node is-new">v2</span>
              <svg viewBox="0 0 260 96" preserveAspectRatio="none">
                <path d="M18 48h84" />
                <path d="M102 48c34 0 38-27 70-27h70" />
                <path d="M102 48c34 0 38 27 70 27h70" />
              </svg>
            </div>
          </article>

          <article className="lp-bento-card lp-bento-third" data-reveal>
            <p className="lp-card-kicker">
              <Icon name="layers" />
              05 / 权限分级
            </p>
            <h3>三种视角，三种边界。</h3>
            <p>
              访客看演示；普通成员认领项目内 Agent 并参与对应门禁；管理员创建团队与项目、掌握全局。
            </p>
            <div className="lp-tier-stack" aria-hidden="true">
              <span>
                <b>01</b> 访客 · 只读演示
              </span>
              <span>
                <b>02</b> 普通成员 · 认领 Agent
              </span>
              <span>
                <b>03</b> 管理员 · 团队与项目
              </span>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}

function HowSection() {
  const steps: ReadonlyArray<{ title: string; text: string; icon: ReactNode }> = [
    {
      title: '写下想法',
      text: '一句话说明目标，选一个 Team 和流程模板。不需要先写需求文档。',
      icon: <Icon name="spark" />,
    },
    {
      title: '小队接力',
      text: '六个专职 Agent 按 DAG 顺序拆解、协商、交付；每个环节都有明确输入与输出。',
      icon: <Icon name="users" />,
    },
    {
      title: '你在门禁前拍板',
      text: '看真实原型、源码和验收报告；通过，或退回重做。每一次决定都写进审计。',
      icon: <Icon name="shield" />,
    },
    {
      title: '带着成果离开',
      text: '页面、代码、测试报告与复盘记录都在同一个工作区，随时可以继续下一版。',
      icon: <Icon name="browser" />,
    },
  ];

  return (
    <section className="lp-section lp-section-alt" id="how">
      <div className="lp-shell">
        <SectionHead
          eyebrow="怎么运作"
          title="把研发拆成四步，把每一步都摊开。"
          lead="你不需要学会指挥 AI，只需要在关键节点做人类最擅长的事：判断、取舍、拍板。"
          align="center"
        />
        <ol className="lp-steps">
          {steps.map((step, index) => (
            <li key={step.title} className="lp-step" data-reveal>
              <span className="lp-step-num">{String(index + 1).padStart(2, '0')}</span>
              <span className="lp-step-icon">{step.icon}</span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
        <p className="lp-how-note" data-reveal>
          <Icon name="lock" />
          每一步都会自动生成快照；通过、退回、返工和代班操作都留痕，不靠口头记忆。
        </p>
      </div>
    </section>
  );
}

function DemoSection({
  showcase,
  showcaseFailed,
}: {
  showcase: Showcase | null;
  showcaseFailed: boolean;
}) {
  const dashboard = showcase?.dashboard ?? null;
  const run = dashboard?.run;
  const pipeline = dashboard?.stagePipelineOrder ?? [];
  const [focusStageId, setFocusStageId] = useState<string | null>(null);
  const [demoView, setDemoView] = useState<DemoView>('design');

  useEffect(() => {
    if (!focusStageId && pipeline.length > 0) {
      setFocusStageId(pipeline[0]);
    }
  }, [focusStageId, pipeline]);

  const stageSnaps = useMemo(() => {
    const map = new Map<string, SnapshotRecordDto>();
    for (const snap of run?.snapshots ?? []) {
      if (snap.branchId === run?.activeBranchId && snap.state !== 'SUPERSEDED') {
        map.set(snap.stageId, snap);
      }
    }
    return map;
  }, [run?.activeBranchId, run?.snapshots]);

  const focusSnap = focusStageId ? (stageSnaps.get(focusStageId) ?? null) : null;
  const completed = countDeliveredStages(dashboard, pipeline);
  const designHtml = showcase?.designHtml ?? '';
  const codeText = showcase?.codeText ?? '';
  const hasDesign = designHtml.length > 0;
  const hasCode = codeText.length > 0;
  const activeView: DemoView | null = hasDesign ? demoView : hasCode ? 'code' : null;
  const focusIndex = focusStageId ? pipeline.indexOf(focusStageId) : -1;

  useEffect(() => {
    if (!hasDesign && hasCode) {
      setDemoView('code');
    }
  }, [hasDesign, hasCode]);

  useEffect(() => {
    if (focusStageId === 'STAGE_2_PD' && hasDesign) {
      setDemoView('design');
    } else if (focusStageId === 'STAGE_3B_ENGINEER' && hasCode) {
      setDemoView('code');
    }
  }, [focusStageId, hasDesign, hasCode]);

  return (
    <section className="lp-section lp-demo-section" id="demo">
      <div className="lp-demo-glow" aria-hidden="true" />
      <div className="lp-shell">
        <div className="lp-demo-head">
          <SectionHead
            eyebrow="现场演示 · LIVE"
            title={
              <>
                现在就看一场
                <br />
                真实协作。
              </>
            }
            lead="这不是录屏。数据来自正在运行的后端：点任意工位、环节或交付物，看看每个角色到底交了什么。访客可以看，拍板要登录。"
            invert
          />
          <div className="lp-demo-meta" data-reveal>
            <span className="lp-demo-live">
              <i aria-hidden="true" />
              {showcase ? '后端实时数据' : showcaseFailed ? '演示暂不可用' : '正在接入演示'}
            </span>
            <strong>{showcase?.title ?? '正在打开演示项目…'}</strong>
            <span className="lp-demo-summary">
              {showcase?.summary ?? '六个岗位、一条流水线，按顺序交出各自的结果。'}
            </span>
            <div className="lp-demo-meta-row">
              <span>{pipeline.length || 6} 个环节</span>
              <span>{completed} 已交付</span>
              <span>访客只读</span>
            </div>
          </div>
        </div>

        {run && dashboard ? (
          <div className="lp-demo-panel" data-reveal>
            <AnimeStudioStage
              state={dashboard}
              nodes={dashboard?.pmCoordinationNodes ?? []}
              onInspectStage={(stageId) => setFocusStageId(stageId)}
              onOpenDialogues={(stageId) => {
                if (stageId) {
                  setFocusStageId(stageId);
                }
              }}
              titleAs="h2"
            />

            <div className="lp-demo-rail" role="tablist" aria-label="演示工作流环节">
              {pipeline.map((stageId, index) => {
                const persona = personaFor(stageId);
                const snap = stageSnaps.get(stageId);
                const isActive = focusStageId === stageId;
                return (
                  <button
                    key={stageId}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={isActive ? 'is-active' : ''}
                    onClick={() => setFocusStageId(stageId)}
                  >
                    <span className="lp-rail-index">{String(index + 1).padStart(2, '0')}</span>
                    <span className="lp-rail-copy">
                      <strong>{persona.personName}</strong>
                      <small>{snap ? '已交付' : '待推进'}</small>
                    </span>
                    <span className={`lp-rail-dot ${snap ? 'is-done' : ''}`} aria-hidden="true" />
                  </button>
                );
              })}
            </div>

            <div className="lp-demo-workbench">
              <div className="lp-demo-deliverable">
                <div className="lp-panel-caption">
                  <span>
                    第 {(focusIndex >= 0 ? focusIndex + 1 : 1).toString().padStart(2, '0')} 步
                    {focusStageId ? ` · ${personaFor(focusStageId).personName}交回的` : ''}
                  </span>
                  <span className="lp-panel-caption-note">访客可查看，不能拍板</span>
                </div>
                {dashboard && focusSnap ? (
                  <DeliverablePreviewCard state={dashboard} snap={focusSnap} />
                ) : (
                  <div className="lp-demo-empty">
                    <Icon name="lock" />
                    <strong>这一步在演示里还没有交付</strong>
                    <span>点上面的环节，看看已经交出来的结果。</span>
                  </div>
                )}
              </div>

              <aside className="lp-demo-viewer">
                <div className="lp-viewer-head">
                  <div className="lp-viewer-tabs" role="tablist" aria-label="实物证据">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeView === 'design'}
                      disabled={!hasDesign}
                      className={activeView === 'design' ? 'is-active' : ''}
                      onClick={() => setDemoView('design')}
                    >
                      设计预览
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeView === 'code'}
                      disabled={!hasCode}
                      className={activeView === 'code' ? 'is-active' : ''}
                      onClick={() => setDemoView('code')}
                    >
                      源码
                    </button>
                  </div>
                  <span className="lp-viewer-source">
                    {activeView === 'design'
                      ? showcase?.designSource === 'file'
                        ? '第 2 步 · 林工 · 原型文件'
                        : '第 2 步 · 林工 · 交付物渲染'
                      : '第 4 步 · 刘工 · 沙箱源码'}
                  </span>
                </div>

                {activeView === 'design' ? (
                  <iframe
                    title="演示项目的设计原型"
                    className="lp-demo-frame"
                    sandbox="allow-scripts"
                    loading="lazy"
                    srcDoc={designHtml}
                  />
                ) : activeView === 'code' ? (
                  <div className="lp-demo-code">
                    <div className="lp-demo-code-bar">
                      <span>{showcase?.codePath ?? 'sandbox/source.ts'}</span>
                      <em>{codeText.split('\n').length} 行 · 只读预览</em>
                    </div>
                    <pre>{codeText}</pre>
                  </div>
                ) : (
                  <div className="lp-demo-empty is-in-viewer">
                    <Icon name="code" />
                    <strong>演示里还没有可预览的实物</strong>
                    <span>登录后可以在自己的工作区里打开设计与源码。</span>
                  </div>
                )}

                <div className="lp-viewer-foot">
                  <span className="lp-live-dot" aria-hidden="true" />
                  {activeView === 'design'
                    ? showcase?.designSource === 'file'
                      ? '这是设计师落盘的真实 HTML 原型，不是截图。'
                      : '这份预览由 PD 的结构化设计交付物渲染，不是截图。'
                    : '这是工程师在隔离沙箱里写下的真实源码，不是代码片段。'}
                </div>
              </aside>
            </div>
          </div>
        ) : (
          <div className="lp-demo-loading" data-reveal>
            <span className="lp-loading-orb" aria-hidden="true" />
            <strong>{showcaseFailed ? '演示数据暂时没有加载出来' : '正在打开演示项目…'}</strong>
            <p>
              {showcaseFailed
                ? '这不影响你登录后打开自己的项目。刷新页面可以再试一次。'
                : '正在从后端读取这场协作的真实状态。'}
            </p>
          </div>
        )}

        <p className="lp-demo-footnote" data-reveal>
          <Icon name="spark" />
          演示区是真实的只读视图。想看自己 Team 的项目、拍板或退回，请登录进入工作室。
        </p>
      </div>
    </section>
  );
}

function RolesSection() {
  return (
    <section className="lp-section" id="roles">
      <div className="lp-shell">
        <SectionHead
          eyebrow="角色与权限"
          title={
            <>
              同一个工作室，
              <br />
              三种不同的半径。
            </>
          }
          lead="访客看演示；普通成员进入自己 Team 的项目，认领 Agent、管理其配置并参与门禁；管理员创建 Agent 团队与项目，掌握全局。权限不是岗位标签，而是你在项目里认领了谁、能参与哪道门。"
        />

        <div className="lp-role-grid">
          {ROLE_CARDS.map((role, index) => (
            <article key={role.key} className={`lp-role-card is-${role.key}`} data-reveal>
              <div className="lp-role-top">
                <span className="lp-role-index">0{index + 1}</span>
                <span className="lp-role-eyebrow">{role.eyebrow}</span>
              </div>
              <h3>{role.title}</h3>
              <p className="lp-role-tagline">{role.tagline}</p>
              <ul>
                {role.points.map((point) => (
                  <li key={point}>
                    <Icon name="check" />
                    {point}
                  </li>
                ))}
              </ul>
              <footer>{role.footer}</footer>
            </article>
          ))}
        </div>

        <div className="lp-matrix-wrap" data-reveal>
          <div className="lp-matrix" role="table" aria-label="三种身份的能力对照">
            <div className="lp-matrix-row is-head" role="row">
              <span role="columnheader">能力</span>
              <span role="columnheader">访客</span>
              <span role="columnheader">成员</span>
              <span role="columnheader">管理员</span>
            </div>
            {PERMISSION_ROWS.map((row) => (
              <div className="lp-matrix-row" role="row" key={row.label}>
                <span role="cell">{row.label}</span>
                <span role="cell" className={row.visitor === '—' ? 'is-muted' : ''}>
                  {row.visitor}
                </span>
                <span role="cell" className={row.member === '—' ? 'is-muted' : ''}>
                  {row.member}
                </span>
                <span role="cell" className={row.admin === '—' ? 'is-muted' : ''}>
                  {row.admin}
                </span>
              </div>
            ))}
          </div>
          <p className="lp-matrix-note">
            成员的实际能力由「用户身份 + 项目内 Agent 认领 + 9
            项权限码」共同决定；管理员默认拥有全部权限码。 普通成员看不到其他 Team 的项目。
          </p>
        </div>
      </div>
    </section>
  );
}

function SquadSection() {
  return (
    <section className="lp-section lp-section-alt" id="squad">
      <div className="lp-shell">
        <SectionHead
          eyebrow="你的 AI 同事"
          title="六个人，各管一段，谁也不越位。"
          lead="他们不是六个陪你聊天的机器人。每个人有固定职责、固定交付物和对应的真人负责人。"
          align="center"
        />
        <div className="lp-agent-grid">
          {AGENT_STAGE_IDS.map((stageId, index) => {
            const persona = personaFor(stageId);
            return (
              <article
                key={stageId}
                className="lp-agent-card"
                style={{ '--agent-color': persona.accentColor } as CSSProperties}
                data-reveal
              >
                <div className="lp-agent-head">
                  <span className="lp-agent-step">{String(index + 1).padStart(2, '0')}</span>
                  <span className="lp-agent-prop" aria-hidden="true">
                    {persona.propEmoji}
                  </span>
                </div>
                <div className="lp-agent-portrait">
                  <Buddy roleOrStage={stageId} mood="idle" size={96} delay={index * 0.25} />
                </div>
                <h3>
                  {persona.personName}
                  <small>{persona.codename}</small>
                </h3>
                <p className="lp-agent-role">{persona.roleTitle}</p>
                <p className="lp-agent-line">“{persona.catchphrase}”</p>
                <div className="lp-agent-foot">
                  <span>{persona.paperLabel}</span>
                  <span>{persona.doingLine}</span>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  return (
    <section className="lp-section" id="faq">
      <div className="lp-shell lp-faq-grid">
        <div className="lp-faq-intro" data-reveal>
          <SectionHead
            eyebrow="常见问题"
            title={
              <>
                你可能会问
                <br />
                的几个问题。
              </>
            }
            lead="关于数据边界、人工门禁和角色权限，先把话说明白。"
          />
          <a className="lp-text-link" href="#enter">
            还有问题？直接登录看看
            <Icon name="arrow" />
          </a>
        </div>

        <div className="lp-faq-list" data-reveal>
          {FAQS.map((item, index) => {
            const isOpen = openIndex === index;
            return (
              <div key={item.question} className={`lp-faq-item ${isOpen ? 'is-open' : ''}`}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIndex(isOpen ? null : index)}
                >
                  <span>{item.question}</span>
                  <i aria-hidden="true">{isOpen ? '−' : '+'}</i>
                </button>
                {isOpen ? <p>{item.answer}</p> : null}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function EnterSection({
  username,
  password,
  submitting,
  errorMessage,
  onUsernameChange,
  onPasswordChange,
  onClearError,
  onSubmit,
}: {
  username: string;
  password: string;
  submitting: boolean;
  errorMessage: string | null;
  onUsernameChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onClearError: () => void;
  onSubmit: (event: FormEvent) => void;
}) {
  return (
    <section className="lp-section lp-enter-section" id="enter">
      <div className="lp-shell">
        <div className="lp-enter-panel" data-reveal>
          <div className="lp-enter-copy">
            <p className="lp-eyebrow">
              <span className="lp-eyebrow-line" aria-hidden="true" />
              现在开始
            </p>
            <h2>
              把下一个想法，
              <br />
              交给一支能交差的小队。
            </h2>
            <p>
              登录后你会得到自己的工作室：选流程、组小队、看真实交付、在关键节点拍板。
              访客看到的是演示，你看到的会是正在推进的项目。
            </p>
            <ul className="lp-enter-list">
              <li>
                <Icon name="check" />
                六个专职 Agent，按一条 DAG 接力
              </li>
              <li>
                <Icon name="check" />
                真实页面、源码与验收报告，不是一段回答
              </li>
              <li>
                <Icon name="check" />
                每一步都能退回，每一次操作都有记录
              </li>
            </ul>
            <div className="lp-enter-squad" aria-hidden="true">
              {AGENT_STAGE_IDS.slice(0, 4).map((stageId, index) => (
                <Buddy
                  key={stageId}
                  roleOrStage={stageId}
                  mood="idle"
                  size={44}
                  delay={index * 0.2}
                />
              ))}
              <span>还有两位在工位上</span>
            </div>
          </div>

          <form className="lp-login" onSubmit={onSubmit}>
            <div className="lp-login-head">
              <span className="lp-login-mark" aria-hidden="true">
                <img src="/assets/agents/pm-studio.jpg" alt="" />
              </span>
              <div>
                <h3>进入工作室</h3>
                <p>用团队账号登录，继续你的项目</p>
              </div>
            </div>

            <label className="lp-field">
              <span>账号</span>
              <input
                value={username}
                onChange={(event) => {
                  onUsernameChange(event.target.value);
                  onClearError();
                }}
                autoComplete="username"
                placeholder="输入账号"
              />
            </label>
            <label className="lp-field">
              <span>口令</span>
              <input
                type="password"
                value={password}
                onChange={(event) => {
                  onPasswordChange(event.target.value);
                  onClearError();
                }}
                autoComplete="current-password"
                placeholder="输入口令"
              />
            </label>

            {errorMessage ? (
              <p className="lp-login-error" role="alert">
                {errorMessage}
              </p>
            ) : null}

            <button
              type="submit"
              className="lp-btn lp-btn-primary lp-login-submit"
              disabled={submitting}
            >
              {submitting ? '正在进入…' : '登录'}
              {submitting ? null : <Icon name="arrow" />}
            </button>

            <p className="lp-login-hint">首次登录或口令被重置后，会先要求修改口令。</p>
            <details className="lp-demo-cred">
              <summary>第一次部署？</summary>
              <p>
                管理员初始账号由部署者设置，或从首次启动日志中获取。
                <span>首次登录会强制修改口令；初始账号请联系部署者。</span>
              </p>
            </details>
          </form>
        </div>
      </div>
    </section>
  );
}

function LandingFooter() {
  return (
    <footer className="lp-footer">
      <div className="lp-shell lp-footer-grid">
        <div className="lp-footer-brand">
          <a className="lp-brand" href="#top">
            <span className="lp-brand-mark" aria-hidden="true">
              <img src="/assets/agents/pm-studio.jpg" alt="" />
            </span>
            <span className="lp-brand-text">
              <strong>暖光工作室</strong>
              <small>AGENTIC SDLC OS</small>
            </span>
          </a>
          <p>让 AI 小队完成研发，让人负责判断。单机私有化、可回滚、可审计。</p>
        </div>
        <div className="lp-footer-links">
          <div>
            <strong>产品</strong>
            <a href="#capabilities">能力</a>
            <a href="#how">怎么运作</a>
            <a href="#demo">现场演示</a>
          </div>
          <div>
            <strong>了解</strong>
            <a href="#roles">角色权限</a>
            <a href="#squad">AI 同事</a>
            <a href="#faq">常见问题</a>
          </div>
          <div>
            <strong>进入</strong>
            <a href="#enter">登录</a>
            <a href="#top">回到顶部</a>
          </div>
        </div>
      </div>
      <div className="lp-shell lp-footer-bottom">
        <span>© 2026 暖光工作室 · Agentic SDLC OS</span>
        <span>单机私有化 · 可回滚 · 可审计</span>
      </div>
    </footer>
  );
}
