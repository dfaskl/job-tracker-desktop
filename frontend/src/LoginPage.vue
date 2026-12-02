<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { ApiError } from './api'
import AuthIllustration from './AuthIllustration.vue'
import { useJobTrackerStore } from './jobTrackerStore'

const store = useJobTrackerStore()
const mode = ref<'login' | 'register'>('login')
const email = ref('')
const password = ref('')
const registrationCode = ref('')
const submitting = ref(false)
const message = ref('')
const showPasswordHelp = ref(false)
const emailInput = ref<HTMLInputElement | null>(null)
const showPassword = ref(false)
const emailFocused = ref(false)
const passwordFocused = ref(false)

async function submit() {
  submitting.value = true
  message.value = ''
  try {
    if (mode.value === 'login') await store.login(email.value, password.value)
    else await store.register(email.value, password.value, registrationCode.value)
  } catch (cause) {
    if (cause instanceof TypeError) message.value = '无法连接服务。请检查网络，连接恢复后再试。'
    else if (cause instanceof ApiError && cause.status >= 500) message.value = `${cause.message}，请稍后重试。`
    else message.value = cause instanceof Error ? cause.message : '操作失败，请稍后重试。'
  } finally {
    submitting.value = false
  }
}

async function switchMode() {
  showPasswordHelp.value = false
  mode.value = mode.value === 'login' ? 'register' : 'login'
  showPassword.value = false
  registrationCode.value = ''
  message.value = ''
  await nextTick()
  if (!email.value) emailInput.value?.focus()
}
</script>

<template>
  <main id="login-page" class="login-page">
    <a
      class="source-link"
      href="https://github.com/dfaskl/job-tracker-desktop"
      target="_blank"
      rel="noreferrer"
      aria-label="查看 GitHub 仓库"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.88c-2.78.6-3.37-1.18-3.37-1.18-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.9 1.53 2.35 1.09 2.92.83.09-.65.35-1.09.64-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.64 0 0 .84-.27 2.75 1.02A9.6 9.6 0 0 1 12 6.82a9.6 9.6 0 0 1 2.5.34c1.91-1.3 2.75-1.02 2.75-1.02.55 1.37.2 2.39.1 2.64.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.86v2.76c0 .27.18.58.69.48A10 10 0 0 0 12 2Z" />
      </svg>
      <span>GitHub</span>
    </a>

    <section class="login-story" aria-labelledby="welcome-title">
      <div class="login-brand">
        <img src="/favicon.svg" alt="">
        <strong>求职进度本</strong>
      </div>
      <h1 id="welcome-title" class="sr-only">求职进度本登录</h1>
      <div class="illustration-wrap">
        <AuthIllustration
          :is-typing="emailFocused"
          :show-password="showPassword"
          :password-length="password.length"
          :password-active="passwordFocused"
        />
      </div>
      <p class="story-caption">集中管理投递进度、面试日程与邮件通知</p>
    </section>

    <section class="login-entry" aria-labelledby="login-title">
      <div class="entry-inner">
        <div class="mobile-brand">
          <img src="/favicon.svg" alt="">
          <strong>求职进度本</strong>
        </div>

        <header class="entry-heading">
          <h2 id="login-title">{{ mode === 'login' ? '登录' : '注册账号' }}</h2>
          <p>{{ mode === 'login' ? '输入账号邮箱与密码，继续查看求职进度' : '创建新账号，开始记录投递与日程' }}</p>
        </header>

        <form @submit.prevent="submit">
          <label for="login-email">
            <span>邮箱地址</span>
            <input
              id="login-email"
              ref="emailInput"
              v-model.trim="email"
              type="email"
              autocomplete="username"
              inputmode="email"
              placeholder="name@example.com"
              required
              autofocus
              @focus="emailFocused = true"
              @blur="emailFocused = false"
            >
          </label>

          <label for="login-password">
            <span class="label-row">
              <span>{{ mode === 'login' ? '密码' : '设置密码' }}</span>
              <small v-if="mode === 'register'">至少 10 位字符</small>
            </span>
            <span class="password-field">
              <input
                id="login-password"
                v-model="password"
                :type="showPassword ? 'text' : 'password'"
                :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
                :placeholder="mode === 'login' ? '请输入密码' : '至少 10 位字符'"
                minlength="10"
                required
                @focus="passwordFocused = true"
                @blur="passwordFocused = false"
              >
              <button
                type="button"
                class="password-toggle"
                :aria-label="showPassword ? '隐藏密码' : '显示密码'"
                :title="showPassword ? '隐藏密码' : '显示密码'"
                @click="showPassword = !showPassword"
              >
                <AppIcon :name="showPassword ? 'eye-off' : 'eye'" :size="18" />
              </button>
            </span>
          </label>

          <label v-if="mode === 'register'" for="registration-code">
            <span class="label-row">
              <span>注册码</span>
              <small>如管理员已开启则必填</small>
            </span>
            <input
              id="registration-code"
              v-model.trim="registrationCode"
              autocomplete="one-time-code"
              placeholder="输入管理员提供的注册码"
            >
          </label>

          <p v-if="message" class="login-error" role="alert">{{ message }}</p>

          <button class="primary-action login-submit" type="submit" :disabled="submitting">
            {{ submitting ? '正在提交…' : mode === 'login' ? '登录' : '注册' }}
          </button>
        </form>

        <div v-if="mode === 'login'" class="login-help">
          <button class="mode-switch" type="button" :aria-expanded="showPasswordHelp" @click="showPasswordHelp = !showPasswordHelp">
            忘记密码？
          </button>
          <p v-if="showPasswordHelp">请联系管理员协助重置密码，提供注册邮箱即可。</p>
        </div>

        <p class="mode-line">
          {{ mode === 'login' ? '还没有账号？' : '已有账号？' }}
          <button class="mode-switch" type="button" :disabled="submitting" @click="switchMode">
            {{ mode === 'login' ? '立即注册' : '返回登录' }}
          </button>
        </p>
      </div>
    </section>
  </main>
</template>

<style scoped>
.login-page {
  display: grid;
  min-height: 100dvh;
  color: var(--color-foreground);
  background: var(--color-background);
}

.source-link {
  position: fixed;
  top: 20px;
  right: 20px;
  z-index: 50;
  display: inline-flex;
  height: 34px;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  color: var(--color-muted-foreground);
  background: var(--color-card);
  font-size: 12.5px;
  font-weight: 500;
  text-decoration: none;
  transition: color var(--duration-fast), border-color var(--duration-fast), background-color var(--duration-fast);
}
.source-link:hover {
  color: var(--color-foreground);
  border-color: var(--color-border-strong);
  background: var(--surface-hover);
}
.source-link svg { width: 15px; height: 15px; fill: currentColor; }

.login-story {
  display: none;
  min-height: 100dvh;
  flex-direction: column;
  justify-content: space-between;
  padding: 36px 44px;
  overflow: hidden;
  border-right: 1px solid var(--color-border);
  background: var(--rail-surface);
}

.login-brand,
.mobile-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--color-foreground);
  font-size: 16px;
  font-weight: 650;
}
.login-brand img,
.mobile-brand img {
  width: 30px;
  height: 30px;
  border-radius: 8px;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.illustration-wrap {
  display: flex;
  flex: 1;
  align-items: flex-end;
  justify-content: center;
  padding: 24px 0 12px;
  --illustration-purple: #5b67c9;
  --illustration-dark: #2c3445;
  --illustration-orange: #859bc0;
  --illustration-yellow: #d3c28f;
}
:global(:root[data-theme="dark"]) .illustration-wrap {
  --illustration-purple: #6b76d6;
  --illustration-dark: #232936;
  --illustration-orange: #556a8e;
  --illustration-yellow: #b5a36e;
}

.story-caption {
  margin: 0;
  color: var(--color-muted-foreground);
  font-size: 13px;
}

.login-entry {
  display: flex;
  min-height: 100dvh;
  align-items: center;
  justify-content: center;
  padding: 32px 24px;
  background: var(--color-background);
}

.entry-inner {
  width: 100%;
  max-width: 380px;
}

.mobile-brand {
  justify-content: center;
  margin-bottom: 32px;
}

.entry-heading {
  margin-bottom: 28px;
}
.entry-heading h2 {
  margin: 0 0 6px;
  font-size: 26px;
  font-weight: 650;
  letter-spacing: -0.02em;
}
.entry-heading p {
  margin: 0;
  color: var(--color-muted-foreground);
  font-size: 13.5px;
}

.entry-inner form {
  display: grid;
  gap: 16px;
}

.entry-inner label {
  display: grid;
  gap: 6px;
  color: var(--color-foreground);
  font-size: 13.5px;
  font-weight: 550;
}

.label-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.label-row small {
  color: var(--color-muted-foreground);
  font-size: 12px;
  font-weight: 450;
}

.entry-inner input {
  width: 100%;
  height: 42px;
}

.password-field {
  position: relative;
  display: block;
}
.password-field input {
  padding-right: 42px;
}
.password-toggle {
  position: absolute;
  top: 50%;
  right: 4px;
  display: grid;
  width: 34px;
  min-width: 34px;
  height: 34px;
  min-height: 34px;
  place-items: center;
  padding: 0;
  transform: translateY(-50%);
  border: 0;
  border-radius: 6px;
  color: var(--color-muted-foreground);
  background: transparent;
}
.password-toggle:hover {
  color: var(--color-foreground);
  background: var(--surface-hover);
}

.login-error {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--color-destructive) 35%, var(--color-border));
  border-radius: var(--radius-md);
  color: var(--color-destructive);
  background: color-mix(in srgb, var(--color-destructive) 8%, var(--color-card));
  font-size: 13px;
  line-height: 1.5;
}

.login-submit {
  width: 100%;
  height: 42px;
  margin-top: 4px;
  font-size: 14.5px;
  font-weight: 600;
}

.login-help {
  margin-top: 14px;
  text-align: center;
}
.login-help p {
  margin: 6px 0 0;
  color: var(--color-muted-foreground);
  font-size: 12.5px;
}

.mode-line {
  margin: 22px 0 0;
  color: var(--color-muted-foreground);
  font-size: 13.5px;
  text-align: center;
}

.mode-switch {
  min-height: 30px;
  padding: 2px 6px;
  border: 0;
  border-radius: 6px;
  color: var(--color-primary);
  background: transparent;
  font-size: inherit;
  font-weight: 550;
}
.mode-switch:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

@media (min-width: 1024px) {
  .login-page {
    height: 100dvh;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    overflow: hidden;
  }
  .login-story { display: flex; }
  .login-entry { min-height: 0; overflow-y: auto; }
  .mobile-brand { display: none; }
}

@media (max-width: 640px) {
  .source-link { top: 14px; right: 14px; width: 34px; padding: 0; }
  .source-link span { display: none; }
  .login-entry { padding: 64px 20px 32px; }
}
</style>
