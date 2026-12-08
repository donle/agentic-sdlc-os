/**
 * @file ArtifactPeek.tsx
 * @description 首页「成果预览」小卡：
 * 用一张图形化缩略图 + 两三个关键数字，代替大段交付物说明；
 * 想看细节再点「看全文」，把信息密度留给真正打开抽屉的时刻。
 */

import { useMemo } from 'react';
import { parseStageArtifact, type ParsedStageArtifact } from '../lib/artifactParsers.ts';
import { humanizeText } from '../lib/plainLanguage.ts';
import { personaFor } from '../lib/agentPersona.ts';
import type { SnapshotRecordDto } from '../types.ts';

type ArtKind = 'prd' | 'ui' | 'tech' | 'code' | 'qa' | 'da' | 'doc';

const KIND_TITLE: Readonly<Record<ArtKind, string>> = {
  prd: '需求说明与验收标准',
  ui: '界面设计与交互方案',
  tech: '技术方案与接口设计',
  code: '代码实现与自测结果',
  qa: '质量验收与安全检查',
  da: '上线效果与复盘指标',
  doc: '阶段交付成果',
};

const KIND_SHORT: Readonly<Record<ArtKind, string>> = {
  prd: '需求文档',
  ui: '界面稿',
  tech: '技术方案',
  code: '代码',
  qa: '验收报告',
  da: '复盘报告',
  doc: '阶段成果',
};

function kindFromParsed(parsed: ParsedStageArtifact): ArtKind {
  switch (parsed.kind) {
    case 'PRD':
      return 'prd';
    case 'UI_DESIGN':
      return 'ui';
    case 'TECH_SPEC':
      return 'tech';
    case 'CODE_IMPL':
      return 'code';
    case 'QA':
      return 'qa';
    case 'DATA_ANALYSIS':
      return 'da';
    default:
      return 'doc';
  }
}

function factsFromParsed(parsed: ParsedStageArtifact): string[] {
  const facts: string[] = [];
  switch (parsed.kind) {
    case 'PRD':
      if (parsed.userStories.length > 0) {
        facts.push(`${parsed.userStories.length} 个需求点`);
      }
      if (parsed.trackingPlanEvents.length > 0) {
        facts.push(`${parsed.trackingPlanEvents.length} 项埋点`);
      }
      break;
    case 'UI_DESIGN':
      if (parsed.componentMappings.length > 0) {
        facts.push(`${parsed.componentMappings.length} 组页面映射`);
      }
      if (parsed.accessibilityChecklist.length > 0) {
        facts.push(`${parsed.accessibilityChecklist.length} 项体验检查`);
      }
      break;
    case 'TECH_SPEC':
      if (parsed.apiContracts.length > 0) {
        facts.push(`${parsed.apiContracts.length} 个接口`);
      }
      if (parsed.databaseDdlStatements.length > 0) {
        facts.push(`${parsed.databaseDdlStatements.length} 张数据表`);
      }
      break;
    case 'CODE_IMPL':
      if (parsed.modifiedFiles.length > 0) {
        facts.push(`${parsed.modifiedFiles.length} 个文件`);
      }
      if (parsed.selfTestPassed === true) {
        facts.push('自测通过');
      } else if (parsed.selfTestPassed === false) {
        facts.push('自测待修');
      }
      break;
    case 'QA': {
      const totalCases = parsed.testSuitesExecuted.reduce(
        (sum, suite) => sum + suite.totalCases,
        0,
      );
      const passedCases = parsed.testSuitesExecuted.reduce(
        (sum, suite) => sum + suite.passedCases,
        0,
      );
      if (totalCases > 0) {
        facts.push(`${passedCases}/${totalCases} 条用例通过`);
      }
      if (parsed.securityIssuesFound !== null) {
        facts.push(
          parsed.securityIssuesFound === 0
            ? '未发现安全隐患'
            : `发现 ${parsed.securityIssuesFound} 处隐患`,
        );
      }
      break;
    }
    case 'DATA_ANALYSIS':
      if (parsed.projectedMetrics.length > 0) {
        facts.push(`${parsed.projectedMetrics.length} 个指标`);
      }
      if (parsed.verifiedTrackingEvents.length > 0) {
        facts.push(`${parsed.verifiedTrackingEvents.length} 项埋点已核验`);
      }
      break;
    default:
      break;
  }
  return facts.slice(0, 3);
}

function ArtThumb({ kind }: { kind: ArtKind }) {
  if (kind === 'ui') {
    return (
      <span className="cz-peek-thumb is-browser">
        <span className="cz-peek-browser-bar">
          <i />
          <i />
          <i />
        </span>
        <span className="cz-peek-browser-body">
          <span className="cz-peek-browser-side" />
          <span className="cz-peek-browser-main">
            <i />
            <span className="cz-peek-browser-cards">
              <b />
              <b />
            </span>
            <i />
          </span>
        </span>
      </span>
    );
  }
  if (kind === 'code') {
    return (
      <span className="cz-peek-thumb is-code">
        {[0, 1, 2, 3, 4].map((line) => (
          <span key={line} className={`cz-peek-code-line is-${line % 3}`} />
        ))}
        <span className="cz-peek-code-cursor" />
      </span>
    );
  }
  if (kind === 'qa') {
    return (
      <span className="cz-peek-thumb is-check">
        {[0, 1, 2].map((row) => (
          <span key={row} className="cz-peek-check-row">
            <i>✓</i>
            <b />
          </span>
        ))}
        <span className="cz-peek-shield">🛡</span>
      </span>
    );
  }
  if (kind === 'da') {
    return (
      <span className="cz-peek-thumb is-chart">
        <span className="cz-peek-bars">
          <i style={{ height: '38%' }} />
          <i style={{ height: '62%' }} />
          <i style={{ height: '48%' }} />
          <i style={{ height: '84%' }} />
          <i style={{ height: '68%' }} />
        </span>
        <span className="cz-peek-chart-line" />
      </span>
    );
  }
  if (kind === 'tech') {
    return (
      <span className="cz-peek-thumb is-blueprint">
        <span className="cz-peek-tech-row">
          <i />
          <i />
        </span>
        <span className="cz-peek-tech-row">
          <i />
          <i />
          <i />
        </span>
        <span className="cz-peek-tech-row">
          <i />
          <i />
        </span>
      </span>
    );
  }
  if (kind === 'prd') {
    return (
      <span className="cz-peek-thumb is-sheet">
        <span className="cz-peek-sheet-title" />
        <span className="cz-peek-sheet-line is-wide" />
        <span className="cz-peek-sheet-line" />
        <span className="cz-peek-sheet-line is-mid" />
        <span className="cz-peek-sheet-bullets">
          <i />
          <i />
          <i />
        </span>
      </span>
    );
  }
  return (
    <span className="cz-peek-thumb is-sheet">
      <span className="cz-peek-sheet-title" />
      <span className="cz-peek-sheet-line is-wide" />
      <span className="cz-peek-sheet-line is-mid" />
    </span>
  );
}

/**
 * 把结构化成果浓缩成一句普通同事能看懂的话，替代工程化的 artifactSummary。
 */
export function artifactPlainConclusion(snap: SnapshotRecordDto): string {
  const parsed = parseStageArtifact(snap.artifactType, snap.artifactDetails);
  switch (parsed.kind) {
    case 'PRD':
      return `${parsed.userStories.length} 个功能点、${parsed.trackingPlanEvents.length} 项埋点已经列清楚，验收标准也在里面。`;
    case 'UI_DESIGN':
      return `把关键页面落成了 ${parsed.componentMappings.length} 组设计，交互状态和体验检查都补齐了。`;
    case 'TECH_SPEC':
      return `这次会涉及 ${parsed.apiContracts.length} 个接口、${parsed.databaseDdlStatements.length} 张数据表，实现细节都写在文档里。`;
    case 'CODE_IMPL':
      return `一共改了 ${parsed.modifiedFiles.length} 个文件${parsed.selfTestPassed === true ? '，同事自己的测试也跑过了' : ''}。`;
    case 'QA': {
      const total = parsed.testSuitesExecuted.reduce((sum, suite) => sum + suite.totalCases, 0);
      const passed = parsed.testSuitesExecuted.reduce((sum, suite) => sum + suite.passedCases, 0);
      const security =
        parsed.securityIssuesFound === 0
          ? '，没有发现安全隐患'
          : parsed.securityIssuesFound
            ? `，还有 ${parsed.securityIssuesFound} 处隐患要处理`
            : '';
      return `${passed}/${total} 条用例通过${security}。`;
    }
    case 'DATA_ANALYSIS':
      return `核验了 ${parsed.projectedMetrics.length} 个效果指标和 ${parsed.verifiedTrackingEvents.length} 项埋点。`;
    default: {
      const text = humanizeText(snap.artifactSummary);
      return text.length > 58 ? `${text.slice(0, 57)}…` : text;
    }
  }
}

export function ArtifactPeek({
  snap,
  authorName,
  onOpen,
}: {
  snap: SnapshotRecordDto;
  authorName: string;
  onOpen: () => void;
}) {
  const parsed = useMemo(
    () => parseStageArtifact(snap.artifactType, snap.artifactDetails),
    [snap.artifactType, snap.artifactDetails],
  );
  const kind = kindFromParsed(parsed);
  const facts = factsFromParsed(parsed);
  const persona = personaFor(snap.stageId);
  const title = kind === 'doc' ? persona.handoffLabel : KIND_TITLE[kind];

  return (
    <button type="button" className={`cz-peek is-${kind}`} onClick={onOpen}>
      <span className="cz-peek-art" aria-hidden="true">
        <ArtThumb kind={kind} />
      </span>
      <span className="cz-peek-main">
        <span className="cz-peek-kicker">
          {authorName}交回的成果 · {KIND_SHORT[kind]}
        </span>
        <strong className="cz-peek-title">{title}</strong>
        <span className="cz-peek-chips">
          {facts.length > 0 ? (
            facts.map((fact) => (
              <i key={fact} className="cz-peek-chip">
                {fact}
              </i>
            ))
          ) : (
            <i className="cz-peek-chip">已整理成文档</i>
          )}
        </span>
      </span>
      <span className="cz-peek-cta">
        看全文
        <span aria-hidden="true">→</span>
      </span>
    </button>
  );
}
