/**
 * @file MarketplaceView.tsx
 * @description 配置市集：按分类浏览小队和 Agent，把人选进自己的小队，并直接打开每个 Agent 自带的工具。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AgentToolDock } from '../components/AgentToolDock.tsx';
import type { WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import type {
  DashboardStateDto,
  MarketplaceAgentListingDto,
  MarketplaceCategory,
  MarketplaceSquadListingDto,
  MarketplaceToolSurface,
  TeamConfigDto,
} from '../types.ts';

type ShelfFilter = 'all' | 'squads' | MarketplaceCategory;

const FILTERS: ReadonlyArray<{ id: ShelfFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'squads', label: '现成小队' },
  { id: 'engineering', label: '工程实现' },
  { id: 'design', label: '交互设计' },
  { id: 'product', label: '产品需求' },
  { id: 'quality', label: '质量验收' },
];

const SLOT_ORDER = ['NODE_DEV_PM', 'NODE_DEV_PD', 'NODE_DEV_ENGINEER', 'NODE_DEV_QA'];

const CATEGORY_LABEL: Readonly<Record<MarketplaceCategory, string>> = {
  engineering: '工程实现',
  design: '交互设计',
  product: '产品需求',
  quality: '质量验收',
};

export function MarketplaceView({
  apiClient,
  state,
  onBanner,
}: {
  apiClient: WorkbenchApiClient;
  state: DashboardStateDto | null;
  onBanner: (message: string, type: 'error' | 'success') => void;
}) {
  const [filter, setFilter] = useState<ShelfFilter>('all');
  const [agentListings, setAgentListings] = useState<ReadonlyArray<MarketplaceAgentListingDto>>([]);
  const [squadListings, setSquadListings] = useState<ReadonlyArray<MarketplaceSquadListingDto>>([]);
  const [teams, setTeams] = useState<ReadonlyArray<TeamConfigDto>>([]);
  const [picks, setPicks] = useState<Readonly<Record<string, string>>>({});
  const [teamName, setTeamName] = useState('我的开发小队');
  const [openTool, setOpenTool] = useState<{ listingId: string; toolId: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [listedAgents, listedSquads, installedTeams] = await Promise.all([
      apiClient.listMarketplaceAgents(),
      apiClient.listMarketplaceSquads(),
      apiClient.listTeams(),
    ]);
    setAgentListings(listedAgents);
    setSquadListings(listedSquads);
    setTeams(installedTeams);
  }, [apiClient]);

  useEffect(() => {
    void load().catch((err: unknown) => {
      onBanner(err instanceof Error ? err.message : '读取配置市集失败', 'error');
    });
  }, [load, onBanner]);

  const visibleAgents = useMemo(() => {
    if (filter === 'squads') {
      return [];
    }
    if (filter === 'all') {
      return agentListings;
    }
    return agentListings.filter((item) => item.category === filter);
  }, [agentListings, filter]);

  const visibleSquads = useMemo(() => {
    if (filter !== 'all' && filter !== 'squads' && filter !== 'engineering') {
      return [];
    }
    if (filter === 'engineering') {
      return squadListings.filter((item) => item.category === 'engineering');
    }
    return squadListings;
  }, [filter, squadListings]);

  const slots = useMemo(() => {
    return SLOT_ORDER.map((slotId) =>
      agentListings.find((item) => item.composeSlotId === slotId),
    ).filter((item): item is MarketplaceAgentListingDto => Boolean(item));
  }, [agentListings]);

  const runId = state?.run?.runId ?? null;
  const branchId = state?.run?.activeBranchId ?? null;
  const requirements = useMemo(() => {
    const ids = state?.run?.coreRequirementIds ?? [];
    const descriptions = state?.run?.requirementDescriptions ?? {};
    return ids.map((id) => ({ id, text: descriptions[id] ?? id }));
  }, [state?.run?.coreRequirementIds, state?.run?.requirementDescriptions]);

  const placeAgent = (listing: MarketplaceAgentListingDto) => {
    setPicks((current) => ({ ...current, [listing.composeSlotId]: listing.listingId }));
    onBanner(`已把 ${listing.name} 放到「${listing.composeSlotName}」`, 'success');
  };

  const installSquad = async (listingId: string) => {
    setBusyId(listingId);
    try {
      const installed = await apiClient.installMarketplaceSquad(listingId);
      await load();
      onBanner(`已安装小队「${installed.team.name}」`, 'success');
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '安装小队失败', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const compose = async () => {
    setBusyId('compose');
    try {
      const installed = await apiClient.composeMarketplaceTeam({
        name: teamName,
        slots: Object.entries(picks).map(([slotId, listingId]) => ({ slotId, listingId })),
      });
      await load();
      onBanner(`已组成小队「${installed.team.name}」`, 'success');
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '组成小队失败', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const pickedListing = (slotId: string) =>
    agentListings.find((item) => item.listingId === picks[slotId]) ?? null;

  return (
    <div className="mk-page">
      <header className="mk-intro">
        <h2>配置市集</h2>
        <p>按分类挑选 Agent。成员登录后可以组成自己的小队；管理员另外负责账号和层级。</p>
      </header>

      <div className="mk-filters" role="tablist" aria-label="市集分类">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={filter === item.id}
            className={`mk-filter ${filter === item.id ? 'is-active' : ''}`}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="mk-layout">
        <div className="mk-catalog">
          {visibleSquads.length > 0 ? (
            <section className="mk-section">
              <h3>现成小队</h3>
              <div className="mk-grid">
                {visibleSquads.map((squad) => (
                  <article key={squad.listingId} className="mk-card">
                    <p className="mk-kicker">{CATEGORY_LABEL[squad.category]}</p>
                    <h4>{squad.name}</h4>
                    <p className="mk-tagline">{squad.tagline}</p>
                    <p className="mk-copy">{squad.description}</p>
                    <ul className="mk-role-list">
                      {squad.roles.map((role) => (
                        <li key={role.slotId}>{role.slotName}</li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      className="mk-primary"
                      disabled={busyId === squad.listingId}
                      onClick={() => void installSquad(squad.listingId)}
                    >
                      {busyId === squad.listingId ? '正在安装…' : '安装这套小队'}
                    </button>
                  </article>
                ))}
              </div>
            </section>
          ) : null}

          {visibleAgents.length > 0 ? (
            <section className="mk-section">
              <h3>按分类选 Agent</h3>
              <div className="mk-grid">
                {visibleAgents.map((listing) => {
                  const picked = picks[listing.composeSlotId] === listing.listingId;
                  return (
                    <article
                      key={listing.listingId}
                      className={`mk-card ${picked ? 'is-picked' : ''}`}
                    >
                      <p className="mk-kicker">{CATEGORY_LABEL[listing.category]}</p>
                      <h4>{listing.name}</h4>
                      <p className="mk-tagline">{listing.tagline}</p>
                      <p className="mk-copy">{listing.description}</p>
                      <div className="mk-block">
                        <p className="mk-label">自带插件</p>
                        {listing.pluginNames.length === 0 ? (
                          <p className="mk-muted">不挂编码或原型插件</p>
                        ) : (
                          <ul className="mk-pills">
                            {listing.pluginNames.map((name) => (
                              <li key={name}>{name}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div className="mk-block">
                        <p className="mk-label">可以用的工具</p>
                        <div className="mk-tools">
                          {listing.tools.map((tool) => {
                            const open =
                              openTool?.listingId === listing.listingId &&
                              openTool.toolId === tool.toolId;
                            return (
                              <button
                                key={tool.toolId}
                                type="button"
                                className={`mk-tool ${open ? 'is-open' : ''}`}
                                onClick={() =>
                                  setOpenTool(
                                    open
                                      ? null
                                      : { listingId: listing.listingId, toolId: tool.toolId },
                                  )
                                }
                              >
                                {tool.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      {openTool?.listingId === listing.listingId ? (
                        <ToolPanel
                          listing={listing}
                          toolId={openTool.toolId}
                          apiClient={apiClient}
                          runId={runId}
                          branchId={branchId}
                          requirements={requirements}
                        />
                      ) : null}
                      <button
                        type="button"
                        className={picked ? 'mk-primary' : 'mk-secondary'}
                        onClick={() => placeAgent(listing)}
                      >
                        {picked ? '已放入小队' : `放到「${listing.composeSlotName}」`}
                      </button>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>

        <aside className="mk-composer">
          <h3>组合小队</h3>
          <p className="mk-copy">四个位置都选好之后，就能生成一份只属于你的小队。</p>
          <p className="mk-muted">
            {state?.rbacContext?.currentUser.isAdmin
              ? '你是管理员：可以组小队，也可以在「Team 与成员」里管理账号和层级。'
              : '你是成员：可以在这里组自己的小队。账号和层级由管理员负责。'}
          </p>
          <label className="mk-field">
            <span>小队名称</span>
            <input value={teamName} onChange={(event) => setTeamName(event.target.value)} />
          </label>
          <ol className="mk-slots">
            {slots.map((slot) => {
              const chosen = pickedListing(slot.composeSlotId);
              return (
                <li key={slot.composeSlotId}>
                  <span>{slot.composeSlotName}</span>
                  <strong>{chosen ? chosen.name : '还没选'}</strong>
                  {chosen ? (
                    <button
                      type="button"
                      className="mk-text-btn"
                      onClick={() =>
                        setPicks((current) => {
                          const next = { ...current };
                          delete next[slot.composeSlotId];
                          return next;
                        })
                      }
                    >
                      拿掉
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ol>
          <button
            type="button"
            className="mk-primary"
            disabled={busyId === 'compose' || slots.some((slot) => !picks[slot.composeSlotId])}
            onClick={() => void compose()}
          >
            {busyId === 'compose' ? '正在组成…' : '组成我的小队'}
          </button>
          {teams.length > 0 ? (
            <div className="mk-installed">
              <p className="mk-label">已经装好的小队</p>
              <ul>
                {teams.map((team) => (
                  <li key={team.teamId}>
                    <strong>{team.name}</strong>
                    <span>{team.slots.map((slot) => slot.slotName).join(' · ')}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function ToolPanel({
  listing,
  toolId,
  apiClient,
  runId,
  branchId,
  requirements,
}: {
  listing: MarketplaceAgentListingDto;
  toolId: string;
  apiClient: WorkbenchApiClient;
  runId: string | null;
  branchId: string | null;
  requirements: ReadonlyArray<{ id: string; text: string }>;
}) {
  const tool = listing.tools.find((item) => item.toolId === toolId);
  if (!tool) {
    return null;
  }
  return (
    <div className="mk-dock">
      <p className="mk-label">{tool.name}</p>
      <p className="mk-muted">{tool.summary}</p>
      <AgentToolDock
        apiClient={apiClient}
        surface={tool.surface as MarketplaceToolSurface}
        runId={runId}
        branchId={branchId}
        requirements={requirements}
      />
    </div>
  );
}
