import { fetchEventSource } from '@microsoft/fetch-event-source'
import type {
  ApplicationBuildLogHandlers,
  ApplicationListParams,
  CreateApplicationRequest,
} from '@/interfaces/application/api'
import type {
  ApplicationBuildLogEvent,
  ApplicationBuildResponse,
  ApplicationPage,
  ApplicationPreviewUrlResponse,
  ApplicationResponse,
  ApplicationRuntimeResponse,
} from '@/interfaces/application/model'
import type { SessionResponse } from '@/interfaces/console/model'
import { ApiError, errorFromBody, request } from './index'

function query(params: ApplicationListParams): string {
  const values = new URLSearchParams()
  if (params.ontology_id != null) values.set('ontology_id', String(params.ontology_id))
  values.set('page', String(params.page ?? 1))
  values.set('page_size', String(params.page_size ?? 100))
  return values.toString()
}

export function listApplications(params: ApplicationListParams = {}): Promise<ApplicationPage> {
  return request<ApplicationPage>(`/applications?${query(params)}`)
}

export function createApplication(payload: CreateApplicationRequest): Promise<ApplicationResponse> {
  return request<ApplicationResponse>('/applications', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/** 预创建带应用开发上下文的主 Agent 会话。 */
export function createApplicationDevelopmentSession(applicationId: string): Promise<SessionResponse> {
  return request<SessionResponse>(`/applications/${applicationId}/development-sessions`, {
    method: 'POST',
  })
}

export function getApplicationRuntime(applicationId: string): Promise<ApplicationRuntimeResponse> {
  return request<ApplicationRuntimeResponse>(`/applications/${applicationId}/runtime`)
}

export function getApplicationBuild(applicationId: string, buildId: string): Promise<ApplicationBuildResponse> {
  return request<ApplicationBuildResponse>(`/applications/${applicationId}/builds/${buildId}`)
}

export function createApplicationPreviewUrl(applicationId: string, buildId: string): Promise<ApplicationPreviewUrlResponse> {
  return request<ApplicationPreviewUrlResponse>(`/applications/${applicationId}/builds/${buildId}/preview-url`, {
    method: 'POST',
  })
}

export function retryApplicationBuild(applicationId: string, buildId: string): Promise<ApplicationBuildResponse> {
  return request<ApplicationBuildResponse>(`/applications/${applicationId}/builds/${buildId}/retry`, {
    method: 'POST',
  })
}

/** 订阅构建日志，Redis Stream entry ID 作为断线续读游标。 */
export function streamApplicationBuildLogs(
  applicationId: string,
  buildId: string,
  handlers: ApplicationBuildLogHandlers,
  lastEventId?: string | null,
): () => void {
  const controller = new AbortController()
  const token = localStorage.getItem('auth_token')
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (lastEventId) headers['Last-Event-ID'] = lastEventId

  fetchEventSource(`/api/applications/${applicationId}/builds/${buildId}/logs`, {
    method: 'GET',
    headers,
    signal: controller.signal,
    openWhenHidden: true,
    async onopen(response) {
      const contentType = response.headers.get('content-type') ?? ''
      if (response.ok && contentType.includes('text/event-stream')) return
      const body: unknown = await response.json().catch(() => null)
      const error = errorFromBody(body, response.status)
      throw new ApiError(error.message, error.code, error.status, error.details)
    },
    onmessage(message) {
      if (!message.data || message.data === '[DONE]') return
      try {
        handlers.onEvent(JSON.parse(message.data) as ApplicationBuildLogEvent, message.id || null)
      } catch (error) {
        handlers.onError?.(error instanceof Error ? error : new Error('应用构建日志格式无效'))
      }
    },
    onclose() {
      handlers.onDone?.()
    },
    onerror(error) {
      handlers.onError?.(error instanceof Error ? error : new Error('应用构建日志连接失败'))
      throw error
    },
  }).catch(() => {
    // fetch-event-source 会先通过 onError 报告，避免未处理 Promise rejection。
  })

  return () => controller.abort()
}
