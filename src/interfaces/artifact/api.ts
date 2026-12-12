import type { Artifact } from './model'

/** POST /api/artifacts/lookup 的 JSON 请求参数。 */
export interface LookupArtifactRequest {
  sha256: string
  size: number
}

/** POST /api/artifacts/lookup 的 data 响应，未命中时为 null。 */
export type LookupArtifactResponse = Artifact | null

/** POST /api/artifacts 的 data 响应。 */
export type UploadArtifactResponse = Artifact

/** POST /api/artifacts 的 multipart 请求参数。 */
export interface UploadArtifactRequest {
  file: File
}
