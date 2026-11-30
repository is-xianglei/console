<script setup lang="ts">
import type { AuthFormField, FormError, FormSubmitEvent } from '@nuxt/ui'
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { AuthLayout } from '@/components'
import { authErrorMessage } from '@/http'
import { useAuthStore } from '@/stores/auth'
import { safeRedirect } from '@/routes'

defineOptions({ name: 'RegisterPage' })

interface RegisterForm {
  email: string
  username: string
  password: string
  confirmPassword: string
  fullName: string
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
    name: 'username',
    type: 'text',
    label: '用户名',
    placeholder: '至少 3 个字符',
    autocomplete: 'username',
    size: 'lg',
    required: true,
    defaultValue: '',
  },
  {
    name: 'password',
    type: 'password',
    label: '密码',
    placeholder: '至少 8 位，含字母和数字',
    autocomplete: 'new-password',
    size: 'lg',
    required: true,
    defaultValue: '',
  },
  {
    name: 'confirmPassword',
    type: 'password',
    label: '确认密码',
    placeholder: '再次输入密码',
    autocomplete: 'new-password',
    size: 'lg',
    required: true,
    defaultValue: '',
  },
  {
    name: 'fullName',
    type: 'text',
    label: '全名',
    hint: '可选',
    placeholder: '您的真实姓名',
    autocomplete: 'name',
    size: 'lg',
    defaultValue: '',
  },
]

const error = ref('')
const loading = ref(false)

function validate(values: Partial<RegisterForm>): FormError[] {
  const errors: FormError[] = []
  if (!values.email) errors.push({ name: 'email', message: '请输入邮箱' })
  else if (!/^\S+@\S+\.\S+$/.test(values.email)) {
    errors.push({ name: 'email', message: '请输入有效的邮箱地址' })
  }
  if (!values.username) errors.push({ name: 'username', message: '请输入用户名' })
  else if (values.username.length < 3) errors.push({ name: 'username', message: '用户名至少 3 个字符' })
  if (!values.password) errors.push({ name: 'password', message: '请输入密码' })
  else if (values.password.length < 6) errors.push({ name: 'password', message: '密码至少 6 个字符' })
  else if (values.password.length < 8 || !/[A-Za-z]/.test(values.password) || !/\d/.test(values.password)) {
    errors.push({ name: 'password', message: '密码至少 8 位，且需同时包含字母和数字' })
  }
  if (!values.confirmPassword) {
    errors.push({ name: 'confirmPassword', message: '请再次输入密码' })
  } else if (values.confirmPassword !== values.password) {
    errors.push({ name: 'confirmPassword', message: '两次输入的密码不一致' })
  }
  return errors
}

function resolveAuthTarget(): string {
  return safeRedirect(route.query.redirect) ?? '/chat'
}

async function onRegister(event: FormSubmitEvent<RegisterForm>) {
  loading.value = true
  error.value = ''

  try {
    await authStore.register({
      email: event.data.email,
      username: event.data.username,
      password: event.data.password,
      full_name: event.data.fullName || undefined,
    })
    await router.replace(resolveAuthTarget())
  } catch (cause) {
    error.value = authErrorMessage(cause, '注册失败，请稍后重试')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <AuthLayout>
    <UAuthForm
      title="注册"
      :fields="fields"
      :validate="validate"
      :validate-on="['blur']"
      :disabled="loading"
      :loading="loading"
      :submit="{ label: '注册', size: 'lg' }"
      :ui="{ header: $style.header, title: $style.title }"
      @submit="onRegister"
    >
      <template #validation>
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="error" />
      </template>

      <template #footer>
        已有账号？<ULink raw :to="{ name: 'login', query: route.query }" :class="$style.link">登录</ULink>
      </template>
    </UAuthForm>
  </AuthLayout>
</template>

<style module src="./index.module.css"></style>
