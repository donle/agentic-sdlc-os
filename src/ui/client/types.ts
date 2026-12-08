/**
 * @file types.ts
 * @description 企业级多角色研发协同系统前端强类型 DTO 接口契约定义。
 */

export interface ProjectTeamDto {
  readonly teamId: string;
  readonly teamName: string;
  readonly description: string;
}

export interface AgentDialogueMessageDto {
  readonly messageId: string;
  readonly stageId: string;
  readonly kind:
    | 'SUPERVISOR_DISPATCH'
    | 'AGENT_TO_AI'
    | 'AI_TO_AGENT'
    | 'CONTRACT_RETRY'
    | 'CACHE_REUSE'
    | 'PEER_NEGOTIATION'
    | 'DELIVERABLE_SUBMIT'
    | 'HUMAN_VERDICT';
  readonly senderRole: string;
  readonly receiverRole: string;
  readonly senderLabel: string;
  readonly headline: string;
  readonly body: string;
  readonly rawPayload?: string;
  readonly modelUsed?: string;
  readonly tokensConsumed?: number;
  readonly usedLiveGateway?: boolean;
  readonly snapshotId?: string;
  readonly conflictPoint?: string;
  readonly optionA?: string;
  readonly optionB?: string;
  readonly timestampIso: string;
}

export interface StageDialogueThreadDto {
  readonly stageId: string;
  readonly branchId: string;
  readonly snapshotId?: string;
  readonly agentRole: string;
  readonly status: 'completed' | 'active' | 'waiting_human' | 'pending';
  readonly modelUsed?: string;
  readonly tokensConsumed: number;
  readonly messages: ReadonlyArray<AgentDialogueMessageDto>;
}

export interface EnterpriseUserDto {
  readonly userId: string;
  readonly displayName: string;
  readonly jobTitle: string;
  readonly department: string;
  readonly teamId?: string;
  readonly teamName?: string;
  readonly tier: 'ADMIN' | 'MEMBER';
  readonly permissions: ReadonlyArray<string>;
  readonly avatarBadge: string;
  readonly isAdmin: boolean;
}

export interface StageAccessEvaluationDto {
  readonly stageId: string;
  readonly canViewSharedArtifact: boolean;
  readonly canApproveOrArbitrate: boolean;
  readonly isDirectDomainOwner: boolean;
  readonly isAdminOverride: boolean;
  readonly requiredSpecialistRoles: ReadonlyArray<string>;
  readonly denialReason: string | null;
}

export interface RbacContextDto {
  readonly currentUser: EnterpriseUserDto;
  readonly roster: ReadonlyArray<EnterpriseUserDto>;
  readonly stageAccessMatrix: Readonly<Record<string, StageAccessEvaluationDto>>;
  readonly allowSpecialistCrossStageRollback: boolean;
}

export interface RunListItemDto {
  readonly runId: string;
  readonly title: string;
  readonly summary: string;
  readonly status: string;
  readonly activeBranchId: string;
  readonly workflowTemplateId: string;
  readonly initiatorActor: string;
  readonly teamId?: string;
  readonly teamName?: string;
  readonly currentStageId?: string | null;
  readonly completedStagesCount?: number;
  readonly totalStagesCount?: number;
  readonly commentsCount?: number;
  readonly createdAtIso: string;
}

export interface TeamCommentDto {
  readonly commentId: string;
  readonly runId: string;
  readonly stageId: string;
  readonly authorUserId: string;
  readonly authorName: string;
  readonly authorJobTitle: string;
  readonly authorBadge: string;
  readonly content: string;
  readonly category: 'COMMENT' | 'APPROVAL_NOTE' | 'REVISION_REQUEST';
  readonly createdAtIso: string;
}

export interface ArtifactKeyDecisionDto {
  readonly decision: string;
  readonly rationale: string;
  readonly tradeoffs: ReadonlyArray<string>;
}

export interface StructuredArtifactSummaryDto {
  readonly headline: string;
  readonly rationale: string;
  readonly caveats: ReadonlyArray<string>;
}

export interface SnapshotRecordDto {
  readonly snapshotId: string;
  readonly runId: string;
  readonly parentSnapshotId: string | null;
  readonly branchId: string;
  readonly stageId: string;
  readonly agentRole: string;
  readonly modelUsed: string;
  readonly state: string;
  readonly riskScore: number;
  readonly riskLevel: string;
  readonly riskReasons: ReadonlyArray<string>;
  readonly gateAction: string;
  readonly scopeDiff: {
    readonly hasUnauthorizedScopeReduction: boolean;
    readonly droppedRequirementIds: ReadonlyArray<string>;
  };
  readonly cacheHit: boolean;
  readonly retryCount: number;
  readonly tokensConsumed: number;
  readonly artifactSummary: string;
  readonly structuredSummary?: StructuredArtifactSummaryDto;
  readonly artifactType: string;
  readonly artifactDetails: Record<string, unknown>;
  readonly createdAtIso: string;
}

export interface NotificationActionOptionDto {
  readonly actionKey: string;
  readonly label: string;
  readonly verdict: string;
}

export interface NotificationDto {
  readonly notificationId: string;
  readonly runId: string;
  readonly branchId: string;
  readonly stageId: string;
  readonly senderRole: string;
  readonly category: string;
  readonly title: string;
  readonly message: string;
  readonly relatedSnapshotId: string;
  readonly requiresHumanAction: boolean;
  readonly resolved: boolean;
  readonly actionOptions: ReadonlyArray<NotificationActionOptionDto>;
  readonly createdAtIso: string;
  readonly accessEvaluation?: StageAccessEvaluationDto;
}

export interface NegotiationTurnDto {
  readonly negotiationId: string;
  readonly runId: string;
  readonly branchId: string;
  readonly topic?: string;
  readonly turnIndex: number;
  readonly maxTurnsAllowed: number;
  readonly challengerRole: string;
  readonly responderRole: string;
  readonly challengePoint: string;
  readonly responseResolution: string;
  readonly consensusReached: boolean;
  readonly escalatedToSupervisor: boolean;
  readonly optionAProposal: string;
  readonly optionBProposal: string;
  readonly createdAtIso: string;
}

export interface HumanDecisionDto {
  readonly decisionId: string;
  readonly runId: string;
  readonly snapshotId: string;
  readonly branchId: string;
  readonly stageId: string;
  readonly reviewerActor: string;
  readonly verdict: string;
  readonly comment: string;
  readonly createdAtIso: string;
}

export interface NegativeExperienceRecordDto {
  readonly recordId: string;
  readonly stageId: string;
  readonly desensitizedLesson: string;
  readonly createdAtIso: string;
}

export interface RagQueryMatchDto {
  readonly recordId: string;
  readonly stageId: string;
  readonly desensitizedLesson: string;
  readonly similarityScore: number;
}

/** A4：单条模型能力基线体检报告 */
export interface ModelBaselineReportDto {
  readonly tier: string;
  readonly modelIdentifier: string;
  readonly jsonSchemaAdherencePassed: boolean;
  readonly requiredKeysVerified: ReadonlyArray<string>;
  readonly missingKeys: ReadonlyArray<string>;
  readonly desensitizationActive: boolean;
  readonly recommendation: string;
  readonly taskName?: string;
}

/** A4：模型体检汇总（offline = 未启用在线网关，未执行） */
export interface ModelBaselineCheckDto {
  readonly offline: boolean;
  readonly reports: ReadonlyArray<ModelBaselineReportDto>;
}

export interface RetrospectiveDiagnosisDto {
  readonly metricName: string;
  readonly targetThreshold: string;
  readonly observedValue: string;
  readonly passedSla: boolean;
  readonly optimizationAction: string;
}

export interface RetrospectiveReportDto {
  readonly overallHealthy: boolean;
  readonly costSavingsRatioPercent: number;
  readonly cacheMetrics: {
    readonly cacheHitRatePercent: number;
    readonly totalHits: number;
    readonly totalLookups: number;
    readonly savedTokensTotal: number;
  };
  readonly fulfillmentMetrics: {
    readonly fulfillmentRatePercent: number;
    readonly firstPassSuccessRatePercent: number;
    readonly averageRetriesPerInvocation: number;
    readonly totalCostUsd: number;
    readonly retryDistribution: {
      readonly zeroRetries: number;
      readonly oneRetry: number;
      readonly twoOrMoreRetries: number;
    };
  };
  readonly diagnoses: ReadonlyArray<RetrospectiveDiagnosisDto>;
}

export interface AuditEntryDto {
  readonly entryId: string;
  readonly runId: string;
  readonly branchId: string;
  readonly stageId: string;
  readonly actor: string;
  readonly actorType?: 'AGENT' | 'USER' | 'ADMIN' | 'SYSTEM';
  readonly actorUserId?: string;
  readonly agentId?: string;
  readonly actionType: string;
  readonly summary: string;
  readonly timestampIso: string;
}

/**
 * Agent 生命周期实时事件 (对应后端 WorkflowDomainEvent，经 liveInteractionStream 下发)
 */
export interface WorkflowDomainEventDto {
  readonly eventId: string;
  readonly runId: string;
  readonly branchId: string;
  readonly stageId: string;
  readonly agentRole: string;
  readonly lifecycleState: string;
  readonly headline: string;
  readonly detailPayload: Readonly<Record<string, unknown>>;
  readonly timestampIso: string;
}

export interface RunSummaryDto {
  readonly runId: string;
  readonly title: string;
  readonly summary: string;
  readonly initiatorActor: string;
  readonly teamId?: string;
  readonly teamName?: string;
  readonly workflowTemplateId?: string;
  readonly blueprintSnapshot?: WorkflowBlueprintDto | null;
  readonly nodeStates?: Readonly<Record<string, string>>;
  readonly status: string;
  readonly activeBranchId: string;
  readonly branches: ReadonlyArray<string>;
  readonly currentStageId: string | null;
  readonly currentStageIndex: number;
  readonly coreRequirementIds?: ReadonlyArray<string>;
  readonly requirementDescriptions?: Readonly<Record<string, string>>;
  readonly involvesDatabaseMigration?: boolean;
  readonly involvesPermissionOrPayment?: boolean;
  readonly snapshots: ReadonlyArray<SnapshotRecordDto>;
}

export interface PmCoordinationNodeDto {
  readonly nodeId: string;
  readonly sequence: number;
  readonly runId: string;
  readonly branchId: string;
  readonly stageId: string;
  readonly kind:
    | 'PROPOSAL_INTAKE'
    | 'DISPATCH'
    | 'RETURN'
    | 'REVIEW_PASS'
    | 'FEEDBACK'
    | 'RELAY'
    | 'ESCALATE'
    | 'HUMAN_DECISION';
  readonly fromRole: string;
  readonly toRole: string;
  readonly headline: string;
  readonly detail: string;
  readonly conflictPoint?: string;
  readonly optionALabel?: string;
  readonly optionBLabel?: string;
  readonly chosenOptionTitle?: string;
  readonly chosenOptionDetail?: string;
  readonly alternativeOptionDetail?: string;
  readonly userComment?: string;
  readonly deliverableLabel: string;
  readonly status: 'completed' | 'active' | 'waiting_human' | 'feedback_loop';
  readonly snapshotId?: string;
  readonly negotiationId?: string;
  readonly riskScore?: number;
  readonly tokensConsumed?: number;
  readonly timestampIso: string;
}

export interface PmChatMessageDto {
  readonly messageId: string;
  readonly runId: string;
  readonly sender: 'USER' | 'PM_AGENT';
  readonly actorLabel: string;
  readonly content: string;
  readonly actionSummary?: string;
  readonly referencedNodeIds: ReadonlyArray<string>;
  readonly referencedStageId?: string;
  readonly createdAtIso: string;
}

export interface DashboardStateDto {
  readonly hasActiveRun: boolean;
  readonly stagePipelineOrder: ReadonlyArray<string>;
  readonly availableTeams?: ReadonlyArray<ProjectTeamDto>;
  readonly rbacContext?: RbacContextDto;
  readonly allRunsList?: ReadonlyArray<RunListItemDto>;
  readonly project?: ProjectDto;
  readonly projects?: ReadonlyArray<ProjectDto>;
  readonly agentTeams?: ReadonlyArray<AgentTeamDto>;
  readonly run?: RunSummaryDto;
  readonly notifications?: ReadonlyArray<NotificationDto>;
  readonly negotiationLogs?: ReadonlyArray<NegotiationTurnDto>;
  readonly humanDecisions?: ReadonlyArray<HumanDecisionDto>;
  readonly teamComments?: ReadonlyArray<TeamCommentDto>;
  readonly negativeExperienceRecords?: ReadonlyArray<NegativeExperienceRecordDto>;
  readonly auditTimeline?: ReadonlyArray<AuditEntryDto>;
  readonly liveInteractionStream?: ReadonlyArray<WorkflowDomainEventDto>;
  readonly liveInteractionStreamTotal?: number;
  readonly pmCoordinationNodes?: ReadonlyArray<PmCoordinationNodeDto>;
  readonly pmChatHistory?: ReadonlyArray<PmChatMessageDto>;
  readonly agentDialogueThreads?: ReadonlyArray<StageDialogueThreadDto>;
  readonly retrospectiveReport?: RetrospectiveReportDto;
  readonly workflowDslSummary?: {
    readonly workflowId: string;
    readonly workflowName: string;
    readonly deploymentMode: string;
    readonly activeTemplateFile: string;
    readonly stageCount: number;
    readonly maxNegotiationTurns: number;
    readonly highRiskScoreThreshold: number;
    readonly rawYamlSnapshot?: string;
  };
  readonly sandboxWorkspaceSummary?: {
    readonly activeWorktreeBranch: string;
    readonly worktreePath: string;
    readonly generatedFiles: ReadonlyArray<{
      readonly relativePath: string;
      readonly sizeBytes: number;
      readonly previewSnippet: string;
    }>;
    readonly latestTestCommandOutput: string;
  };
  readonly persistenceSummary?: {
    readonly storageDriver: string;
    readonly persistedRunsCount: number;
    readonly persistedSnapshotsCount: number;
    readonly negativeExperienceLessonsCount: number;
    readonly lastSyncedAtIso: string;
  };
  readonly agentProfiles?: ReadonlyArray<AgentProfileDto>;
  /** 当前可见项目里的 Agent 副本，只用于显示名字，不进入创建项目的可选目录。 */
  readonly boundAgentProfiles?: ReadonlyArray<AgentProfileDto>;
  readonly availablePlugins?: ReadonlyArray<AgentPluginManifestDto>;
  readonly workflowBlueprints?: ReadonlyArray<WorkflowBlueprintDto>;
  readonly skillCatalog?: ReadonlyArray<SkillDefinitionDto>;
  readonly knowledgeBases?: ReadonlyArray<KnowledgeBaseDto>;
}

export interface AgentMcpServerDto {
  readonly serverId: string;
  readonly name: string;
  readonly transport: 'http' | 'stdio';
  readonly endpointOrCommand: string;
  readonly args?: ReadonlyArray<string>;
  readonly authEnvKey?: string;
  readonly allowedTools?: ReadonlyArray<string>;
  readonly readOnlyOnly?: boolean;
}

export interface AgentProfileDto {
  readonly agentId: string;
  readonly name: string;
  readonly description: string;
  readonly avatar: {
    readonly emoji: string;
    readonly accentColor: string;
    readonly roleTitle: string;
    readonly personName?: string;
  };
  readonly status: 'DRAFT' | 'TRAINING' | 'READY' | 'ARCHIVED';
  readonly isBuiltinPreset?: boolean;
  readonly legacyRoleCode?: string;
  readonly personaSystemPrompt: string;
  readonly modelPolicy: {
    readonly primaryTier: string;
    readonly helperTier?: string;
    readonly escalateOnStagnation: boolean;
  };
  readonly runtime: {
    readonly type: 'builtin' | 'acp';
    readonly maxReActSteps: number;
    readonly enableIndependentCritique: boolean;
    readonly acpCommand?: string;
    readonly acpArgs?: ReadonlyArray<string>;
    readonly enforceLocalGateway?: boolean;
  };
  readonly knowledgeBaseIds: ReadonlyArray<string>;
  readonly skillIds: ReadonlyArray<string>;
  readonly mcpServers: ReadonlyArray<AgentMcpServerDto>;
  readonly pluginIds?: ReadonlyArray<string>;
  readonly sourceListingId?: string;
  readonly evalCases: ReadonlyArray<{
    readonly caseId: string;
    readonly name: string;
    readonly inputTitle: string;
    readonly inputSummary: string;
    readonly requirements: Readonly<Record<string, string>>;
    readonly mustIncludeTerms?: ReadonlyArray<string>;
    readonly forbiddenTerms?: ReadonlyArray<string>;
  }>;
  readonly updatedAtIso: string;
}

export interface SkillDefinitionDto {
  readonly skillId: string;
  readonly name: string;
  readonly summary: string;
  readonly loadMode: 'ALWAYS' | 'ON_DEMAND';
  readonly triggerHints: ReadonlyArray<string>;
  readonly instructionMarkdown: string;
  readonly acceptanceChecklist: ReadonlyArray<string>;
  readonly version: string;
}

export interface KnowledgeBaseDto {
  readonly kbId: string;
  readonly name: string;
  readonly description: string;
  readonly ownerAgentId?: string | null;
  readonly tags: ReadonlyArray<string>;
  readonly documentCount: number;
  readonly chunkCount: number;
  readonly documents?: ReadonlyArray<{
    readonly documentId: string;
    readonly title: string;
    readonly chunkCount: number;
    readonly tags: ReadonlyArray<string>;
  }>;
}

export interface WorkflowSlotNodeDto {
  readonly nodeId: string;
  readonly slotName: string;
  readonly responsibilityPrompt: string;
  readonly boundAgentId: string | null;
  readonly gatePolicy: {
    readonly mode: 'RISK_BASED' | 'FORCE_HUMAN_GATE';
    readonly lowRiskAction: 'AUTO_PASS_WITH_AUDIT' | 'BLOCK_FOR_HUMAN';
    readonly highRiskAction: 'BLOCK_FOR_HUMAN';
    readonly ownerRole: string;
  };
  readonly requiredHumanRoles?: ReadonlyArray<string>;
  readonly layout?: { readonly x: number; readonly y: number };
}

export interface WorkflowEdgeDto {
  readonly edgeId: string;
  readonly fromNodeId: string;
  readonly toNodeId: string;
  readonly kind: 'SEQUENCE' | 'DELEGATE' | 'NEGOTIATE' | 'LOOP_BACK';
  readonly conditionExpr?: string;
  readonly maxLoops?: number;
  readonly topic?: string;
}

export interface WorkflowBlueprintDto {
  readonly blueprintId: string;
  readonly name: string;
  readonly description: string;
  readonly version: number;
  readonly status: 'DRAFT' | 'READY';
  readonly isBuiltinTemplate?: boolean;
  readonly guardrails: {
    readonly maxNegotiationTurns: number;
    readonly maxExecutionRetries: number;
    readonly tokenBudgetLimit: number;
    readonly enableSemanticCache: boolean;
    readonly enableFalseConsensusDiffGuard: boolean;
    readonly highRiskScoreThreshold: number;
  };
  readonly nodes: ReadonlyArray<WorkflowSlotNodeDto>;
  readonly edges: ReadonlyArray<WorkflowEdgeDto>;
  readonly updatedAtIso: string;
}

export interface PlaygroundRunResultDto {
  readonly ok: boolean;
  readonly agentId: string;
  readonly agentName: string;
  readonly modelUsed: string;
  readonly usedFallbackTemplate: boolean;
  readonly artifact: Record<string, unknown> | null;
  readonly contractValid: boolean;
  readonly contractViolations: ReadonlyArray<string>;
  readonly trace: ReadonlyArray<{
    readonly stepIndex: number;
    readonly kind: string;
    readonly title: string;
    readonly toolName?: string;
    readonly resultSummary?: string;
    readonly durationMs: number;
  }>;
  readonly toolsInvoked: ReadonlyArray<string>;
  readonly loadedSkills: ReadonlyArray<string>;
  readonly kbHitsCount: number;
  readonly tokensConsumed: number;
  readonly durationMs: number;
  readonly error?: string;
}

export interface AgentEvalReportDto {
  readonly evalRunId: string;
  readonly agentId: string;
  readonly passedCases: number;
  readonly totalCases: number;
  readonly passRate: number;
  readonly readyRecommended: boolean;
  readonly results: ReadonlyArray<{
    readonly caseId: string;
    readonly name: string;
    readonly passed: boolean;
    readonly score: number;
    readonly violations: ReadonlyArray<string>;
  }>;
  readonly createdAtIso: string;
}

export type RecommendedWorkbenchCapabilityId =
  'code_editor' | 'html_preview' | 'doc_editor' | 'zip_export' | 'sandbox_test_runner';

export interface AgentPluginManifestDto {
  readonly pluginId: string;
  readonly name: string;
  readonly description: string;
  readonly category: 'engineering' | 'design' | 'workspace' | 'compliance' | 'research' | 'custom';
  readonly version: string;
  readonly isBuiltin: boolean;
  readonly providedToolNames: ReadonlyArray<string>;
  readonly providedSkillIds: ReadonlyArray<string>;
  readonly requiredVerificationTools: ReadonlyArray<string>;
  readonly recommendedCapabilities?: ReadonlyArray<RecommendedWorkbenchCapabilityId>;
}

export interface RecommendedSquadRoleDto {
  readonly slotId: string;
  readonly slotName: string;
  readonly agentId: string;
  readonly roleTitle: string;
  readonly recommendedPlugins: ReadonlyArray<string>;
  readonly recommendedTools: ReadonlyArray<RecommendedWorkbenchCapabilityId>;
  readonly rationale: string;
}

export interface RecommendedSquadPresetDto {
  readonly squadId: string;
  readonly name: string;
  readonly category: 'engineering' | 'general' | 'research';
  readonly tagline: string;
  readonly description: string;
  readonly blueprintId: string;
  readonly recommendedEditorPlugins: ReadonlyArray<string>;
  readonly recommendedHarnessPlugins: ReadonlyArray<string>;
  readonly recommendedWorkbenchCapabilities: ReadonlyArray<RecommendedWorkbenchCapabilityId>;
  readonly roles: ReadonlyArray<RecommendedSquadRoleDto>;
}

export interface MarketplaceAgentToolDto {
  readonly toolId: string;
  readonly name: string;
  readonly summary: string;
  readonly surface: 'code_editor' | 'html_preview' | 'sandbox_test_runner' | 'project_brief';
}

export type MarketplaceToolSurface = MarketplaceAgentToolDto['surface'];

export type MarketplaceCategory = 'engineering' | 'design' | 'product' | 'quality';

export interface MarketplaceAgentListingDto {
  readonly listingId: string;
  readonly name: string;
  readonly tagline: string;
  readonly description: string;
  readonly category: MarketplaceCategory;
  readonly composeSlotId: string;
  readonly composeSlotName: string;
  readonly featured: boolean;
  readonly templateAgentId: string;
  readonly pluginIds: ReadonlyArray<string>;
  readonly pluginNames: ReadonlyArray<string>;
  readonly tools: ReadonlyArray<MarketplaceAgentToolDto>;
  readonly reviewCapabilities: ReadonlyArray<RecommendedWorkbenchCapabilityId>;
}

export interface MarketplaceSquadRoleDto {
  readonly slotId: string;
  readonly slotName: string;
  readonly agentListingId: string;
}

export interface MarketplaceSquadListingDto {
  readonly listingId: string;
  readonly name: string;
  readonly tagline: string;
  readonly description: string;
  readonly category: MarketplaceCategory;
  readonly blueprintId: string;
  readonly roles: ReadonlyArray<MarketplaceSquadRoleDto>;
}

export interface TeamSlotBindingDto {
  readonly slotId: string;
  readonly slotName: string;
  readonly agentId: string;
}

export interface AgentTeamSlotDto {
  readonly slotId: string;
  readonly slotName: string;
  readonly agentId: string;
}

export interface AgentTeamDto {
  readonly agentTeamId: string;
  readonly name: string;
  readonly description: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly slots: ReadonlyArray<AgentTeamSlotDto>;
  readonly createdByUserId: string;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
}

export interface ProjectAgentDto {
  readonly projectAgentId: string;
  readonly slotId: string;
  readonly slotName: string;
  readonly sourceAgentId: string;
  readonly name: string;
  readonly avatarEmoji: string;
  readonly accentColor: string;
  readonly roleTitle: string;
  readonly knowledgeBaseIds: ReadonlyArray<string>;
  readonly pluginIds: ReadonlyArray<string>;
  readonly skillIds: ReadonlyArray<string>;
  readonly configVersion: number;
  readonly claimedByUserId: string | null;
  readonly claimedAtIso: string | null;
  readonly updatedAtIso: string;
}

export interface ProjectDto {
  readonly projectId: string;
  readonly name: string;
  readonly description: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly agentTeamId: string;
  readonly createdByUserId: string;
  readonly agents: ReadonlyArray<ProjectAgentDto>;
  readonly runIds: ReadonlyArray<string>;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
}

export interface TeamConfigDto {
  readonly teamId: string;
  readonly name: string;
  readonly description: string;
  readonly sourceListingId: string;
  readonly blueprintId: string;
  readonly slots: ReadonlyArray<TeamSlotBindingDto>;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
}

export interface SandboxDiffFileDto {
  readonly filePath: string;
  readonly status: 'added' | 'modified' | 'deleted';
  readonly addedLines: number;
  readonly removedLines: number;
  readonly patch: string;
}

export interface SandboxBranchDiffDto {
  readonly runId: string;
  readonly branchId: string;
  readonly compareBranchId: string | null;
  readonly totalFilesChanged: number;
  readonly totalAddedLines: number;
  readonly totalRemovedLines: number;
  readonly files: ReadonlyArray<SandboxDiffFileDto>;
}

export interface RuntimeLlmGatewayStatusDto {
  readonly liveHttpEnabled: boolean;
  readonly baseUrl: string;
  readonly highReasoningModel: string;
  readonly localModel: string;
  readonly hasApiKey: boolean;
  readonly maskedApiKey: string;
  readonly supportsJsonSchema: boolean;
  readonly supportsResponseFormat: boolean;
}

/** 流程图单个阶段节点的渲染输入 */
export interface FlowNodeInput {
  readonly stageId: string;
  readonly activeBranchSnapshot: SnapshotRecordDto | null;
  readonly supersededVersionCount: number;
  readonly rejectedCount: number;
  readonly hasPendingGateNotification: boolean;
}

/** PM↔PD 协商弧线提示 */
export interface FlowNegotiationHint {
  readonly turnIndex: number;
  readonly maxTurnsAllowed: number;
  readonly escalated: boolean;
}

/** F1/F2：服务端会话用户视图（/api/auth/* 与 /api/admin/users） */
export interface AuthUserDto {
  readonly userId: string;
  readonly username: string;
  readonly displayName: string;
  readonly jobTitle: string;
  readonly department: string;
  readonly teamId?: string;
  readonly teamName?: string;
  readonly tier: 'ADMIN' | 'MEMBER' | string;
  readonly avatarBadge: string;
  readonly permissions: ReadonlyArray<string>;
  readonly isAdmin: boolean;
  readonly mustChangePassword: boolean;
  readonly status: 'ACTIVE' | 'DISABLED' | string;
}

export interface AuthMeDto {
  readonly user: AuthUserDto;
  readonly impersonating: AuthUserDto | null;
}

export interface LoginAuditEntryDto {
  readonly id: number;
  readonly username: string;
  readonly success: boolean;
  readonly reason: string;
  readonly createdAtIso: string;
}

export interface WorkflowTemplateItemDto {
  readonly fileName: string;
}

export interface SandboxVerificationSummaryDto {
  readonly filesVerifiedCount: number;
  readonly totalTestCases: number;
  readonly passedTestCases: number;
  readonly failedTestCases: number;
  readonly securityIssuesFound: number;
  readonly coveragePercent: number | null;
  readonly runtime?: string;
  readonly executionLog: string;
}

export interface EventHistoryPageDto {
  readonly runId: string;
  readonly total: number;
  readonly offset: number;
  readonly limit: number;
  readonly events: ReadonlyArray<WorkflowDomainEventDto>;
}
