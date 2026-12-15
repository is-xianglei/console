import type { ApplicationBuildLogEvent, ApplicationPage, ApplicationPreviewUrlResponse, ApplicationResponse, ApplicationRuntimeResponse } from './model'

export interface CreateApplicationRequest {
  name: string
  description: string
  ontology_release_id: number
}

export interface ApplicationBuildLogHandlers {
  onEvent: (event: ApplicationBuildLogEvent, eventId: string | null) => void
  onDone?: () => void
  onError?: (error: Error) => void
}

export type ApplicationListParams = {
  ontology_id?: number
  page?: number
  page_size?: number
}

export type { ApplicationPage, ApplicationPreviewUrlResponse, ApplicationResponse, ApplicationRuntimeResponse }
