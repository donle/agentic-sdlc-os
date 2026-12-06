/**
 * @file AgentKnowledgeBaseEngine.ts
 * @description 按 Agent / 知识库 ID 严格隔离的正向领域知识库引擎（Phase 2）。
 *
 * 核心能力：
 * 1. 支持独立创建知识库、导入 Markdown/纯文本/JSON 文档并自动按标题/段落切块（Chunking）；
 * 2. 写入前自动经 `PayloadDesensitizer` 脱敏，并沿用“同步哈希向量 + 可选后台真实 Embedding 升级”双轨策略；
 * 3. 检索严格限定在传入的 `kbIds` 白名单内，支撑 Agentic RAG 工具（`search_kb` / `read_kb_doc`）。
 */

import type { KnowledgeBaseDescriptor, KnowledgeDocumentChunk } from '../../domain/agentProfile.ts';
import { NegativeExperienceRagEngine } from '../../engine/NegativeExperienceRagEngine.ts';
import { PayloadDesensitizer } from '../../patterns/ModelRouterGateway.ts';
import { cosineSimilarity, type EmbeddingProvider } from '../../telemetry/EmbeddingProvider.ts';

export interface KnowledgeSearchHit {
  readonly chunkId: string;
  readonly kbId: string;
  readonly documentId: string;
  readonly documentTitle: string;
  readonly chunkIndex: number;
  readonly content: string;
  readonly tags: ReadonlyArray<string>;
  readonly similarityScore: number;
}

export interface PersistedKnowledgeBaseSnapshot {
  readonly knowledgeBases: ReadonlyArray<KnowledgeBaseDescriptor>;
  readonly chunks: ReadonlyArray<KnowledgeDocumentChunk>;
}

/**
 * 将长文本按 Markdown 标题与空行切分为语义相对完整的块，避免截断关键条款。
 */
export function chunkKnowledgeText(rawText: string, maxChunkChars = 600): string[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return [];
  }
  const sections = normalized
    .split(/\n(?=#{1,4}\s)|\n{2,}/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const chunks: string[] = [];
  let buffer = '';

  const flush = (): void => {
    if (buffer.trim().length > 0) {
      chunks.push(buffer.trim());
      buffer = '';
    }
  };

  for (const section of sections) {
    if (section.length > maxChunkChars) {
      flush();
      for (let start = 0; start < section.length; start += maxChunkChars) {
        chunks.push(section.slice(start, start + maxChunkChars).trim());
      }
      continue;
    }
    if (buffer.length > 0 && buffer.length + 2 + section.length > maxChunkChars) {
      flush();
    }
    buffer = buffer.length > 0 ? `${buffer}\n\n${section}` : section;
  }
  flush();
  return chunks;
}

export class AgentKnowledgeBaseEngine {
  private readonly knowledgeBases = new Map<string, KnowledgeBaseDescriptor>();
  private readonly chunks: KnowledgeDocumentChunk[] = [];
  private readonly desensitizer = new PayloadDesensitizer();
  private readonly embeddingProvider: EmbeddingProvider | null;
  private readonly vectorDim: number;
  private upgradeChain: Promise<void> = Promise.resolve();

  public constructor(options?: {
    embeddingProvider?: EmbeddingProvider | null;
    vectorDim?: number;
  }) {
    this.embeddingProvider = options?.embeddingProvider ?? null;
    this.vectorDim = options?.vectorDim ?? NegativeExperienceRagEngine.resolveDefaultVectorDim();
  }

  public createKnowledgeBase(params: {
    kbId?: string;
    name: string;
    description?: string;
    ownerAgentId?: string | null;
    tags?: ReadonlyArray<string>;
  }): KnowledgeBaseDescriptor {
    const name = params.name.trim();
    if (!name) {
      throw new Error('知识库名称不能为空');
    }
    const kbId =
      params.kbId?.trim() ||
      `kb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    const existing = this.knowledgeBases.get(kbId);
    const descriptor: KnowledgeBaseDescriptor = {
      kbId,
      name,
      description: (params.description ?? existing?.description ?? '').trim(),
      ownerAgentId: params.ownerAgentId ?? existing?.ownerAgentId ?? null,
      tags: [...(params.tags ?? existing?.tags ?? [])],
      documentCount: existing?.documentCount ?? 0,
      chunkCount: existing?.chunkCount ?? 0,
      createdAtIso: existing?.createdAtIso ?? now,
      updatedAtIso: now,
    };
    this.knowledgeBases.set(kbId, descriptor);
    return descriptor;
  }

  public getKnowledgeBase(kbId: string): KnowledgeBaseDescriptor | undefined {
    return this.knowledgeBases.get(kbId);
  }

  public listKnowledgeBases(): ReadonlyArray<KnowledgeBaseDescriptor> {
    return [...this.knowledgeBases.values()];
  }

  public deleteKnowledgeBase(kbId: string): boolean {
    const deleted = this.knowledgeBases.delete(kbId);
    if (deleted) {
      for (let i = this.chunks.length - 1; i >= 0; i -= 1) {
        if (this.chunks[i].kbId === kbId) {
          this.chunks.splice(i, 1);
        }
      }
    }
    return deleted;
  }

  public ingestDocument(params: {
    kbId: string;
    documentId?: string;
    title: string;
    content: string;
    tags?: ReadonlyArray<string>;
    maxChunkChars?: number;
  }): {
    readonly documentId: string;
    readonly chunksCreated: ReadonlyArray<KnowledgeDocumentChunk>;
  } {
    const kb = this.knowledgeBases.get(params.kbId);
    if (!kb) {
      throw new Error(`未找到知识库 [${params.kbId}]`);
    }
    const title = params.title.trim();
    const sanitized = this.desensitizer.desensitize(params.content).sanitizedText;
    const rawPieces = chunkKnowledgeText(sanitized, params.maxChunkChars ?? 600);
    if (rawPieces.length === 0) {
      throw new Error('文档内容不能为空');
    }

    const documentId =
      params.documentId?.trim() ||
      `doc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    // 覆盖同 kbId + documentId 的旧分块（支持幂等更新文档）
    for (let i = this.chunks.length - 1; i >= 0; i -= 1) {
      if (this.chunks[i].kbId === params.kbId && this.chunks[i].documentId === documentId) {
        this.chunks.splice(i, 1);
      }
    }

    const now = new Date().toISOString();
    const created: KnowledgeDocumentChunk[] = rawPieces.map((piece, idx) => {
      const chunkId = `${documentId}_c${idx + 1}`;
      const embedding = NegativeExperienceRagEngine.computeNormalizedEmbedding(
        `${title}\n${piece}`,
        this.vectorDim,
      );
      const chunk: KnowledgeDocumentChunk = {
        chunkId,
        kbId: params.kbId,
        documentId,
        documentTitle: title || documentId,
        chunkIndex: idx,
        content: piece,
        tags: [...(params.tags ?? [])],
        embedding,
        embeddingSource: 'HASH_FALLBACK',
        createdAtIso: now,
      };
      this.chunks.push(chunk);
      if (this.embeddingProvider) {
        this.enqueueEmbeddingUpgrade(chunkId, `${title}\n${piece}`);
      }
      return chunk;
    });

    this.refreshKbStats(params.kbId);
    return { documentId, chunksCreated: created };
  }

  public deleteDocument(kbId: string, documentId: string): number {
    let removed = 0;
    for (let i = this.chunks.length - 1; i >= 0; i -= 1) {
      if (this.chunks[i].kbId === kbId && this.chunks[i].documentId === documentId) {
        this.chunks.splice(i, 1);
        removed += 1;
      }
    }
    if (removed > 0) {
      this.refreshKbStats(kbId);
    }
    return removed;
  }

  public listDocuments(kbId: string): ReadonlyArray<{
    readonly documentId: string;
    readonly title: string;
    readonly chunkCount: number;
    readonly tags: ReadonlyArray<string>;
    readonly createdAtIso: string;
  }> {
    const byDoc = new Map<
      string,
      {
        documentId: string;
        title: string;
        chunkCount: number;
        tags: Set<string>;
        createdAtIso: string;
      }
    >();
    for (const ch of this.chunks) {
      if (ch.kbId !== kbId) {
        continue;
      }
      const existing = byDoc.get(ch.documentId);
      if (existing) {
        existing.chunkCount += 1;
        for (const t of ch.tags) {
          existing.tags.add(t);
        }
      } else {
        byDoc.set(ch.documentId, {
          documentId: ch.documentId,
          title: ch.documentTitle,
          chunkCount: 1,
          tags: new Set(ch.tags),
          createdAtIso: ch.createdAtIso,
        });
      }
    }
    return [...byDoc.values()].map((d) => ({
      documentId: d.documentId,
      title: d.title,
      chunkCount: d.chunkCount,
      tags: [...d.tags],
      createdAtIso: d.createdAtIso,
    }));
  }

  public getDocumentContent(kbIds: ReadonlyArray<string>, documentId: string): string | null {
    const allowed = new Set(kbIds);
    const matched = this.chunks
      .filter((c) => allowed.has(c.kbId) && c.documentId === documentId)
      .sort((a, b) => a.chunkIndex - b.chunkIndex);
    if (matched.length === 0) {
      return null;
    }
    return matched.map((c) => c.content).join('\n\n');
  }

  public getChunkById(
    kbIds: ReadonlyArray<string>,
    chunkId: string,
  ): KnowledgeDocumentChunk | null {
    const allowed = new Set(kbIds);
    return this.chunks.find((c) => allowed.has(c.kbId) && c.chunkId === chunkId) ?? null;
  }

  /**
   * 严格按 `kbIds` 隔离检索 Top-K 知识片段（余弦相似度 + 关键词词项加权混合打分）。
   */
  public async search(params: {
    kbIds: ReadonlyArray<string>;
    queryText: string;
    topK?: number;
    minScore?: number;
  }): Promise<ReadonlyArray<KnowledgeSearchHit>> {
    if (params.kbIds.length === 0) {
      return [];
    }
    const allowed = new Set(params.kbIds);
    const candidates = this.chunks.filter((c) => allowed.has(c.kbId));
    if (candidates.length === 0) {
      return [];
    }

    const cleanQuery = params.queryText.trim();
    let queryEmbedding: ReadonlyArray<number>;
    if (this.embeddingProvider) {
      const realVec = await this.embeddingProvider.embed(cleanQuery);
      queryEmbedding =
        realVec && realVec.length > 0
          ? realVec
          : NegativeExperienceRagEngine.computeNormalizedEmbedding(cleanQuery, this.vectorDim);
    } else {
      queryEmbedding = NegativeExperienceRagEngine.computeNormalizedEmbedding(
        cleanQuery,
        this.vectorDim,
      );
    }

    const queryTokens = cleanQuery
      .toLowerCase()
      .split(/[\s,，。；;、:/|]+/)
      .filter((t) => t.length >= 2);

    const scored: KnowledgeSearchHit[] = candidates.map((chunk) => {
      const vecScore = cosineSimilarity(queryEmbedding, chunk.embedding);
      const haystack =
        `${chunk.documentTitle} ${chunk.content} ${chunk.tags.join(' ')}`.toLowerCase();
      let lexicalBoost = 0;
      if (queryTokens.length > 0) {
        const hitCount = queryTokens.filter((tok) => haystack.includes(tok)).length;
        lexicalBoost = (hitCount / queryTokens.length) * 0.35;
      }
      const combined = Number(Math.min(1, Math.max(0, vecScore + lexicalBoost)).toFixed(4));
      return {
        chunkId: chunk.chunkId,
        kbId: chunk.kbId,
        documentId: chunk.documentId,
        documentTitle: chunk.documentTitle,
        chunkIndex: chunk.chunkIndex,
        content: chunk.content,
        tags: [...chunk.tags],
        similarityScore: combined,
      };
    });

    const minScore = params.minScore ?? 0;
    const topK = Math.max(1, params.topK ?? 5);
    return scored
      .filter((hit) => hit.similarityScore >= minScore)
      .sort((a, b) => b.similarityScore - a.similarityScore)
      .slice(0, topK);
  }

  public exportSnapshot(): PersistedKnowledgeBaseSnapshot {
    return {
      knowledgeBases: [...this.knowledgeBases.values()],
      chunks: [...this.chunks],
    };
  }

  public restoreSnapshot(snapshot?: PersistedKnowledgeBaseSnapshot | null): void {
    if (!snapshot) {
      return;
    }
    this.knowledgeBases.clear();
    this.chunks.length = 0;
    for (const kb of snapshot.knowledgeBases ?? []) {
      this.knowledgeBases.set(kb.kbId, kb);
    }
    for (const ch of snapshot.chunks ?? []) {
      this.chunks.push(ch);
    }
  }

  private refreshKbStats(kbId: string): void {
    const kb = this.knowledgeBases.get(kbId);
    if (!kb) {
      return;
    }
    const kbChunks = this.chunks.filter((c) => c.kbId === kbId);
    const docIds = new Set(kbChunks.map((c) => c.documentId));
    this.knowledgeBases.set(kbId, {
      ...kb,
      documentCount: docIds.size,
      chunkCount: kbChunks.length,
      updatedAtIso: new Date().toISOString(),
    });
  }

  private enqueueEmbeddingUpgrade(chunkId: string, text: string): void {
    if (!this.embeddingProvider) {
      return;
    }
    const provider = this.embeddingProvider;
    this.upgradeChain = this.upgradeChain.then(async () => {
      const realVec = await provider.embed(text);
      if (!realVec || realVec.length === 0) {
        return;
      }
      const idx = this.chunks.findIndex((c) => c.chunkId === chunkId);
      if (idx >= 0) {
        this.chunks[idx] = {
          ...this.chunks[idx],
          embedding: realVec,
          embeddingSource: 'REAL_EMBEDDING',
        };
      }
    });
  }
}
