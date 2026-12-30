<template>
  <div class="login">
    <div>
      <h1>{{ isSignup ? t.signupTitle : t.loginTitle }}</h1>
      <p class="muted">{{ isSignup ? t.signupLead : t.loginLead }}</p>
    </div>

    <form novalidate @submit.prevent="submit">
      <div class="form-group">
        <label for="login-username">{{ t.username }}</label>
        <input
          id="login-username"
          ref="usernameInput"
          v-model.trim="form.username"
          type="text"
          name="username"
          autocomplete="username"
          autocapitalize="none"
          spellcheck="false"
          :aria-invalid="incomplete && !form.username"
          @input="error = null"
        />
      </div>
      <div class="form-group">
        <label for="login-password">{{ t.password }}</label>
        <div class="password">
          <input
            id="login-password"
            ref="passwordInput"
            v-model="form.password"
            :type="passwordShown ? 'text' : 'password'"
            name="password"
            :autocomplete="isSignup ? 'new-password' : 'current-password'"
            :aria-invalid="incomplete && !form.password"
            @input="error = null"
          />
          <button
            type="button"
            class="btn ghost icon sm"
            :aria-label="passwordShown ? t.hidePassword : t.showPassword"
            :title="passwordShown ? t.hidePassword : t.showPassword"
            @click="passwordShown = !passwordShown"
          >
            <UiIcon :name="passwordShown ? 'eyeOff' : 'eye'" />
          </button>
        </div>
      </div>
      <p v-if="error" class="note error" role="alert">{{ error() }}</p>
      <button type="submit" class="btn primary block" :disabled="loading">
        <span v-if="loading" class="loading-spinner" aria-hidden="true"></span>
        {{ loading ? (isSignup ? t.creating : t.signingIn) : (isSignup ? t.create : t.signIn) }}
      </button>
    </form>

    <div class="demo">
      <p class="muted">{{ t.demoLead }}</p>
      <NuxtLink to="/demo/devices" class="btn ghost">{{ t.demo }}</NuxtLink>
    </div>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ layout: 'auth' })

const t = useText({
  ru: {
    loginTitle: 'Вход в кабинет',
    loginLead: 'Приборы, измерения и управление.',
    signupTitle: 'Первый аккаунт',
    signupLead: 'Аккаунтов пока нет. Этот станет первым и сможет добавлять остальные.',
    loginHead: 'Вход',
    username: 'Логин',
    password: 'Пароль',
    showPassword: 'Показать пароль',
    hidePassword: 'Скрыть пароль',
    signIn: 'Войти',
    signingIn: 'Входим…',
    create: 'Создать аккаунт',
    creating: 'Создаём…',
    demoLead: 'Нет аккаунта? Кабинет можно посмотреть на сгенерированных данных.',
    demo: 'Посмотреть демо',
    unreachable: 'Сервер не отвечает. Проверьте соединение и попробуйте ещё раз.',
    wrong: 'Неверный логин или пароль.',
    exists: 'Первый аккаунт уже создан. Войдите под ним.',
    failed: (status: number) => `Сервер ответил ошибкой ${status}. Попробуйте позже.`,
    incomplete: 'Введите логин и пароль.',
  },
  en: {
    loginTitle: 'Sign in to the dashboard',
    loginLead: 'Instruments, measurements and control.',
    signupTitle: 'First account',
    signupLead: 'There are no accounts yet. This one will be the first and can add the others.',
    loginHead: 'Sign in',
    username: 'Username',
    password: 'Password',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    signIn: 'Sign in',
    signingIn: 'Signing in…',
    create: 'Create account',
    creating: 'Creating…',
    demoLead: 'No account? You can look around the dashboard with simulated data.',
    demo: 'Open the demo',
    unreachable: 'The server is not responding. Check your connection and try again.',
    wrong: 'Wrong username or password.',
    exists: 'The first account already exists. Sign in with it.',
    failed: (status: number) => `The server returned error ${status}. Try again later.`,
    incomplete: 'Enter your username and password.',
  },
})

const { apiFetch, token } = useApi()

const form = reactive({ username: '', password: '' })
const mode = ref<'login' | 'signup'>('login')
const loading = ref(false)
/** A function, so that the message follows a language switch. */
const error = ref<(() => string) | null>(null)
/** Submitted with an empty field. */
const incomplete = ref(false)
const passwordShown = ref(false)
const usernameInput = ref<HTMLInputElement | null>(null)
const passwordInput = ref<HTMLInputElement | null>(null)
const isSignup = computed(() => mode.value === 'signup')

useHead(() => ({ title: isSignup.value ? t.value.signupTitle : t.value.loginHead }))

async function loadStatus() {
  try {
    const status = await apiFetch<{ has_users: boolean }>('/api/auth/status')
    mode.value = status.has_users ? 'login' : 'signup'
  } catch (e: any) {
    if (!e?.response) error.value = () => t.value.unreachable
  }
}

const errorMessage = (e: any): (() => string) => {
  const status = e?.response?.status
  if (!status) return () => t.value.unreachable
  if (status === 401) return () => t.value.wrong
  if (status === 400 && isSignup.value) return () => t.value.exists
  return () => t.value.failed(status)
}

async function submit() {
  if (loading.value) return
  incomplete.value = !form.username || !form.password
  if (incomplete.value) {
    error.value = () => t.value.incomplete
    ;(form.username ? passwordInput : usernameInput).value?.focus()
    return
  }
  loading.value = true
  error.value = null
  try {
    const res = await apiFetch<{ access_token: string }>(isSignup.value ? '/api/auth/signup' : '/api/auth/login', {
      method: 'POST',
      body: { ...form },
    })
    token.value = res.access_token
    // The cookie is written on the next tick, and the cabinet is another page load.
    await nextTick()
    await navigateTo('/devices')
  } catch (e: any) {
    error.value = errorMessage(e)
    if (isSignup.value && e?.response?.status === 400) mode.value = 'login'
    loading.value = false
  }
}

onMounted(() => {
  loadStatus()
  if (window.matchMedia('(pointer: fine)').matches) usernameInput.value?.focus()
})
</script>

<style scoped>
.login { display: flex; flex-direction: column; gap: 28px; width: min(360px, 100%); }
.login h1 { font-size: 28px; }
.login h1 + p { margin-top: 6px; font-size: 14px; }
form { display: flex; flex-direction: column; gap: 16px; }
.login input, .login .btn.block, .demo .btn { min-height: 44px; }
.password { position: relative; }
.password input { padding-right: 48px; }
.password .btn { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); color: var(--muted); }
input[aria-invalid='true'] { border-color: var(--danger); }
.demo { display: flex; flex-direction: column; gap: 12px; padding-top: 24px; border-top: 1px solid var(--border); }
</style>
