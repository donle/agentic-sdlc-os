/**
 * @file App.tsx
 * @description 应用根组件：唯一状态源（DashboardState / F1 认证会话 / 3 级导航 / 主题 / 抽屉 / 弹窗 / Toast），
 * SSE 实时订阅，并向下分发统一动作封装。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AuthUserDto,
  DashboardStateDto,
  NotificationDto,
  WorkflowTemplateItemDto,
} from './types.ts';
import { ApiHttpError, WorkbenchApiClient } from './WorkbenchApiClient.ts';
import { AppShell } from './components/AppShell.tsx';
import { Buddy } from './components/Buddy.tsx';
import { ChangePasswordModal } from './components/ChangePasswordModal.tsx';
import { DecisionTimeline } from './components/DecisionTimeline.tsx';
import { DetailDrawer, type DrawerContent } from './components/DetailDrawer.tsx';
import { LoginView } from './components/LoginView.tsx';
import { NewProjectModal, type NewProjectInput } from './components/NewProjectModal.tsx';
import { Toast, type ToastMessage } from './components/Toast.tsx';
import { syncDynamicPersonas } from './lib/agentPersona.ts';
import { normalizeLocation, parseHash, toHash, type NavLocation } from './lib/navigation.ts';
import { derivePerspective } from './lib/perspective.ts';
import { AdminGovernanceView } from './views/AdminGovernanceView.tsx';
import { AgentDialogueView } from './views/AgentDialogueView.tsx';
import { AgentStudioView } from './views/AgentStudioView.tsx';
import { MarketplaceView } from './views/MarketplaceView.tsx';
import { PublicHomeView } from './views/PublicHomeView.tsx';
import { AuditRagView } from './views/AuditRagView.tsx';
import { ComponentGalleryView } from './views/ComponentGalleryView.tsx';
import { DagSupervisorView } from './views/DagSupervisorView.tsx';
import { DeliverablesView } from './views/DeliverablesView.tsx';
import { GateCenterView } from './views/GateCenterView.tsx';
import { ProcessView } from './views/ProcessView.tsx';
import { ProjectsHubView } from './views/ProjectsHubView.tsx';
import { SandboxExplorerView } from './views/SandboxExplorerView.tsx';
import { WorkflowBuilderView } from './views/WorkflowBuilderView.tsx';
import { WorkspaceView } from './views/WorkspaceView.tsx';

const apiClient = new WorkbenchApiClient();

type AuthMode = 'loading' | 'authenticated' | 'unauthenticated' | 'demo_mode';

export function App() {
  const [state, setState] = useState<DashboardStateDto | null>(null);
  const [routeTarget, setRouteTarget] = useState<NavLocation | 'gallery'>(() =>
    parseHash(window.location.hash),
  );
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [sseConnected, setSseConnected] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastSeqRef = useRef(0);
  const [drawer, setDrawer] = useState<DrawerContent | null>(null);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [auditExpanded, setAuditExpanded] = useState(false);
  const [dialogueStageFocus, setDialogueStageFocus] = useState<string | null>(null);

  // F1/P0-2 认证状态机
  const [authMode, setAuthMode] = useState<AuthMode>('loading');
  const [authUser, setAuthUser] = useState<AuthUserDto | null>(null);
  const [impersonatingAdmin, setImpersonatingAdmin] = useState<AuthUserDto | null>(null);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [templates, setTemplates] = useState<ReadonlyArray<WorkflowTemplateItemDto>>([]);

  const showBanner = useCallback((message: string, type: 'error' | 'success') => {
    toastSeqRef.current += 1;
    setToast({ id: toastSeqRef.current, message, type });
  }, []);

  const applyState = useCallback((next: DashboardStateDto) => {
    syncDynamicPersonas(
      [...(next.agentProfiles ?? []), ...(next.boundAgentProfiles ?? [])],
      next.run?.blueprintSnapshot,
    );
    setState(next);
  }, []);

  const refreshState = useCallback(async () => {
    applyState(await apiClient.fetchDashboardState());
  }, [applyState]);

  /** 统一动作封装：调用 API → 应用返回的最新状态 → 失败弹轻提示 */
  const act = useCallback(
    async (fn: () => Promise<DashboardStateDto>, successMessage?: string) => {
      try {
        const next = await fn();
        applyState(next);
        if (successMessage) {
          showBanner(successMessage, 'success');
        }
        return next;
      } catch (err) {
        showBanner(err instanceof Error ? err.message : '操作没成功，请再试一次', 'error');
        return null;
      }
    },
    [applyState, showBanner],
  );

  // 注册全局 401 / 强制改密拦截器
  useEffect(() => {
    apiClient.setAuthCallbacks({
      onUnauthorized: () => {
        apiClient.setActiveRunId(null);
        setAuthUser(null);
        setImpersonatingAdmin(null);
        setMustChangePassword(false);
        setSseConnected(false);
        setState(null);
        setTemplates([]);
        setDrawer(null);
        setNewProjectOpen(false);
        setAuthMode('unauthenticated');
      },
      onMustChangePassword: () => {
        setMustChangePassword(true);
      },
    });
  }, []);

  // 启动认证初始化
  useEffect(() => {
    let cancelled = false;
    const bootstrap = async () => {
      try {
        const me = await apiClient.fetchAuthMe();
        if (cancelled) {
          return;
        }
        setAuthUser(me.user);
        setImpersonatingAdmin(me.impersonating);
        setAuthMode('authenticated');
        if (me.user.mustChangePassword && !me.impersonating) {
          setMustChangePassword(true);
          return;
        }
        setMustChangePassword(false);
        const initial = await apiClient.fetchDashboardState();
        if (!cancelled) {
          applyState(initial);
        }
      } catch {
        if (cancelled) {
          return;
        }
        apiClient.setSessionAuthenticated(false);
        if (!cancelled) {
          setAuthMode('unauthenticated');
        }
      }
    };
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [applyState]);

  // SSE 订阅绑定当前 actorId 与 activeRunId
  const actorId = state?.rbacContext?.currentUser.userId;
  const activeRunId = state?.run?.runId;
  useEffect(() => {
    if (authMode === 'loading' || authMode === 'unauthenticated' || mustChangePassword) {
      apiClient.closeRealtimeEventStream();
      setSseConnected(false);
      return;
    }
    const unsubscribe = apiClient.subscribeRealtimeEventStream(
      (nextState) => {
        applyState(nextState);
      },
      (connected) => setSseConnected(connected),
      activeRunId,
      {
        onRunEvent: (ev) => {
          setState((prev) => {
            if (!prev || (prev.run?.runId && prev.run.runId !== ev.runId)) {
              return prev;
            }
            const existing = prev.liveInteractionStream ?? [];
            if (existing.some((item) => item.eventId === ev.eventId)) {
              return prev;
            }
            return {
              ...prev,
              liveInteractionStream: [ev, ...existing].slice(0, 40),
            };
          });
        },
        onUserNotification: (notif) => {
          setState((prev) => {
            if (!prev || (prev.run?.runId && prev.run.runId !== notif.runId)) {
              return prev;
            }
            const existing = prev.notifications ?? [];
            const idx = existing.findIndex((item) => item.notificationId === notif.notificationId);
            const nextList =
              idx >= 0
                ? existing.map((item, i) => (i === idx ? notif : item))
                : [notif, ...existing];
            return {
              ...prev,
              notifications: nextList,
            };
          });
        },
      },
    );
    return () => {
      unsubscribe();
    };
  }, [authMode, mustChangePassword, actorId, activeRunId, applyState]);

  // 动态拉取后端可用 YAML 工作流模板列表
  useEffect(() => {
    if (authMode === 'loading' || authMode === 'unauthenticated' || mustChangePassword) {
      return;
    }
    let cancelled = false;
    void apiClient
      .listWorkflowTemplates()
      .then((res) => {
        if (!cancelled) {
          setTemplates(res.templates);
        }
      })
      .catch(() => {
        // 离线或无权限时保持现有选项兜底
      });
    return () => {
      cancelled = true;
    };
  }, [authMode, mustChangePassword, actorId]);

  useEffect(() => {
    const handler = () => setRouteTarget(parseHash(window.location.hash));
    window.addEventListener('hashchange', handler);
    return () => window.removeEventListener('hashchange', handler);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const navigate = useCallback((loc: NavLocation) => {
    const next = normalizeLocation(loc);
    setRouteTarget(next);
    window.location.hash = toHash(next);
  }, []);

  const openDialogues = useCallback(
    (stageId?: string) => {
      setDialogueStageFocus(stageId ?? null);
      navigate({ section: 'dialogues', tab: null });
    },
    [navigate],
  );

  const openGallery = useCallback(() => {
    setRouteTarget('gallery');
    window.location.hash = '#/gallery';
  }, []);

  const handleLoginSuccess = useCallback(
    async (user: AuthUserDto) => {
      setAuthUser(user);
      setImpersonatingAdmin(null);
      setAuthMode('authenticated');
      setLoginModalOpen(false);
      if (user.mustChangePassword) {
        setMustChangePassword(true);
        return;
      }
      setMustChangePassword(false);
      apiClient.setActiveRunId(null);
      try {
        await refreshState();
        showBanner(`欢迎回来，${user.displayName}`, 'success');
      } catch (err) {
        if (err instanceof ApiHttpError && err.mustChangePassword) {
          setMustChangePassword(true);
        } else {
          showBanner(err instanceof Error ? err.message : '加载工作室失败', 'error');
        }
      }
    },
    [refreshState, showBanner],
  );

  const handleLogout = useCallback(async () => {
    try {
      await apiClient.logout();
    } catch {
      // 会话可能已经在服务端失效；本地状态仍然必须清干净。
    } finally {
      apiClient.setActiveRunId(null);
      apiClient.closeRealtimeEventStream();
      setAuthUser(null);
      setImpersonatingAdmin(null);
      setMustChangePassword(false);
      setPasswordModalOpen(false);
      setSseConnected(false);
      setState(null);
      setTemplates([]);
      setDrawer(null);
      setNewProjectOpen(false);
      setAuthMode('unauthenticated');
    }
  }, []);

  const handlePasswordChanged = useCallback(async () => {
    setMustChangePassword(false);
    setPasswordModalOpen(false);
    apiClient.setActiveRunId(null);
    try {
      const me = await apiClient.fetchAuthMe();
      setAuthUser(me.user);
      setImpersonatingAdmin(me.impersonating);
      await refreshState();
      showBanner('密码更新好了', 'success');
    } catch (err) {
      showBanner(err instanceof Error ? err.message : '刷新状态失败', 'error');
    }
  }, [refreshState, showBanner]);

  const handleExitActAs = useCallback(async () => {
    try {
      const me = await apiClient.exitActAs();
      setAuthUser(me.user);
      setImpersonatingAdmin(me.impersonating);
      apiClient.setActiveRunId(null);
      await refreshState();
      showBanner(`已经回到你自己的身份（${me.user.displayName}）`, 'success');
    } catch (err) {
      showBanner(err instanceof Error ? err.message : '切回身份失败', 'error');
    }
  }, [refreshState, showBanner]);

  const switchActor = useCallback(
    async (userId: string) => {
      if (authMode === 'authenticated') {
        try {
          const me = await apiClient.actAs(userId);
          setAuthUser(me.user);
          setImpersonatingAdmin(me.impersonating);
          apiClient.setActiveRunId(null);
          await refreshState();
          showBanner(
            me.impersonating
              ? `现在切换成「${me.user.displayName}」的视角`
              : `已回到「${me.user.displayName}」的视角`,
            'success',
          );
        } catch (err) {
          showBanner(err instanceof Error ? err.message : '切换身份失败', 'error');
        }
        return;
      }

      apiClient.setActiveActorUserId(userId);
      try {
        const nextState = await apiClient.fetchDashboardState();
        applyState(nextState);
        const displayName = nextState.rbacContext?.currentUser.displayName ?? userId;
        showBanner(`已切换为「${displayName}」来看看`, 'success');
      } catch (err) {
        showBanner(err instanceof Error ? err.message : '切换身份失败', 'error');
      }
    },
    [authMode, applyState, refreshState, showBanner],
  );

  const handleUpdateProjectAgentConfig = useCallback(
    async (
      projectId: string,
      slotId: string,
      patch: {
        knowledgeBaseIds: ReadonlyArray<string>;
        pluginIds: ReadonlyArray<string>;
        skillIds: ReadonlyArray<string>;
      },
    ) => {
      try {
        await apiClient.updateProjectAgent(projectId, slotId, patch);
        await refreshState();
        showBanner('项目内 Agent 配置已保存（只影响当前项目）。', 'success');
      } catch (err) {
        showBanner(err instanceof Error ? err.message : '保存 Agent 配置失败', 'error');
      }
    },
    [apiClient, refreshState, showBanner],
  );

  const handleClaimProjectAgent = useCallback(
    async (projectId: string, slotId: string) => {
      try {
        await apiClient.claimProjectAgent(projectId, slotId);
        await refreshState();
        showBanner('已认领该 Agent；现在可以管理它的项目级配置并参与门禁。', 'success');
      } catch (err) {
        showBanner(err instanceof Error ? err.message : '认领失败', 'error');
      }
    },
    [apiClient, refreshState, showBanner],
  );

  const handleReleaseProjectAgent = useCallback(
    async (projectId: string, slotId: string) => {
      try {
        await apiClient.releaseProjectAgent(projectId, slotId);
        await refreshState();
        showBanner('已释放该 Agent。', 'success');
      } catch (err) {
        showBanner(err instanceof Error ? err.message : '释放失败', 'error');
      }
    },
    [apiClient, refreshState, showBanner],
  );

  const handleCreateProject = useCallback(
    async (input: NewProjectInput) => {
      try {
        const agentTeam = await apiClient.createAgentTeam({
          name: `${input.name} · Agent 团队`,
          description: `为项目「${input.name}」创建的项目级 Agent 团队`,
          teamId: input.teamId,
          teamName: input.teamName,
          slots: input.slots,
        });
        const project = await apiClient.createProject({
          name: input.name,
          description: input.description,
          teamId: input.teamId,
          teamName: input.teamName,
          agentTeamId: agentTeam.agentTeamId,
        });
        const started = await apiClient.startProject(project.projectId);
        applyState(started.state);
        setNewProjectOpen(false);
        navigate({ section: 'home', tab: null });
        showBanner(`项目《${project.name}》已创建并启动`, 'success');
      } catch (err) {
        showBanner(err instanceof Error ? err.message : '创建项目失败', 'error');
      }
    },
    [apiClient, applyState, navigate, showBanner],
  );

  const submitDecision = useCallback(
    (notif: NotificationDto, verdict: string, label: string, reason: string) => {
      const cleanReason = reason.trim() || `已确认：${label}`;
      const isAbortedRetry =
        notif.category === 'STAGE_CONTRACT_FAILED' ||
        notif.category === 'TOKEN_BUDGET_EXCEEDED' ||
        notif.relatedSnapshotId.startsWith('RETRY:');
      if (isAbortedRetry) {
        void act(
          () =>
            apiClient.retryAbortedRun({
              runId: notif.runId,
              snapshotId: notif.relatedSnapshotId,
              comment: cleanReason,
              extraTokenBudget: notif.category === 'TOKEN_BUDGET_EXCEEDED' ? 30000 : undefined,
            }),
          `已让小队重新跑这一步：${label}`,
        );
        return;
      }
      void act(
        () =>
          apiClient.submitGateDecision(notif.relatedSnapshotId, verdict, cleanReason, notif.runId),
        `拍板成功：${label}`,
      );
    },
    [act],
  );

  const postComment = useCallback(
    (stageId: string, content: string) => {
      void act(() => apiClient.postTeamComment(stageId, content), '留言发出去啦，小队都能看到');
    },
    [act],
  );

  if (authMode === 'loading') {
    return (
      <div className="auth-screen">
        <div className="auth-card" style={{ textAlign: 'center', padding: 32 }}>
          <div className="cz-empty-squad" style={{ marginBottom: 12 }}>
            <Buddy roleOrStage="PM_AGENT" mood="thinking" size={64} />
          </div>
          <h1 className="auth-title">暖光工作室</h1>
          <p className="auth-subtitle">陈工和小队正在收拾桌面，马上就好…</p>
        </div>
      </div>
    );
  }

  if (authMode === 'unauthenticated') {
    return (
      <PublicHomeView
        apiClient={apiClient}
        onLoginSuccess={(user) => void handleLoginSuccess(user)}
      />
    );
  }

  if (loginModalOpen) {
    return (
      <LoginView
        apiClient={apiClient}
        onLoginSuccess={(user) => void handleLoginSuccess(user)}
        onCancel={() => setLoginModalOpen(false)}
      />
    );
  }

  const hasActiveRun = Boolean(state?.hasActiveRun && state.run);
  const perspective = derivePerspective(state?.rbacContext);

  // 强制改密必须发生在任何页面（包括 #/gallery）之前，避免通过 hash 绕开弹窗。
  if (mustChangePassword) {
    return (
      <div className="auth-screen">
        <div className="auth-card" style={{ textAlign: 'center', padding: 32 }}>
          <div className="cz-empty-squad" style={{ marginBottom: 12 }}>
            <Buddy roleOrStage="PM_AGENT" mood="waiting" size={64} />
          </div>
          <h1 className="auth-title">先改一下口令</h1>
          <p className="auth-subtitle">
            账号 {authUser?.username ?? ''} 还在使用初始或临时口令，改完就能进入工作室。
          </p>
        </div>
        <ChangePasswordModal
          open
          forced
          username={authUser?.username}
          apiClient={apiClient}
          onSuccess={() => void handlePasswordChanged()}
          onClose={() => undefined}
          onLogout={() => void handleLogout()}
        />
        <NewProjectModal
          open={newProjectOpen}
          teams={state?.availableTeams ?? []}
          agentProfiles={state?.agentProfiles ?? []}
          defaultTeamId={state?.rbacContext?.currentUser.teamId}
          onClose={() => setNewProjectOpen(false)}
          onSubmit={(input) => void handleCreateProject(input)}
        />

        <Toast toast={toast} onClose={() => setToast(null)} />
      </div>
    );
  }

  if (routeTarget === 'gallery') {
    return (
      <>
        <ComponentGalleryView onExit={() => navigate({ section: 'home', tab: null })} />
        <DetailDrawer content={drawer} onClose={() => setDrawer(null)} />
      </>
    );
  }

  const location = routeTarget;

  const renderPage = () => {
    if (!hasActiveRun || !state) {
      return (
        <div className="cz-empty-hero">
          <div className="cz-banner-cover cz-banner-cover--empty">
            <img src="/assets/studio/welcome-banner.png" alt="暖光工作室晨光桌面" />
          </div>
          <div className="cz-empty-squad">
            <Buddy roleOrStage="PM_AGENT" mood="waiting" size={74} delay={0} />
            <Buddy roleOrStage="PD_AGENT" mood="idle" size={64} delay={0.35} />
            <Buddy roleOrStage="ENGINEER_AGENT" mood="idle" size={64} delay={0.7} />
          </div>
          <h2>还没有打开的项目</h2>
          <p>点下面的按钮挑一个现成的示例，或者用大白话写下你想做的点子，小队马上开始配合干活。</p>
          {perspective.isAdmin ? (
            <button type="button" className="cz-btn-go" onClick={() => setNewProjectOpen(true)}>
              ＋ 创建项目
            </button>
          ) : (
            <p style={{ fontSize: 12.5, color: 'var(--cz-ink-3)' }}>
              项目由管理员创建；普通成员进入项目后认领 Agent。
            </p>
          )}
        </div>
      );
    }

    switch (location.section) {
      case 'home':
        return (
          <WorkspaceView
            state={state}
            apiClient={apiClient}
            perspective={perspective}
            submitDecision={submitDecision}
            postComment={postComment}
            openDrawer={setDrawer}
            onApplyState={applyState}
            onBanner={showBanner}
            onOpenProcess={() => navigate({ section: 'projects', tab: 'process' })}
            onOpenDialogues={(stageId) => openDialogues(stageId)}
            onOpenDeliverables={() => navigate({ section: 'projects', tab: 'docs' })}
            onOpenNewProposal={() => setNewProjectOpen(true)}
          />
        );
      case 'dialogues':
        return (
          <AgentDialogueView
            state={state}
            perspective={perspective}
            apiClient={apiClient}
            initialStageId={dialogueStageFocus}
            onSubmitDecision={submitDecision}
            onPostComment={postComment}
            onOpenDrawer={setDrawer}
            onSendRollback={(targetStageId, instruction) =>
              void act(
                () => apiClient.sendSupervisorRollback(targetStageId, instruction),
                '总控 Agent 已按你的新要求重新派单，历史版本已留档',
              )
            }
          />
        );
      case 'inbox':
        return (
          <GateCenterView
            state={state}
            perspective={perspective}
            apiClient={apiClient}
            onSubmitDecision={submitDecision}
            onPostComment={postComment}
            onOpenDrawer={setDrawer}
            onOpenDeliverables={() => navigate({ section: 'projects', tab: 'docs' })}
            onOpenProcess={() => navigate({ section: 'projects', tab: 'process' })}
            onOpenNewProposal={() => setNewProjectOpen(true)}
          />
        );
      case 'projects':
        if (location.tab === 'docs') {
          return (
            <DeliverablesView
              state={state}
              apiClient={apiClient}
              perspective={perspective}
              submitDecision={submitDecision}
              postComment={postComment}
              openDrawer={setDrawer}
            />
          );
        }
        if (location.tab === 'code') {
          return (
            <SandboxExplorerView
              state={state}
              apiClient={apiClient}
              onApplyState={applyState}
              onBanner={showBanner}
            />
          );
        }
        if (location.tab === 'process') {
          return (
            <ProcessView
              state={state}
              apiClient={apiClient}
              perspective={perspective}
              submitDecision={submitDecision}
              postComment={postComment}
              openDrawer={setDrawer}
            />
          );
        }
        if (location.tab === 'history') {
          return (
            <DagSupervisorView
              state={state}
              onSendRollback={(targetStageId, instruction) =>
                void act(
                  () => apiClient.sendSupervisorRollback(targetStageId, instruction),
                  '陈工已经安排团队按新要求重做，老版本也帮你留好备份啦',
                )
              }
            />
          );
        }
        return (
          <ProjectsHubView
            state={state}
            onOpenNewProposal={() => setNewProjectOpen(true)}
            onClaimAgent={(projectId, slotId) => void handleClaimProjectAgent(projectId, slotId)}
            onReleaseAgent={(projectId, slotId) =>
              void handleReleaseProjectAgent(projectId, slotId)
            }
            onUpdateAgentConfig={(projectId, slotId, patch) =>
              void handleUpdateProjectAgentConfig(projectId, slotId, patch)
            }
            onOpenDialogues={(runId) => {
              void act(() => apiClient.selectRun(runId)).then(() => openDialogues());
            }}
            onEnterRun={(runId) => {
              void act(() => apiClient.selectRun(runId));
              navigate({ section: 'home', tab: null });
            }}
          />
        );
      case 'team':
        if (location.tab === 'flows') {
          return (
            <WorkflowBuilderView
              apiClient={apiClient}
              onRunLaunched={(nextState) => {
                applyState(nextState);
                navigate({ section: 'home', tab: null });
              }}
              onBanner={showBanner}
            />
          );
        }
        if (location.tab === 'agents') {
          return (
            <AgentStudioView
              apiClient={apiClient}
              onRefreshState={refreshState}
              onBanner={showBanner}
            />
          );
        }
        if (location.tab === 'market') {
          return <MarketplaceView apiClient={apiClient} state={state} onBanner={showBanner} />;
        }
        if (location.tab === 'notes') {
          return (
            <AuditRagView
              state={state}
              apiClient={apiClient}
              expanded={auditExpanded}
              onExpandedChange={setAuditExpanded}
              onRefreshState={refreshState}
              onBanner={showBanner}
            />
          );
        }
        return (
          <AdminGovernanceView
            state={state}
            apiClient={apiClient}
            authMode={authMode}
            onActorChange={(userId) => void switchActor(userId)}
            onRefreshState={refreshState}
            onBanner={showBanner}
          />
        );
    }
  };

  return (
    <>
      <AppShell
        state={state}
        location={location}
        theme={theme}
        sseConnected={sseConnected}
        authMode={authMode}
        authUser={authUser}
        impersonatingAdmin={impersonatingAdmin}
        templates={templates}
        perspective={perspective}
        onNavigate={navigate}
        onActorChange={(userId) => void switchActor(userId)}
        onRunChange={(runId) => void act(() => apiClient.selectRun(runId))}
        onTemplateChange={(fileName) =>
          void act(() => apiClient.switchWorkflowTemplate(fileName), '已切到新的协作流程模板')
        }
        onOpenNewProposal={() => setNewProjectOpen(true)}
        onOpenProfile={() => openProjectProfileDrawer(state, setDrawer)}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onOpenLogin={() => setLoginModalOpen(true)}
        onOpenChangePassword={() => setPasswordModalOpen(true)}
        onLogout={() => void handleLogout()}
        onExitActAs={() => void handleExitActAs()}
        onOpenGallery={openGallery}
      >
        {renderPage()}
      </AppShell>

      <NewProjectModal
        open={newProjectOpen}
        teams={state?.availableTeams ?? []}
        agentProfiles={state?.agentProfiles ?? []}
        defaultTeamId={state?.rbacContext?.currentUser.teamId}
        onClose={() => setNewProjectOpen(false)}
        onSubmit={(input) => void handleCreateProject(input)}
      />

      <Toast toast={toast} onClose={() => setToast(null)} />

      <ChangePasswordModal
        open={mustChangePassword || passwordModalOpen}
        forced={mustChangePassword}
        username={authUser?.username}
        apiClient={apiClient}
        onSuccess={() => void handlePasswordChanged()}
        onClose={() => setPasswordModalOpen(false)}
        onLogout={() => void handleLogout()}
      />

      <DetailDrawer content={drawer} onClose={() => setDrawer(null)} />
    </>
  );
}

/** 项目档案抽屉（项目目标 / 流程配置 / 沙箱 / 拍板时间轴入口） */
function openProjectProfileDrawer(
  state: DashboardStateDto | null,
  setDrawer: (content: DrawerContent | null) => void,
): void {
  const run = state?.run;
  if (!run || !state) {
    return;
  }
  const user = state.rbacContext?.currentUser;
  const dsl = state.workflowDslSummary;
  const sandbox = state.sandboxWorkspaceSummary;
  const perspective = user
    ? user.isAdmin
      ? `当前身份：${user.displayName}（管理员）— 可以处理任意环节的门禁、留言与 Approve / Reject。`
      : `当前身份：${user.displayName}（${user.jobTitle}）— 可以查看全部进度；认领项目内 Agent 后可管理其配置并参与对应门禁。`
    : '';
  const sandboxFiles = sandbox?.generatedFiles ?? [];
  const decisions = state.humanDecisions ?? [];

  const kvRows: ReadonlyArray<[string, string]> = [
    ['想做什么', run.summary],
    ['发起人', run.initiatorActor],
    ['项目名称', run.title],
    [
      '改版次数',
      run.branches.length > 1 ? `调整过 ${run.branches.length - 1} 次（老版本都留着）` : '初版',
    ],
    ...(dsl
      ? ([
          ['用的流程', `${dsl.workflowName} · 共 ${dsl.stageCount} 步`],
          ['最多商量几轮', `${dsl.maxNegotiationTurns} 轮`],
        ] as ReadonlyArray<[string, string]>)
      : []),
    ['写好的代码文件', sandbox ? `共 ${sandboxFiles.length} 个文件` : '还没到写代码这一步'],
    ['团队留言', `${(state.teamComments ?? []).length} 条`],
  ];

  const openTimeline = (set: (c: DrawerContent | null) => void) => {
    set({
      title: '你的每一次拍板记录',
      subtitle: `一共 ${decisions.length} 条记录`,
      body: <DecisionTimeline decisions={decisions} />,
    });
  };

  setDrawer({
    title: '项目档案',
    subtitle: run.title,
    body: (
      <>
        {perspective ? (
          <div className="drawer-detail-hero">
            <div>{perspective}</div>
          </div>
        ) : null}
        <table className="detail-kv-table">
          <tbody>
            {kvRows.map(([key, value]) => (
              <tr key={key}>
                <th>{key}</th>
                <td>{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    ),
    actions:
      decisions.length > 0 ? (
        <button
          type="button"
          className="cz-btn-soft"
          onClick={() => {
            setDrawer(null);
            setTimeout(() => openTimeline(setDrawer), 60);
          }}
        >
          查看全部拍板记录 →
        </button>
      ) : undefined,
  });
}
