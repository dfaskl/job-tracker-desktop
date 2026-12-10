<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import BaseSelect from './BaseSelect.vue'
import { api } from './api'
import { confirmDialog } from './modalDialogs'
import { formatShanghaiDateTime } from './shanghaiTime'
import { useJobTrackerStore } from './jobTrackerStore'

type TokenInfo = { id: string; name: string; prefix: string; scopes: string[]; createdAt: number; expiresAt: number; lastUsedAt: number | null; revokedAt: number | null }
type AuditInfo = { tool: string; targetId: string; outcome: string; createdAt: number; tokenName: string }

const store = useJobTrackerStore()
const endpoint = `${window.location.origin}/mcp`
const items = ref<TokenInfo[]>([])
const audit = ref<AuditInfo[]>([])
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const message = ref('')
const issuedToken = ref('')
const name = ref('我的 MCP 客户端')
const days = ref('90')
const selectedScopes = ref<string[]>(['applications:read', 'events:read'])

const permissions = [
  { value: 'applications:read', label: '读取投递 / 概览 / Offer', impliedBy: 'applications:write' },
  { value: 'applications:write', label: '修改投递 / Offer', implies: 'applications:read' },
  { value: 'events:read', label: '读取日程 / 面试复盘', impliedBy: 'events:write' },
  { value: 'events:write', label: '修改日程', implies: 'events:read' },
  { value: 'mails:read', label: '读取待处理邮件', impliedBy: 'mails:write' },
  { value: 'mails:write', label: '标记邮件已处理', implies: 'mails:read' }
]
const expiryOptions = [
  { value: '30', label: '30 天' },
  { value: '90', label: '90 天' },
  { value: '365', label: '365 天' }
]
const toolLabels: Record<string, string> = {
  get_overview: '获取求职概览',
  search_applications: '查询投递列表',
  get_application: '读取投递详情',
  create_application: '新增投递',
  update_application: '修改投递',
  delete_application: '删除投递',
  list_events: '查询日程列表',
  get_event: '读取日程详情',
  create_event: '新增日程',
  update_event: '修改日程',
  resolve_event: '更新日程状态',
  delete_event: '删除日程',
  get_schedule_advice: '获取日程规划建议',
  list_interview_reviews: '检索面试回顾',
  get_interview_summary: '读取简历与面试总结',
  get_offer_workbench: '读取 Offer 对比',
  upsert_offer: '新增或更新 Offer',
  delete_offer: '删除 Offer 记录',
  list_pending_mails: '查询待处理邮件',
  mark_mail_processed: '标记邮件已处理'
}
const config = computed(() => `[mcp_servers.careerflow]\nurl = ${JSON.stringify(endpoint)}\nhttp_headers = { Authorization = ${JSON.stringify(`Bearer ${issuedToken.value || '替换为你的个人访问令牌'}`)} }\n`)

let revision = 0
let credentialGeneration = 0
let active = true

function isScopeLocked(scopeValue: string) {
  const perm = permissions.find(item => item.value === scopeValue)
  return Boolean(perm?.impliedBy && selectedScopes.value.includes(perm.impliedBy))
}

function toggleScope(scopeValue: string, checked: boolean) {
  const next = new Set(selectedScopes.value)
  const perm = permissions.find(item => item.value === scopeValue)
  if (checked) {
    next.add(scopeValue)
    if (perm?.implies) next.add(perm.implies)
  } else {
    if (isScopeLocked(scopeValue)) return
    next.delete(scopeValue)
  }
  selectedScopes.value = Array.from(next)
}

function date(value: number | null) { return value ? formatShanghaiDateTime(value) : '尚未使用' }
function tokenStatus(token: TokenInfo) { return token.revokedAt ? '已撤销' : token.expiresAt <= Date.now() ? '已过期' : '有效' }
function scopeLabel(scope: string) { return permissions.find(item => item.value === scope)?.label || scope }

async function load() {
  const account = store.user.value?.email
  if (!account) return
  const request = ++revision
  loading.value = true
  try {
    const result = await api<{ items: TokenInfo[]; audit: AuditInfo[] }>('/api/poc/mcp/tokens')
    if (request === revision && store.user.value?.email === account) {
      items.value = result.items
      audit.value = result.audit
    }
  } catch (exception) {
    if (request === revision) error.value = exception instanceof Error ? exception.message : '无法加载访问令牌'
  } finally {
    if (request === revision) loading.value = false
  }
}

async function create() {
  if (!name.value.trim() || !selectedScopes.value.length) {
    error.value = '请填写名称并选择至少一项权限'
    return
  }
  const account = store.user.value?.email
  const generation = credentialGeneration
  busy.value = true
  error.value = ''
  message.value = ''
  issuedToken.value = ''
  try {
    const result = await api<{ token: string; metadata: TokenInfo }>('/api/poc/mcp/tokens', {
      method: 'POST',
      body: JSON.stringify({ name: name.value.trim(), days: Number(days.value), scopes: selectedScopes.value })
    })
    if (store.user.value?.email !== account || generation !== credentialGeneration || !active) return
    issuedToken.value = result.token
    items.value = [result.metadata, ...items.value]
    message.value = '令牌已创建，请及时复制保存'
  } catch (exception) {
    error.value = exception instanceof Error ? exception.message : '创建失败'
  } finally {
    busy.value = false
  }
}

async function revoke(token: TokenInfo) {
  const account = store.user.value?.email
  if (!await confirmDialog(`撤销“${token.name}”后，使用该令牌的客户端将无法继续访问。`, { title: '撤销访问令牌', confirmText: '撤销', tone: 'danger' })) return
  if (account !== store.user.value?.email) return
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    await api(`/api/poc/mcp/tokens/${encodeURIComponent(token.id)}`, { method: 'DELETE' })
    if (account === store.user.value?.email) {
      issuedToken.value = ''
      message.value = '令牌已撤销'
      await load()
    }
  } catch (exception) {
    error.value = exception instanceof Error ? exception.message : '撤销失败'
  } finally {
    busy.value = false
  }
}

async function copy(value: string, label: string) {
  error.value = ''
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value)
    else {
      const previous = document.activeElement as HTMLElement | null
      const input = document.createElement('textarea')
      input.value = value
      input.readOnly = true
      input.style.position = 'fixed'
      input.style.opacity = '0'
      document.body.appendChild(input)
      input.select()
      try { if (!document.execCommand('copy')) throw new Error('请选中文本后手动复制') }
      finally { input.remove(); previous?.focus() }
    }
    message.value = `${label}已复制`
  } catch {
    error.value = '浏览器未允许自动复制，请选中文本后手动复制'
  }
}

watch(() => store.user.value?.email, () => {
  revision++
  credentialGeneration++
  items.value = []
  audit.value = []
  issuedToken.value = ''
  error.value = ''
  message.value = ''
  selectedScopes.value = ['applications:read', 'events:read']
  name.value = '我的 MCP 客户端'
  days.value = '90'
  if (store.user.value) void load()
}, { immediate: true })

onActivated(() => { active = true; void load() })
function clearCredentials() {
  active = false
  revision++
  credentialGeneration++
  issuedToken.value = ''
  loading.value = false
  error.value = ''
  message.value = ''
}
onDeactivated(clearCredentials)
onBeforeUnmount(clearCredentials)
</script>

<template>
  <section class="card mcp-settings" :aria-busy="busy || loading">
    <div class="endpoint-row">
      <div>
        <span class="muted">MCP 服务地址</span>
        <code>{{ endpoint }}</code>
      </div>
      <button type="button" class="secondary icon-button" title="复制 MCP 地址" aria-label="复制 MCP 地址" @click="copy(endpoint, '地址')">
        <AppIcon name="copy" :size="15" />
      </button>
    </div>
    <p class="muted">可在同一网络环境下的 Codex、Claude 等支持 HTTP MCP 的客户端中连接此地址。每个令牌仅能访问当前账户。</p>

    <p v-if="error" class="danger" role="alert">{{ error }}</p>
    <p v-if="message" class="success" role="status">{{ message }}</p>

    <form v-if="store.user.value" class="token-form" @submit.prevent="create">
      <div class="form-fields">
        <label>
          <span>令牌名称</span>
          <input v-model="name" maxlength="80" required :disabled="busy" autocomplete="off" />
        </label>
        <label>
          <span>有效期</span>
          <BaseSelect v-model="days" :options="expiryOptions" :disabled="busy" aria-label="令牌有效期" />
        </label>
      </div>
      <fieldset :disabled="busy">
        <legend>访问权限</legend>
        <div class="scope-options">
          <label v-for="permission in permissions" :key="permission.value" :class="{ locked: isScopeLocked(permission.value) }">
            <input
              type="checkbox"
              :checked="selectedScopes.includes(permission.value)"
              :disabled="busy || isScopeLocked(permission.value)"
              @change="toggleScope(permission.value, ($event.target as HTMLInputElement).checked)"
            />
            <span>{{ permission.label }}</span>
          </label>
        </div>
        <small>勾选“修改”权限时会自动包含对应的“读取”权限。</small>
      </fieldset>
      <button type="submit" class="primary-action" :disabled="busy || !selectedScopes.length || !name.trim()">
        <AppIcon name="key" :size="15" />
        <span>{{ busy ? '处理中…' : '创建访问令牌' }}</span>
      </button>
    </form>

    <div v-if="issuedToken" class="issued-token">
      <strong>完整令牌仅显示这一次</strong>
      <p class="muted">请仅保存在你信任的设备上。离开或刷新此页面后无法再次查看。</p>
      <label>
        <span>个人访问令牌</span>
        <textarea :value="issuedToken" rows="2" readonly spellcheck="false" @focus="($event.target as HTMLTextAreaElement).select()" />
      </label>
      <div class="token-actions">
        <button type="button" class="secondary" @click="copy(issuedToken, '令牌')"><AppIcon name="copy" :size="14" /><span>复制令牌</span></button>
        <button type="button" class="primary-action" @click="copy(config, '客户端配置')"><span>复制配置片段</span></button>
        <button type="button" class="secondary" @click="issuedToken = ''; message = ''">我已保存</button>
      </div>
    </div>

    <details class="connection-help">
      <summary>查看客户端连接配置示例（以 Codex 为例）</summary>
      <ol>
        <li>创建令牌后，点击“复制配置片段”。</li>
        <li>在 Codex 的 MCP 设置中打开 <code>config.toml</code>，合并该段配置并重启客户端。</li>
        <li>若已存在 <code>[mcp_servers.careerflow]</code>，替换原配置即可。配置中包含个人令牌，请勿分享给他人。</li>
      </ol>
      <pre>{{ config }}</pre>
    </details>

    <div class="list-block">
      <div class="list-heading">
        <h3>已创建的访问令牌</h3>
        <button type="button" class="secondary icon-button" :disabled="loading || busy" title="刷新令牌列表" aria-label="刷新令牌列表" @click="load">
          <AppIcon name="refresh" :size="15" />
        </button>
      </div>
      <p v-if="loading && !items.length" class="muted" role="status">正在加载…</p>
      <p v-else-if="!items.length" class="muted">尚未创建访问令牌。</p>
      <ul v-else class="token-list">
        <li v-for="token in items" :key="token.id">
          <div class="token-info">
            <div class="token-name">
              <strong>{{ token.name }}</strong>
              <span :class="['status-tag', { inactive: tokenStatus(token) !== '有效' }]">{{ tokenStatus(token) }}</span>
            </div>
            <code>{{ token.prefix }}…</code>
            <p>{{ token.scopes.map(scopeLabel).join(' · ') }}</p>
            <small>到期 {{ date(token.expiresAt) }} · 最近使用 {{ date(token.lastUsedAt) }}</small>
          </div>
          <button v-if="!token.revokedAt" type="button" class="secondary revoke-btn" :disabled="busy" @click="revoke(token)">
            <AppIcon name="ban" :size="14" />
            <span>撤销</span>
          </button>
        </li>
      </ul>
    </div>

    <details v-if="audit.length" class="audit">
      <summary>最近调用记录（{{ audit.length }}）</summary>
      <ul>
        <li v-for="(entry, index) in audit" :key="index">
          <div>
            <strong>{{ toolLabels[entry.tool] || entry.tool }}</strong>
            <small>{{ entry.tokenName }} · {{ date(entry.createdAt) }}</small>
          </div>
          <span>{{ entry.outcome === 'success' ? '成功' : entry.outcome === 'failed' ? '失败' : '处理中' }}</span>
        </li>
      </ul>
    </details>
  </section>
</template>

<style scoped>
.mcp-settings {
  display: grid;
  gap: 18px;
  min-width: 0;
}
.mcp-settings p {
  margin: 0;
}
.muted,
.mcp-settings small {
  color: var(--color-muted-foreground);
  font-size: 13px;
  line-height: 1.55;
}
.endpoint-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.endpoint-row > div {
  display: grid;
  gap: 4px;
  min-width: 0;
}
.endpoint-row code {
  overflow-wrap: anywhere;
  font-size: 13px;
  color: var(--color-foreground);
  font-family: var(--font-mono);
}
.token-form {
  display: grid;
  max-width: 680px;
  gap: 14px;
}
.form-fields {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 160px;
  gap: 12px;
}
.token-form label,
.issued-token > label {
  display: grid;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-foreground);
}
.token-form fieldset {
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
}
.token-form legend {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-foreground);
  margin-bottom: 6px;
}
.scope-options {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 20px;
}
.scope-options label {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 34px;
  cursor: pointer;
  font-weight: 500;
}
.scope-options label.locked {
  color: var(--color-muted-foreground);
}
.scope-options input {
  width: 16px;
  height: 16px;
  min-height: 16px;
  accent-color: var(--color-primary);
}
.token-form > button {
  justify-self: start;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.issued-token {
  display: grid;
  gap: 10px;
  padding: 16px;
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--color-primary) 7%, var(--color-card));
  border: 1px solid color-mix(in srgb, var(--color-primary) 28%, var(--color-border));
}
.issued-token textarea {
  font: 13px/1.6 var(--font-mono);
  resize: vertical;
  overflow-wrap: anywhere;
}
.token-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.token-actions button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.connection-help summary,
.audit summary {
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-primary);
}
.connection-help ol {
  margin: 10px 0;
  padding-left: 20px;
  font-size: 13px;
  color: var(--color-foreground);
  line-height: 1.75;
}
.connection-help pre {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  padding: 12px 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.65;
}
.list-block {
  display: grid;
  gap: 12px;
  padding-top: 16px;
  border-top: 1px solid var(--color-border);
}
.list-heading,
.token-list li,
.audit li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.list-heading h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 650;
}
.token-list,
.audit ul {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: 8px;
}
.token-list li {
  padding: 13px 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.token-info {
  display: grid;
  gap: 4px;
  min-width: 0;
}
.token-name {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.token-name strong {
  overflow-wrap: anywhere;
  font-size: 14px;
  color: var(--color-foreground);
}
.token-info code,
.token-info p,
.token-info small {
  font-size: 12px;
  color: var(--color-muted-foreground);
}
.status-tag {
  font-size: 11px;
  font-weight: 600;
  color: var(--color-success);
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--color-success) 28%, var(--color-border));
  background: color-mix(in srgb, var(--color-success) 10%, var(--color-card));
}
.status-tag.inactive {
  color: var(--color-muted-foreground);
  border-color: var(--color-border);
  background: var(--color-card);
}
.revoke-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: none;
}
.audit li {
  padding: 8px 0;
  border-top: 1px solid var(--color-border);
  font-size: 12px;
}
.audit li:first-child {
  border-top: 0;
}
.audit li > div {
  display: grid;
  gap: 2px;
}
.audit li > span {
  color: var(--color-muted-foreground);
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
@media (max-width: 560px) {
  .form-fields {
    grid-template-columns: 1fr;
  }
  .token-list li {
    align-items: flex-start;
  }
}
</style>
