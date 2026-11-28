const pad = (value: number) => String(value).padStart(2, '0')

/** 本地时间 YYYY-MM-DD HH:mm：本体卡片的「更新于」、总览的更新时间。解析不了时给「—」。 */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
