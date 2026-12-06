/**
 * @file DeliverablePreviewCard.tsx
 * @description 可视化最终结论与成果预览组件（纯中文、图文并茂）：
 * 让用户在确认前和回看历史时，都能直观看到成员最终得出的「文本说明 / 界面草图 / 架构示意图 / 文档内容」，
 * 隐藏所有底层数据结构键名与英文专有名词。
 */

import { useState } from 'react';
import { parseStageArtifact } from '../lib/artifactParsers.ts';
import { humanizeText } from '../lib/plainLanguage.ts';
import type { DashboardStateDto, SnapshotRecordDto } from '../types.ts';

const STATE_LABEL_MAP: Record<string, string> = {
  DEFAULT: '常规展示',
  LOADING_SKELETON: '加载中占位',
  EMPTY_STATE: '空内容引导',
  ERROR_RETRY: '异常重试',
  DIFF_HIGHLIGHT: '变更对比高亮',
};

function translateState(raw: string): string {
  return STATE_LABEL_MAP[raw.trim().toUpperCase()] ?? humanizeText(raw);
}

function translateSuiteName(
  rawName: string,
  descriptions?: Readonly<Record<string, string>>,
  fallbackIndex = 1,
): string {
  const match = rawName.match(/req_[a-z0-9_]+/i);
  if (match) {
    const reqKey = match[0].toUpperCase();
    const desc = descriptions?.[reqKey];
    if (desc && desc.trim().length > 0) {
      return `功能验收：${humanizeText(desc)}`;
    }
  }
  if (/\.spec\.ts$/i.test(rawName)) {
    return `功能模块验收套件 ${fallbackIndex}`;
  }
  return humanizeText(rawName);
}

function resolveReqTitle(
  reqId: string,
  descriptions?: Readonly<Record<string, string>>,
  fallbackIndex = 1,
): string {
  const desc = descriptions?.[reqId];
  if (desc && desc.trim().length > 0) {
    return humanizeText(desc);
  }
  return `核心功能模块 ${fallbackIndex}`;
}

export function DeliverablePreviewCard({
  state,
  snap,
  compact = false,
}: {
  state: DashboardStateDto;
  snap: SnapshotRecordDto;
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(!compact);
  const [openFilePath, setOpenFilePath] = useState<string | null>(null);

  const parsed = parseStageArtifact(snap.artifactType, snap.artifactDetails);
  const reqDescs = state.run?.requirementDescriptions;
  const sandboxFiles = state.sandboxWorkspaceSummary?.generatedFiles ?? [];

  const kindHeader = (() => {
    switch (parsed.kind) {
      case 'PRD':
        return { icon: '📄', title: '最终需求文档说明', short: '需求文档' };
      case 'UI_DESIGN':
        return { icon: '🖼️', title: '最终界面设计草图与交互说明', short: '界面稿' };
      case 'TECH_SPEC':
        return { icon: '📐', title: '最终技术蓝图与实现方案', short: '技术方案' };
      case 'CODE_IMPL':
        return { icon: '💻', title: '最终功能代码与开发成果', short: '开发成果' };
      case 'QA':
        return { icon: '🛡️', title: '最终质量验收报告', short: '验收结论' };
      case 'DATA_ANALYSIS':
        return { icon: '📊', title: '最终效果预测与复盘图表', short: '复盘报告' };
      default:
        return { icon: '📝', title: '最终阶段结论文档', short: '阶段成果' };
    }
  })();

  return (
    <div
      className={`deliverable-preview ${compact ? 'is-compact' : ''} ${expanded ? 'is-open' : ''}`}
    >
      <div className="deliverable-preview-head">
        <div className="deliverable-preview-title">
          <span aria-hidden="true">{kindHeader.icon}</span>
          <strong>{compact ? kindHeader.short : kindHeader.title}</strong>
        </div>
        {compact ? (
          <button
            type="button"
            className="deliverable-toggle-btn"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? '收起' : '展开'}
          </button>
        ) : null}
      </div>

      {!compact || expanded ? (
        <div className="deliverable-conclusion-box">
          <div className="deliverable-conclusion-text">{humanizeText(snap.artifactSummary)}</div>
          {parsed.agentRationale ? (
            <div className="deliverable-rationale-line">
              <span>思路说明：</span>
              {humanizeText(parsed.agentRationale)}
            </div>
          ) : null}
        </div>
      ) : null}

      {expanded ? (
        <div className="deliverable-rich-body">
          {/* 1. 界面设计师：可视化界面草图 + 交互规范 */}
          {parsed.kind === 'UI_DESIGN' ? (
            <div className="deliverable-ui-showcase">
              <div className="wireframe-board" aria-label="界面布局设计示意图">
                <div className="wireframe-topbar">
                  <div className="wireframe-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </div>
                  <span className="wireframe-topbar-title">
                    界面布局草图 · 标准双栏与折叠抽屉结构
                  </span>
                </div>
                <div className="wireframe-canvas">
                  <div className="wireframe-main-col">
                    <div className="wireframe-section-caption">主操作画布区</div>
                    <div className="wireframe-blocks">
                      {parsed.componentMappings.map((m, idx) => (
                        <div key={m.reqId} className="wireframe-module-card">
                          <div className="wireframe-module-name">
                            {idx + 1}. {resolveReqTitle(m.reqId, reqDescs, idx + 1)}
                          </div>
                          <div className="wireframe-state-tags">
                            {m.interactionStates.slice(0, 4).map((st) => (
                              <span key={st} className="wireframe-state-tag">
                                {translateState(st)}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="wireframe-side-col">
                    <div className="wireframe-section-caption">侧边详情抽屉</div>
                    <div className="wireframe-drawer-mock">
                      <div className="wireframe-mock-line w-80" />
                      <div className="wireframe-mock-line w-60" />
                      <div className="wireframe-mock-card">
                        <span>确认与详情操作区</span>
                      </div>
                      <div className="wireframe-mock-btns">
                        <span className="wireframe-mock-btn primary">确认</span>
                        <span className="wireframe-mock-btn">调整</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {parsed.accessibilityChecklist.length > 0 ? (
                <div className="deliverable-doc-block">
                  <div className="deliverable-subhead">交互与体验保障要点</div>
                  <ul className="deliverable-list">
                    {parsed.accessibilityChecklist.map((item, idx) => (
                      <li key={idx}>{humanizeText(item)}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* 2. 产品经理：完整需求文档 */}
          {parsed.kind === 'PRD' ? (
            <div className="deliverable-doc-sheet">
              {parsed.userStories.length > 0 ? (
                <div className="deliverable-doc-block">
                  <div className="deliverable-subhead">
                    核心功能清单与验收标准（共 {parsed.userStories.length} 项）
                  </div>
                  <div className="deliverable-story-list">
                    {parsed.userStories.map((st, idx) => (
                      <div key={st.reqId} className="deliverable-story-card">
                        <div className="deliverable-story-title">
                          {idx + 1}. {humanizeText(st.story)}
                        </div>
                        {st.acceptanceCriteria.length > 0 ? (
                          <ul className="deliverable-list compact">
                            {st.acceptanceCriteria.map((ac, i) => (
                              <li key={i}>验收标准：{humanizeText(ac)}</li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {parsed.nonFunctionalConstraints.length > 0 ? (
                <div className="deliverable-doc-block">
                  <div className="deliverable-subhead">质量与边界要求</div>
                  <ul className="deliverable-list">
                    {parsed.nonFunctionalConstraints.map((c, i) => (
                      <li key={i}>{humanizeText(c)}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* 3. 技术架构师：可视化系统架构流向图 + 变更说明 */}
          {parsed.kind === 'TECH_SPEC' ? (
            <div className="deliverable-doc-sheet">
              <div className="arch-diagram-board" aria-label="技术架构流向示意图">
                <div className="arch-tier">
                  <span className="arch-tier-icon">🖥️</span>
                  <strong>页面交互层</strong>
                  <small>承接界面操作与实时推送</small>
                </div>
                <span className="arch-arrow" aria-hidden="true">
                  →
                </span>
                <div className="arch-tier arch-tier--highlight">
                  <span className="arch-tier-icon">⚙️</span>
                  <strong>业务接口层</strong>
                  <small>规划 {parsed.apiContracts.length} 组核心业务能力</small>
                </div>
                <span className="arch-arrow" aria-hidden="true">
                  →
                </span>
                <div className="arch-tier">
                  <span className="arch-tier-icon">🗄️</span>
                  <strong>数据存储层</strong>
                  <small>
                    {parsed.databaseDdlStatements.length > 0
                      ? `含 ${parsed.databaseDdlStatements.length} 项数据表结构变更`
                      : '复用现有数据结构'}
                  </small>
                </div>
              </div>

              {parsed.databaseDdlStatements.length > 0 ? (
                <div className="deliverable-doc-block">
                  <div className="deliverable-subhead">数据安全与结构调整说明</div>
                  <p className="deliverable-plain-para">
                    本次方案涉及 {parsed.databaseDdlStatements.length}{' '}
                    处底层数据表调整，已在方案中补充权限隔离与安全回滚保护，需你确认后才会交由工程师编码落地。
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* 4. 研发工程师：开发模块文档 + 可展开代码片段 */}
          {parsed.kind === 'CODE_IMPL' ? (
            <div className="deliverable-doc-sheet">
              <div className="deliverable-subhead">
                已完成功能模块（共 {Math.max(parsed.modifiedFiles.length, sandboxFiles.length)}{' '}
                个文件，{parsed.selfTestPassed ? '本地自测已全部通过 ✓' : '待复核'}）
              </div>
              <div className="deliverable-file-list">
                {sandboxFiles.length > 0
                  ? sandboxFiles.map((file) => {
                      const isOpen = openFilePath === file.relativePath;
                      return (
                        <div key={file.relativePath} className="deliverable-file-card">
                          <button
                            type="button"
                            className="deliverable-file-row"
                            onClick={() => setOpenFilePath(isOpen ? null : file.relativePath)}
                          >
                            <span>📄 {file.relativePath}</span>
                            <span>{isOpen ? '收起预览 ▴' : '查看内容 ▾'}</span>
                          </button>
                          {isOpen ? (
                            <pre className="deliverable-code-snippet">{file.previewSnippet}</pre>
                          ) : null}
                        </div>
                      );
                    })
                  : parsed.modifiedFiles.map((f) => (
                      <div key={f.filePath} className="deliverable-file-card">
                        <div className="deliverable-file-row static">
                          <span>📄 {f.filePath}</span>
                          <span>变动 {f.linesChanged} 行</span>
                        </div>
                      </div>
                    ))}
              </div>
            </div>
          ) : null}

          {/* 5. 测试工程师：质量验收报告 */}
          {parsed.kind === 'QA' ? (
            <div className="deliverable-doc-sheet">
              <div className="qa-report-bars">
                {parsed.testSuitesExecuted.map((suite, idx) => {
                  const ratio =
                    suite.totalCases > 0
                      ? Math.round((suite.passedCases / suite.totalCases) * 100)
                      : 100;
                  return (
                    <div key={suite.suiteName} className="qa-bar-row">
                      <div className="qa-bar-meta">
                        <strong>{translateSuiteName(suite.suiteName, reqDescs, idx + 1)}</strong>
                        <span>
                          通过 {suite.passedCases}/{suite.totalCases} 项（{ratio}%）
                        </span>
                      </div>
                      <div className="qa-bar-track">
                        <div className="qa-bar-fill" style={{ width: `${ratio}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="deliverable-plain-para">
                安全隐患检查：
                {(parsed.securityIssuesFound ?? 0) === 0
                  ? '未发现高危安全问题 ✓'
                  : `发现 ${parsed.securityIssuesFound} 处隐患待处理`}
              </p>
            </div>
          ) : null}

          {/* 6. 数据分析师：可视化指标对比图 */}
          {parsed.kind === 'DATA_ANALYSIS' ? (
            <div className="deliverable-doc-sheet">
              <div className="deliverable-subhead">上线预期效果对比图</div>
              <div className="da-metric-grid">
                {parsed.projectedMetrics.map((m, idx) => (
                  <div key={idx} className="da-metric-card">
                    <div className="da-metric-name">{humanizeText(m.metricName)}</div>
                    <div className="da-metric-compare">
                      <span className="da-metric-base">当前：{m.baselineValue}</span>
                      <span aria-hidden="true">→</span>
                      <strong className="da-metric-target">目标：{m.targetValue}</strong>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* 通用/自定义工作流成果展示（兼容任意业务领域的结构化交付物） */}
          {parsed.kind === 'GENERIC' ? (
            <div className="deliverable-doc-sheet">
              {Array.isArray(parsed.rawDetails.riskFlags) &&
              parsed.rawDetails.riskFlags.length > 0 ? (
                <div className="deliverable-doc-block">
                  <div className="deliverable-subhead">关注风险标记</div>
                  <div className="wireframe-state-tags">
                    {parsed.rawDetails.riskFlags.map((rf, i) => (
                      <span key={i} className="wireframe-state-tag">
                        ⚠️ {humanizeText(String(rf))}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
              {Object.entries(parsed.rawDetails)
                .filter(
                  ([key]) =>
                    ![
                      'summary',
                      'coreRequirementIds',
                      'agentRationale',
                      'keyDecisions',
                      'contractType',
                      'producerRole',
                      'passed',
                      'challengeNote',
                      'declaredRiskLevel',
                      'riskFlags',
                    ].includes(key),
                )
                .map(([key, val]) => {
                  if (val === null || val === undefined) {
                    return null;
                  }
                  if (Array.isArray(val) && val.length === 0) {
                    return null;
                  }
                  return (
                    <div key={key} className="deliverable-doc-block">
                      <div className="deliverable-subhead">{humanizeText(key)}</div>
                      {Array.isArray(val) ? (
                        <ul className="deliverable-plain-list">
                          {val.map((item, idx) => (
                            <li key={idx}>
                              {typeof item === 'string'
                                ? humanizeText(item)
                                : typeof item === 'object' && item !== null
                                  ? Object.entries(item as Record<string, unknown>)
                                      .map(
                                        ([k, v]) =>
                                          `${humanizeText(k)}: ${humanizeText(String(v))}`,
                                      )
                                      .join(' · ')
                                  : humanizeText(String(item))}
                            </li>
                          ))}
                        </ul>
                      ) : typeof val === 'object' ? (
                        <div className="deliverable-decision-grid">
                          {Object.entries(val as Record<string, unknown>).map(([k, v]) => (
                            <div key={k} className="deliverable-decision-card">
                              <strong>{humanizeText(k)}</strong>
                              <span>{humanizeText(String(v))}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="deliverable-plain-para">{humanizeText(String(val))}</p>
                      )}
                    </div>
                  );
                })}
            </div>
          ) : null}

          {/* 关键取舍说明（各角色通用） */}
          {parsed.keyDecisions.length > 0 ? (
            <div className="deliverable-doc-block">
              <div className="deliverable-subhead">本环节的关键取舍</div>
              <div className="deliverable-decision-grid">
                {parsed.keyDecisions.map((kd, idx) => (
                  <div key={idx} className="deliverable-decision-card">
                    <strong>{humanizeText(kd.decision)}</strong>
                    <span>{humanizeText(kd.rationale)}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
