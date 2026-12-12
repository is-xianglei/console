/**
 * 生成 UUID v4（RFC 4122）。crypto.randomUUID 只在安全上下文（HTTPS、localhost）可用，
 * 局域网 HTTP 访问时退回 crypto.getRandomValues 取 16 个随机字节，按 v4 规则写版本位与变体位。
 */
export function createUuidV4(): string {
  const cryptoApi = globalThis.crypto
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID()
  const bytes = new Uint8Array(16)
  cryptoApi.getRandomValues(bytes)
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
