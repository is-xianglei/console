<script setup lang="ts">
import type { AuthFormField, FormError, FormSubmitEvent } from '@nuxt/ui'
import { nextTick, ref, useTemplateRef, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { AuthLayout } from '@/components'
import { ApiError, authErrorMessage } from '@/http'
import { useAuthStore } from '@/stores/auth'
import { safeRedirect } from '@/routes'
import { focusFirstError } from '@/hooks'

defineOptions({ name: 'LoginPage' })

interface LoginForm {
  email: string
  password: string
}

const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()

const fields: AuthFormField[] = [
  {
    name: 'email',
    type: 'text',
    label: '邮箱',
    placeholder: 'your@email.com',
    autocomplete: 'email',
    size: 'lg',
    required: true,
    defaultValue: '',
  },
  {
    name: 'password',
    type: 'password',
    label: '密码',
    placeholder: '请输入密码',
    autocomplete: 'current-password',
    size: 'lg',
    required: true,
    defaultValue: '',
  },
]

const error = ref('')
const loading = ref(false)
// UAuthForm 是泛型组件，实例类型推导不出来；这里只用到内部表单的 setErrors，收窄为最小接口。
const authFormRef = useTemplateRef('authForm') as Ref<{
  formRef: { setErrors: (errors: FormError[], name?: string) => void } | null
} | null>
const formRoot = ref<HTMLElement | null>(null)

function validate(values: Partial<LoginForm>): FormError[] {
  const errors: FormError[] = []
  if (!values.email) errors.push({ name: 'email', message: '请输入邮箱' })
  else if (!/^\S+@\S+\.\S+$/.test(values.email)) {
    errors.push({ name: 'email', message: '请输入有效的邮箱地址' })
  }
  if (!values.password) errors.push({ name: 'password', message: '请输入密码' })
  return errors
}

function resolveAuthTarget(): string {
  return safeRedirect(route.query.redirect) ?? '/chat'
}

async function onLogin(event: FormSubmitEvent<LoginForm>) {
  loading.value = true
  error.value = ''

  try {
    await authStore.login(event.data.email, event.data.password)
    await router.replace(resolveAuthTarget())
  } catch (cause) {
    const message = authErrorMessage(cause, '登录失败，请检查邮箱和密码')
    if (cause instanceof ApiError && cause.status === 401) {
      // 401 落到密码字段并聚焦，用户无需在全局提示里猜错在哪个字段。
      authFormRef.value?.formRef?.setErrors([{ name: 'password', message: '邮箱或密码错误' }])
      await nextTick()
      if (formRoot.value) focusFirstError(formRoot.value)
      return
    }
    error.value = message
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <AuthLayout>
    <div ref="formRoot">
      <UAuthForm
        ref="authForm"
        title="登录"
        :fields="fields"
        :validate="validate"
        :validate-on="['blur']"
        :disabled="loading"
        :loading="loading"
        :submit="{ label: '登录', size: 'lg' }"
        :ui="{ header: $style.header, title: $style.title }"
        @submit="onLogin"
      >
        <template #validation>
          <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="error" />
        </template>

        <template #footer>
          还没有账号？<ULink raw :to="{ name: 'register', query: route.query }" :class="$style.link">注册</ULink>
        </template>
      </UAuthForm>
    </div>
  </AuthLayout>
</template>

<style module src="./index.module.css"></style>
