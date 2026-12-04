/** 业务澄清 / 在线配置工作台接口（AgentOS /api/ontologies/{id}/exploration）。 */

import type {
  CreateExplorationSessionPayload,
  ExplorationCanvasResponse,
  ExplorationDocument,
  ExplorationDocumentSummary,
  ExplorationDraft,
  ExplorationDraftSummary,
  ExplorationQuestion,
  ExplorationSessionDetail,
  ExplorationSessionItem,
  GateSummary,
} from '@/interfaces/ontology/exploration'
import { request } from '../index'

function sessionPath(ontologyId: number, sessionId: number): string {
  return `/ontologies/${ontologyId}/exploration/sessions/${sessionId}`
}

/** 查询本体的澄清会话；给了草稿版本时只看绑定该版本的会话。 */
export function listExplorationSessions(
  ontologyId: number,
  draftVersionId?: number | null,
): Promise<ExplorationSessionItem[]> {
  const query = draftVersionId == null ? '' : `?draft_version_id=${draftVersionId}`
  return request<ExplorationSessionItem[]>(
    `/ontologies/${ontologyId}/exploration/sessions${query}`,
  )
}

/** 新建会话：后端复用 sessions，额外写 active 上下文并初始化画布。 */
export function createExplorationSession(
  ontologyId: number,
  payload: CreateExplorationSessionPayload,
): Promise<ExplorationSessionDetail> {
  return request<ExplorationSessionDetail>(`/ontologies/${ontologyId}/exploration/sessions`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function getExplorationSession(
  ontologyId: number,
  sessionId: number,
): Promise<ExplorationSessionDetail> {
  return request<ExplorationSessionDetail>(sessionPath(ontologyId, sessionId))
}

export function getExplorationCanvas(
  ontologyId: number,
  sessionId: number,
): Promise<ExplorationCanvasResponse> {
  return request<ExplorationCanvasResponse>(`${sessionPath(ontologyId, sessionId)}/canvas`)
}

/** 十道质量门的当前结果；会话详情里也带同一份。 */
export function getExplorationReadiness(
  ontologyId: number,
  sessionId: number,
): Promise<GateSummary> {
  return request<GateSummary>(`${sessionPath(ontologyId, sessionId)}/readiness`)
}

/** 生成需求文档；门禁未过时后端返回 exploration_gates_blocked。 */
export function generateExplorationDocument(
  ontologyId: number,
  sessionId: number,
  payload: { title?: string; force?: boolean } = {},
): Promise<ExplorationDocument> {
  return request<ExplorationDocument>(`${sessionPath(ontologyId, sessionId)}/documents`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function listExplorationDocuments(
  ontologyId: number,
  sessionId: number,
): Promise<ExplorationDocumentSummary[]> {
  return request<ExplorationDocumentSummary[]>(
    `${sessionPath(ontologyId, sessionId)}/documents`,
  )
}

export function getExplorationDocument(
  ontologyId: number,
  sessionId: number,
  documentId: number,
): Promise<ExplorationDocument> {
  return request<ExplorationDocument>(
    `${sessionPath(ontologyId, sessionId)}/documents/${documentId}`,
  )
}

/** 回答并销账一条澄清问题；画布本身仍只能经对话工具修改。 */
export function resolveExplorationQuestion(
  ontologyId: number,
  sessionId: number,
  questionId: number,
  answer: string,
): Promise<ExplorationQuestion> {
  return request<ExplorationQuestion>(
    `${sessionPath(ontologyId, sessionId)}/questions/${questionId}/resolve`,
    { method: 'POST', body: JSON.stringify({ answer }) },
  )
}

/** 生成草稿留档；要求门禁全过且需求文档未过期。 */
export function generateExplorationDraft(
  ontologyId: number,
  sessionId: number,
  documentId?: number | null,
): Promise<ExplorationDraft> {
  return request<ExplorationDraft>(
    `${sessionPath(ontologyId, sessionId)}/drafts`,
    {
      method: 'POST',
      body: JSON.stringify({ document_id: documentId ?? undefined }),
    },
  )
}

export function listExplorationDrafts(
  ontologyId: number,
  sessionId: number,
): Promise<ExplorationDraftSummary[]> {
  return request<ExplorationDraftSummary[]>(
    `${sessionPath(ontologyId, sessionId)}/drafts`,
  )
}

export function getExplorationDraft(
  ontologyId: number,
  sessionId: number,
  draftId: number,
): Promise<ExplorationDraft> {
  return request<ExplorationDraft>(
    `${sessionPath(ontologyId, sessionId)}/drafts/${draftId}`,
  )
}

/** 应用草稿到绑定的编辑中草稿版本；confirm 必须为 true，空列表表示全部应用。 */
export function applyExplorationDraft(
  ontologyId: number,
  sessionId: number,
  draftId: number,
  selectedIds: string[] = [],
): Promise<ExplorationDraft> {
  return request<ExplorationDraft>(
    `${sessionPath(ontologyId, sessionId)}/drafts/${draftId}/apply`,
    {
      method: 'POST',
      body: JSON.stringify({ confirm: true, selected_ids: selectedIds }),
    },
  )
}

/** 切换会话的 active 上下文；旧的转 suspended 并保留画布与未决问题。 */
export function activateExplorationContext(
  ontologyId: number,
  sessionId: number,
  contextId: number,
): Promise<ExplorationSessionDetail> {
  return request<ExplorationSessionDetail>(
    `${sessionPath(ontologyId, sessionId)}/contexts/${contextId}/activate`,
    { method: 'POST' },
  )
}
