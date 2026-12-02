/**
 * 客户端发言 ID：前端为每条发言生成，随 POST /api/sessions/messages 提交，
 * 后端在 input_queued、input_claimed、快照、排队发言和消息列表里回显，同时作幂等键。
 * 后端要求 1～64 个字母、数字、下划线或连字符，首字符不能是符号；UUID 满足。
 */

import { createUuidV4 } from './uuid'

/** 生成 UUID v4（非安全上下文时用随机字节拼，见 createUuidV4）。 */
export function createClientInputId(): string {
  return createUuidV4()
}

/** 去掉没传的位置（null），留下真正的客户端发言 ID。 */
export function presentClientInputIds(ids: ReadonlyArray<string | null | undefined> | null | undefined): string[] {
  return (ids ?? []).filter((id): id is string => typeof id === 'string' && id.length > 0)
}
