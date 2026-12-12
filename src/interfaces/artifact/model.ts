/** 已上传附件元数据。 */
export interface Artifact {
  id: string
  filename: string
  content_type: string
  size: number
  sha256: string
  created_at: string
}
