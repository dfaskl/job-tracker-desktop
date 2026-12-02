<script setup lang="ts">
import WorkspaceSkeleton from './WorkspaceSkeleton.vue'
import AppIcon from './AppIcon.vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import BaseSelect from './BaseSelect.vue'
import { jsonFetch } from './api'
import type { BusinessData } from './jobTrackerStore'
import { exportRawBusinessData, exportReadableBusinessData } from './businessDataExport'
import { formatShanghaiDateTime } from './shanghaiTime'
import { confirmDialog, promptDialog } from './modalDialogs'

type AdminStatus = { enabled: boolean; requested: boolean; sandboxEnabled: boolean; message: string }
type Summary = { totalUsers: number; enabledUsers: number; totalApplications: number; registrationOpen: boolean; registrationCodeEnabled: boolean; registrationCode: string; adminEmailConfigured: boolean }
type User = { id: string; email: string; displayName: string; avatar: string; isAdmin: boolean; disabled: boolean; disabledAt: string; createdAt: string; lastActiveAt: string; applicationCount: number; eventCount: number; hasApiKey: boolean; hasMailAccount: boolean; hasResume: boolean; groupId: string; groupName: string }
type InterviewGroup = { id: string; name: string; memberCount: number }
type Audit = { id: string; action: string; targetEmail: string; createdAt: string }
type ApplicationDetail = { id: string; company: string; position: string; stage: string; status: string; appliedDate: string; city: string; channel: string; flow: { at: string; title: string }[] }
type UserDetails = { user: { id: string; email: string }; applications: ApplicationDetail[]; totalApplications: number; truncated: boolean }
type UserBusinessData = { user: { id: string; email: string }; data: BusinessData }
type Overview = { currentUser: { id: string; email: string }; summary: Summary; groups: InterviewGroup[]; users: User[]; usersTruncated: boolean; audit: Audit[] }

const status = ref<AdminStatus | null>(null)
const overview = ref<Overview | null>(null)
const selected = ref<User | null>(null)
const detail = ref<UserDetails | null>(null)
const query = ref('')
const stateFilter = ref('all')
const sortMode = ref('created-old')
const loading = ref(false)
const busyUser = ref('')
const error = ref('')
const message = ref('')
const openActionMenuId = ref('')
const registrationCode = ref('')
const currentTime = ref(Date.now())
let relativeClockTimer: number | undefined
const registrationCodeJustSaved = ref(false)
const registrationCodeDirty = ref(false)
const adminView = ref<'overview' | 'audit'>('overview')
const auditPage = ref(1)
const auditPageSize = 10
const newGroupName = ref('')
const editingNameId = ref('')
const displayNameDraft = ref('')
const displayNameError = ref('')

const actionLabels: Record<string, string> = {
  'disable-user': '停用账号',
  'enable-user': '启用账号',
  'delete-user': '删除账号',
  'open-registration': '开放注册',
  'close-registration': '关闭注册',
  'set-registration-code': '设置注册码',
  'clear-registration-code': '清除注册码',
  'view-user-details': '查看用户详情',
  'revoke-sessions': '撤销登录会话',
  'update-display-name': '修改用户昵称',
  'create-interview-group': '创建协作小组',
  'delete-interview-group': '删除协作小组',
  'assign-interview-group': '分配协作小组',
  'remove-interview-group': '移出协作小组',
  'migrate-completed-ranges': '迁移旧时间段日程',
  'export-user-data': '导出用户数据'
}

const users = computed(() => overview.value?.users || [])
const filteredUsers = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  const result = users.value.filter(user => (
    !keyword
    || user.email.toLowerCase().includes(keyword)
    || (user.displayName || '').toLowerCase().includes(keyword)
  ) && (
    stateFilter.value === 'all'
    || (stateFilter.value === 'admin' && user.isAdmin)
    || (stateFilter.value === 'enabled' && !user.disabled)
    || (stateFilter.value === 'disabled' && user.disabled)
  ))
  const email = (user: User) => user.email.toLowerCase()
  const domain = (user: User) => email(user).split('@')[1] || ''
  const created = (user: User) => { const time = Date.parse(user.createdAt); return Number.isFinite(time) ? time : 0 }
  return [...result].sort((a, b) => {
    if (sortMode.value === 'email-domain') return domain(a).localeCompare(domain(b), 'zh-CN') || email(a).localeCompare(email(b), 'zh-CN')
    if (sortMode.value === 'created-new') return created(b) - created(a) || email(a).localeCompare(email(b), 'zh-CN')
    if (sortMode.value === 'created-old') {
      const aTime = created(a)
      const bTime = created(b)
      return (!aTime ? 1 : !bTime ? -1 : aTime - bTime) || email(a).localeCompare(email(b), 'zh-CN')
    }
    return Number(!a.groupId) - Number(!b.groupId) || String(a.groupName || '').localeCompare(String(b.groupName || ''), 'zh-CN') || email(a).localeCompare(email(b), 'zh-CN')
  })
})

const totalEvents = computed(() => users.value.reduce((sum, user) => sum + user.eventCount, 0))
const recentUsers = computed(() => {
  const edge = currentTime.value - 30 * 86400000
  return users.value.filter(user => Date.parse(user.lastActiveAt) > edge).length
})
const emptyDataUsers = computed(() => users.value.filter(user => !user.applicationCount && !user.eventCount).length)

function missingUserSetup(user: User) {
  return [!user.hasApiKey ? 'API' : '', !user.hasMailAccount ? '邮箱' : '', !user.hasResume ? '简历' : ''].filter(Boolean)
}

const auditPages = computed(() => Math.max(1, Math.ceil((overview.value?.audit.length || 0) / auditPageSize)))
const pagedAudit = computed(() => {
  const items = overview.value?.audit || []
  const start = (Math.min(auditPage.value, auditPages.value) - 1) * auditPageSize
  return items.slice(start, start + auditPageSize)
})

function onGlobalPointerDown(event: PointerEvent) {
  if (!openActionMenuId.value) return
  const target = event.target as HTMLElement | null
  if (!target?.closest('.row-menu-wrap')) openActionMenuId.value = ''
}

function onGlobalKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (openActionMenuId.value) {
    openActionMenuId.value = ''
    return
  }
  if (selected.value) {
    selected.value = null
  }
}

onMounted(() => {
  relativeClockTimer = window.setInterval(() => { currentTime.value = Date.now() }, 60_000)
  document.addEventListener('pointerdown', onGlobalPointerDown)
  window.addEventListener('keydown', onGlobalKeydown)
  void checkStatus()
})
onBeforeUnmount(() => {
  if (relativeClockTimer !== undefined) window.clearInterval(relativeClockTimer)
  document.removeEventListener('pointerdown', onGlobalPointerDown)
  window.removeEventListener('keydown', onGlobalKeydown)
})

async function requestJson(url: string, init?: RequestInit) {
  const { response, body } = await jsonFetch<Record<string, any>>(url, { cache: 'no-store', ...init })
  if (!response.ok) throw new Error(body.message || '操作失败')
  return body
}

async function checkStatus() {
  loading.value = true
  error.value = ''
  try {
    status.value = await requestJson('/api/poc/admin-sandbox/status') as AdminStatus
    if (status.value.enabled) await loadOverview()
  } catch (cause) {
    error.value = failure(cause, '管理员服务检查失败')
  } finally {
    loading.value = false
  }
}

async function loadOverview() {
  overview.value = await requestJson('/api/poc/admin-sandbox/overview') as Overview
  if (!registrationCodeDirty.value) {
    registrationCode.value = overview.value.summary.registrationCode || ''
    registrationCodeJustSaved.value = !!registrationCode.value
  }
  auditPage.value = Math.min(auditPage.value, Math.max(1, Math.ceil(overview.value.audit.length / auditPageSize)))
}

async function refresh() {
  loading.value = true
  error.value = ''
  message.value = ''
  try {
    await loadOverview()
    message.value = '管理员数据已刷新'
  } catch (cause) {
    error.value = failure(cause, '刷新失败')
  } finally {
    loading.value = false
  }
}

async function toggleRegistration(event: Event) {
  if (!overview.value) return
  const input = event.target as HTMLInputElement
  const enabled = !overview.value.summary.registrationOpen
  const confirmed = await confirmDialog(
    enabled ? '开放后允许新用户注册账号。确认继续吗？' : '关闭后将暂停所有新用户注册，已有账号不受影响。确认关闭吗？',
    { title: enabled ? '开放新用户注册' : '关闭新用户注册', confirmText: enabled ? '开放注册' : '关闭注册', tone: enabled ? 'neutral' : 'warning' }
  )
  if (!confirmed) {
    input.checked = overview.value.summary.registrationOpen
    return
  }
  loading.value = true
  error.value = ''
  message.value = ''
  try {
    await requestJson('/api/poc/admin-sandbox/settings/registration', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled })
    })
    await loadOverview()
    message.value = enabled ? '注册入口已开放' : '注册入口已关闭'
  } catch (cause) {
    input.checked = overview.value.summary.registrationOpen
    error.value = failure(cause, '修改注册状态失败')
  } finally {
    loading.value = false
  }
}

async function saveRegistrationCode() {
  const code = registrationCode.value.trim()
  if (code.length < 4) { error.value = '注册码至少需要 4 位'; return }
  loading.value = true
  error.value = ''
  message.value = ''
  try {
    await requestJson('/api/poc/admin-sandbox/settings/registration-code', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, clear: false })
    })
    registrationCode.value = code
    registrationCodeJustSaved.value = true
    registrationCodeDirty.value = false
    await loadOverview()
    message.value = '注册码已更新'
  } catch (cause) {
    error.value = failure(cause, '更新注册码失败')
  } finally {
    loading.value = false
  }
}

async function clearRegistrationCode() {
  if (!await confirmDialog('清除后，新用户注册将不再要求注册码。确认继续吗？', { title: '清除注册码', confirmText: '清除', tone: 'warning' })) return
  loading.value = true
  error.value = ''
  message.value = ''
  try {
    await requestJson('/api/poc/admin-sandbox/settings/registration-code', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clear: true })
    })
    registrationCode.value = ''
    registrationCodeJustSaved.value = false
    registrationCodeDirty.value = false
    await loadOverview()
    message.value = '注册码已清除'
  } catch (cause) {
    error.value = failure(cause, '清除注册码失败')
  } finally {
    loading.value = false
  }
}

async function openDetails(user: User) {
  openActionMenuId.value = ''
  selected.value = user
  detail.value = null
  busyUser.value = user.id
  error.value = ''
  try {
    detail.value = await requestJson(`/api/poc/admin-sandbox/users/${user.id}/details`) as UserDetails
    await loadOverview()
  } catch (cause) {
    selected.value = null
    error.value = failure(cause, '读取用户详情失败')
  } finally {
    busyUser.value = ''
  }
}

async function setDisabled(user: User) {
  openActionMenuId.value = ''
  const nextDisabled = !user.disabled
  const confirmed = await confirmDialog(
    nextDisabled
      ? `停用 ${user.email} 后会立即撤销其全部登录会话，该用户将无法登录。确认停用吗？`
      : `确认重新启用 ${user.email} 吗？`,
    { title: nextDisabled ? '停用账号' : '启用账号', confirmText: nextDisabled ? '确认停用' : '确认启用', tone: nextDisabled ? 'danger' : 'neutral' }
  )
  if (!confirmed) return
  busyUser.value = user.id
  error.value = ''
  message.value = ''
  try {
    await requestJson(`/api/poc/admin-sandbox/users/${user.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ disabled: nextDisabled })
    })
    await loadOverview()
    message.value = nextDisabled ? '账号已停用并撤销会话' : '账号已启用'
  } catch (cause) {
    error.value = failure(cause, '修改账号状态失败')
  } finally {
    busyUser.value = ''
  }
}

async function revokeSessions(user: User) {
  openActionMenuId.value = ''
  if (!await confirmDialog(`确认让 ${user.email} 的所有设备重新登录吗？`, { title: '撤销登录会话', confirmText: '撤销会话', tone: 'warning' })) return
  busyUser.value = user.id
  error.value = ''
  message.value = ''
  try {
    const result = await requestJson(`/api/poc/admin-sandbox/users/${user.id}/sessions/revoke`, { method: 'PATCH' })
    await loadOverview()
    message.value = `已撤销 ${Number(result.revoked || 0)} 个登录会话`
  } catch (cause) {
    error.value = failure(cause, '撤销会话失败')
  } finally {
    busyUser.value = ''
  }
}

async function downloadUserData(user: User, format: 'raw' | 'readable') {
  openActionMenuId.value = ''
  busyUser.value = user.id
  error.value = ''
  message.value = ''
  try {
    const result = await requestJson(`/api/poc/admin-sandbox/users/${user.id}/data`) as UserBusinessData
    const exportUser = { email: user.email, displayName: user.displayName }
    if (format === 'raw') exportRawBusinessData(result.data, exportUser)
    else await exportReadableBusinessData(result.data, exportUser)
    message.value = `已导出 ${user.displayName || user.email} 的${format === 'raw' ? '原始 JSON' : '规范 Excel'}`
    await loadOverview()
  } catch (cause) {
    error.value = failure(cause, '导出用户数据失败')
  } finally {
    busyUser.value = ''
  }
}

async function beginDisplayNameEdit(user: User) {
  editingNameId.value = user.id
  displayNameDraft.value = user.displayName || user.email.split('@')[0] || ''
  displayNameError.value = ''
  await nextTick()
  document.getElementById('display-name-' + user.id)?.focus()
}
function cancelDisplayNameEdit() { editingNameId.value = ''; displayNameDraft.value = ''; displayNameError.value = '' }

async function saveDisplayName(user: User) {
  const displayName = displayNameDraft.value.trim().replace(/\s+/g, ' ')
  if (!displayName || displayName.length > 32) { displayNameError.value = '请输入 1–32 个字符'; return }
  busyUser.value = user.id
  displayNameError.value = ''
  error.value = ''
  message.value = ''
  try {
    await requestJson(`/api/poc/admin-sandbox/users/${user.id}/display-name`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName })
    })
    await loadOverview()
    cancelDisplayNameEdit()
    message.value = `已将昵称修改为 ${displayName}`
  } catch (cause) {
    displayNameError.value = failure(cause, '修改昵称失败')
  } finally {
    busyUser.value = ''
  }
}

async function createGroup() {
  const name = newGroupName.value.trim()
  if (!name) { error.value = '请输入小组名称'; return }
  busyUser.value = 'group'
  error.value = ''
  message.value = ''
  try {
    await requestJson('/api/poc/admin-sandbox/groups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    })
    newGroupName.value = ''
    await loadOverview()
    message.value = '协作小组已创建'
  } catch (cause) {
    error.value = failure(cause, '创建小组失败')
  } finally {
    busyUser.value = ''
  }
}

async function deleteGroup(group: InterviewGroup) {
  if (!await confirmDialog(`删除“${group.name}”后，${group.memberCount} 名成员将变为未分组，日程数据不会删除。确认继续吗？`, { title: '删除协作小组', confirmText: '删除', tone: 'danger' })) return
  busyUser.value = 'group:' + group.id
  error.value = ''
  message.value = ''
  try {
    await requestJson(`/api/poc/admin-sandbox/groups/${group.id}`, { method: 'DELETE' })
    await loadOverview()
    message.value = '协作小组已删除'
  } catch (cause) {
    error.value = failure(cause, '删除小组失败')
  } finally {
    busyUser.value = ''
  }
}

async function assignGroup(user: User, value: string) {
  if (value === user.groupId) return
  busyUser.value = user.id
  error.value = ''
  message.value = ''
  try {
    await requestJson(`/api/poc/admin-sandbox/users/${user.id}/group`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupId: value ? Number(value) : null })
    })
    await loadOverview()
    message.value = value ? '用户已加入协作小组' : '用户已移出协作小组'
  } catch (cause) {
    error.value = failure(cause, '分配小组失败')
  } finally {
    busyUser.value = ''
  }
}
function assignGroupFromEvent(user: User, event: Event) { void assignGroup(user, (event.target as HTMLSelectElement).value) }

async function deleteUser(user: User) {
  openActionMenuId.value = ''
  const confirmEmail = await promptDialog(`删除后无法恢复。请输入 ${user.email} 确认：`, {
    title: '删除用户及其数据',
    label: '输入用户邮箱以确认',
    tone: 'danger',
    confirmText: '确认删除'
  })
  if (confirmEmail === null) return
  busyUser.value = user.id
  error.value = ''
  message.value = ''
  try {
    await requestJson(`/api/poc/admin-sandbox/users/${user.id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmEmail })
    })
    if (selected.value?.id === user.id) { selected.value = null; detail.value = null }
    await loadOverview()
    message.value = '用户及其业务数据已删除'
  } catch (cause) {
    error.value = failure(cause, '删除用户失败')
  } finally {
    busyUser.value = ''
  }
}

function toggleRowMenu(userId: string) {
  openActionMenuId.value = openActionMenuId.value === userId ? '' : userId
}

function failure(cause: unknown, fallback: string) { return cause instanceof Error ? cause.message : fallback }
function formatDate(value: string) { return value ? formatShanghaiDateTime(value, {}, value) : '从未' }
function relativeDate(value: string) {
  if (!value) return '从未活跃'
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return value
  const elapsed = Math.max(0, currentTime.value - time)
  if (elapsed < 86400000) {
    const hours = Math.floor(elapsed / 3600000)
    return hours === 0 ? '刚刚在线' : `${hours} 小时前`
  }
  const days = Math.floor(elapsed / 86400000)
  return `${days} 天前`
}
</script>

<template>
  <section class="admin-shell">
    <div v-if="status && !status.enabled" class="card disabled-panel">
      <h2>管理员功能暂不可用</h2>
      <p>{{ status.message }}</p>
      <small>请检查数据库连接与管理权限配置。</small>
    </div>

    <template v-else-if="overview">
      <header class="admin-toolbar">
        <div class="admin-toolbar-left">
          <h1>管理后台</h1>
          <nav class="admin-subnav" aria-label="管理员页面">
            <button type="button" :class="{ active: adminView === 'overview' }" :aria-current="adminView === 'overview' ? 'page' : undefined" @click="adminView = 'overview'">控制台</button>
            <button type="button" :class="{ active: adminView === 'audit' }" :aria-current="adminView === 'audit' ? 'page' : undefined" @click="adminView = 'audit'; auditPage = 1">
              <span>操作审计</span>
              <span class="nav-count">{{ overview.audit.length }}</span>
            </button>
          </nav>
        </div>
        <button type="button" class="secondary refresh-btn" :disabled="loading" :aria-label="loading ? '正在刷新管理员数据' : '刷新管理员数据'" @click="refresh">
          <AppIcon name="refresh" :size="15" />
          <span>{{ loading ? '刷新中…' : '刷新数据' }}</span>
        </button>
      </header>

      <div v-if="adminView === 'overview'" class="admin-grid">
        <aside class="overview-column">
          <div class="summary-grid">
            <article class="metric-card">
              <span>总用户数</span>
              <strong>{{ overview.summary.totalUsers }}</strong>
              <small>近 30 天活跃 {{ recentUsers }} 人</small>
            </article>
            <article class="metric-card">
              <span>投递总数</span>
              <strong>{{ overview.summary.totalApplications }}</strong>
              <small>累计 {{ totalEvents }} 项日程</small>
            </article>
          </div>

          <section class="panel control-card">
            <div class="panel-head">
              <h2>注册与系统状态</h2>
              <span class="status-pill" :class="overview.summary.registrationOpen ? 'is-ok' : 'is-warn'">
                {{ overview.summary.registrationOpen ? '允许注册' : '已关闭注册' }}
              </span>
            </div>

            <div class="registration-row">
              <div>
                <strong>开放新用户注册</strong>
                <small>{{ overview.summary.registrationCodeEnabled ? '当前需验证注册码' : '当前无需注册码' }}</small>
              </div>
              <label class="switch-control">
                <input
                  type="checkbox"
                  role="switch"
                  :checked="overview.summary.registrationOpen"
                  :disabled="loading"
                  :aria-label="overview.summary.registrationOpen ? '关闭新用户注册' : '开放新用户注册'"
                  @change="toggleRegistration"
                >
                <span aria-hidden="true"></span>
              </label>
            </div>

            <div class="registration-code" :class="{ 'registration-code-disabled': !overview.summary.registrationOpen }" :aria-disabled="!overview.summary.registrationOpen">
              <label for="admin-registration-code">注册邀请码</label>
              <div class="registration-code-row">
                <input
                  id="admin-registration-code"
                  v-model="registrationCode"
                  :class="{ 'saved-code': registrationCodeJustSaved }"
                  type="text"
                  minlength="4"
                  maxlength="128"
                  autocomplete="off"
                  :disabled="loading || !overview.summary.registrationOpen"
                  :placeholder="overview.summary.registrationCodeEnabled ? '输入新注册码以更新' : '输入 4–128 位注册码'"
                  @input="registrationCodeJustSaved = false; registrationCodeDirty = true"
                />
                <button type="button" class="primary-action" :disabled="loading || !overview.summary.registrationOpen || registrationCode.trim().length < 4" @click="saveRegistrationCode">设置</button>
                <button v-if="overview.summary.registrationCodeEnabled" type="button" class="secondary" :disabled="loading || !overview.summary.registrationOpen" @click="clearRegistrationCode">清除</button>
              </div>
            </div>

            <div class="health-grid">
              <div><i class="dot ok"></i><span>数据库</span><b>正常</b></div>
              <div><i :class="['dot', status?.sandboxEnabled ? 'ok' : 'warn']"></i><span>数据写入</span><b>{{ status?.sandboxEnabled ? '正常' : '受限' }}</b></div>
              <div><i :class="['dot', overview.summary.adminEmailConfigured ? 'ok' : 'warn']"></i><span>管理员配置</span><b>{{ overview.summary.adminEmailConfigured ? '完整' : '待配置' }}</b></div>
              <div><i :class="['dot', emptyDataUsers ? 'warn' : 'ok']"></i><span>暂无数据账号</span><b>{{ emptyDataUsers }} 个</b></div>
            </div>
          </section>

          <section class="panel group-manager-card">
            <div class="panel-head-stack">
              <h2>面试协作小组</h2>
              <p>同组成员会在首页共享一条日程时间轴。</p>
            </div>
            <div class="group-create">
              <input v-model="newGroupName" maxlength="40" placeholder="输入小组名称，如：后端冲刺组" aria-label="新建协作小组名称" @keyup.enter="createGroup" />
              <button type="button" class="secondary" :disabled="busyUser === 'group' || !newGroupName.trim()" @click="createGroup">新建</button>
            </div>
            <div v-if="overview.groups.length" class="group-list">
              <div v-for="group in overview.groups" :key="group.id" class="group-item">
                <b>{{ group.name }}</b>
                <small>{{ group.memberCount }} 人</small>
                <button type="button" class="danger-icon icon-button" :disabled="busyUser === 'group:' + group.id" :aria-label="'删除小组 ' + group.name" :title="'删除小组 ' + group.name" @click="deleteGroup(group)">
                  <AppIcon name="trash" :size="14" />
                </button>
              </div>
            </div>
            <p v-else class="hint">暂无小组，可先新建再为用户分配。</p>
          </section>
        </aside>

        <div class="users-column">
          <section class="panel users-card">
            <div class="panel-head">
              <h2>用户列表</h2>
              <small class="count-meta">显示 {{ filteredUsers.length }} / {{ overview.summary.totalUsers }}</small>
            </div>

            <div class="user-tools">
              <input v-model="query" type="search" aria-label="搜索用户昵称或邮箱" placeholder="搜索昵称或邮箱…" />
              <BaseSelect v-model="stateFilter" aria-label="筛选用户状态" :options="[{ value: 'all', label: '全部状态' }, { value: 'enabled', label: '正常' }, { value: 'disabled', label: '已停用' }, { value: 'admin', label: '管理员' }]" />
              <BaseSelect v-model="sortMode" class="sort-select" aria-label="选择用户排序方式" :options="[{ value: 'group', label: '按小组划分' }, { value: 'email-domain', label: '按邮箱域名' }, { value: 'created-new', label: '注册时间：新到旧' }, { value: 'created-old', label: '注册时间：旧到新' }]" />
            </div>

            <p v-if="overview.usersTruncated" class="hint">列表仅展示前 500 个账号。</p>

            <div class="user-table-wrap">
              <table class="user-table">
                <thead>
                  <tr>
                    <th scope="col" class="col-account">账号</th>
                    <th scope="col" class="col-group">协作小组</th>
                    <th scope="col" class="col-data">数据与配置</th>
                    <th scope="col" class="col-active">最近在线</th>
                    <th scope="col" class="col-actions">操作</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="user in filteredUsers" :key="user.id" class="user-table-row" :class="{ disabled: user.disabled }">
                    <td class="cell-account">
                      <div class="account-flex">
                        <span class="avatar">
                          <img v-if="user.avatar" :src="user.avatar" alt="">
                          <span v-else aria-hidden="true">{{ (user.displayName || user.email).slice(0, 1).toUpperCase() }}</span>
                        </span>
                        <div class="account-copy">
                          <div v-if="editingNameId === user.id" class="display-name-editor">
                            <input
                              :id="'display-name-' + user.id"
                              v-model="displayNameDraft"
                              maxlength="32"
                              autocomplete="nickname"
                              :aria-invalid="Boolean(displayNameError)"
                              :aria-describedby="displayNameError ? 'display-name-error-' + user.id : undefined"
                              aria-label="用户昵称"
                              @keyup.enter="saveDisplayName(user)"
                              @keyup.esc="cancelDisplayNameEdit"
                            />
                            <button type="button" class="secondary icon-button tiny-btn" :disabled="busyUser === user.id" aria-label="保存昵称" title="保存昵称" @click="saveDisplayName(user)">
                              <AppIcon name="check" :size="14" />
                            </button>
                            <button type="button" class="secondary icon-button tiny-btn" :disabled="busyUser === user.id" aria-label="取消修改昵称" title="取消" @click="cancelDisplayNameEdit">
                              <AppIcon name="close" :size="14" />
                            </button>
                            <small v-if="displayNameError" :id="'display-name-error-' + user.id" class="field-error" role="alert">{{ displayNameError }}</small>
                          </div>
                          <div v-else class="identity-heading">
                            <strong :title="user.displayName || user.email">{{ user.displayName || user.email.split('@')[0] }}</strong>
                            <span class="user-status" :class="user.isAdmin ? 'admin' : user.disabled ? 'disabled' : 'enabled'">
                              {{ user.isAdmin ? '管理员' : user.disabled ? '已停用' : '正常' }}
                            </span>
                            <button type="button" class="edit-name-button icon-button" :disabled="busyUser === user.id" :aria-label="'修改 ' + (user.displayName || user.email) + ' 的昵称'" title="修改昵称" @click="beginDisplayNameEdit(user)">
                              <AppIcon name="edit" :size="13" />
                            </button>
                          </div>
                          <small class="user-email" :title="`${user.email} · 注册于 ${formatDate(user.createdAt)}`">{{ user.email }}</small>
                        </div>
                      </div>
                    </td>

                    <td class="cell-group">
                      <select
                        class="table-group-select"
                        :value="user.groupId || ''"
                        :disabled="busyUser === user.id"
                        :aria-label="'设置 ' + user.email + ' 的协作小组'"
                        @change="assignGroupFromEvent(user, $event)"
                      >
                        <option value="">未分组</option>
                        <option v-for="group in overview.groups" :key="group.id" :value="group.id">{{ group.name }}</option>
                      </select>
                    </td>

                    <td class="cell-data">
                      <div class="data-counts">
                        <span><b>{{ user.applicationCount }}</b> 投递</span>
                        <span><b>{{ user.eventCount }}</b> 日程</span>
                      </div>
                      <div v-if="missingUserSetup(user).length" class="missing-chips">
                        <span v-for="item in missingUserSetup(user)" :key="item">缺{{ item }}</span>
                      </div>
                      <span v-else class="config-complete">配置完整</span>
                    </td>

                    <td class="cell-active">
                      <span class="last-active" :title="'最后活跃：' + formatDate(user.lastActiveAt)">{{ relativeDate(user.lastActiveAt) }}</span>
                      <small class="registered-at">注册 {{ formatDate(user.createdAt).split(' ')[0] }}</small>
                    </td>

                    <td class="cell-actions">
                      <div class="row-actions">
                        <button type="button" class="secondary detail-btn" :disabled="busyUser === user.id" @click="openDetails(user)">详情</button>
                        <div class="row-menu-wrap">
                          <button
                            type="button"
                            class="secondary icon-button menu-trigger"
                            :disabled="busyUser === user.id"
                            :aria-expanded="openActionMenuId === user.id"
                            :aria-label="`更多操作：${user.displayName || user.email}`"
                            title="更多操作"
                            @click="toggleRowMenu(user.id)"
                          >
                            <AppIcon name="more-horizontal" :size="15" />
                          </button>
                          <div v-if="openActionMenuId === user.id" class="row-menu" role="menu">
                            <button type="button" role="menuitem" @click="downloadUserData(user, 'raw')">
                              <AppIcon name="database" :size="14" />
                              <span>导出原始 JSON</span>
                            </button>
                            <button type="button" role="menuitem" @click="downloadUserData(user, 'readable')">
                              <AppIcon name="file-spreadsheet" :size="14" />
                              <span>导出规范 Excel</span>
                            </button>
                            <template v-if="!user.isAdmin">
                              <hr />
                              <button type="button" role="menuitem" @click="revokeSessions(user)">
                                <AppIcon name="logout" :size="14" />
                                <span>撤销全部会话</span>
                              </button>
                              <button type="button" role="menuitem" @click="setDisabled(user)">
                                <AppIcon name="power" :size="14" />
                                <span>{{ user.disabled ? '启用该账号' : '停用该账号' }}</span>
                              </button>
                              <button type="button" role="menuitem" class="danger-item" @click="deleteUser(user)">
                                <AppIcon name="trash" :size="14" />
                                <span>删除账号与数据</span>
                              </button>
                            </template>
                          </div>
                        </div>
                      </div>
                    </td>
                  </tr>
                  <tr v-if="!filteredUsers.length">
                    <td colspan="5" class="empty">没有符合条件的用户</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>

      <section v-else class="panel audit-page">
        <div class="panel-head">
          <h2>操作审计</h2>
          <small class="count-meta">共 {{ overview.audit.length }} 条记录</small>
        </div>
        <div class="audit-scroll">
          <div v-for="item in pagedAudit" :key="item.id" class="audit-row">
            <i aria-hidden="true"></i>
            <span class="audit-copy">
              <b>{{ actionLabels[item.action] || item.action }}</b>
              <small>{{ item.targetEmail || '系统设置' }}</small>
            </span>
            <time>{{ formatDate(item.createdAt) }}</time>
          </div>
          <p v-if="!overview.audit.length" class="empty">暂无管理操作记录</p>
        </div>
        <div v-if="overview.audit.length" class="audit-pagination">
          <button type="button" class="secondary" :disabled="auditPage <= 1" @click="auditPage--">上一页</button>
          <span>第 {{ auditPage }} / {{ auditPages }} 页 · 共 {{ overview.audit.length }} 条</span>
          <button type="button" class="secondary" :disabled="auditPage >= auditPages" @click="auditPage++">下一页</button>
        </div>
      </section>
    </template>

    <WorkspaceSkeleton v-else-if="loading" label="正在读取管理员数据" layout="columns" :count="2" />

    <p v-if="message" class="success" role="status">{{ message }}</p>
    <p v-if="error" class="danger" role="alert">{{ error }}</p>

    <Teleport to="body">
      <div v-if="selected" class="modal-backdrop" @click.self="selected = null">
        <section class="detail-modal" role="dialog" aria-modal="true" aria-labelledby="admin-user-detail-title">
          <button type="button" class="modal-close icon-button" aria-label="关闭用户详情" title="关闭" @click="selected = null">
            <AppIcon name="close" :size="16" />
          </button>
          <header>
            <div class="avatar large">
              <img v-if="selected.avatar" :src="selected.avatar" alt="">
              <span v-else aria-hidden="true">{{ (selected.displayName || selected.email).slice(0, 1).toUpperCase() }}</span>
            </div>
            <div>
              <h2 id="admin-user-detail-title">{{ selected.displayName || selected.email.split('@')[0] }}</h2>
              <p>{{ selected.email }} · {{ selected.applicationCount }} 条投递 · {{ selected.eventCount }} 项日程 · API Key {{ selected.hasApiKey ? '已配置' : '未配置' }}</p>
            </div>
          </header>
          <div v-if="!detail" class="loading-panel">正在读取详情…</div>
          <div v-else class="detail-scroll">
            <p v-if="detail.truncated" class="hint">共 {{ detail.totalApplications }} 条投递，当前展示前 500 条。</p>
            <article v-for="application in detail.applications" :key="application.id" class="detail-app-card">
              <div class="detail-app-head">
                <strong>{{ application.company || '未填写公司' }} · {{ application.position || '未填写岗位' }}</strong>
                <span>{{ application.stage || '—' }} / {{ application.status || '—' }} · {{ application.city || '地点未填' }} · {{ application.channel || '渠道未填' }}</span>
              </div>
              <ol v-if="application.flow.length">
                <li v-for="step in application.flow" :key="step.at + step.title">
                  <time>{{ step.at || '时间未知' }}</time>
                  <span>{{ step.title }}</span>
                </li>
              </ol>
            </article>
            <p v-if="!detail.applications.length" class="empty">该用户暂无投递记录</p>
          </div>
        </section>
      </div>
    </Teleport>
  </section>
</template>

<style scoped>
.admin-shell {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-height: 100%;
  padding: var(--space-lg) 0 var(--space-xl);
}
.disabled-panel {
  display: grid;
  gap: 8px;
  max-width: 520px;
  margin: 40px auto;
  padding: 28px;
  text-align: center;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-card);
}
.disabled-panel h2,
.disabled-panel p {
  margin: 0;
}
.disabled-panel p,
.disabled-panel small {
  color: var(--color-muted-foreground);
}

.admin-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}
.admin-toolbar-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 16px;
}
.admin-toolbar h1 {
  margin: 0;
  font-size: 20px;
  font-weight: 650;
  letter-spacing: -0.01em;
}
.admin-subnav {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-card);
}
.admin-subnav button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 5px 12px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  color: var(--color-muted-foreground);
  background: transparent;
  font-size: 13px;
  font-weight: 500;
}
.admin-subnav button:hover {
  color: var(--color-foreground);
  background: var(--color-surface-hover);
}
.admin-subnav button.active {
  color: var(--color-primary);
  background: var(--surface-selected);
  font-weight: 600;
}
.nav-count {
  display: inline-grid;
  min-width: 20px;
  height: 18px;
  place-items: center;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  background: var(--color-muted);
  color: var(--color-muted-foreground);
}
.admin-subnav button.active .nav-count {
  color: var(--color-primary);
  background: color-mix(in srgb, var(--color-primary) 14%, var(--color-card));
}
.refresh-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.admin-grid {
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
  align-items: start;
  gap: 16px;
}
.overview-column {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.users-column {
  min-width: 0;
}

.summary-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.metric-card {
  display: grid;
  gap: 4px;
  padding: 14px 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-card);
}
.metric-card span {
  font-size: 12px;
  color: var(--color-muted-foreground);
  font-weight: 500;
}
.metric-card strong {
  font-size: 24px;
  font-weight: 700;
  color: var(--color-foreground);
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}
.metric-card small {
  font-size: 11px;
  color: var(--color-muted-foreground);
}

.panel {
  display: grid;
  gap: 14px;
  min-width: 0;
  padding: 18px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-card);
}
.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.panel-head h2,
.panel-head-stack h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 650;
  color: var(--color-foreground);
}
.panel-head-stack {
  display: grid;
  gap: 3px;
}
.panel-head-stack p {
  margin: 0;
  font-size: 12px;
  color: var(--color-muted-foreground);
}
.count-meta {
  font-size: 12px;
  color: var(--color-muted-foreground);
  font-variant-numeric: tabular-nums;
}

.status-pill {
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  border: 1px solid transparent;
}
.status-pill.is-ok {
  color: var(--color-success);
  border-color: color-mix(in srgb, var(--color-success) 28%, var(--color-border));
  background: color-mix(in srgb, var(--color-success) 10%, var(--color-card));
}
.status-pill.is-warn {
  color: var(--color-warning);
  border-color: color-mix(in srgb, var(--color-warning) 30%, var(--color-border));
  background: color-mix(in srgb, var(--color-warning) 10%, var(--color-card));
}

.registration-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.registration-row > div {
  display: grid;
  gap: 2px;
}
.registration-row strong {
  font-size: 13px;
  font-weight: 600;
}
.registration-row small {
  font-size: 12px;
  color: var(--color-muted-foreground);
}
.switch-control {
  position: relative;
  display: inline-flex;
  width: 44px;
  height: 24px;
  flex: none;
  cursor: pointer;
}
.switch-control input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}
.switch-control > span {
  width: 100%;
  height: 100%;
  border: 1px solid var(--color-border-strong);
  border-radius: 999px;
  background: var(--color-muted);
  transition: background 0.18s ease, border-color 0.18s ease;
}
.switch-control > span::after {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
  content: "";
  transition: transform 0.18s ease;
}
.switch-control input:checked + span {
  border-color: var(--color-success);
  background: var(--color-success);
}
.switch-control input:checked + span::after {
  transform: translateX(20px);
}
.switch-control input:disabled + span {
  opacity: 0.55;
  cursor: not-allowed;
}

.registration-code {
  display: grid;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.registration-code label {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-foreground);
}
.registration-code-row {
  display: flex;
  gap: 6px;
}
.registration-code-row input {
  min-width: 0;
  flex: 1;
}
.registration-code-row button {
  flex: none;
  padding: 6px 11px;
  font-size: 12px;
}
.registration-code-row .saved-code {
  color: var(--color-muted-foreground);
}
.registration-code-disabled {
  opacity: 0.55;
}

.health-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.health-grid > div {
  display: grid;
  grid-template-columns: 8px 1fr auto;
  align-items: center;
  gap: 7px;
  padding: 9px 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
  font-size: 12px;
}
.health-grid span {
  color: var(--color-muted-foreground);
  white-space: nowrap;
}
.health-grid b {
  color: var(--color-foreground);
  font-weight: 600;
  white-space: nowrap;
}
.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
.dot.ok { background: var(--color-success); }
.dot.warn { background: var(--color-warning); }

.group-create {
  display: flex;
  gap: 8px;
}
.group-create input {
  min-width: 0;
  flex: 1;
}
.group-list {
  display: grid;
  gap: 6px;
  max-height: 240px;
  overflow-y: auto;
}
.group-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
  font-size: 13px;
}
.group-item b {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}
.group-item small {
  color: var(--color-muted-foreground);
  font-size: 12px;
}
.danger-icon {
  width: 30px;
  min-width: 30px;
  height: 30px;
  min-height: 30px;
  padding: 0;
  color: var(--color-destructive);
  border: 1px solid color-mix(in srgb, var(--color-destructive) 26%, var(--color-border));
  background: color-mix(in srgb, var(--color-destructive) 6%, var(--color-card));
}
.danger-icon:hover {
  background: color-mix(in srgb, var(--color-destructive) 12%, var(--color-card));
}

.user-tools {
  display: grid;
  grid-template-columns: minmax(180px, 1fr) 136px 176px;
  gap: 8px;
}
.user-table-wrap {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  overflow: visible;
}
.user-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  text-align: left;
  font-size: 13px;
}
.user-table th {
  padding: 10px 12px;
  border-bottom: 1px solid var(--color-border);
  color: var(--color-muted-foreground);
  background: var(--color-surface-subtle);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.user-table th:first-child { border-top-left-radius: var(--radius-md); }
.user-table th:last-child { border-top-right-radius: var(--radius-md); text-align: right; }
.user-table td {
  padding: 12px;
  border-bottom: 1px solid var(--color-border);
  vertical-align: middle;
  background: var(--color-card);
}
.user-table tbody tr:last-child td {
  border-bottom: 0;
}
.user-table tbody tr:last-child td:first-child { border-bottom-left-radius: var(--radius-md); }
.user-table tbody tr:last-child td:last-child { border-bottom-right-radius: var(--radius-md); }
.user-table-row:hover td {
  background: var(--color-surface-subtle);
}
.user-table-row.disabled td {
  opacity: 0.7;
}

.account-flex {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.avatar {
  display: grid;
  width: 34px;
  height: 34px;
  flex: none;
  place-items: center;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: 50%;
  color: var(--color-primary);
  background: var(--surface-selected);
  font-size: 13px;
  font-weight: 700;
}
.avatar.large {
  width: 46px;
  height: 46px;
  font-size: 18px;
}
.avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.account-copy {
  display: grid;
  min-width: 0;
  gap: 2px;
}
.identity-heading {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.identity-heading strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-foreground);
}
.user-email {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-muted-foreground);
  font-size: 12px;
}
.user-status {
  display: inline-flex;
  flex: none;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  border: 1px solid transparent;
}
.user-status.enabled {
  color: var(--color-success);
  border-color: color-mix(in srgb, var(--color-success) 26%, var(--color-border));
  background: color-mix(in srgb, var(--color-success) 9%, var(--color-card));
}
.user-status.disabled {
  color: var(--color-destructive);
  border-color: color-mix(in srgb, var(--color-destructive) 28%, var(--color-border));
  background: color-mix(in srgb, var(--color-destructive) 9%, var(--color-card));
}
.user-status.admin {
  color: var(--color-primary);
  border-color: color-mix(in srgb, var(--color-primary) 28%, var(--color-border));
  background: color-mix(in srgb, var(--color-primary) 10%, var(--color-card));
}
.edit-name-button {
  width: 24px;
  min-width: 24px;
  height: 24px;
  min-height: 24px;
  padding: 0;
  border-color: transparent;
  background: transparent;
  color: var(--color-muted-foreground);
}
.edit-name-button:hover {
  color: var(--color-foreground);
  background: var(--color-surface-hover);
}
.display-name-editor {
  display: grid;
  grid-template-columns: minmax(100px, 1fr) 28px 28px;
  gap: 4px;
  align-items: center;
}
.display-name-editor input {
  height: 28px;
  padding: 4px 8px;
  font-size: 12px;
}
.tiny-btn {
  width: 28px;
  min-width: 28px;
  height: 28px;
  min-height: 28px;
  padding: 0;
}
.field-error {
  grid-column: 1 / -1;
  color: var(--color-destructive);
  font-size: 11px;
}

.table-group-select {
  width: 100%;
  max-width: 150px;
  height: 32px;
  padding: 0 24px 0 8px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  color: var(--color-foreground);
  background: var(--color-card);
  font: inherit;
  font-size: 12px;
}

.cell-data {
  white-space: nowrap;
}
.data-counts {
  display: flex;
  gap: 10px;
  font-size: 12px;
  color: var(--color-muted-foreground);
}
.data-counts b {
  color: var(--color-foreground);
  font-variant-numeric: tabular-nums;
}
.missing-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 4px;
}
.missing-chips span {
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
  color: var(--color-warning);
  border: 1px solid color-mix(in srgb, var(--color-warning) 30%, var(--color-border));
  background: color-mix(in srgb, var(--color-warning) 9%, var(--color-card));
}
.config-complete {
  display: inline-block;
  margin-top: 4px;
  font-size: 11px;
  font-weight: 600;
  color: var(--color-success);
}

.cell-active {
  white-space: nowrap;
}
.last-active {
  display: block;
  font-size: 12px;
  color: var(--color-foreground);
}
.registered-at {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  color: var(--color-muted-foreground);
  font-variant-numeric: tabular-nums;
}

.cell-actions {
  text-align: right;
  white-space: nowrap;
}
.row-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.detail-btn {
  min-height: 30px;
  padding: 4px 10px;
  font-size: 12px;
}
.row-menu-wrap {
  position: relative;
}
.menu-trigger {
  width: 30px;
  min-width: 30px;
  height: 30px;
  min-height: 30px;
  padding: 0;
}
.row-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 30;
  display: grid;
  min-width: 164px;
  gap: 2px;
  padding: 5px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-card);
  box-shadow: var(--shadow-lg);
}
.row-menu hr {
  margin: 4px 0;
  border: 0;
  border-top: 1px solid var(--color-border);
}
.row-menu button {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 32px;
  padding: 6px 10px;
  border: 0;
  border-radius: var(--radius-sm);
  color: var(--color-foreground);
  background: transparent;
  font-size: 12px;
  font-weight: 500;
  text-align: left;
}
.row-menu button:hover {
  background: var(--color-surface-hover);
}
.row-menu button.danger-item {
  color: var(--color-destructive);
}
.row-menu button.danger-item:hover {
  background: color-mix(in srgb, var(--color-destructive) 10%, var(--color-card));
}

.audit-scroll {
  display: grid;
  gap: 6px;
}
.audit-row {
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  padding: 11px 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.audit-row > i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--color-primary);
}
.audit-copy {
  display: grid;
  gap: 2px;
}
.audit-copy b {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-foreground);
}
.audit-copy small,
.audit-row time {
  font-size: 12px;
  color: var(--color-muted-foreground);
  font-variant-numeric: tabular-nums;
}
.audit-pagination {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--color-border);
  font-size: 12px;
  color: var(--color-muted-foreground);
}

.hint,
.empty {
  margin: 0;
  color: var(--color-muted-foreground);
  font-size: 12px;
}
.empty {
  padding: 24px 12px;
  text-align: center;
}

.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(15, 23, 42, 0.56);
  backdrop-filter: blur(3px);
}
.detail-modal {
  position: relative;
  display: flex;
  width: min(880px, 100%);
  height: min(740px, 88dvh);
  flex-direction: column;
  padding: 24px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  color: var(--color-card-foreground);
  background: var(--color-card);
  box-shadow: var(--shadow-lg);
}
.detail-modal header {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 40px 16px 0;
  border-bottom: 1px solid var(--color-border);
}
.detail-modal header h2 {
  margin: 0 0 3px;
  font-size: 17px;
  font-weight: 650;
}
.detail-modal header p {
  margin: 0;
  font-size: 12px;
  color: var(--color-muted-foreground);
}
.modal-close {
  position: absolute;
  top: 16px;
  right: 16px;
  width: 34px;
  height: 34px;
  min-width: 34px;
  min-height: 34px;
  padding: 0;
}
.loading-panel {
  padding: 40px 16px;
  text-align: center;
  color: var(--color-muted-foreground);
  font-size: 13px;
}
.detail-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: grid;
  align-content: start;
  gap: 10px;
  padding-top: 14px;
  scrollbar-width: thin;
}
.detail-app-card {
  padding: 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.detail-app-head {
  display: grid;
  gap: 3px;
}
.detail-app-head strong {
  font-size: 14px;
  color: var(--color-foreground);
}
.detail-app-head span {
  font-size: 12px;
  color: var(--color-muted-foreground);
}
.detail-app-card ol {
  margin: 10px 0 0;
  padding-left: 18px;
}
.detail-app-card li {
  display: grid;
  grid-template-columns: 140px 1fr;
  gap: 10px;
  margin: 4px 0;
  font-size: 12px;
  color: var(--color-foreground);
}
.detail-app-card time {
  color: var(--color-muted-foreground);
  font-variant-numeric: tabular-nums;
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

@media (max-width: 1180px) {
  .admin-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .overview-column {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .summary-grid {
    grid-column: 1 / -1;
  }
}
@media (max-width: 820px) {
  .overview-column {
    grid-template-columns: minmax(0, 1fr);
  }
  .user-tools {
    grid-template-columns: 1fr 1fr;
  }
  .user-tools input {
    grid-column: 1 / -1;
  }
  .user-table-wrap {
    overflow-x: auto;
  }
  .user-table {
    min-width: 680px;
  }
  .detail-app-card li {
    grid-template-columns: 1fr;
    gap: 2px;
  }
}
</style>

<style src="./AdminDashboard.presentation.css"></style>
