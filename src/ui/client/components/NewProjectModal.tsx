/**
 * @file NewProjectModal.tsx
 * @description 管理员创建项目：选定 Team、填写任务描述、为六个岗位选择 Agent。
 * 提交后会先创建项目级 AgentTeam 模板快照，再创建项目并启动第一次运行。
 * 普通成员不能创建项目；他们进入项目后认领项目内 Agent。
 */

import { useEffect, useMemo, useState } from 'react';
import type { AgentProfileDto, ProjectTeamDto } from '../types.ts';

export interface NewProjectInput {
  readonly name: string;
  readonly description: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly slots: ReadonlyArray<{ slotId: string; slotName: string; agentId: string }>;
}

const SLOT_SPECS: ReadonlyArray<{
  slotId: string;
  slotName: string;
  legacyRoleCode: string;
  agentId: string;
}> = [
  { slotId: 'STAGE_1_PM', slotName: '产品经理', legacyRoleCode: 'PM_AGENT', agentId: 'agent_pm' },
  { slotId: 'STAGE_2_PD', slotName: '体验设计', legacyRoleCode: 'PD_AGENT', agentId: 'agent_pd' },
  {
    slotId: 'STAGE_3A_TECH_SPEC',
    slotName: '技术方案',
    legacyRoleCode: 'TECH_LEAD_AGENT',
    agentId: 'agent_tech_lead',
  },
  {
    slotId: 'STAGE_3B_ENGINEER',
    slotName: '工程实现',
    legacyRoleCode: 'ENGINEER_AGENT',
    agentId: 'agent_engineer',
  },
  { slotId: 'STAGE_4_QA', slotName: '质量验收', legacyRoleCode: 'QA_AGENT', agentId: 'agent_qa' },
  { slotId: 'STAGE_5_DA', slotName: '数据复盘', legacyRoleCode: 'DA_AGENT', agentId: 'agent_da' },
];

function defaultAgentId(
  profiles: ReadonlyArray<AgentProfileDto>,
  legacyRoleCode: string,
  agentId: string,
): string {
  const matched = profiles.find(
    (profile) => profile.legacyRoleCode === legacyRoleCode || profile.agentId === agentId,
  );
  return matched?.agentId ?? profiles[0]?.agentId ?? '';
}

export function NewProjectModal({
  open,
  teams,
  agentProfiles,
  defaultTeamId,
  onClose,
  onSubmit,
}: {
  open: boolean;
  teams: ReadonlyArray<ProjectTeamDto>;
  agentProfiles: ReadonlyArray<AgentProfileDto>;
  defaultTeamId?: string;
  onClose: () => void;
  onSubmit: (input: NewProjectInput) => void;
}) {
  const availableProfiles = useMemo(
    () =>
      agentProfiles.filter(
        (profile) => profile.status === 'READY' && profile.legacyRoleCode !== 'SUPERVISOR_AGENT',
      ),
    [agentProfiles],
  );
  const [name, setName] = useState('新项目');
  const [description, setDescription] = useState(
    '请描述这次要完成的目标、核心功能和验收标准。普通成员会在项目里认领 Agent 并参与门禁。',
  );
  const [teamId, setTeamId] = useState(defaultTeamId ?? teams[0]?.teamId ?? '');
  const [picked, setPicked] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) {
      return;
    }
    setTeamId(defaultTeamId ?? teams[0]?.teamId ?? '');
    setPicked(
      Object.fromEntries(
        SLOT_SPECS.map((slot) => [
          slot.slotId,
          defaultAgentId(availableProfiles, slot.legacyRoleCode, slot.agentId),
        ]),
      ),
    );
  }, [open, defaultTeamId, teams, availableProfiles]);

  if (!open) {
    return null;
  }

  const selectedTeam = teams.find((team) => team.teamId === teamId);
  const complete = Boolean(
    name.trim() && description.trim() && teamId && SLOT_SPECS.every((slot) => picked[slot.slotId]),
  );

  return (
    <div
      className="modal-backdrop open"
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        className="cz-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="创建项目"
        style={{ maxWidth: 760, maxHeight: '88vh', overflow: 'auto' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <h3 style={{ fontSize: 19, fontWeight: 800 }}>创建项目</h3>
            <p style={{ fontSize: 12.5, color: 'var(--cz-ink-2)', marginTop: 4 }}>
              管理员选择 Team 与六个岗位的 Agent，填写任务描述。项目创建后，Agent
              配置独立于其他项目。
            </p>
          </div>
          <button type="button" className="cz-btn-soft" onClick={onClose} aria-label="关闭弹窗">
            关闭
          </button>
        </div>

        <div style={{ display: 'grid', gap: 12, marginTop: 16 }}>
          <label style={{ display: 'grid', gap: 5, fontSize: 12.5, fontWeight: 700 }}>
            项目名称
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--cz-line)' }}
            />
          </label>
          <label style={{ display: 'grid', gap: 5, fontSize: 12.5, fontWeight: 700 }}>
            任务描述
            <textarea
              rows={4}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                border: '1px solid var(--cz-line)',
                font: 'inherit',
                resize: 'vertical',
              }}
            />
          </label>
          <label style={{ display: 'grid', gap: 5, fontSize: 12.5, fontWeight: 700 }}>
            归属 Team
            <select
              value={teamId}
              onChange={(event) => setTeamId(event.target.value)}
              style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--cz-line)' }}
            >
              {teams.map((team) => (
                <option key={team.teamId} value={team.teamId}>
                  {team.teamName}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div style={{ marginTop: 18 }}>
          <div style={{ fontSize: 12.5, fontWeight: 800, marginBottom: 8 }}>项目内 Agent 团队</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {SLOT_SPECS.map((slot) => (
              <label
                key={slot.slotId}
                style={{ display: 'grid', gap: 4, fontSize: 11.5, color: 'var(--cz-ink-2)' }}
              >
                {slot.slotName}
                <select
                  value={picked[slot.slotId] ?? ''}
                  onChange={(event) =>
                    setPicked((current) => ({ ...current, [slot.slotId]: event.target.value }))
                  }
                  style={{
                    padding: '9px 10px',
                    borderRadius: 9,
                    border: '1px solid var(--cz-line)',
                    font: 'inherit',
                  }}
                >
                  {availableProfiles.map((profile) => (
                    <option key={profile.agentId} value={profile.agentId}>
                      {profile.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </div>

        <p style={{ fontSize: 11.5, color: 'var(--cz-ink-3)', marginTop: 14 }}>
          创建后会自动启动一次运行。普通成员进入项目后认领 Agent，未认领的人只能查看。
        </p>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button type="button" className="cz-btn-soft" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="cz-btn-go"
            disabled={!complete}
            onClick={() => {
              if (!complete || !selectedTeam) {
                return;
              }
              onSubmit({
                name: name.trim(),
                description: description.trim(),
                teamId: selectedTeam.teamId,
                teamName: selectedTeam.teamName,
                slots: SLOT_SPECS.map((slot) => ({
                  slotId: slot.slotId,
                  slotName: slot.slotName,
                  agentId: picked[slot.slotId] ?? '',
                })),
              });
            }}
          >
            创建项目并启动
          </button>
        </div>
      </div>
    </div>
  );
}
