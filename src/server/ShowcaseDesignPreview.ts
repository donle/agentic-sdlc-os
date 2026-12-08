/**
 * @file ShowcaseDesignPreview.ts
 * @description 当演示运行还没有落盘 `prototype/index.html` 时，把 PD 的结构化设计交付物
 * 渲染成一个自包含的 HTML 预览页，供未登录落地页的「设计预览」使用。
 *
 * 注意：这不是伪造设计师的原始文件，而是对 `UI_DESIGN_ARTIFACT_CONTRACT` 的可视化投影。
 * 页面上会明确标注「由设计交付物渲染」，与真实落盘的原型区分。
 */

export interface ShowcaseDesignMapping {
  readonly reqId?: string;
  readonly designSystemComponent?: string;
  readonly interactionStates?: ReadonlyArray<string>;
}

export interface ShowcaseDesignPreviewInput {
  readonly title: string;
  readonly summary: string;
  readonly requirements: Readonly<Record<string, string>>;
  readonly componentMappings: ReadonlyArray<ShowcaseDesignMapping>;
  readonly accessibilityChecklist: ReadonlyArray<string>;
  readonly challengeNote?: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function shortTitle(text: string, fallback: string): string {
  const trimmed = text.trim();
  if (!trimmed) {
    return fallback;
  }
  return trimmed.length > 42 ? `${trimmed.slice(0, 42)}…` : trimmed;
}

function mappingLabel(mapping: ShowcaseDesignMapping, index: number): string {
  const component = (mapping.designSystemComponent ?? '').trim();
  if (!component) {
    return `核心能力 ${index + 1}`;
  }
  return component.split('::')[0].replaceAll('_', ' ');
}

export function buildDesignArtifactPreviewHtml(input: ShowcaseDesignPreviewInput): string {
  const mappings =
    input.componentMappings.length > 0
      ? input.componentMappings.slice(0, 4)
      : [{ reqId: 'REQ_CORE', designSystemComponent: '核心能力', interactionStates: ['DEFAULT'] }];

  const cards = mappings
    .map((mapping, index) => {
      const reqId = mapping.reqId ?? `REQ_${index + 1}`;
      const requirement = input.requirements[reqId] ?? mappingLabel(mapping, index);
      const component = mapping.designSystemComponent ?? '标准组件';
      const states = (mapping.interactionStates ?? ['DEFAULT']).slice(0, 5);
      return `
        <article class="cap-card">
          <div class="cap-card-head">
            <span class="cap-icon">${String(index + 1).padStart(2, '0')}</span>
            <span class="cap-pill">${escapeHtml(component)}</span>
          </div>
          <h3>${escapeHtml(shortTitle(requirement, reqId))}</h3>
          <p>覆盖 ${states.length} 种界面状态，按设计系统标准组件落地。</p>
          <div class="state-row">
            ${states.map((state) => `<span>${escapeHtml(state)}</span>`).join('')}
          </div>
        </article>`;
    })
    .join('\n');

  const accessibility =
    input.accessibilityChecklist.length > 0
      ? input.accessibilityChecklist
          .slice(0, 4)
          .map((item) => `<li><span>✓</span>${escapeHtml(item)}</li>`)
          .join('')
      : '<li><span>✓</span>WCAG 2.1 AA 对比度校验通过</li>';

  const challenge = input.challengeNote?.trim()
    ? `<div class="challenge"><span class="challenge-mark">!</span><div><strong>设计质询已记录</strong><p>${escapeHtml(input.challengeNote)}</p></div></div>`
    : '';

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(input.title)} · 设计预览</title>
<style>
  :root {
    --paper: #f7f1e6; --surface: #fffaf2; --ink: #2a2119; --ink-2: #62564a; --ink-3: #8d7d6d;
    --line: rgba(74,57,39,.14); --orange: #d95f32; --orange-deep: #b94820; --green: #4f7a5a;
    --gold: #c8963e;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", sans-serif;
    --serif: "Songti SC", "Noto Serif SC", Georgia, serif;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; }
  body {
    font-family: var(--sans); color: var(--ink); background: var(--paper); font-size: 13px;
    background-image: radial-gradient(700px 380px at 100% 0%, rgba(217,95,50,.1), transparent 60%);
  }
  .app { display: flex; min-height: 100vh; }
  .rail {
    width: 176px; flex: none; display: flex; flex-direction: column; gap: 22px;
    padding: 20px 16px; border-right: 1px solid var(--line); background: rgba(255,250,242,.62);
  }
  .brand { display: flex; align-items: center; gap: 9px; }
  .logo {
    width: 34px; height: 34px; border-radius: 11px; display: grid; place-items: center;
    background: var(--orange); color: #fff; font-family: var(--serif); font-size: 17px; font-weight: 700;
    box-shadow: 0 6px 16px rgba(217,95,50,.28); transform: rotate(-4deg);
  }
  .brand strong { display: block; font-size: 13px; letter-spacing: -.01em; }
  .brand small { display: block; margin-top: 2px; font-size: 8px; letter-spacing: .12em; color: var(--ink-3); }
  nav { display: flex; flex-direction: column; gap: 3px; }
  nav a {
    display: flex; align-items: center; gap: 8px; padding: 8px 9px; border-radius: 9px;
    color: var(--ink-2); text-decoration: none; font-size: 11.5px; font-weight: 650;
  }
  nav a::before { content: ""; width: 5px; height: 5px; border-radius: 50%; background: var(--ink-3); opacity: .5; }
  nav a.on { background: var(--orange); color: #fff; box-shadow: 0 6px 14px rgba(217,95,50,.22); }
  nav a.on::before { background: #fff; opacity: .9; }
  .rail-foot { margin-top: auto; padding-top: 14px; border-top: 1px solid var(--line); color: var(--ink-3); font-size: 9px; line-height: 1.6; }
  main { flex: 1; min-width: 0; padding: 22px 26px 18px; }
  .top { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; }
  .crumb { margin: 0 0 7px; color: var(--ink-3); font-size: 9px; letter-spacing: .04em; }
  h1 { margin: 0; font-family: var(--serif); font-size: 27px; line-height: 1.2; letter-spacing: -.035em; }
  .top-actions { display: flex; align-items: center; gap: 8px; }
  .live { display: inline-flex; align-items: center; gap: 5px; color: var(--green); font-size: 9px; font-weight: 750; }
  .live i { width: 5px; height: 5px; border-radius: 50%; background: var(--green); }
  .top-actions button {
    padding: 8px 13px; border: 1px solid var(--line); border-radius: 9px; background: var(--surface);
    color: var(--ink); font: inherit; font-size: 10px; font-weight: 700; cursor: pointer;
  }
  .banner {
    display: flex; align-items: center; gap: 11px; margin-top: 20px; padding: 13px 15px;
    border: 1px solid rgba(200,150,62,.34); border-radius: 14px;
    background: linear-gradient(90deg, rgba(200,150,62,.13), rgba(255,250,242,.7));
  }
  .banner-icon { width: 32px; height: 32px; flex: none; border-radius: 10px; display: grid; place-items: center; background: rgba(200,150,62,.18); font-size: 15px; }
  .banner strong { display: block; font-size: 11.5px; }
  .banner small { display: block; margin-top: 2px; color: var(--ink-2); font-size: 9.5px; }
  .banner button { margin-left: auto; padding: 7px 11px; border: 0; border-radius: 8px; background: var(--gold); color: #fff; font: inherit; font-size: 9.5px; font-weight: 750; cursor: pointer; }
  .stats { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 10px; margin-top: 14px; }
  .stat { padding: 13px 14px; border: 1px solid var(--line); border-radius: 13px; background: var(--surface); }
  .stat small { display: block; color: var(--ink-3); font-size: 8.5px; letter-spacing: .06em; }
  .stat strong { display: block; margin-top: 5px; font-family: var(--serif); font-size: 23px; line-height: 1; letter-spacing: -.04em; }
  .stat span { display: block; margin-top: 5px; color: var(--ink-2); font-size: 8.5px; }
  .grid { display: grid; grid-template-columns: minmax(0,1.35fr) minmax(0,.85fr); gap: 10px; margin-top: 10px; }
  .panel { padding: 15px; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); }
  .panel-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 11px; }
  .panel-head h2 { margin: 0; font-family: var(--serif); font-size: 15px; letter-spacing: -.02em; }
  .panel-head span { color: var(--ink-3); font-size: 8px; }
  .cap-grid { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 8px; }
  .cap-card { padding: 11px; border: 1px solid var(--line); border-radius: 11px; background: var(--paper); }
  .cap-card-head { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
  .cap-icon { width: 20px; height: 20px; display: grid; place-items: center; border-radius: 6px; background: rgba(217,95,50,.12); color: var(--orange-deep); font-size: 8px; font-weight: 800; }
  .cap-pill { min-width: 0; overflow: hidden; padding: 2px 6px; border-radius: 999px; background: var(--surface); color: var(--ink-3); font-size: 7.5px; text-overflow: ellipsis; white-space: nowrap; }
  .cap-card h3 { margin: 0 0 4px; font-size: 10px; line-height: 1.45; }
  .cap-card p { margin: 0; color: var(--ink-2); font-size: 8px; line-height: 1.55; }
  .state-row { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 7px; }
  .state-row span { padding: 2px 5px; border: 1px solid var(--line); border-radius: 999px; color: var(--ink-3); font-size: 7px; }
  .access { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; }
  .access li { display: flex; gap: 6px; color: var(--ink-2); font-size: 9px; line-height: 1.55; }
  .access li span { color: var(--green); font-weight: 800; }
  .challenge { display: flex; gap: 8px; margin-top: 11px; padding: 9px 10px; border: 1px dashed rgba(200,150,62,.4); border-radius: 10px; background: rgba(200,150,62,.07); }
  .challenge-mark { width: 18px; height: 18px; flex: none; display: grid; place-items: center; border-radius: 50%; background: var(--gold); color: #fff; font-size: 10px; font-weight: 800; }
  .challenge strong { display: block; font-size: 9px; }
  .challenge p { margin: 3px 0 0; color: var(--ink-2); font-size: 8px; line-height: 1.55; }
  .matrix { display: flex; flex-direction: column; }
  .matrix-row { display: grid; grid-template-columns: 1.3fr repeat(3, 1fr); align-items: center; padding: 6px 2px; border-top: 1px solid var(--line); font-size: 8px; color: var(--ink-2); }
  .matrix-row:first-child { border-top: 0; color: var(--ink-3); font-size: 7px; letter-spacing: .06em; text-transform: uppercase; }
  .matrix-row span:not(:first-child) { text-align: center; }
  .matrix-row .yes { color: var(--green); font-weight: 800; }
  footer { margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--line); color: var(--ink-3); font-size: 8px; display: flex; justify-content: space-between; gap: 12px; }
  @media (max-width: 720px) {
    .rail { display: none; }
    main { padding: 16px 14px; }
    .stats, .cap-grid { grid-template-columns: 1fr; }
    .grid { grid-template-columns: 1fr; }
    h1 { font-size: 22px; }
  }
</style>
</head>
<body>
<div class="app">
  <aside class="rail">
    <div class="brand"><span class="logo">暖</span><div><strong>暖光工作室</strong><small>AGENTIC SDLC OS</small></div></div>
    <nav>
      <a class="on" href="#overview">总览</a>
      <a href="#capabilities">能力矩阵</a>
      <a href="#access">成员与权限</a>
      <a href="#audit">审计记录</a>
      <a href="#settings">设置</a>
    </nav>
    <div class="rail-foot">Stage 2 · PD<br/>由设计交付物渲染的预览页<br/>非最终上线页面</div>
  </aside>
  <main>
    <header class="top">
      <div>
        <p class="crumb">项目 / ${escapeHtml(input.title)}</p>
        <h1>权限与协作总览</h1>
      </div>
      <div class="top-actions">
        <span class="live"><i></i>数据实时同步</span>
        <button type="button">导出审计</button>
      </div>
    </header>

    <section class="banner">
      <span class="banner-icon">✋</span>
      <div>
        <strong>有 1 项高风险门禁等你确认</strong>
        <small>${escapeHtml(shortTitle(input.summary, '设计交付物已就绪，等待负责人确认后进入开发。'))}</small>
      </div>
      <button type="button">去确认</button>
    </section>

    <section class="stats">
      <div class="stat"><small>核心能力</small><strong>${String(mappings.length).padStart(2, '0')}</strong><span>来自 PD 组件映射</span></div>
      <div class="stat"><small>交互状态</small><strong>${String(
        mappings.reduce((total, item) => total + (item.interactionStates?.length ?? 0), 0),
      ).padStart(2, '0')}</strong><span>含加载 / 空态 / 异常</span></div>
      <div class="stat"><small>可访问性</small><strong>AA</strong><span>WCAG 2.1 对比度校验</span></div>
    </section>

    <section class="grid">
      <div class="panel" id="capabilities">
        <div class="panel-head"><h2>本次设计覆盖的能力</h2><span>由 Stage 2 交付物映射</span></div>
        <div class="cap-grid">${cards}</div>
        ${challenge}
      </div>
      <div class="panel" id="access">
        <div class="panel-head"><h2>体验与权限要点</h2><span>设计评审清单</span></div>
        <ul class="access">${accessibility}</ul>
      </div>
    </section>

    <section class="panel" id="audit" style="margin-top:10px">
      <div class="panel-head"><h2>角色可见范围</h2><span>示意 · 实际以后端权限矩阵为准</span></div>
      <div class="matrix">
        <div class="matrix-row"><span>能力</span><span>访客</span><span>成员</span><span>管理员</span></div>
        <div class="matrix-row"><span>查看公开演示</span><span class="yes">✓</span><span class="yes">✓</span><span class="yes">✓</span></div>
        <div class="matrix-row"><span>负责阶段完整交付</span><span>—</span><span class="yes">✓</span><span class="yes">✓</span></div>
        <div class="matrix-row"><span>跨阶段拍板</span><span>—</span><span>—</span><span class="yes">✓</span></div>
        <div class="matrix-row"><span>成员与权限管理</span><span>—</span><span>—</span><span class="yes">✓</span></div>
      </div>
    </section>

    <footer>
      <span>由 Stage 2 · PD 结构化设计交付物实时渲染 · 仅作预览</span>
      <span>暖光工作室 · Agentic SDLC OS</span>
    </footer>
  </main>
</div>
</body>
</html>`;
}
