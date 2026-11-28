// 数据资产：成品数据集（走审核）、人工数据集、同步原始表与产出它们的流水线。
// 行数据确定性生成；本体实例由这些行按映射投影得到，保证「数据集 → 映射 → 实例」前后一致。

import type { DatasetFieldType, DatasetVersionItem, Pipeline } from '@/interfaces/ontology/model'
import { addHours, createRandom, daysAgo, type Random } from './random'
import type { MockDataset, MockDatasetColumn } from './types'

const pad = (value: number, length: number) => String(value).padStart(length, '0')

type ColumnDef = [string, string, DatasetFieldType, boolean?]

function columns(defs: ColumnDef[]): MockDatasetColumn[] {
  return defs.map(([name, display_name, type, nullable]) => ({ name, display_name, type, nullable: nullable ?? false }))
}

function versions(datasetId: string, count: number, rowcount: number, now: Date, random: Random): DatasetVersionItem[] {
  return Array.from({ length: count }, (_, index) => {
    const versionNo = index + 1
    const age = (count - versionNo) * random.int(9, 20) + random.float(0.2, 2)
    return {
      id: `${datasetId}-v${versionNo}`,
      version_no: versionNo,
      rowcount: versionNo === count ? rowcount : Math.max(1, rowcount - (count - versionNo) * random.int(1, 6)),
      storage_uri: null,
      processed_at: daysAgo(now, age),
    }
  })
}

// ---------- 设备运维 ----------

export const LINE_DEFS = [
  { line_code: 'L01', line_name: '冲压一线', workshop: '冲压车间', capacity_per_hour: 420, kinds: ['压力机', '送料机', '换模台车'], team: 'TM-01' },
  { line_code: 'L02', line_name: '焊装一线', workshop: '焊装车间', capacity_per_hour: 180, kinds: ['焊接机器人', '点焊机', '夹具台'], team: 'TM-02' },
  { line_code: 'L03', line_name: '涂装一线', workshop: '涂装车间', capacity_per_hour: 150, kinds: ['喷涂机器人', '烘干炉', '输送链'], team: 'TM-03' },
  { line_code: 'L04', line_name: '总装一线', workshop: '总装车间', capacity_per_hour: 60, kinds: ['拧紧机', '举升机', 'AGV 小车'], team: 'TM-04' },
] as const

const MODEL_BY_KIND: Record<string, string[]> = {
  压力机: ['AIDA NS2-800', 'KOMATSU E2W-600'],
  送料机: ['SANKYO RF-120', 'IHI FD-80'],
  换模台车: ['QDC-30T', 'QDC-50T'],
  焊接机器人: ['FANUC R-2000iC', 'KUKA KR 210'],
  点焊机: ['OBARA SR-250', 'NADEX NW-160'],
  夹具台: ['FX-JIG-2200', 'FX-JIG-3100'],
  喷涂机器人: ['ABB IRB 5500', 'DÜRR EcoRP E043'],
  烘干炉: ['DRY-OVEN 6M', 'DRY-OVEN 9M'],
  输送链: ['CONV-PF 120', 'CONV-SK 90'],
  拧紧机: ['Atlas QST 50', 'Bosch CC-S 120'],
  举升机: ['LIFT-H3T', 'LIFT-H5T'],
  'AGV 小车': ['AGV-LH 1000', 'AGV-LH 1500'],
}

export const TEAM_ROWS = [
  { team_code: 'TM-01', team_name: '冲压维修班', shift: '早班', leader: '王建国', headcount: 8 },
  { team_code: 'TM-02', team_name: '焊装维修班', shift: '早班', leader: '李志强', headcount: 9 },
  { team_code: 'TM-03', team_name: '涂装维修班', shift: '中班', leader: '赵海峰', headcount: 7 },
  { team_code: 'TM-04', team_name: '总装维修班', shift: '中班', leader: '陈立新', headcount: 10 },
  { team_code: 'TM-05', team_name: '电气保障班', shift: '早班', leader: '刘明', headcount: 6 },
  { team_code: 'TM-06', team_name: '夜班应急组', shift: '夜班', leader: '孙涛', headcount: 5 },
]

const PART_NAMES: Array<[string, string]> = [
  ['深沟球轴承', '6205-2RS'], ['深沟球轴承', '6308-ZZ'], ['液压密封圈', 'Φ80×5.3'], ['液压密封圈', 'Φ120×7'],
  ['伺服电机编码器', 'MR-J4 17bit'], ['伺服驱动器', 'SGD7S-200A'], ['焊枪电极帽', 'CuCrZr Φ16'], ['焊枪电极帽', 'CuCrZr Φ20'],
  ['喷枪雾化杯', 'EcoBell 65mm'], ['喷枪雾化杯', 'EcoBell 50mm'], ['输送链条', '08B-1 2m'], ['输送链条', '12A-2 2m'],
  ['接近开关', 'M18 PNP'], ['光电传感器', 'E3Z-D61'], ['快速熔断器', 'RS3 100A'], ['空气滤芯', 'PU 25μm'],
  ['同步带', 'HTD 8M-1200'], ['气缸', 'SC63×100'], ['电磁阀', '4V210-08'], ['拧紧枪头', 'QST 套筒 13mm'],
]

const FIRST_NAMES = ['张伟', '王磊', '李娜', '刘洋', '陈杰', '杨帆', '赵敏', '黄强', '周涛', '吴静', '徐亮', '孙丽']

export interface EquipmentRows {
  lines: Record<string, unknown>[]
  devices: Record<string, unknown>[]
  sensors: Record<string, unknown>[]
  alarms: Record<string, unknown>[]
  workOrders: Record<string, unknown>[]
  spareParts: Record<string, unknown>[]
  maintenance: Record<string, unknown>[]
  teams: Record<string, unknown>[]
  workOrderParts: Record<string, unknown>[]
}

export function generateEquipmentRows(now: Date): EquipmentRows {
  const random = createRandom('equipment-rows')
  const lines = LINE_DEFS.map((line) => ({
    line_code: line.line_code,
    line_name: line.line_name,
    workshop: line.workshop,
    capacity_per_hour: line.capacity_per_hour,
    line_status: line.line_code === 'L03' ? '降速' : '运行',
  }))

  const devices: Record<string, unknown>[] = []
  for (const line of LINE_DEFS) {
    let order = 0
    for (const kind of line.kinds) {
      for (let index = 1; index <= 3; index += 1) {
        order += 1
        const status = random.weighted([['运行', 68], ['待机', 14], ['维修', 10], ['停机', 8]] as const)
        devices.push({
          device_code: `EQ-${line.line_code}-${pad(order, 2)}`,
          device_name: `${kind} ${pad(index, 2)}`,
          model_no: random.pick(MODEL_BY_KIND[kind]),
          run_status: status,
          install_date: `${random.int(2015, 2024)}-${pad(random.int(1, 12), 2)}-${pad(random.int(1, 28), 2)}`,
          run_hours: random.int(1800, 43000),
          criticality_level: random.weighted([['A', 25], ['B', 50], ['C', 25]] as const),
          line_code: line.line_code,
        })
      }
    }
  }

  // 每台设备一个温度传感器 + 一个振动或电流传感器；第 3、12、24 台设备温度超限，供「设备过温」哨兵命中。
  const overheated = new Set([2, 11, 23])
  const sensors: Record<string, unknown>[] = []
  devices.forEach((device, index) => {
    const code = String(device.device_code)
    const tempHigh = overheated.has(index)
    sensors.push({
      sensor_code: `SN-${code.slice(3)}-T`,
      device_code: code,
      sensor_type: '温度',
      unit: '℃',
      reading_value: tempHigh ? random.float(86.5, 96) : random.float(38, 78),
      upper_limit: 85,
      lower_limit: 10,
      sampled_at: addHours(now.toISOString(), -random.float(0.05, 0.9, 2)),
    })
    const vibrating = /机器人|压力机|送料机/.test(String(device.device_name))
    sensors.push(vibrating
      ? {
          sensor_code: `SN-${code.slice(3)}-V`,
          device_code: code,
          sensor_type: '振动',
          unit: 'mm/s',
          reading_value: random.chance(0.08) ? random.float(7.3, 9.8) : random.float(1.2, 6.4),
          upper_limit: 7.1,
          lower_limit: 0,
          sampled_at: addHours(now.toISOString(), -random.float(0.05, 0.9, 2)),
        }
      : {
          sensor_code: `SN-${code.slice(3)}-C`,
          device_code: code,
          sensor_type: '电流',
          unit: 'A',
          reading_value: random.chance(0.06) ? random.float(121, 138) : random.float(28, 108),
          upper_limit: 120,
          lower_limit: 0,
          sampled_at: addHours(now.toISOString(), -random.float(0.05, 0.9, 2)),
        })
  })

  const deviceByCode = new Map(devices.map((device) => [String(device.device_code), device]))
  const hotSensors = sensors.filter((sensor) => Number(sensor.reading_value) > Number(sensor.upper_limit))
  const alarms: Record<string, unknown>[] = []
  for (let index = 1; index <= 60; index += 1) {
    const sensor = random.chance(0.35) ? random.pick(hotSensors) : random.pick(sensors)
    const device = deviceByCode.get(String(sensor.device_code))!
    const age = index <= 4 ? random.float(0.06, 0.6, 2) : random.float(0.7, 30, 2)
    const type = sensor.sensor_type === '温度' ? '超温' : sensor.sensor_type === '振动' ? '振动超限' : '电流异常'
    // 最新的两条严重告警保持未处理，供「严重告警未派单」哨兵命中。
    const level = index <= 2 ? '严重' : random.weighted([['提示', 30], ['一般', 45], ['严重', 25]] as const)
    const status = index <= 2 ? '未处理' : age < 3 ? random.pick(['未处理', '已确认']) : random.weighted([['已确认', 20], ['已关闭', 80]] as const)
    alarms.push({
      alarm_id: `AL-${pad(index, 4)}`,
      sensor_code: sensor.sensor_code,
      alarm_level: level,
      alarm_type: type,
      alarm_message: `${String(device.device_name)}${String(sensor.sensor_type)}读数 ${String(sensor.reading_value)}${String(sensor.unit)}，上限 ${String(sensor.upper_limit)}${String(sensor.unit)}`,
      handle_status: status,
      occurred_at: daysAgo(now, age),
    })
  }

  const workOrders: Record<string, unknown>[] = []
  const alarmSourced = alarms.filter((alarm) => alarm.handle_status !== '未处理').slice(0, 40)
  for (let index = 1; index <= 80; index += 1) {
    const alarm = alarmSourced[index - 1]
    const sensor = alarm ? sensors.find((item) => item.sensor_code === alarm.sensor_code)! : null
    const device = sensor ? deviceByCode.get(String(sensor.device_code))! : random.pick(devices)
    const line = LINE_DEFS.find((item) => item.line_code === device.line_code)!
    const orderType = alarm ? '故障维修' : random.weighted([['预防保养', 60], ['点检', 40]] as const)
    const status = random.weighted([['已完成', 45], ['已关闭', 15], ['处理中', 20], ['待派工', 20]] as const)
    const created = alarm ? addHours(String(alarm.occurred_at), random.float(0.1, 1.5, 2)) : daysAgo(now, random.float(0.2, 45, 2))
    const team = status === '待派工' ? null : random.chance(0.15) ? random.pick(['TM-05', 'TM-06']) : line.team
    workOrders.push({
      order_no: `WO-${pad(index, 4)}`,
      title: `${String(device.device_name)}${alarm ? String(alarm.alarm_type) : ''}${orderType}`,
      order_type: orderType,
      priority: alarm && alarm.alarm_level === '严重' ? 'P1' : random.weighted([['P1', 15], ['P2', 50], ['P3', 35]] as const),
      order_status: status,
      device_code: device.device_code,
      team_code: team,
      source_alarm_id: alarm ? alarm.alarm_id : null,
      dispatched_at: team ? addHours(created, random.float(0.2, 3, 2)) : null,
      created_time: created,
      due_time: addHours(created, random.pick([24, 48, 72])),
    })
  }

  const spareParts = PART_NAMES.flatMap(([name, spec], index) => [0, 1].map((variant) => {
    const safety = random.int(4, 20)
    const short = (index * 2 + variant) % 7 === 3
    return {
      part_no: `SP-${1001 + index * 2 + variant}`,
      part_name: name,
      spec: variant === 0 ? spec : `${spec}（替代型）`,
      stock_qty: short ? random.int(0, safety - 1) : random.int(safety, safety * 4),
      safety_stock: safety,
      lead_time_days: random.int(3, 30),
    }
  }))

  const teams = TEAM_ROWS.map((row) => ({ ...row }))

  const done = workOrders.filter((order) => order.order_status === '已完成' || order.order_status === '已关闭')
  const maintenance = done.slice(0, 50).map((order, index) => ({
    record_no: `MR-${pad(index + 1, 4)}`,
    order_no: order.order_no,
    fault_desc: order.order_type === '故障维修' ? random.pick(['主轴轴承磨损', '冷却水路堵塞', '伺服报警 AL.16', '电极帽粘连', '链条张紧不足', '传感器接线松动']) : '例行保养',
    action_taken: random.pick(['更换轴承并重新校准', '疏通冷却水路', '更换编码器', '修磨电极帽', '调整张紧轮', '紧固接线端子', '清洁润滑']),
    downtime_minutes: random.int(15, 360),
    cost: random.int(200, 18000),
    finished_at: addHours(String(order.created_time), random.float(2, 40, 2)),
    technician: random.pick(FIRST_NAMES),
  }))

  const workOrderParts: Record<string, unknown>[] = []
  for (const order of workOrders) {
    if (order.order_type === '点检' || order.order_status === '待派工') continue
    const parts = random.shuffle(spareParts).slice(0, random.int(1, 2))
    for (const part of parts) workOrderParts.push({ order_no: order.order_no, part_no: part.part_no, qty: random.int(1, 4) })
  }

  return { lines, devices, sensors, alarms, workOrders, spareParts, maintenance, teams, workOrderParts }
}

// ---------- 质量追溯 ----------

export interface QualityRows {
  batches: Record<string, unknown>[]
  inspections: Record<string, unknown>[]
  defects: Record<string, unknown>[]
  suppliers: Record<string, unknown>[]
  scorecard: Record<string, unknown>[]
}

const SUPPLIERS = [
  ['SUP-01', '宝钢汽车板', '钢材'], ['SUP-02', '首钢冷轧', '钢材'], ['SUP-03', '晋亿紧固件', '紧固件'], ['SUP-04', '立邦工业涂料', '涂料'],
  ['SUP-05', '中鼎密封', '密封件'], ['SUP-06', '德赛电子', '电子件'], ['SUP-07', '华域内饰', '内饰件'], ['SUP-08', '凌云结构件', '结构件'],
] as const

export function generateQualityRows(now: Date, deviceCodes: string[]): QualityRows {
  const random = createRandom('quality-rows')
  const batches = Array.from({ length: 30 }, (_, index) => {
    const inspected = random.int(80, 240)
    const defects = random.chance(0.15) ? random.int(9, 22) : random.int(0, 6)
    return {
      batch_no: `PB-${pad(index + 1, 4)}`,
      product_name: random.pick(['车门内板', '前纵梁', 'B 柱加强板', '后围板', '发动机舱盖', '翼子板']),
      line_code: random.pick(['L01', 'L02', 'L03', 'L04']),
      supplier_code: random.pick(SUPPLIERS)[0],
      quantity: random.int(200, 1200),
      inspected_qty: inspected,
      defect_qty: defects,
      batch_status: random.weighted([['在制', 15], ['待检', 20], ['放行', 55], ['冻结', 10]] as const),
      produced_at: daysAgo(now, random.float(0.5, 40, 2)),
    }
  })
  const inspections = Array.from({ length: 90 }, (_, index) => {
    const batch = random.pick(batches)
    const defectCount = random.chance(0.22) ? random.int(1, 6) : 0
    return {
      inspection_no: `QI-${pad(index + 1, 4)}`,
      batch_no: batch.batch_no,
      device_code: random.pick(deviceCodes),
      team_code: random.pick(['TM-01', 'TM-02', 'TM-03', 'TM-04']),
      inspect_type: random.pick(['来料检验', '过程检验', '成品检验']),
      result: defectCount > 0 ? '不合格' : '合格',
      sample_size: random.pick([5, 8, 13, 20]),
      defect_count: defectCount,
      inspected_at: addHours(String(batch.produced_at), random.float(1, 30, 2)),
    }
  })
  const failed = inspections.filter((item) => item.result === '不合格')
  const defects = Array.from({ length: 45 }, (_, index) => {
    const inspection = failed.length ? failed[index % failed.length] : random.pick(inspections)
    return {
      defect_no: `DF-${pad(index + 1, 4)}`,
      inspection_no: inspection.inspection_no,
      defect_class: 'defect',
      defect_type: random.pick(['划伤', '凹陷', '尺寸超差', '焊点虚焊', '漆面流挂', '毛刺']),
      severity: random.weighted([['轻微', 45], ['一般', 40], ['严重', 15]] as const),
      description: random.pick(['表面可见划痕长约 12mm', '边缘毛刺高 0.3mm', '孔位偏移 0.8mm', '焊点熔核直径不足', '漆膜局部流挂']),
      found_at: inspection.inspected_at,
    }
  })
  const suppliers = SUPPLIERS.map(([code, name, category]) => ({
    supplier_code: code,
    supplier_name: name,
    category,
    rating: random.weighted([['A', 50], ['B', 40], ['C', 10]] as const),
    contact_person: random.pick(FIRST_NAMES),
  }))
  const scorecard = SUPPLIERS.map(([code]) => ({
    supplier_code: code,
    period: '2026-Q3',
    delivery_score: random.int(70, 99),
    quality_score: random.int(65, 99),
  }))
  return { batches, inspections, defects, suppliers, scorecard }
}

// ---------- 能源调度 ----------

export interface EnergyRows {
  meters: Record<string, unknown>[]
  readings: Record<string, unknown>[]
  tariffs: Record<string, unknown>[]
  carbonFactors: Record<string, unknown>[]
}

export const TARIFF_ROWS = [
  { tariff_code: 'TF-PEAK2', period_name: '尖峰', start_hour: 19, end_hour: 21, price: 1.32 },
  { tariff_code: 'TF-PEAK', period_name: '高峰', start_hour: 8, end_hour: 11, price: 1.08 },
  { tariff_code: 'TF-FLAT', period_name: '平段', start_hour: 11, end_hour: 19, price: 0.68 },
  { tariff_code: 'TF-VALLEY', period_name: '低谷', start_hour: 23, end_hour: 7, price: 0.32 },
]

function tariffOf(hour: number): string {
  if (hour >= 19 && hour < 21) return 'TF-PEAK2'
  if (hour >= 8 && hour < 11) return 'TF-PEAK'
  if (hour >= 11 && hour < 19) return 'TF-FLAT'
  return 'TF-VALLEY'
}

export function generateEnergyRows(now: Date, devices: Record<string, unknown>[]): EnergyRows {
  const random = createRandom('energy-rows')
  const metered = devices.filter((_, index) => index % 9 < 6)
  const meters = metered.map((device, index) => ({
    meter_code: `EM-${pad(index + 1, 3)}`,
    meter_name: `${String(device.device_name)} 电表`,
    energy_type: index % 8 === 7 ? '压缩空气' : '电',
    device_code: device.device_code,
    install_location: `${String(device.line_code)} 配电柜`,
    rated_power: random.int(15, 260),
  }))
  const readings = Array.from({ length: 120 }, (_, index) => {
    const meter = meters[index % meters.length]
    const start = new Date(now.getTime() - random.int(1, 120) * 3600 * 1000)
    start.setUTCMinutes(0, 0, 0)
    const hour = (start.getUTCHours() + 8) % 24
    const tariff = tariffOf(hour)
    return {
      reading_id: `ER-${pad(index + 1, 5)}`,
      meter_code: meter.meter_code,
      period_start: start.toISOString(),
      kwh: random.float(Number(meter.rated_power) * 0.3, Number(meter.rated_power) * 0.95, 1),
      tariff_code: tariff,
      peak_flag: tariff === 'TF-PEAK' || tariff === 'TF-PEAK2',
    }
  })
  const carbonFactors = [
    { factor_code: 'CF-ELEC', energy_type: '电', factor: 0.5703, unit: 'kgCO2/kWh' },
    { factor_code: 'CF-GAS', energy_type: '天然气', factor: 2.1622, unit: 'kgCO2/m³' },
    { factor_code: 'CF-AIR', energy_type: '压缩空气', factor: 0.0712, unit: 'kgCO2/m³' },
    { factor_code: 'CF-STEAM', energy_type: '蒸汽', factor: 0.11, unit: 'kgCO2/kg' },
    { factor_code: 'CF-WATER', energy_type: '水', factor: 0.168, unit: 'kgCO2/t' },
    { factor_code: 'CF-DIESEL', energy_type: '柴油', factor: 3.0959, unit: 'kgCO2/L' },
  ]
  return { meters, readings, tariffs: TARIFF_ROWS.map((row) => ({ ...row })), carbonFactors }
}

// ---------- 组装数据集 ----------

interface DatasetSeed {
  id: string
  name: string
  rawName: string
  kind: MockDataset['kind']
  status?: MockDataset['status']
  source?: MockDataset['source']
  quality?: number
  primaryKey: string
  pipelineId?: string
  connection?: string
  columns: ColumnDef[]
  rows: Record<string, unknown>[]
  versionCount: number
  createdDaysAgo: number
}

export function buildDatasets(now: Date): MockDataset[] {
  const random = createRandom('dataset-meta')
  const equipment = generateEquipmentRows(now)
  const quality = generateQualityRows(now, equipment.devices.map((device) => String(device.device_code)))
  const energy = generateEnergyRows(now, equipment.devices)

  const seeds: DatasetSeed[] = [
    {
      id: 'ds-curated-device-ledger', name: '设备台账', rawName: 'dwd_equipment_ledger', kind: 'curated', status: 'approved', quality: 96.4,
      primaryKey: 'device_code', pipelineId: 'pl-equipment-master', versionCount: 5, createdDaysAgo: 160,
      columns: [['device_code', '设备编码', 'string'], ['device_name', '设备名称', 'string'], ['model_no', '型号', 'string'], ['run_status', '运行状态', 'string'],
        ['install_date', '投产日期', 'timestamp'], ['run_hours', '累计运行小时', 'integer'], ['criticality_level', '关键等级', 'string'], ['line_code', '所属产线', 'string']],
      rows: equipment.devices,
    },
    {
      id: 'ds-curated-line-master', name: '产线主数据', rawName: 'dim_production_line', kind: 'curated', status: 'approved', quality: 99.1,
      primaryKey: 'line_code', pipelineId: 'pl-equipment-master', versionCount: 3, createdDaysAgo: 160,
      columns: [['line_code', '产线编码', 'string'], ['line_name', '产线名称', 'string'], ['workshop', '车间', 'string'], ['capacity_per_hour', '小时产能', 'integer'], ['line_status', '产线状态', 'string']],
      rows: equipment.lines,
    },
    {
      id: 'ds-curated-sensor-readings', name: '传感器实时读数', rawName: 'dws_sensor_latest', kind: 'curated', status: 'approved', quality: 91.7,
      primaryKey: 'sensor_code', pipelineId: 'pl-sensor-stream', versionCount: 6, createdDaysAgo: 95,
      columns: [['sensor_code', '传感器编码', 'string'], ['device_code', '设备编码', 'string'], ['sensor_type', '测点类型', 'string'], ['unit', '单位', 'string'],
        ['reading_value', '最新读数', 'float'], ['upper_limit', '上限', 'float'], ['lower_limit', '下限', 'float'], ['sampled_at', '采样时间', 'timestamp']],
      rows: equipment.sensors,
    },
    {
      id: 'ds-curated-alarm-events', name: '告警事件', rawName: 'dwd_alarm_event', kind: 'curated', status: 'pending_review', quality: 88.2,
      primaryKey: 'alarm_id', pipelineId: 'pl-alarm-events', versionCount: 4, createdDaysAgo: 95,
      columns: [['alarm_id', '告警编号', 'string'], ['sensor_code', '传感器编码', 'string'], ['alarm_level', '告警级别', 'string'], ['alarm_type', '告警类型', 'string'],
        ['alarm_message', '告警内容', 'string'], ['handle_status', '处理状态', 'string'], ['occurred_at', '发生时间', 'timestamp']],
      rows: equipment.alarms,
    },
    {
      id: 'ds-curated-work-orders', name: '维修工单', rawName: 'dwd_maintenance_order', kind: 'curated', status: 'approved', quality: 94.6,
      primaryKey: 'order_no', pipelineId: 'pl-work-orders', versionCount: 7, createdDaysAgo: 155,
      columns: [['order_no', '工单号', 'string'], ['title', '工单标题', 'string'], ['order_type', '工单类型', 'string'], ['priority', '优先级', 'string'],
        ['order_status', '工单状态', 'string'], ['device_code', '设备编码', 'string'], ['team_code', '班组编码', 'string', true], ['source_alarm_id', '来源告警', 'string', true],
        ['dispatched_at', '派工时间', 'timestamp', true], ['created_time', '创建时间', 'timestamp'], ['due_time', '要求完成时间', 'timestamp']],
      rows: equipment.workOrders,
    },
    {
      id: 'ds-curated-spare-parts', name: '备件库存', rawName: 'dws_spare_part_stock', kind: 'curated', status: 'approved', quality: 97.3,
      primaryKey: 'part_no', pipelineId: 'pl-spare-parts', versionCount: 4, createdDaysAgo: 150,
      columns: [['part_no', '备件编号', 'string'], ['part_name', '备件名称', 'string'], ['spec', '规格', 'string'], ['stock_qty', '库存数量', 'integer'],
        ['safety_stock', '安全库存', 'integer'], ['lead_time_days', '采购周期（天）', 'integer']],
      rows: equipment.spareParts,
    },
    {
      id: 'ds-curated-maintenance-records', name: '维修记录', rawName: 'dwd_maintenance_record', kind: 'curated', status: 'approved', quality: 93.8,
      primaryKey: 'record_no', pipelineId: 'pl-work-orders', versionCount: 3, createdDaysAgo: 25,
      columns: [['record_no', '记录编号', 'string'], ['order_no', '工单号', 'string'], ['fault_desc', '故障描述', 'string'], ['action_taken', '处理措施', 'string'],
        ['downtime_minutes', '停机时长（分钟）', 'integer'], ['cost', '维修费用', 'float'], ['finished_at', '完成时间', 'timestamp'], ['technician', '维修人', 'string']],
      rows: equipment.maintenance,
    },
    {
      id: 'ds-manual-team-roster', name: '班组花名册', rawName: 'manual_team_roster', kind: 'manual', source: 'manual',
      primaryKey: 'team_code', versionCount: 2, createdDaysAgo: 150, connection: '在线建表',
      columns: [['team_code', '班组编码', 'string'], ['team_name', '班组名称', 'string'], ['shift', '班次', 'string'], ['leader', '班组长', 'string'], ['headcount', '人数', 'integer']],
      rows: equipment.teams,
    },
    {
      id: 'ds-manual-workorder-parts', name: '工单领料明细', rawName: 'upload_workorder_parts', kind: 'manual', source: 'upload',
      primaryKey: 'order_no,part_no', versionCount: 3, createdDaysAgo: 140, connection: '文件上传',
      columns: [['order_no', '工单号', 'string'], ['part_no', '备件编号', 'string'], ['qty', '领用数量', 'integer']],
      rows: equipment.workOrderParts,
    },
    {
      id: 'ds-curated-quality-batches', name: '生产批次', rawName: 'dwd_production_batch', kind: 'curated', status: 'approved', quality: 95.2,
      primaryKey: 'batch_no', pipelineId: 'pl-quality-trace', versionCount: 4, createdDaysAgo: 125,
      columns: [['batch_no', '批次号', 'string'], ['product_name', '产品名称', 'string'], ['line_code', '产线编码', 'string'], ['supplier_code', '供应商编码', 'string'],
        ['quantity', '批量', 'integer'], ['inspected_qty', '抽检数量', 'integer'], ['defect_qty', '缺陷数量', 'integer'], ['batch_status', '批次状态', 'string'], ['produced_at', '生产时间', 'timestamp']],
      rows: quality.batches,
    },
    {
      id: 'ds-curated-quality-inspections', name: '检验记录', rawName: 'dwd_quality_inspection', kind: 'curated', status: 'approved', quality: 92.9,
      primaryKey: 'inspection_no', pipelineId: 'pl-quality-trace', versionCount: 5, createdDaysAgo: 125,
      columns: [['inspection_no', '检验单号', 'string'], ['batch_no', '批次号', 'string'], ['device_code', '设备编码', 'string'], ['team_code', '班组编码', 'string'],
        ['inspect_type', '检验类型', 'string'], ['result', '检验结论', 'string'], ['sample_size', '样本量', 'integer'], ['defect_count', '缺陷数', 'integer'], ['inspected_at', '检验时间', 'timestamp']],
      rows: quality.inspections,
    },
    {
      id: 'ds-curated-quality-defects', name: '缺陷登记', rawName: 'dwd_quality_defect', kind: 'curated', status: 'approved', quality: 90.4,
      primaryKey: 'defect_no', pipelineId: 'pl-quality-trace', versionCount: 3, createdDaysAgo: 120,
      columns: [['defect_no', '缺陷编号', 'string'], ['inspection_no', '检验单号', 'string'], ['defect_class', '实体类别', 'string'], ['defect_type', '缺陷类型', 'string'],
        ['severity', '严重度', 'string'], ['description', '缺陷描述', 'string'], ['found_at', '发现时间', 'timestamp']],
      rows: quality.defects,
    },
    {
      id: 'ds-manual-suppliers', name: '供应商名录', rawName: 'upload_supplier_list', kind: 'manual', source: 'upload',
      primaryKey: 'supplier_code', versionCount: 2, createdDaysAgo: 118, connection: '文件上传',
      columns: [['supplier_code', '供应商编码', 'string'], ['supplier_name', '供应商名称', 'string'], ['category', '供货品类', 'string'], ['rating', '评级', 'string'], ['contact_person', '联系人', 'string']],
      rows: quality.suppliers,
    },
    {
      id: 'ds-curated-supplier-scorecard', name: '供应商季度评分', rawName: 'dws_supplier_scorecard', kind: 'curated', status: 'rejected', quality: 61.5,
      primaryKey: 'supplier_code', pipelineId: 'pl-quality-trace', versionCount: 1, createdDaysAgo: 8,
      columns: [['supplier_code', '供应商编码', 'string'], ['period', '考核期', 'string'], ['delivery_score', '交付得分', 'integer'], ['quality_score', '质量得分', 'integer']],
      rows: quality.scorecard,
    },
    {
      id: 'ds-curated-energy-meters', name: '能源计量表', rawName: 'dim_energy_meter', kind: 'curated', status: 'approved', quality: 98.2,
      primaryKey: 'meter_code', pipelineId: 'pl-energy-metering', versionCount: 2, createdDaysAgo: 70,
      columns: [['meter_code', '表计编码', 'string'], ['meter_name', '表计名称', 'string'], ['energy_type', '能源介质', 'string'], ['device_code', '设备编码', 'string'],
        ['install_location', '安装位置', 'string'], ['rated_power', '额定功率（kW）', 'integer']],
      rows: energy.meters,
    },
    {
      id: 'ds-curated-energy-readings', name: '小时用能记录', rawName: 'dws_energy_hourly', kind: 'curated', status: 'approved', quality: 89.6,
      primaryKey: 'reading_id', pipelineId: 'pl-energy-metering', versionCount: 9, createdDaysAgo: 70,
      columns: [['reading_id', '记录编号', 'string'], ['meter_code', '表计编码', 'string'], ['period_start', '时段开始', 'timestamp'], ['kwh', '用量（kWh）', 'float'],
        ['tariff_code', '电价时段', 'string'], ['peak_flag', '是否峰段', 'boolean']],
      rows: energy.readings,
    },
    {
      id: 'ds-manual-tariff-periods', name: '峰谷电价时段', rawName: 'manual_tariff_period', kind: 'manual', source: 'manual',
      primaryKey: 'tariff_code', versionCount: 2, createdDaysAgo: 68, connection: '在线建表',
      columns: [['tariff_code', '时段编码', 'string'], ['period_name', '时段名称', 'string'], ['start_hour', '开始小时', 'integer'], ['end_hour', '结束小时', 'integer'], ['price', '电价（元/kWh）', 'float']],
      rows: energy.tariffs,
    },
    {
      id: 'ds-curated-carbon-factors', name: '碳排放因子', rawName: 'dim_carbon_factor', kind: 'curated', status: 'approved', quality: 100,
      primaryKey: 'factor_code', pipelineId: 'pl-energy-metering', versionCount: 1, createdDaysAgo: 30,
      columns: [['factor_code', '因子编码', 'string'], ['energy_type', '能源介质', 'string'], ['factor', '排放因子', 'float'], ['unit', '单位', 'string']],
      rows: energy.carbonFactors,
    },
    {
      id: 'ds-sync-mes-equipment', name: 'MES 设备主表', rawName: 'ods_mes_equipment', kind: 'sync', source: 'sync',
      primaryKey: 'EQUIP_ID', versionCount: 12, createdDaysAgo: 170, connection: 'MES 生产库',
      columns: [['EQUIP_ID', 'EQUIP_ID', 'string'], ['EQUIP_NAME', 'EQUIP_NAME', 'string'], ['LINE_ID', 'LINE_ID', 'string'], ['STATUS_CD', 'STATUS_CD', 'string']],
      rows: equipment.devices.map((device) => ({ EQUIP_ID: device.device_code, EQUIP_NAME: device.device_name, LINE_ID: device.line_code, STATUS_CD: device.run_status === '运行' ? 'RUN' : 'IDLE' })),
    },
    {
      id: 'ds-sync-scada-tags', name: 'SCADA 测点表', rawName: 'ods_scada_tag', kind: 'sync', source: 'sync',
      primaryKey: 'TAG_NAME', versionCount: 30, createdDaysAgo: 100, connection: 'SCADA 历史库',
      columns: [['TAG_NAME', 'TAG_NAME', 'string'], ['TAG_VALUE', 'TAG_VALUE', 'float'], ['TAG_TIME', 'TAG_TIME', 'timestamp']],
      rows: equipment.sensors.map((sensor) => ({ TAG_NAME: sensor.sensor_code, TAG_VALUE: sensor.reading_value, TAG_TIME: sensor.sampled_at })),
    },
    {
      id: 'ds-sync-erp-materials', name: 'ERP 物料主数据', rawName: 'ods_erp_material', kind: 'sync', source: 'sync',
      primaryKey: 'MATNR', versionCount: 6, createdDaysAgo: 165, connection: 'SAP ERP',
      columns: [['MATNR', 'MATNR', 'string'], ['MAKTX', 'MAKTX', 'string'], ['MEINS', 'MEINS', 'string']],
      rows: equipment.spareParts.map((part) => ({ MATNR: part.part_no, MAKTX: `${part.part_name} ${part.spec}`, MEINS: '个' })),
    },
  ]

  return seeds.map((seed) => {
    const createdAt = daysAgo(now, seed.createdDaysAgo)
    const datasetVersions = versions(seed.id, seed.versionCount, seed.rows.length, now, random)
    return {
      id: seed.id,
      name: seed.name,
      rawName: seed.rawName,
      kind: seed.kind,
      status: seed.kind === 'curated' ? seed.status ?? 'approved' : null,
      source: seed.source ?? 'sync',
      qualityScore: seed.quality ?? null,
      primaryKey: seed.primaryKey,
      pipelineId: seed.pipelineId ?? null,
      connectionName: seed.connection ?? '资产湖',
      columns: columns(seed.columns),
      rows: seed.rows,
      versions: datasetVersions,
      createdAt,
      updatedAt: datasetVersions[datasetVersions.length - 1].processed_at ?? createdAt,
    }
  })
}

export function buildPipelines(now: Date): Pipeline[] {
  const defs: Array<[string, string, string, string[], 'n8n' | 'python', string, number]> = [
    ['pl-equipment-master', '设备与产线主数据整理', '制造', ['ds-curated-device-ledger', 'ds-curated-line-master'], 'n8n', 'success', 2],
    ['pl-sensor-stream', '传感器读数归集', '制造', ['ds-curated-sensor-readings'], 'python', 'success', 0.2],
    ['pl-alarm-events', '告警事件清洗', '制造', ['ds-curated-alarm-events'], 'python', 'success', 0.5],
    ['pl-work-orders', '维修工单与维修记录', '制造', ['ds-curated-work-orders', 'ds-curated-maintenance-records'], 'n8n', 'success', 1],
    ['pl-spare-parts', '备件库存同步', '制造', ['ds-curated-spare-parts'], 'n8n', 'failed', 3],
    ['pl-quality-trace', '质量追溯数据整合', '质量', ['ds-curated-quality-batches', 'ds-curated-quality-inspections', 'ds-curated-quality-defects', 'ds-curated-supplier-scorecard'], 'python', 'success', 4],
    ['pl-energy-metering', '能源计量汇总', '能源', ['ds-curated-energy-meters', 'ds-curated-energy-readings', 'ds-curated-carbon-factors'], 'python', 'success', 1.5],
  ]
  const sources: Record<string, string> = {
    'pl-equipment-master': 'ds-sync-mes-equipment',
    'pl-sensor-stream': 'ds-sync-scada-tags',
    'pl-spare-parts': 'ds-sync-erp-materials',
  }
  return defs.map(([id, name, domain, targets, engine, lastStatus, lastRunHours]) => ({
    id,
    name,
    domain,
    description: `产出 ${targets.length} 个成品数据集`,
    source_dataset_id: sources[id] ?? null,
    status: 'published',
    engine,
    enabled: true,
    version: 3,
    target_curated_ids: targets,
    task_count: targets.length,
    created_at: daysAgo(now, 170),
    updated_at: daysAgo(now, 12),
    last_run_status: lastStatus,
    last_run_at: daysAgo(now, lastRunHours / 24),
    last_run_error: lastStatus === 'failed' ? 'ERP 接口超时：read timeout after 30s' : undefined,
  }))
}
