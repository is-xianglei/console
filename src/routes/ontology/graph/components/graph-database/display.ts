export const NODE_ICON_FALLBACK = 'i-lucide-box'

/** 对象图标底块：对象色 16% 作底、对象色作图标色，同画布上的对象卡片（object-node）。 */
export function iconTileStyle(color?: string): Record<string, string> {
  const tint = color || 'var(--ui-primary)'
  return { background: `color-mix(in srgb, ${tint} 16%, transparent)`, color: tint }
}
