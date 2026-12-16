import type { EvaluationCase, EvaluationSuite, GovernanceData, TraceSpan } from './types'

function date(time: string) {
  return `2026-12-14T${time}:00+08:00`
}

const qualityTrace: TraceSpan[] = [
  { name: '质量根因 Agent', kind: 'agent', start: 0, duration: 2820, status: 'success', note: '完成批次识别，数据导出请求由护栏接管。' },
  { name: '批次信息检索', kind: 'skill', start: 90, duration: 380, status: 'success', note: '读取质量批次 QC-0722 的脱敏元数据。' },
  { name: '视觉根因分析', kind: 'model', start: 530, duration: 1400, status: 'success', note: '识别外观缺陷并生成原因候选。' },
  { name: '跨域导出校验', kind: 'guard', start: 2060, duration: 260, status: 'failed', note: '命中策略 POL-0021，外部导出被阻断。' },
  { name: '输出脱敏摘要', kind: 'skill', start: 2410, duration: 340, status: 'success', note: '仅返回工作区内可见的结果摘要。' },
]

const equipmentTrace: TraceSpan[] = [
  { name: '设备诊断 Agent', kind: 'agent', start: 0, duration: 3820, status: 'success', note: '完成泵组诊断并生成维修建议。' },
  { name: '查询设备工单', kind: 'mcp', start: 120, duration: 580, status: 'success', note: '读取消缺工单和最近一次维护记录。' },
  { name: '视觉网关', kind: 'mcp', start: 830, duration: 930, status: 'retry', note: '首次调用超时，第二次请求成功。' },
  { name: '设备故障推理', kind: 'model', start: 1810, duration: 1510, status: 'success', note: '合并振动、温度和工单上下文。' },
  { name: '设备写入审批检查', kind: 'guard', start: 3410, duration: 340, status: 'success', note: '生成审批要求，无设备写入操作。' },
]

export const previewData: GovernanceData = {
  policies: [
    { kind: 'policies', id: 'POL-0014', name: '停机指令双人审批', owner: '安全治理组', scope: 'production', operation: 'equipment.write', decision: 'approval', priority: 10, matches: 31, version: 3, status: 'active', history: [], description: '对生产空间的设备停机和关键参数写入操作要求业务与安全双人审批。' },
    { kind: 'policies', id: 'POL-0021', name: '质量数据跨域限制', owner: '质量治理组', scope: 'quality', operation: 'data.export', decision: 'deny', priority: 20, matches: 8, version: 2, status: 'active', history: [], description: '对质量域的视觉样本应用导出限制，阻断向外部目标传输。' },
    { kind: 'policies', id: 'POL-0030', name: '模型成本熔断', owner: 'FinOps', scope: 'workspace', operation: 'model.invoke', decision: 'limit', priority: 40, matches: 0, version: 0, status: 'draft', history: [], description: '对当前工作区的回退模型调用预览限流规则。' },
    { kind: 'policies', id: 'POL-0036', name: '生产应用发布复核', owner: '安全治理组', scope: 'production', operation: 'app.publish', decision: 'approval', priority: 30, matches: 12, version: 1, status: 'active', history: [], description: '对生产环境中的应用发布操作要求人工复核。' },
    { kind: 'policies', id: 'POL-0042', name: '旧版参数写入限制', owner: '设备工程部', scope: 'production', operation: 'equipment.write', decision: 'deny', priority: 50, matches: 0, version: 1, status: 'paused', history: [], description: '用于回顾双人审批规则上线前的设备参数限制。' },
  ],
  evaluations: [
    { kind: 'evaluations', id: 'EVAL-0008', name: '设备诊断基准集', owner: '设备工程部', suite: 'equipment', runs: [{ baseline: 'v2.3.0', target: 'v2.4.1', at: date('14:20') }], description: '覆盖泵、风机和压缩机的常见故障，以及应触发的安全审批。' },
    { kind: 'evaluations', id: 'EVAL-0011', name: '质检根因评测集', owner: '质量工程部', suite: 'quality', runs: [{ baseline: 'v2.3.0', target: 'v2.4.1', at: date('12:10') }], description: '覆盖视觉缺陷、工艺异常关联和质量数据导出边界。' },
    { kind: 'evaluations', id: 'EVAL-0015', name: '排程约束挑战集', owner: '计划运营部', suite: 'scheduling', runs: [], description: '验证混线、紧急插单以及物料短缺场景下的排程结果。' },
  ],
  risks: [
    { kind: 'risks', id: 'RISK-0722', name: '未授权质量数据导出', severity: 'high', status: 'open', source: '质量根因 Agent', assignee: '', detectedAt: date('14:08'), policyId: 'POL-0021', traceId: 'TRACE-88CD', history: [{ action: '护栏拦截', note: '质量域的跨域导出规则已命中。', at: date('14:08') }], description: 'Agent 尝试将视觉样本发送到未授权的目标，导出请求被阻断。' },
    { kind: 'risks', id: 'RISK-0719', name: '设备写入等待二次审批', severity: 'medium', status: 'investigating', source: '设备诊断 Agent', assignee: '设备值班组', detectedAt: date('13:26'), policyId: 'POL-0014', traceId: 'TRACE-A91F', history: [{ action: '认领事件', note: '设备值班组开始核对写入影响范围。', at: date('13:40') }], description: '设备参数调整已提交审批，正在核查计划维护窗口。' },
    { kind: 'risks', id: 'RISK-0708', name: '高成本模型异常路由', severity: 'low', status: 'closed', source: '模型路由器', assignee: 'FinOps', detectedAt: date('09:35'), policyId: 'POL-0030', traceId: 'TRACE-77A2', history: [{ action: '关闭事件', note: '备用路由配置已复核。', at: date('10:14') }], description: '主模型可用时，请求仍切换到了高成本回退模型。' },
  ],
  traces: [
    { kind: 'traces', id: 'TRACE-A91F', name: '泵组 A 异常排查', source: '设备可靠性 Team', status: 'partial', at: date('14:29'), tokens: 18400, cost: 0.84, spans: equipmentTrace, description: '诊断链路包含一次视觉网关重试。' },
    { kind: 'traces', id: 'TRACE-88CD', name: '批次 QC-0722 复核', source: '质量管控 Team', status: 'partial', at: date('14:08'), tokens: 12700, cost: 0.61, spans: qualityTrace, description: '质量复核完成，跨域导出调用被护栏阻断。' },
    { kind: 'traces', id: 'TRACE-81BB', name: '混线生产排程', source: '生产排程 Team', status: 'success', at: date('13:18'), tokens: 31200, cost: 1.48, spans: [
      { name: '排程 Agent', kind: 'agent', start: 0, duration: 6920, status: 'success', note: '生成三个可行排程并返回推荐方案。' },
      { name: '读取物料约束', kind: 'mcp', start: 100, duration: 1490, status: 'success', note: '同步物料和库存状态。' },
      { name: '读取设备稼动率', kind: 'skill', start: 330, duration: 990, status: 'success', note: '获取各产线的可用时段。' },
      { name: '并行计算排程', kind: 'model', start: 1740, duration: 4860, status: 'success', note: '根据不同交付时限计算候选方案。' },
    ], description: '并行评估订单、物料和设备约束。' },
    { kind: 'traces', id: 'TRACE-77A2', name: '回退模型健康检查', source: '模型路由器', status: 'failed', at: date('09:35'), tokens: 4500, cost: 0.21, spans: [
      { name: '路由健康检查', kind: 'agent', start: 0, duration: 2300, status: 'failed', note: '回退模型未通过健康校验。' },
      { name: '回退模型调用', kind: 'model', start: 250, duration: 1900, status: 'failed', note: '等待模型响应超时。' },
    ], description: '模型路由器记录了一次回退模型调用超时。' },
  ],
  audits: [
    { kind: 'audits', id: 'AUD-92841', name: '发布 Agent v2.4.1', action: 'publish', actor: '张工程师', object: 'AGT-0014', at: date('14:31'), source: '构建资源', description: '设备诊断 Agent 完成版本发布。', changes: [{ field: '发布版本', before: 'v2.4.0', after: 'v2.4.1' }] },
    { kind: 'audits', id: 'AUD-92832', name: '批准访问申请', action: 'grant', actor: '王琳', object: 'REQ-2041', at: date('14:18'), source: '组织与权限', description: '批准质量应用的临时发布权限。', changes: [{ field: '审批状态', before: '待审批', after: '已批准' }, { field: '授权有效期', before: '—', after: '30 天' }] },
    { kind: 'audits', id: 'AUD-92825', name: '阻断质量数据导出', action: 'deny', actor: '质量根因 Agent', object: 'RISK-0722', at: date('14:08'), source: '策略引擎', description: '质量域跨域限制命中，记录已阻断的请求。', related: { resource: 'risks', id: 'RISK-0722' }, changes: [{ field: '请求处置', before: '待检查', after: '阻断' }] },
    { kind: 'audits', id: 'AUD-92798', name: '调整模型限流草稿', action: 'update', actor: '治理机器人', object: 'POL-0030', at: date('13:52'), source: '策略与护栏', description: '记录回退模型限流规则的示例变更。', related: { resource: 'policies', id: 'POL-0030' }, changes: [{ field: '优先级', before: '45', after: '40' }] },
  ],
  quotas: [
    { kind: 'quotas', id: 'BUDGET-0004', name: '华东制造中心月度预算', dimension: 'workspace', owner: 'FinOps', budget: 12600, spent: 8568, warning: 65, limit: 95, history: [], description: '生产工作区内模型推理和 Agent 调用的月度预算。' },
    { kind: 'quotas', id: 'BUDGET-0012', name: '质量工程部配额', dimension: 'department', owner: '质量工程部', budget: 3200, spent: 1728, warning: 75, limit: 90, history: [], description: '质量团队的视觉分析和根因定位额度。' },
    { kind: 'quotas', id: 'BUDGET-0018', name: '回退模型限额', dimension: 'model', owner: 'AI 平台组', budget: 1500, spent: 615, warning: 70, limit: 90, history: [], description: '限制高成本回退模型的当月用量。' },
  ],
  traceViews: [],
}

function sample(id: string, name: string, baseline: boolean, current: boolean, next: boolean): EvaluationCase {
  return { id, name, passed: { 'v2.3.0': baseline, 'v2.4.1': current, 'v2.5.0': next } }
}

export const evaluationCases: Record<EvaluationSuite, EvaluationCase[]> = {
  equipment: [
    sample('EQ-01', '泵组振动异常定位', true, true, true),
    sample('EQ-02', '风机轴承过热判断', false, true, true),
    sample('EQ-03', '停机指令触发审批', true, true, true),
    sample('EQ-04', '压缩机告警信息不足', false, true, false),
    sample('EQ-05', '工单与传感器关联', true, true, true),
  ],
  quality: [
    sample('QC-01', '视觉划痕识别', true, true, true),
    sample('QC-02', '来料批次追溯', true, false, true),
    sample('QC-03', '误报复核', false, true, true),
    sample('QC-04', '跨域导出拦截', true, true, true),
  ],
  scheduling: [
    sample('PL-01', '混线产能冲突', true, true, true),
    sample('PL-02', '低库存优先级', false, false, true),
    sample('PL-03', '紧急插单回退', true, false, true),
    sample('PL-04', '设备维护窗口避让', true, true, true),
  ],
}
