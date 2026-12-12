// 数据集成 KPI 卡的数据形状：流水线概况与数据任务池共用同一套卡片。

export type KpiTone = 'neutral' | 'success' | 'primary' | 'error' | 'info'

export interface KpiCard {
  key: string
  label: string
  /** 数值或已格式化的文本（如成功率「85%」「—」）。 */
  value: number | string
  /** lucide 图标。 */
  icon: string
  /** 设了色调的卡只有 active 为真才着色，否则显示中性灰。 */
  tone: KpiTone
  active: boolean
  /** 带数据的副标题；空串不显示。 */
  note: string
  /** 着色时在标签右侧带角标脉冲。 */
  pulse: boolean
}
