/**
 * @file LoginView.tsx
 * @description 暖纸风登录页：小队伙伴列队欢迎 + 账号口令表单 + 按 Team 快速点选登录账号。
 */

import { useState, type FormEvent } from 'react';
import { InkButton, PaperLine, PaperSecret } from '../../kit/index.ts';
import type { AuthUserDto } from '../types.ts';
import { ApiHttpError, type WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import { Buddy } from './Buddy.tsx';

const QUICK_TEAM_ACCOUNTS: ReadonlyArray<{
  readonly teamName: string;
  readonly users: ReadonlyArray<{ username: string; label: string }>;
}> = [
  {
    teamName: '管理总控',
    users: [{ username: 'admin', label: '王总管 (全部 Team)' }],
  },
  {
    teamName: '核心产品与协同研发 Team',
    users: [
      { username: 'pm', label: '陈工 (PM)' },
      { username: 'pd', label: '林工 (PD)' },
      { username: 'arch', label: '赵工 (架构)' },
      { username: 'eng', label: '刘工 (研发)' },
      { username: 'qa', label: '孙工 (测试)' },
      { username: 'da', label: '周工 (数据)' },
    ],
  },
  {
    teamName: '金融清分与结算 Team',
    users: [
      { username: 'fin_pm', label: '林敏 (金融PM)' },
      { username: 'fin_eng', label: '周航 (金融研发)' },
    ],
  },
];

export function LoginView({
  apiClient,
  onLoginSuccess,
  onCancel,
}: {
  apiClient: WorkbenchApiClient;
  onLoginSuccess: (user: AuthUserDto) => void;
  onCancel?: () => void;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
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
        setErrorMessage(err instanceof Error ? err.message : '登录没成功，请核对账号或口令');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-screen">
      <div className="auth-card" style={{ overflow: 'hidden', paddingTop: 0, maxWidth: 500 }}>
        <div className="cz-banner-cover cz-banner-cover--login">
          <img src="/assets/studio/welcome-banner.png" alt="暖光工作室晨光" />
        </div>
        <div
          className="cz-empty-squad"
          style={{ marginTop: -28, marginBottom: 8, position: 'relative', zIndex: 2 }}
        >
          <Buddy roleOrStage="PM_AGENT" mood="celebrating" size={56} delay={0} />
          <Buddy roleOrStage="PD_AGENT" mood="idle" size={50} delay={0.3} />
          <Buddy roleOrStage="ENGINEER_AGENT" mood="working" size={50} delay={0.6} />
          <Buddy roleOrStage="QA_AGENT" mood="waiting" size={50} delay={0.9} />
        </div>

        <div className="auth-brand" style={{ justifyContent: 'center', textAlign: 'center' }}>
          <div>
            <h1 className="auth-title">暖光工作室</h1>
            <p className="auth-subtitle">
              各 Team 成员登录系统后，即可查看自己所在 Team 的全部项目
            </p>
          </div>
        </div>

        <form className="auth-form" onSubmit={(ev) => void handleSubmit(ev)}>
          <PaperLine
            label="你的账号"
            placeholder="例如 pm / pd / eng / fin_pm / fin_eng / admin"
            value={username}
            onChange={setUsername}
            disabled={submitting}
            ariaLabel="你的账号"
          />
          <PaperSecret
            label="登录口令"
            placeholder="首次登录默认口令与账号同名（比如 fin_pm）"
            value={password}
            onChange={setPassword}
            disabled={submitting}
            ariaLabel="登录口令"
          />

          {errorMessage ? <div className="auth-error-box">{errorMessage}</div> : null}

          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
            {onCancel ? (
              <InkButton tone="quiet" onClick={onCancel} disabled={submitting}>
                先回到工作室
              </InkButton>
            ) : null}
            <InkButton type="submit" disabled={submitting}>
              {submitting ? '正在进入工作室…' : '进入我的 Team 工作室'}
            </InkButton>
          </div>
        </form>

        <div className="cz-login-teams">
          <div className="cz-login-teams-title">按 Team 快速选账号（默认口令同账号名）</div>
          {QUICK_TEAM_ACCOUNTS.map((group) => (
            <div key={group.teamName} className="cz-login-team-group">
              <span>{group.teamName}</span>
              <div className="cz-login-team-chips">
                {group.users.map((u) => (
                  <button
                    key={u.username}
                    type="button"
                    className={username === u.username ? 'is-active' : ''}
                    onClick={() => {
                      setUsername(u.username);
                      setPassword(u.username);
                      setErrorMessage(null);
                    }}
                  >
                    {u.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
