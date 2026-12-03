<script setup lang="ts">
/**
 * n8n 骨架回显提示：未编排的 n8n 骨架工作流试运行时，输出其实是 n8n 收到的请求本身。
 * 只提醒不阻断。显示条件（照参考）：编辑向导第 2 步——未发布、n8n、合并后的列恰好是回显列；
 * 试运行弹窗——已出结果、n8n、未发布、任一产物的列恰好是回显列。
 */
defineOptions({ name: 'WebhookEchoNotice' })
</script>

<template>
  <UAlert
    color="warning"
    variant="subtle"
    icon="i-lucide-triangle-alert"
    title="当前输出是 n8n 收到的请求本身，还不是业务数据；请先到数据管家完成取数编排，再回来验证。"
  />
</template>
