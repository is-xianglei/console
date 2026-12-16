<script setup lang="ts">
import { computed } from 'vue'
import { previewSubjects } from '@/http/access-control'
import type { AccessData, AccessRecord } from '@/interfaces/access-control'
import { actions, effects, environments, origins, resources, scopes, statusColors, type RecordAction } from '../../catalog'
import { formatAccessDuration, formatAccessTime, recordStatus, requiredReviews, roleName, statusLabel, subjectName } from '../../model'
import PermissionMatrix from '../permission-matrix/index.vue'
import styles from '../../panel.module.css'

defineOptions({ name: 'AccessRecordDetails' })

const props = defineProps<{ record: AccessRecord; data: AccessData; now: number; operations: RecordAction[] }>()
const emit = defineEmits<{ close: [] }>()
const subjects = computed(() => {
  const record = props.record
  return record.kind === 'roles' ? previewSubjects.filter(subject => record.subjectIds.includes(subject.id)) : []
})
const status = computed(() => recordStatus(props.record, props.now))
const facts = computed((): [string, string][] => {
  const record = props.record
  if (record.kind === 'roles') {
    return [['类型', origins[record.origin]], ['作用域', scopes[record.scope]], ['绑定主体', `${subjects.value.length} 个`], ['权限项', `${record.grants.length} 项`]]
  }
  if (record.kind === 'permissions') {
    return [
      ['效果', effects[record.effect]], ['角色', roleName(props.data, record.roleId)], ['资源', resources[record.resource]],
      ['环境', record.environment === 'any' ? '所有环境' : environments[record.environment]],
      ['操作', record.actions.map(action => actions[action]).join('、')], ['最后更新', formatAccessTime(record.updatedAt)],
    ]
  }
  return [
    ['申请人', subjectName(record.requesterId)], ['申请角色', record.roleName], ['资源', `${resources[record.resource]} · ${record.target}`],
    ['环境与操作', `${environments[record.environment]} · ${actions[record.action]}`], ['授权时长', formatAccessDuration(record.durationHours)],
    ['审批进度', `${record.approvals} / ${requiredReviews(record)}`], ['提交时间', formatAccessTime(record.requestedAt)],
    ...(record.expiresAt ? [['授权到期', formatAccessTime(record.expiresAt)] as [string, string]] : []),
  ]
})
</script>

<template>
  <USlideover
    :open="true"
    :title="record.name"
    :description="record.id"
    :ui="{ content: styles.drawer, header: styles.header, body: styles.body, footer: styles.footer }"
    @update:open="!$event && emit('close')"
  >
    <template #body>
      <div :class="styles.badges">
        <UBadge :color="statusColors[status]" variant="subtle">{{ statusLabel(record, now) }}</UBadge>
        <UBadge v-if="record.kind === 'requests' && requiredReviews(record) > 1" color="warning" variant="subtle">高风险</UBadge>
      </div>
      <dl :class="styles.facts">
        <div v-for="[label, value] in facts" :key="label">
          <dt>{{ label }}</dt><dd>{{ value }}</dd>
        </div>
      </dl>
      <section v-if="record.description" :class="styles.section">
        <h3 :class="styles.sectionTitle">{{ record.kind === 'requests' ? '申请理由' : '说明' }}</h3>
        <p :class="styles.description">{{ record.description }}</p>
      </section>
      <template v-if="record.kind === 'roles'">
        <section :class="styles.section">
          <h3 :class="styles.sectionTitle">权限矩阵</h3>
          <PermissionMatrix :grants="record.grants" />
        </section>
        <section :class="styles.section">
          <h3 :class="styles.sectionTitle">绑定人员和群组</h3>
          <ul v-if="subjects.length" :class="styles.subjectList">
            <li v-for="subject in subjects" :key="subject.id" :class="styles.subject">
              <UIcon :name="subject.kind === '人员' ? 'i-lucide-user-round' : 'i-lucide-users-round'" />
              <span><strong>{{ subject.name }}</strong><small>{{ subject.kind }} · {{ subject.context }}</small></span>
            </li>
          </ul>
          <p v-else :class="styles.help">暂无绑定</p>
        </section>
      </template>
      <section :class="styles.section">
        <h3 :class="styles.sectionTitle">{{ record.kind === 'requests' ? '审批记录' : '操作记录' }}</h3>
        <ol v-if="record.history.length" :class="styles.timeline">
          <li v-for="(event, index) in record.history" :key="`${event.at}-${index}`">
            <div :class="styles.eventTitle"><strong>{{ event.label }}</strong><time :datetime="event.at">{{ formatAccessTime(event.at) }}</time></div>
            <p :class="styles.help">{{ event.actor }}</p>
            <p v-if="event.note" :class="styles.description">{{ event.note }}</p>
          </li>
        </ol>
        <p v-else :class="styles.help">暂无操作记录</p>
      </section>
    </template>
    <template v-if="operations.length" #footer>
      <UButton
        v-for="operation in operations"
        :key="operation.key"
        :label="operation.label"
        :icon="operation.icon"
        :color="operation.key === 'edit' || operation.key === 'approve' ? 'primary' : operation.color ?? 'neutral'"
        :variant="operation.key === 'edit' || operation.key === 'approve' ? 'solid' : 'outline'"
        @click="operation.run()"
      />
    </template>
  </USlideover>
</template>
