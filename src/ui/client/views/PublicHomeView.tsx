/**
 * @file PublicHomeView.tsx
 * @description 未登录产品落地页：讲清功能，并把工作室里这场演示的设计和代码直接摆出来。
 */

import { useEffect, useMemo, useState, type FormEvent } from 'react';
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
  readonly codePath: string | null;
  readonly codeText: string | null;
  readonly dashboard: DashboardStateDto | null;
}

const FEATURES: ReadonlyArray<{ title: string; text: string }> = [
  {
    title: '一支小队按顺序干活',
    text: '产品经理先拆需求和验收标准，设计师交出能打开的页面，工程师在隔离环境里写代码，测试再对照验收跑一遍。',
  },
  {
    title: '配置市集，自己组队',
    text: '登录后按工程、设计、产品、质量挑选 Agent。可以装现成的 Coding 小队，也可以把四个人选放进自己的位置。',
  },
  {
    title: '代码可以预览，也可以改',
    text: 'Coding Agent 的工具就是这次运行里的源码：先只读看文件，需要动手时再切到编辑并保存回工作区。',
  },
  {
    title: '设计看的是真实页面',
    text: '产品设计 Agent 的工具不是代码编辑器。它打开原型页面，让你看按钮、版式和状态实际长什么样。',
  },
  {
    title: '每一步都可以叫停',
    text: '同事交出结果后，对应的人可以确认或退回。没有人点头，下一步不会偷偷开始。',
  },
  {
    title: '三种身份，权限不一样',
    text: '访客只看这个首页和演示。成员登录后组自己的小队。管理员另外管理账号、层级和工作流规矩。',
  },
];

export function PublicHomeView({
  apiClient,
  onLoginSuccess,
}: {
  apiClient: WorkbenchApiClient;
  onLoginSuccess: (user: AuthUserDto) => void;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showcase, setShowcase] = useState<Showcase | null>(null);
  const [focusStageId, setFocusStageId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/public/showcase')
      .then((res) => res.json())
      .then((json: { ok?: boolean; data?: Showcase }) => {
        if (!cancelled && json.ok && json.data) {
          setShowcase(json.data);
          const pipeline = json.data.dashboard?.stagePipelineOrder ?? [];
          setFocusStageId(pipeline[0] ?? null);
        }
      })
      .catch(() => {
        // 演示接口失败时仍展示功能说明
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
      if (err instanceof ApiHttpError && err.retryAfterSec) {
        setErrorMessage(`${err.message}（请 ${err.retryAfterSec} 秒后再试）`);
      } else {
        setErrorMessage(err instanceof Error ? err.message : '登录没成功');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const dashboard = showcase?.dashboard ?? null;
  const run = dashboard?.run;
  const pipeline = dashboard?.stagePipelineOrder ?? [];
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
  const showDesign = focusStageId === 'STAGE_2_PD' && Boolean(showcase?.designHtml);
  const showCode = focusStageId === 'STAGE_3B_ENGINEER' && Boolean(showcase?.codeText);

  return (
    <div className="land">
      <header className="land-nav">
        <a className="land-logo" href="#top">
          暖光工作室
        </a>
        <nav>
          <a href="#features">功能</a>
          <a href="#demo">演示</a>
          <a href="#enter">登录</a>
        </nav>
      </header>

      <section className="land-hero" id="top">
        <div className="land-hero-copy">
          <p className="land-kicker">AI 研发小队</p>
          <h1>把一个想法交给一支小队，看到页面，也看到代码。</h1>
          <p className="land-lead">
            暖光工作室不是一群机器人在聊天。产品、设计、工程和测试按固定顺序交出结果。你可以在确认之前，打开设计的真实页面，或预览并修改工程师写下的源码。
          </p>
          <div className="land-hero-actions">
            <a className="land-btn land-btn-solid" href="#demo">
              先看这场演示
            </a>
            <a className="land-btn" href="#enter">
              登录进入工作室
            </a>
          </div>
          <div className="land-squad" aria-hidden="true">
            <Buddy roleOrStage="PM_AGENT" mood="idle" size={64} />
            <Buddy roleOrStage="PD_AGENT" mood="idle" size={64} delay={0.2} />
            <Buddy roleOrStage="ENGINEER_AGENT" mood="working" size={64} delay={0.4} />
            <Buddy roleOrStage="QA_AGENT" mood="idle" size={64} delay={0.6} />
          </div>
        </div>
        <div className="land-hero-visual">
          <img src="/assets/studio/welcome-banner.png" alt="暖光工作室的工作桌" />
        </div>
      </section>

      <section className="land-features" id="features">
        <div className="land-section-head">
          <h2>登录前先知道它能做什么</h2>
          <p>下面六件事，是进工作室之后每天会碰到的。</p>
        </div>
        <div className="land-feature-grid">
          {FEATURES.map((feature) => (
            <article key={feature.title}>
              <h3>{feature.title}</h3>
              <p>{feature.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="land-demo" id="demo">
        <div className="land-section-head">
          <h2>看一场完整的演示项目</h2>
          <p>
            {showcase
              ? `《${showcase.title}》。点工作室里的人，或点下面的环节，就能顺着整条工作流看他们交出了什么。这里只能看，不能拍板。`
              : '演示项目还在准备。'}
          </p>
        </div>
        {dashboard?.run ? (
          <div className="land-live">
            <AnimeStudioStage
              state={dashboard}
              nodes={dashboard.pmCoordinationNodes ?? []}
              onInspectStage={(stageId) => setFocusStageId(stageId)}
              onOpenDialogues={(stageId) => {
                if (stageId) {
                  setFocusStageId(stageId);
                }
              }}
            />
            <div className="land-pipeline" role="tablist" aria-label="演示工作流">
              {pipeline.map((stageId, index) => {
                const persona = personaFor(stageId);
                const snap = stageSnaps.get(stageId);
                return (
                  <button
                    key={stageId}
                    type="button"
                    role="tab"
                    aria-selected={focusStageId === stageId}
                    className={focusStageId === stageId ? 'is-on' : ''}
                    onClick={() => setFocusStageId(stageId)}
                  >
                    <small>第 {index + 1} 步</small>
                    <strong>{persona.personName}</strong>
                    <span>{snap ? '已交出' : '还没轮到'}</span>
                  </button>
                );
              })}
            </div>
            {focusSnap ? (
              <div className="land-deliverable">
                <DeliverablePreviewCard state={dashboard} snap={focusSnap} />
              </div>
            ) : (
              <p className="land-empty">这一步在演示里还没有交付。</p>
            )}
            {showDesign ? (
              <div className="land-stage">
                <div className="land-stage-bar">
                  <span>林工交出的页面，就是设计预览</span>
                </div>
                <iframe
                  title="演示项目的设计预览"
                  className="land-frame"
                  sandbox="allow-scripts"
                  srcDoc={showcase?.designHtml ?? ''}
                />
              </div>
            ) : null}
            {showCode ? (
              <div className="land-code">
                <p>刘工写下的源码 · {showcase?.codePath}</p>
                <pre>{showcase?.codeText}</pre>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="land-empty">演示项目还在准备，登录后可以打开自己的项目。</p>
        )}
      </section>

      <section className="land-enter" id="enter">
        <div>
          <h2>登录之后，这些才是你的</h2>
          <ul>
            <li>进入自己的工作室，而不是停留在这场演示。</li>
            <li>到配置市集按分类挑选 Agent，组成自己的小队。</li>
            <li>用代码工具预览或编辑交付，用设计预览看真实页面。</li>
          </ul>
        </div>
        <form onSubmit={(event) => void handleSubmit(event)}>
          <h3>进入工作室</h3>
          <label>
            账号
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
            />
          </label>
          <label>
            口令
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
            />
          </label>
          {errorMessage ? <p className="land-error">{errorMessage}</p> : null}
          <button type="submit" disabled={submitting}>
            {submitting ? '正在进入…' : '登录'}
          </button>
          <p className="land-hint">演示账号 admin / admin。第一次登录会要求改口令。</p>
        </form>
      </section>
    </div>
  );
}
