<script setup lang="ts">
import { nextTick, onMounted, reactive, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { api } from './api'
import BaseSelect from './BaseSelect.vue'
import { formatShanghaiDateTime } from './shanghaiTime'
import { confirmDialog } from './modalDialogs'

type Account = { id: number; email: string; provider: string; lastSyncedAt: string; lastError: string }
type Inbox = { accounts: Account[]; messages: unknown[] }

const accounts = ref<Account[]>([])
const loading = ref(false)
const message = ref('')
const error = ref('')
const form = reactive({ email: '', provider: 'qq', password: '' })
const helpDialog = ref<HTMLDialogElement | null>(null)
const passwordInput = ref<HTMLInputElement | null>(null)

onMounted(load)

async function load() {
  try {
    accounts.value = (await api<Inbox>('/api/poc/mail-inbox')).accounts || []
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '读取邮箱配置失败'
  }
}

async function save() {
  loading.value = true
  message.value = ''
  error.value = ''
  try {
    await api('/api/poc/mail-inbox/accounts', { method: 'POST', body: JSON.stringify(form) })
    form.password = ''
    message.value = '邮箱已连接，之后收到的新邮件会进入收集箱'
    await load()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '邮箱连接失败'
  } finally {
    loading.value = false
  }
}

async function remove(account: Account) {
  if (!await confirmDialog(`移除 ${account.email}？系统内由该邮箱收集的卡片也会删除，但不会删除邮箱中的原邮件。`, { title: '移除邮箱', confirmText: '移除', tone: 'danger' })) return
  loading.value = true
  message.value = ''
  error.value = ''
  try {
    await api(`/api/poc/mail-inbox/accounts/${account.id}`, { method: 'DELETE' })
    await load()
    message.value = '邮箱已移除'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '移除邮箱失败'
  } finally {
    loading.value = false
  }
}

function date(value: string) { return value ? formatShanghaiDateTime(value, {}, value) : '尚未同步' }
function openHelp() { helpDialog.value?.showModal() }
function closeHelp() { helpDialog.value?.close() }
async function useAuthorizationCode(provider: 'qq' | '163') {
  form.provider = provider
  closeHelp()
  await nextTick()
  passwordInput.value?.focus()
}
function closeFromBackdrop(event: MouseEvent) {
  if (event.target === helpDialog.value) closeHelp()
}
</script>

<template>
  <section class="card mail-account-card">
    <div class="section-head">
      <p>开启邮箱的 IMAP 服务后，使用客户端授权码连接。系统不会保存邮箱登录密码。</p>
      <button type="button" class="secondary help-trigger" @click="openHelp">
        <AppIcon name="help-circle" :size="15" />
        <span>授权码获取指南</span>
      </button>
    </div>

    <form class="connect-form" @submit.prevent="save">
      <label>
        <span>邮箱类型</span>
        <BaseSelect v-model="form.provider" :options="[{ value: 'qq', label: 'QQ 邮箱' }, { value: '163', label: '网易 163 邮箱' }]" />
      </label>
      <label>
        <span>邮箱地址</span>
        <input v-model.trim="form.email" type="email" autocomplete="username" required placeholder="name@example.com">
      </label>
      <label class="password">
        <span>客户端授权码</span>
        <input ref="passwordInput" v-model="form.password" type="password" autocomplete="new-password" required placeholder="填写客户端授权码（非邮箱登录密码）">
      </label>
      <div class="form-submit">
        <button type="submit" class="primary-action" :disabled="loading">{{ loading ? '正在验证…' : '连接邮箱' }}</button>
      </div>
    </form>

    <div v-if="accounts.length" class="account-list">
      <h3>已连接邮箱</h3>
      <article v-for="account in accounts" :key="account.id">
        <div>
          <strong>{{ account.email }}</strong>
          <small :class="{ bad: account.lastError }">{{ account.lastError || `上次同步：${date(account.lastSyncedAt)}` }}</small>
        </div>
        <button class="danger-outline icon-button" type="button" :disabled="loading" :aria-label="`移除邮箱 ${account.email}`" title="移除邮箱" @click="remove(account)">
          <AppIcon name="trash" :size="15" />
        </button>
      </article>
    </div>

    <p v-if="message" class="success" role="status">{{ message }}</p>
    <p v-if="error" class="danger" role="alert">{{ error }}</p>

    <dialog ref="helpDialog" class="mail-help-dialog" aria-labelledby="mail-help-title" @click="closeFromBackdrop">
      <div class="dialog-content">
        <button type="button" class="modal-close icon-button" aria-label="关闭邮箱接入帮助" title="关闭" @click="closeHelp">
          <AppIcon name="close" :size="16" />
        </button>
        <header>
          <h2 id="mail-help-title">获取客户端授权码</h2>
          <p>授权码是邮箱为第三方应用生成的专用密码，不是邮箱登录密码。网页入口名称可能随邮箱版本略有变化。</p>
        </header>
        <div class="provider-guides">
          <article>
            <div class="provider-title">
              <b>QQ</b>
              <div><h3>QQ 邮箱</h3><small>IMAP 服务器：imap.qq.com</small></div>
            </div>
            <ol>
              <li>登录 QQ 邮箱网页版，打开“设置”。</li>
              <li>进入“账号”或“账号与安全”，找到 POP3 / IMAP / SMTP 服务。</li>
              <li>开启“IMAP/SMTP 服务”，按提示完成安全验证。</li>
              <li>生成授权码，并立即复制保存；返回本页粘贴到“客户端授权码”。</li>
            </ol>
            <div class="guide-actions">
              <a href="https://mail.qq.com/" target="_blank" rel="noopener noreferrer">
                <span>打开 QQ 邮箱</span>
                <AppIcon name="external-link" :size="13" />
              </a>
              <button type="button" class="secondary" @click="useAuthorizationCode('qq')">已复制，去填写</button>
            </div>
          </article>
          <article>
            <div class="provider-title netease">
              <b>163</b>
              <div><h3>网易 163 邮箱</h3><small>IMAP 服务器：imap.163.com</small></div>
            </div>
            <ol>
              <li>登录网易邮箱网页版，打开“设置”。</li>
              <li>进入“POP3/SMTP/IMAP”，确认“IMAP/SMTP 服务”已开启。</li>
              <li>找到“客户端授权密码”，新增一个授权密码并完成安全验证。</li>
              <li>复制新生成的授权密码；返回本页粘贴到“客户端授权码”。</li>
            </ol>
            <div class="guide-actions">
              <a href="https://mail.163.com/" target="_blank" rel="noopener noreferrer">
                <span>打开网易邮箱</span>
                <AppIcon name="external-link" :size="13" />
              </a>
              <button type="button" class="secondary" @click="useAuthorizationCode('163')">已复制，去填写</button>
            </div>
          </article>
        </div>
        <p class="collection-note">首次连接只会记录当前邮件位置，系统仅收集连接成功后收到的新邮件。</p>
      </div>
    </dialog>
  </section>
</template>

<style scoped>
.mail-account-card {
  display: grid;
  gap: 16px;
}
.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}
.section-head p {
  margin: 0;
  color: var(--color-muted-foreground);
  font-size: 13px;
  line-height: 1.55;
}
.help-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  white-space: nowrap;
}
.connect-form {
  display: grid;
  max-width: 680px;
  grid-template-columns: 180px 1fr;
  gap: 14px;
}
.connect-form label {
  display: grid;
  gap: 6px;
  color: var(--color-foreground);
  font-size: 13px;
  font-weight: 600;
}
.connect-form .password,
.connect-form .form-submit {
  grid-column: 1 / -1;
}
.form-submit button {
  width: fit-content;
  min-width: 112px;
}

.account-list {
  display: grid;
  max-width: 680px;
  gap: 10px;
  padding-top: 16px;
  border-top: 1px solid var(--color-border);
}
.account-list h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 650;
  color: var(--color-muted-foreground);
}
.account-list article {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.account-list article > div {
  display: grid;
  gap: 3px;
  min-width: 0;
}
.account-list strong {
  font-size: 14px;
  color: var(--color-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.account-list small {
  font-size: 12px;
  color: var(--color-muted-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.account-list .bad {
  color: var(--color-destructive);
}
.danger-outline {
  width: 34px;
  min-width: 34px;
  height: 34px;
  min-height: 34px;
  padding: 0;
  color: var(--color-destructive);
  border: 1px solid color-mix(in srgb, var(--color-destructive) 28%, var(--color-border));
  background: color-mix(in srgb, var(--color-destructive) 6%, var(--color-card));
}
.danger-outline:hover {
  border-color: color-mix(in srgb, var(--color-destructive) 48%, var(--color-border));
  background: color-mix(in srgb, var(--color-destructive) 12%, var(--color-card));
}

.success,
.danger {
  margin: 0;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  font-size: 13px;
}
.success {
  color: var(--color-success);
  border: 1px solid color-mix(in srgb, var(--color-success) 30%, var(--color-border));
  background: color-mix(in srgb, var(--color-success) 8%, var(--color-card));
}
.danger {
  color: var(--color-destructive);
  border: 1px solid color-mix(in srgb, var(--color-destructive) 30%, var(--color-border));
  background: color-mix(in srgb, var(--color-destructive) 8%, var(--color-card));
}

.mail-help-dialog {
  width: min(820px, calc(100vw - 32px));
  max-height: min(760px, calc(100dvh - 32px));
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  color: var(--color-card-foreground);
  background: var(--color-card);
  box-shadow: var(--shadow-lg);
}
.mail-help-dialog::backdrop {
  background: rgba(15, 23, 42, 0.56);
  backdrop-filter: blur(3px);
}
.dialog-content {
  position: relative;
  display: grid;
  gap: 18px;
  padding: 24px;
}
.modal-close {
  position: absolute;
  top: 14px;
  right: 14px;
  width: 34px;
  height: 34px;
  min-width: 34px;
  min-height: 34px;
  padding: 0;
}
.mail-help-dialog header {
  display: grid;
  gap: 5px;
  padding-right: 42px;
}
.mail-help-dialog header h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 650;
}
.mail-help-dialog header p {
  margin: 0;
  color: var(--color-muted-foreground);
  font-size: 13px;
  line-height: 1.55;
}
.provider-guides {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
.provider-guides > article {
  display: flex;
  min-width: 0;
  flex-direction: column;
  padding: 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.provider-title {
  display: flex;
  align-items: center;
  gap: 12px;
}
.provider-title > b {
  display: grid;
  width: 40px;
  height: 40px;
  flex: none;
  place-items: center;
  border-radius: var(--radius-md);
  color: var(--color-on-primary);
  background: var(--color-primary);
  font-size: 14px;
  font-weight: 700;
}
.provider-title.netease > b {
  background: var(--color-destructive);
}
.provider-title h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 650;
}
.provider-title small {
  color: var(--color-muted-foreground);
  font-size: 12px;
}
.provider-guides ol {
  margin: 14px 0;
  padding-left: 20px;
  color: var(--color-foreground);
  font-size: 13px;
  line-height: 1.7;
}
.provider-guides li + li {
  margin-top: 4px;
}
.guide-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: auto;
  padding-top: 8px;
}
.guide-actions a {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--color-primary);
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
}
.guide-actions a:hover {
  text-decoration: underline;
}
.collection-note {
  margin: 0;
  padding-top: 14px;
  border-top: 1px solid var(--color-border);
  color: var(--color-muted-foreground);
  font-size: 12px;
}

@media (max-width: 680px) {
  .section-head {
    flex-direction: column;
    align-items: flex-start;
  }
  .connect-form {
    grid-template-columns: 1fr;
  }
  .connect-form .password,
  .connect-form .form-submit {
    grid-column: auto;
  }
  .provider-guides {
    grid-template-columns: 1fr;
  }
  .dialog-content {
    padding: 20px 16px;
  }
}
</style>
