<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import * as sharingApi from '@/http/data-integration/sharing'
import type { ManualShare, SharePermission } from '@/interfaces/data-integration/model'
import { errorText } from '../../field-contract'
import {
  SHARE_EXPIRY_ITEMS,
  SHARE_PERMISSION_ITEMS,
  expiryDays,
  permissionBadge,
  shareMetaText,
  shareUrl,
} from './sharing-model'

/** 分享人工数据集：生成 view / edit 链接、复制、停用。Esc、遮罩、右上角都能关闭。 */
defineOptions({ name: 'ManualShareModal' })

const props = defineProps<{
  datasetId: number
  datasetName: string
}>()

const emit = defineEmits<{ close: [] }>()

const permission = ref<SharePermission>('view')
const expiry = ref('30')
const label = ref('')
const shares = ref<ManualShare[]>([])
const link = ref('')
const loading = ref(true)
const creating = ref(false)
const revokingId = ref<number | null>(null)
/** 刚复制的链接：'new' 是新生成的那条，其余是分享 ID。 */
const copiedKey = ref<string | null>(null)
const error = ref('')
let copiedTimer: ReturnType<typeof setTimeout> | undefined

const permissionItems = [...SHARE_PERMISSION_ITEMS]
const expiryItems = [...SHARE_EXPIRY_ITEMS]
const linkOf = (token: string) => shareUrl(token, window.location.origin, import.meta.env.BASE_URL)

async function load() {
  try {
    shares.value = await sharingApi.listShares(props.datasetId)
  } catch (caught) {
    error.value = errorText(caught, '分享记录加载失败')
  } finally {
    loading.value = false
  }
}

void load()

async function create() {
  creating.value = true
  error.value = ''
  link.value = ''
  try {
    // 备注原样提交，不去空格（照参考）
    const result = await sharingApi.createShare(props.datasetId, {
      permission: permission.value,
      label: label.value,
      expires_in_days: expiryDays(expiry.value),
    })
    link.value = linkOf(result.token)
    await load()
  } catch (caught) {
    error.value = errorText(caught, '创建分享链接失败')
  } finally {
    creating.value = false
  }
}

/** 先用 Clipboard API，失败再退到 execCommand('copy')。 */
async function writeClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    if (!ok) throw new Error('copy failed')
  }
}

async function copy(text: string, key: string) {
  try {
    await writeClipboard(text)
    error.value = ''
    copiedKey.value = key
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => { copiedKey.value = null }, 1500)
  } catch {
    error.value = '自动复制失败，请选中链接后使用 Ctrl/Cmd + C 复制'
  }
}

/** 停用没有确认框（照参考）；失败时显示后端文案（参考不提示，这里补上）。 */
async function revoke(share: ManualShare) {
  revokingId.value = share.id
  error.value = ''
  try {
    await sharingApi.revokeShare(share.id)
    await load()
  } catch (caught) {
    error.value = errorText(caught, '停用分享链接失败')
  } finally {
    revokingId.value = null
  }
}

function selectAll(event: FocusEvent) {
  (event.target as HTMLInputElement).select()
}

onBeforeUnmount(() => clearTimeout(copiedTimer))
</script>

<template>
  <UModal
    :open="true"
    title="分享人工数据集"
    :description="datasetName"
    :ui="{ content: $style.dialog, wrapper: $style.wrapper, description: $style.description, body: $style.body }"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #title>
      <span :class="$style.headIcon" aria-hidden="true"><UIcon name="i-lucide-link-2" /></span>
      分享人工数据集
    </template>
    <template #description>
      <span :title="datasetName">{{ datasetName }}</span>
    </template>

    <template #body>
      <section :class="$style.createCard">
        <div :class="$style.formGrid">
          <UFormField label="权限">
            <USelect v-model="permission" :items="permissionItems" aria-label="分享权限" class="w-full" />
          </UFormField>
          <UFormField label="有效期">
            <USelect v-model="expiry" :items="expiryItems" aria-label="有效期" class="w-full" />
          </UFormField>
          <UFormField label="备注">
            <UInput v-model="label" placeholder="如：供应商维护" class="w-full" />
          </UFormField>
        </div>
        <UButton label="生成分享链接" icon="i-lucide-link-2" color="success" :loading="creating" :disabled="creating" @click="create" />
      </section>

      <section v-if="link" :class="$style.newLink">
        <p :class="$style.newLinkTitle">链接已生成，并会保存在下方的分享列表中</p>
        <div :class="$style.linkRow">
          <UInput :model-value="link" readonly :ui="{ base: $style.linkInput }" class="flex-1" aria-label="新生成的分享链接" @focus="selectAll" />
          <UButton
            :label="copiedKey === 'new' ? '已复制' : '复制'"
            :icon="copiedKey === 'new' ? 'i-lucide-check' : 'i-lucide-copy'"
            color="neutral"
            variant="outline"
            @click="copy(link, 'new')"
          />
        </div>
      </section>

      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-x" :title="error" />

      <section>
        <h3 :class="$style.listTitle">已有分享</h3>
        <p v-if="loading" :class="$style.muted">加载中...</p>
        <p v-else-if="!shares.length" :class="$style.empty">暂无分享链接</p>
        <ul v-else :class="$style.list">
          <li v-for="share in shares" :key="share.id" :class="$style.share">
            <div :class="$style.shareHead">
              <UBadge :label="permissionBadge(share.permission).label" :color="permissionBadge(share.permission).color" variant="soft" size="xs" />
              <span :class="$style.shareMeta" :title="shareMetaText(share)">{{ shareMetaText(share) }}</span>
              <span v-if="share.revoked_at" :class="$style.muted">已停用</span>
              <UTooltip v-else text="停用链接">
                <UButton
                  icon="i-lucide-trash-2"
                  color="error"
                  variant="ghost"
                  square
                  size="xs"
                  aria-label="停用链接"
                  :loading="revokingId === share.id"
                  :disabled="revokingId !== null"
                  @click="revoke(share)"
                />
              </UTooltip>
            </div>
            <template v-if="!share.revoked_at">
              <div v-if="share.token" :class="$style.linkRow">
                <UInput :model-value="linkOf(share.token)" readonly :ui="{ base: $style.linkInput }" class="flex-1" :aria-label="`分享链接 ${share.label || '未命名分享'}`" @focus="selectAll" />
                <UButton
                  :label="copiedKey === String(share.id) ? '已复制' : '复制'"
                  :icon="copiedKey === String(share.id) ? 'i-lucide-check' : 'i-lucide-copy'"
                  color="neutral"
                  variant="outline"
                  @click="copy(linkOf(share.token), String(share.id))"
                />
              </div>
              <p v-else :class="$style.legacy">此链接创建于令牌持久化功能上线前，无法恢复原地址；请停用后重新生成。</p>
            </template>
          </li>
        </ul>
      </section>
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
