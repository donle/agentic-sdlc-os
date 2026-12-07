/**
 * @file TeamConfigStore.ts
 * @description 已安装小队配置仓库。删除小队不会删除其引用的 Agent。
 */

import type { TeamConfig } from '../domain/teamConfig.ts';

export class TeamConfigStore {
  private readonly teams = new Map<string, TeamConfig>();

  public upsertTeam(team: TeamConfig): TeamConfig {
    const existing = this.teams.get(team.teamId);
    const now = new Date().toISOString();
    const saved: TeamConfig = {
      ...team,
      createdAtIso: existing?.createdAtIso ?? team.createdAtIso ?? now,
      updatedAtIso: now,
    };
    this.teams.set(saved.teamId, saved);
    return saved;
  }

  public getTeam(teamId: string): TeamConfig | undefined {
    return this.teams.get(teamId);
  }

  public listTeams(): ReadonlyArray<TeamConfig> {
    return [...this.teams.values()];
  }

  public deleteTeam(teamId: string): boolean {
    return this.teams.delete(teamId);
  }

  public exportSnapshot(): ReadonlyArray<TeamConfig> {
    return [...this.teams.values()];
  }

  public restoreSnapshot(teams?: ReadonlyArray<TeamConfig> | null): void {
    if (!teams || teams.length === 0) {
      return;
    }
    for (const team of teams) {
      this.teams.set(team.teamId, team);
    }
  }
}
