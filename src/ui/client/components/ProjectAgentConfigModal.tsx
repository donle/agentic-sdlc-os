/**
 * @file ProjectAgentConfigModal.tsx
 * @description 项目内 Agent 配置：认领人或管理员可以调整该 Agent 在本项目中的
 * 知识库、插件与技能绑定。配置只写入当前项目，不修改团队模板或其他项目。
 */

import type {
  AgentPluginManifestDto,
  KnowledgeBaseDto,
  ProjectAgentDto,
  SkillDefinitionDto,
} from '../types.ts';

export function ProjectAgentConfigModal({
  open,
  projectName,
  agent,
  knowledgeBases,
  plugins,
  skills,
  onClose,
  onSave,
}: {
  open: boolean;
  projectName: string;
  agent: ProjectAgentDto | null;
  knowledgeBases: ReadonlyArray<KnowledgeBaseDto>;
  plugins: ReadonlyArray<AgentPluginManifestDto>;
  skills: ReadonlyArray<SkillDefinitionDto>;
  onClose: () => void;
  onSave: (patch: {
    knowledgeBaseIds: ReadonlyArray<string>;
    pluginIds: ReadonlyArray<string>;
    skillIds: ReadonlyArray<string>;
  }) => void;
}) {
  if (!open || !agent) {
    return null;
  }

  // 使用原生 checkbox + form 提交，避免把每个绑定都提升为受控 state。
  return (
    <div
      className="modal-backdrop open"
      onClick={(ev) => ev.target === ev.currentTarget && onClose()}
    >
      <form
        className="cz-modal-card"
        style={{ maxWidth: 640, maxHeight: '86vh', overflow: 'auto' }}
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const read = (name: string): string[] =>
            Array.from(
              form.querySelectorAll<HTMLInputElement>(`input[name="${name}"]:checked`),
            ).map((input) => input.value);
          onSave({
            knowledgeBaseIds: read('kb'),
            pluginIds: read('plugin'),
            skillIds: read('skill'),
          });
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <h3 style={{ fontSize: 18, fontWeight: 800 }}>配置项目内 Agent</h3>
            <p style={{ fontSize: 12, color: 'var(--cz-ink-2)', marginTop: 4 }}>
              {projectName} · {agent.slotName} · 只影响当前项目
            </p>
          </div>
          <button type="button" className="cz-btn-soft" onClick={onClose}>
            关闭
          </button>
        </div>

        <section style={{ marginTop: 16 }}>
          <strong style={{ fontSize: 12.5 }}>知识库</strong>
          <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
            {knowledgeBases.length === 0 ? (
              <span style={{ fontSize: 11.5, color: 'var(--cz-ink-3)' }}>暂无可用知识库</span>
            ) : (
              knowledgeBases.map((kb) => (
                <label key={kb.kbId} style={{ display: 'flex', gap: 8, fontSize: 12 }}>
                  <input
                    type="checkbox"
                    name="kb"
                    value={kb.kbId}
                    defaultChecked={agent.knowledgeBaseIds.includes(kb.kbId)}
                  />
                  <span>
                    {kb.name}
                    <small style={{ color: 'var(--cz-ink-3)', marginLeft: 6 }}>
                      {kb.description}
                    </small>
                  </span>
                </label>
              ))
            )}
          </div>
        </section>

        <section style={{ marginTop: 16 }}>
          <strong style={{ fontSize: 12.5 }}>插件</strong>
          <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
            {plugins.length === 0 ? (
              <span style={{ fontSize: 11.5, color: 'var(--cz-ink-3)' }}>暂无可用插件</span>
            ) : (
              plugins.map((plugin) => (
                <label key={plugin.pluginId} style={{ display: 'flex', gap: 8, fontSize: 12 }}>
                  <input
                    type="checkbox"
                    name="plugin"
                    value={plugin.pluginId}
                    defaultChecked={agent.pluginIds.includes(plugin.pluginId)}
                  />
                  <span>
                    {plugin.name}
                    <small style={{ color: 'var(--cz-ink-3)', marginLeft: 6 }}>
                      {plugin.description}
                    </small>
                  </span>
                </label>
              ))
            )}
          </div>
        </section>

        <section style={{ marginTop: 16 }}>
          <strong style={{ fontSize: 12.5 }}>技能</strong>
          <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
            {skills.length === 0 ? (
              <span style={{ fontSize: 11.5, color: 'var(--cz-ink-3)' }}>暂无可用技能</span>
            ) : (
              skills.map((skill) => (
                <label key={skill.skillId} style={{ display: 'flex', gap: 8, fontSize: 12 }}>
                  <input
                    type="checkbox"
                    name="skill"
                    value={skill.skillId}
                    defaultChecked={agent.skillIds.includes(skill.skillId)}
                  />
                  <span>
                    {skill.name}
                    <small style={{ color: 'var(--cz-ink-3)', marginLeft: 6 }}>
                      {skill.summary}
                    </small>
                  </span>
                </label>
              ))
            )}
          </div>
        </section>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
          <button type="button" className="cz-btn-soft" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="cz-btn-go">
            保存项目配置
          </button>
        </div>
      </form>
    </div>
  );
}
