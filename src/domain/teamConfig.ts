/**
 * @file teamConfig.ts
 * @description 已安装小队配置：独立于 Agent 人设，只记录槽位由哪一份已安装 Agent 上场。
 */

export interface TeamSlotBinding {
  readonly slotId: string;
  readonly slotName: string;
  readonly agentId: string;
}

export interface TeamConfig {
  readonly teamId: string;
  readonly name: string;
  readonly description: string;
  readonly sourceListingId: string;
  readonly blueprintId: string;
  readonly slots: ReadonlyArray<TeamSlotBinding>;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
}
