<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onMounted, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { api, apiCached, ApiError, invalidateApiCache } from './api'
import { useJobTrackerStore, type BusinessData } from './jobTrackerStore'
import { formatShanghaiDateTime } from './shanghaiTime'
import { exportRawBusinessData, exportReadableBusinessData } from './businessDataExport'
import { confirmDialog } from './modalDialogs'

type CompanyLink = { company: string; url: string }
type CompanyLinkResponse = { items: CompanyLink[]; updatedAt: string }
type SandboxStatus = { enabled: boolean; configured: boolean; isolated: boolean; message: string }
type ImportResult = { applicationCount: number; eventCount: number; currentUpdatedAt: string }

const store = useJobTrackerStore()
const links = ref<CompanyLink[]>([])
const linksUpdatedAt = ref('')
const linkQuery = ref('')
const linkDetailsOpen = ref(false)
const newCompany = ref('')
const newUrl = ref('')
const editingLink = ref<CompanyLink | null>(null)
const editingCompany = ref('')
const editingUrl = ref('')
const sandbox = ref<SandboxStatus | null>(null)
const clearDialog = ref<HTMLDialogElement | null>(null)
const clearSlider = ref(0)
const clearDialogError = ref('')
const clearSliderInput = ref<HTMLInputElement | null>(null)
const importFileName = ref('')
const importFileInput = ref<HTMLInputElement | null>(null)
const importData = ref<BusinessData | null>(null)
const loading = ref(false)
const exporting = ref<'raw' | 'readable' | ''>('')
const message = ref('')
const error = ref('')

const filteredLinks = computed(() => {
  const q = linkQuery.value.trim().toLowerCase()
  if (!q) return links.value
  return links.value.filter(item => item.company.toLowerCase().includes(q) || item.url.toLowerCase().includes(q))
})

const exactNewLink = computed(() => {
  const company = normalizeCompany(newCompany.value)
  return company ? links.value.find(item => normalizeCompany(item.company) === company) || null : null
})
const similarNewLinks = computed(() => findSimilarCompanies(newCompany.value).filter(item => item !== exactNewLink.value))

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && linkDetailsOpen.value) {
    linkDetailsOpen.value = false
  }
}

onMounted(() => {
  loadSandbox()
  void loadLinks()
  window.addEventListener('keydown', onKeydown)
})
onActivated(() => { void loadLinks() })
onBeforeUnmount(() => { window.removeEventListener('keydown', onKeydown) })

async function loadLinks() {
  error.value = ''
  try {
    const result = await apiCached<CompanyLinkResponse>('/api/poc/company-links')
    links.value = result.items || []
    linksUpdatedAt.value = result.updatedAt || ''
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 401) return
    error.value = cause instanceof Error ? cause.message : '读取公司官网库失败'
  }
}

async function loadSandbox() {
  try {
    sandbox.value = await apiCached<SandboxStatus>('/api/poc/backup-sandbox/status')
  } catch (cause) {
    sandbox.value = { enabled: false, configured: false, isolated: false, message: cause instanceof Error ? cause.message : '无法读取数据状态' }
  }
}

async function saveLinks(next: CompanyLink[]) {
  loading.value = true
  error.value = ''
  message.value = ''
  try {
    const result = await api<CompanyLinkResponse>('/api/poc/company-links', { method: 'POST', body: JSON.stringify({ items: next }) })
    invalidateApiCache('/api/poc/company-links')
    links.value = result.items || []
    linksUpdatedAt.value = result.updatedAt || ''
    message.value = '公司官网库已保存'
    return true
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '保存公司官网库失败'
    return false
  } finally {
    loading.value = false
  }
}

async function addLink() {
  const company = newCompany.value.trim()
  const url = newUrl.value.trim()
  if (!company || !/^https?:\/\//i.test(url)) {
    error.value = '请填写公司名称和以 http:// 或 https:// 开头的网址'
    return
  }
  if (links.value.some(item => normalizeCompany(item.company) === normalizeCompany(company))) {
    error.value = `“${company}”已存在，请在下方列表中编辑原记录`
    return
  }
  const similar = findSimilarCompanies(company)
  if (similar.length && !await confirmDialog(`检测到可能相似的公司：${similar.map(item => `“${item.company}”`).join('、')}。仍要新增“${company}”吗？`, { title: '确认新增公司', confirmText: '仍要新增', tone: 'warning' })) return
  if (await saveLinks([...links.value, { company, url }].sort((a, b) => a.company.localeCompare(b.company, 'zh-CN')))) {
    newCompany.value = ''
    newUrl.value = ''
  }
}

function normalizeCompany(value: string) {
  return value.toLowerCase().replace(/[\s·•・()（）\[\]【】._-]+/g, '').replace(/(股份)?有限公司$|有限责任公司$|集团$|公司$/g, '')
}
function editDistance(left: string, right: string) {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let i = 1; i <= left.length; i += 1) {
    let diagonal = previous[0]
    previous[0] = i
    for (let j = 1; j <= right.length; j += 1) {
      const above = previous[j]
      previous[j] = Math.min(previous[j] + 1, previous[j - 1] + 1, diagonal + (left[i - 1] === right[j - 1] ? 0 : 1))
      diagonal = above
    }
  }
  return previous[right.length]
}
function companySimilarity(left: string, right: string) {
  const a = normalizeCompany(left)
  const b = normalizeCompany(right)
  if (!a || !b) return 0
  if (a === b) return 1
  if (Math.min(a.length, b.length) >= 2 && (a.includes(b) || b.includes(a))) return 0.82
  return 1 - editDistance(a, b) / Math.max(a.length, b.length)
}
function findSimilarCompanies(company: string, excluded?: CompanyLink) {
  const normalized = normalizeCompany(company)
  if (normalized.length < 2) return []
  return links.value
    .filter(item => item !== excluded && companySimilarity(company, item.company) >= 0.58)
    .sort((left, right) => companySimilarity(company, right.company) - companySimilarity(company, left.company))
    .slice(0, 5)
}
function startEdit(item: CompanyLink) {
  editingLink.value = item
  editingCompany.value = item.company
  editingUrl.value = item.url
  error.value = ''
}
function cancelEdit() {
  editingLink.value = null
  editingCompany.value = ''
  editingUrl.value = ''
}
async function saveEdit() {
  const current = editingLink.value
  const company = editingCompany.value.trim()
  const url = editingUrl.value.trim()
  if (!current) return
  if (!company || (url && !/^https?:\/\//i.test(url))) {
    error.value = '官网网址需留空或以 http://、https:// 开头'
    return
  }
  if (links.value.some(item => item !== current && normalizeCompany(item.company) === normalizeCompany(company))) {
    error.value = `“${company}”已存在，不能保存为重复公司`
    return
  }
  const next = links.value.map(item => item === current ? { ...item, company, url } : item).sort((a, b) => a.company.localeCompare(b.company, 'zh-CN'))
  if (await saveLinks(next)) cancelEdit()
}
async function removeLink(item: CompanyLink) {
  if (await confirmDialog(`确认删除“${item.company}”的官网链接吗？`, { title: '删除官网链接', confirmText: '删除', tone: 'danger' })) {
    await saveLinks(links.value.filter(value => value !== item))
  }
}

function exportRawData() {
  message.value = ''
  error.value = ''
  if (!store.user.value) return
  exporting.value = 'raw'
  exportRawBusinessData(store.data.value, store.user.value)
  exporting.value = ''
  message.value = `已导出 ${store.applications.value.length} 条投递、${store.events.value.length} 项日程`
}

async function exportReadableData() {
  message.value = ''
  error.value = ''
  if (!store.user.value) return
  exporting.value = 'readable'
  try {
    await exportReadableBusinessData(store.data.value, store.user.value)
    message.value = `已生成规范 Excel：${store.applications.value.length} 条投递、${store.events.value.length} 项日程`
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '规范数据导出失败'
  } finally {
    exporting.value = ''
  }
}

async function chooseImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  importData.value = null
  importFileName.value = file?.name || ''
  message.value = ''
  error.value = ''
  if (!file) return
  try {
    const text = await file.text()
    const parsed = JSON.parse(text) as BusinessData
    if (!Array.isArray(parsed.applications) || !Array.isArray(parsed.events)) throw new Error('JSON 缺少 applications 或 events 数组')
    importData.value = parsed
    message.value = `已读取文件：${parsed.applications.length} 条投递、${parsed.events.length} 项日程`
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '文件解析失败'
  }
}

async function importIntoSandbox() {
  if (!sandbox.value?.enabled || !importData.value) return
  const data = importData.value
  if (!await confirmDialog(
    `当前 ${store.applications.value.length} 条投递、${store.events.value.length} 项日程。导入后将变为 ${data.applications.length} 条投递、${data.events.length} 项日程。当前数据会自动备份。`,
    { title: '覆盖当前数据？', confirmText: '覆盖并导入', tone: 'danger' }
  ) || loading.value || importData.value !== data) return
  loading.value = true
  message.value = ''
  error.value = ''
  try {
    const result = await api<ImportResult>('/api/poc/backup-sandbox/import', {
      method: 'POST',
      body: JSON.stringify({ data, confirmation: '导入' })
    })
    message.value = `已导入数据：${result.applicationCount} 条投递、${result.eventCount} 项日程`
    await store.refresh()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '导入失败'
  } finally {
    loading.value = false
  }
}

async function clearSandbox() {
  if (!sandbox.value?.enabled || clearSlider.value !== 100) return
  loading.value = true
  message.value = ''
  error.value = ''
  clearDialogError.value = ''
  try {
    await api<ImportResult>('/api/poc/backup-sandbox/clear', {
      method: 'POST',
      body: JSON.stringify({ confirmation: '清空' })
    })
    message.value = '已清空业务数据'
    clearSlider.value = 0
    clearDialog.value?.close()
    await store.refresh()
  } catch (cause) {
    clearDialogError.value = cause instanceof Error ? cause.message : '清空失败'
  } finally {
    loading.value = false
  }
}

async function openClearDialog() {
  if (!sandbox.value?.enabled || loading.value) return
  clearSlider.value = 0
  clearDialogError.value = ''
  clearDialog.value?.showModal()
  await nextTick()
  clearSliderInput.value?.focus()
}
function closeClearDialog() {
  if (loading.value) return
  clearDialog.value?.close()
  clearSlider.value = 0
  clearDialogError.value = ''
}
function closeClearFromBackdrop(event: MouseEvent) {
  if (event.target === clearDialog.value) closeClearDialog()
}
function handleClearCancel(event: Event) {
  if (loading.value) event.preventDefault()
  else { clearSlider.value = 0; clearDialogError.value = '' }
}
function openCompanyLinks() {
  linkDetailsOpen.value = true
  void loadLinks()
}

function formatDate(value: string) {
  if (!value) return '尚无更新时间'
  return formatShanghaiDateTime(value, {}, value)
}
</script>

<template>
  <section class="card data-card">
    <div class="section-head">
      <div>
        <h3>公司官网库与业务数据</h3>
        <p>维护常用招聘官网链接，并支持原始 JSON 或规范 Excel 的导入导出。</p>
      </div>
      <button class="secondary manage-links-btn" type="button" @click="openCompanyLinks">
        <AppIcon :name="links.length ? 'external-link' : 'plus'" :size="14" />
        <span>{{ links.length ? '管理公司官网库' : '添加公司官网' }}</span>
      </button>
    </div>

    <div class="metrics-row">
      <div><strong>{{ links.length }}</strong><span>公司官网</span></div>
      <div><strong>{{ store.applications.value.length }}</strong><span>投递记录</span></div>
      <div><strong>{{ store.events.value.length }}</strong><span>日程事件</span></div>
    </div>

    <div v-if="!store.applications.value.length && !store.events.value.length" class="empty-data-state">
      <span aria-hidden="true"><AppIcon name="database" :size="18" /></span>
      <div>
        <strong>还没有业务记录</strong>
        <p>可以从备份文件导入已有数据，或前往“投递记录”开始添加。</p>
      </div>
      <button type="button" class="secondary" :disabled="!sandbox?.enabled" @click="importFileInput?.click()">导入备份数据</button>
    </div>

    <div class="data-grid">
      <div class="tool-box">
        <h4>导出数据</h4>
        <p>原始 JSON 适合完整备份与重新导入；规范 Excel 按时间线整理，适合直接查阅和筛选。</p>
        <div class="export-actions">
          <button type="button" class="secondary" :disabled="!store.user.value || Boolean(exporting)" @click="exportRawData">
            <AppIcon name="download" :size="15" />
            <span>{{ exporting === 'raw' ? '导出中…' : '原始 JSON' }}</span>
          </button>
          <button type="button" class="primary-action" :disabled="!store.user.value || Boolean(exporting)" @click="exportReadableData">
            <AppIcon name="download" :size="15" />
            <span>{{ exporting === 'readable' ? '生成中…' : '规范 Excel' }}</span>
          </button>
        </div>
      </div>

      <div class="tool-box">
        <h4>导入数据</h4>
        <p>{{ sandbox?.enabled ? '从导出的 JSON 文件恢复数据，覆盖前会自动备份当前记录。' : (sandbox?.message || '正在读取数据状态') }}</p>
        <label class="file-picker">
          <span class="file-button">选择 JSON 文件</span>
          <input ref="importFileInput" type="file" accept="application/json,.json" :disabled="!sandbox?.enabled" @change="chooseImportFile" />
          <small>{{ importFileName || '未选择任何文件' }}</small>
        </label>
        <button type="button" class="secondary" :disabled="loading || !sandbox?.enabled || !importData" @click="importIntoSandbox">覆盖并导入</button>
      </div>

      <div class="tool-box danger-zone">
        <h4>清空业务数据</h4>
        <p>{{ sandbox?.enabled ? '清空当前全部投递与日程记录；执行前系统会自动生成一份备份。' : '当前数据暂时不可修改。' }}</p>
        <button type="button" class="danger-button" :disabled="loading || !sandbox?.enabled" @click="openClearDialog">清空全部数据</button>
      </div>
    </div>

    <p v-if="message" class="success" role="status">{{ message }}</p>
    <p v-if="error" class="danger" role="alert">{{ error }}</p>
  </section>

  <Teleport to="body">
    <div v-if="linkDetailsOpen" class="link-backdrop" @click.self="linkDetailsOpen = false">
      <section class="link-modal" role="dialog" aria-modal="true" aria-labelledby="company-links-title">
        <button type="button" class="modal-close icon-button" aria-label="关闭公司官网库" title="关闭" @click="linkDetailsOpen = false">
          <AppIcon name="close" :size="16" />
        </button>
        <div class="modal-heading">
          <div>
            <h2 id="company-links-title">公司官网库</h2>
          </div>
          <small>共 {{ links.length }} 家 · {{ formatDate(linksUpdatedAt) }}</small>
        </div>
        <div class="link-panel">
          <div class="toolbar">
            <label>
              <span>搜索公司或网址</span>
              <input v-model="linkQuery" autofocus placeholder="输入公司名称或官网 URL" />
            </label>
            <button class="secondary icon-button" type="button" :disabled="loading" aria-label="刷新公司官网库" title="刷新列表" @click="loadLinks">
              <AppIcon name="refresh" :size="15" />
            </button>
          </div>
          <form v-if="sandbox?.enabled" class="link-editor" @submit.prevent="addLink">
            <label>
              <span>新增公司名称</span>
              <input v-model="newCompany" placeholder="例如：蔚来" required maxlength="120" :aria-describedby="exactNewLink ? 'company-duplicate-warning' : similarNewLinks.length ? 'company-similar-warning' : undefined" />
            </label>
            <label>
              <span>公司官网网址</span>
              <input v-model="newUrl" type="url" placeholder="https://careers.example.com" required />
            </label>
            <button type="submit" class="primary-action" :disabled="loading || Boolean(exactNewLink)">新增公司</button>
            <div v-if="exactNewLink" id="company-duplicate-warning" class="similar-warning duplicate-warning" role="alert">
              <AppIcon name="info" :size="15" />
              <span>已存在同名公司“<b>{{ exactNewLink.company }}</b>”，请在下方列表中编辑原记录。</span>
            </div>
            <div v-else-if="similarNewLinks.length" id="company-similar-warning" class="similar-warning" role="status">
              <AppIcon name="info" :size="15" />
              <span>可能已存在相似公司：<b v-for="(item, index) in similarNewLinks" :key="item.company">{{ index ? '、' : '' }}{{ item.company }}</b>。请先核对，提交时会再次确认。</span>
            </div>
          </form>
          <div v-if="filteredLinks.length" class="link-list">
            <article v-for="item in filteredLinks" :key="`${item.company}:${item.url}`" :class="{ editing: editingLink === item }">
              <form v-if="editingLink === item" class="inline-link-editor" @submit.prevent="saveEdit">
                <label><span>公司名称</span><input v-model="editingCompany" required maxlength="120" /></label>
                <label><span>官网网址</span><input v-model="editingUrl" type="url" placeholder="可留空" /></label>
                <div>
                  <button type="button" class="secondary" :disabled="loading" @click="cancelEdit">取消</button>
                  <button type="submit" class="primary-action" :disabled="loading">保存</button>
                </div>
              </form>
              <template v-else>
                <a v-if="item.url" :href="item.url" target="_blank" rel="noreferrer">
                  <strong>{{ item.company }}</strong>
                  <span>{{ item.url }}</span>
                </a>
                <div v-else class="company-link-no-url">
                  <strong>{{ item.company }}</strong>
                  <span>未填写官网</span>
                </div>
                <div v-if="sandbox?.enabled" class="link-actions">
                  <button class="secondary icon-button compact-icon" type="button" :aria-label="`编辑 ${item.company} 的公司信息`" title="编辑公司" @click="startEdit(item)">
                    <AppIcon name="edit" :size="14" />
                  </button>
                  <button class="link-delete icon-button compact-icon" type="button" :aria-label="`删除 ${item.company} 的公司信息`" title="删除公司" @click="removeLink(item)">
                    <AppIcon name="trash" :size="14" />
                  </button>
                </div>
              </template>
            </article>
          </div>
          <div v-else class="notice">{{ linkQuery ? '没有匹配的公司官网。' : '当前账号没有可展示的公司链接。' }}</div>
        </div>
      </section>
    </div>
  </Teleport>

  <dialog ref="clearDialog" class="clear-dialog" aria-labelledby="clear-dialog-title" @click="closeClearFromBackdrop" @cancel="handleClearCancel">
    <div class="clear-dialog-content">
      <button type="button" class="modal-close icon-button" :disabled="loading" aria-label="关闭清空确认窗口" title="关闭" @click="closeClearDialog">
        <AppIcon name="close" :size="16" />
      </button>
      <span class="clear-warning-icon"><AppIcon name="trash" :size="18" /></span>
      <header>
        <span class="danger-kicker">高风险操作</span>
        <h2 id="clear-dialog-title">确认清空全部业务数据？</h2>
        <p>这会清空当前 {{ store.applications.value.length }} 条投递记录和 {{ store.events.value.length }} 项日程。执行前系统会自动备份当前数据，后续仍可在历史备份中恢复。</p>
      </header>
      <label class="clear-slider-label" for="clear-confirm-slider">
        <span>将滑块拖到最右侧以解锁确认按钮</span>
        <strong>{{ clearSlider === 100 ? '已确认' : '待确认' }}</strong>
      </label>
      <input id="clear-confirm-slider" ref="clearSliderInput" v-model.number="clearSlider" class="clear-slider" type="range" min="0" max="100" step="1" :disabled="loading" aria-valuetext="将滑块拖到最右侧确认清空" />
      <p v-if="clearDialogError" class="danger" role="alert">{{ clearDialogError }}</p>
      <div class="clear-dialog-actions">
        <button type="button" class="secondary" :disabled="loading" @click="closeClearDialog">取消</button>
        <button type="button" class="danger-button" :disabled="loading || clearSlider !== 100" @click="clearSandbox">{{ loading ? '正在清空…' : '确认清空全部数据' }}</button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.data-card {
  display: grid;
  gap: 16px;
}
.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}
.section-head > div {
  display: grid;
  gap: 3px;
}
.section-head h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 650;
  color: var(--color-foreground);
}
.section-head p {
  margin: 0;
  font-size: 13px;
  color: var(--color-muted-foreground);
}
.manage-links-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  white-space: nowrap;
}
.metrics-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}
.metrics-row div {
  padding: 14px 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.metrics-row strong {
  display: block;
  font-size: 22px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--color-foreground);
}
.metrics-row span {
  color: var(--color-muted-foreground);
  font-size: 12px;
}

.empty-data-state {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.empty-data-state > span {
  display: grid;
  width: 36px;
  height: 36px;
  flex: none;
  place-items: center;
  border-radius: var(--radius-md);
  color: var(--color-primary);
  background: var(--color-card);
  border: 1px solid var(--color-border);
}
.empty-data-state > div {
  flex: 1;
}
.empty-data-state strong {
  font-size: 13px;
}
.empty-data-state p {
  margin: 2px 0 0;
  color: var(--color-muted-foreground);
  font-size: 12px;
}

.data-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}
.tool-box {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.tool-box h4 {
  margin: 0;
  font-size: 14px;
  font-weight: 650;
  color: var(--color-foreground);
}
.tool-box p {
  margin: 0;
  color: var(--color-muted-foreground);
  font-size: 12px;
  line-height: 1.55;
}
.export-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: auto;
}
.export-actions button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 10px;
  font-size: 12px;
}
.tool-box input[type="file"] {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}
.file-picker {
  display: grid;
  justify-items: start;
  gap: 6px;
}
.file-button {
  display: inline-flex;
  min-height: 34px;
  align-items: center;
  padding: 6px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  color: var(--color-foreground);
  background: var(--color-card);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.file-button:hover {
  background: var(--color-surface-hover);
}
.file-picker small {
  display: block;
  width: 100%;
  overflow: hidden;
  color: var(--color-muted-foreground);
  font-size: 12px;
  font-weight: 400;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tool-box > button:last-of-type {
  width: 100%;
  margin-top: auto;
}
.danger-zone {
  border-color: color-mix(in srgb, var(--color-destructive) 28%, var(--color-border));
  background: color-mix(in srgb, var(--color-destructive) 5%, var(--color-card));
}
.danger-button {
  color: #fff;
  border-color: var(--color-destructive);
  background: var(--color-destructive);
}
.danger-button:hover:not(:disabled) {
  filter: brightness(0.95);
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

.link-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: grid;
  padding: 24px;
  place-items: center;
  background: rgba(15, 23, 42, 0.56);
  backdrop-filter: blur(3px);
}
.link-modal {
  position: relative;
  display: flex;
  width: min(940px, 100%);
  max-height: min(800px, calc(100dvh - 48px));
  min-height: min(560px, calc(100dvh - 48px));
  flex-direction: column;
  gap: 16px;
  padding: 24px;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  color: var(--color-card-foreground);
  background: var(--color-card);
  box-shadow: var(--shadow-lg);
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
.modal-heading {
  display: flex;
  padding-right: 44px;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
}
.modal-heading h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 650;
}
.modal-heading > small {
  color: var(--color-muted-foreground);
  font-size: 12px;
}
.link-panel {
  display: grid;
  flex: 1;
  min-height: 0;
  grid-template-rows: auto auto minmax(0, 1fr);
  gap: 12px;
}
.toolbar {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
}
.toolbar label {
  display: grid;
  gap: 6px;
  min-width: min(400px, 100%);
  color: var(--color-foreground);
  font-size: 12px;
  font-weight: 600;
}
.link-editor {
  display: grid;
  grid-template-columns: 1fr 2fr auto;
  align-items: end;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.link-editor label,
.inline-link-editor label {
  display: grid;
  gap: 5px;
  min-width: 0;
  color: var(--color-foreground);
  font-size: 12px;
  font-weight: 600;
}
.link-editor input,
.inline-link-editor input {
  width: 100%;
}
.similar-warning {
  display: flex;
  grid-column: 1 / -1;
  align-items: flex-start;
  gap: 8px;
  padding: 9px 11px;
  border: 1px solid color-mix(in srgb, var(--color-warning) 36%, var(--color-border));
  border-radius: var(--radius-sm);
  color: var(--color-warning);
  background: color-mix(in srgb, var(--color-warning) 10%, var(--color-card));
  font-size: 12px;
  line-height: 1.5;
}
.duplicate-warning {
  border-color: color-mix(in srgb, var(--color-destructive) 36%, var(--color-border));
  color: var(--color-destructive);
  background: color-mix(in srgb, var(--color-destructive) 10%, var(--color-card));
}
.link-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-content: start;
  gap: 8px;
  overflow-y: auto;
  padding-right: 4px;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}
.link-list article {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 11px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
  transition: border-color 0.15s ease, background-color 0.15s ease;
}
.link-list article:hover {
  border-color: var(--color-border-strong);
  background: var(--color-surface-hover);
}
.link-list article.editing {
  grid-column: 1 / -1;
  border-color: var(--color-primary);
  background: color-mix(in srgb, var(--color-primary) 5%, var(--color-card));
}
.inline-link-editor {
  display: grid;
  width: 100%;
  grid-template-columns: 1fr 2fr auto;
  align-items: end;
  gap: 10px;
}
.inline-link-editor > div {
  display: flex;
  gap: 8px;
}
.link-list a,
.company-link-no-url {
  display: grid;
  flex: 1;
  gap: 3px;
  min-width: 0;
  color: inherit;
  text-decoration: none;
}
.link-list strong {
  font-size: 13px;
  color: var(--color-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.link-list span {
  overflow: hidden;
  color: var(--color-muted-foreground);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.link-actions {
  display: flex;
  flex: none;
  gap: 6px;
}
.compact-icon {
  width: 30px;
  min-width: 30px;
  height: 30px;
  min-height: 30px;
  padding: 0;
}
.link-delete {
  color: var(--color-destructive);
  border: 1px solid color-mix(in srgb, var(--color-destructive) 28%, var(--color-border));
  background: color-mix(in srgb, var(--color-destructive) 6%, var(--color-card));
}
.link-delete:hover {
  background: color-mix(in srgb, var(--color-destructive) 12%, var(--color-card));
}
.notice {
  padding: 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
  color: var(--color-muted-foreground);
  font-size: 13px;
}

.clear-dialog {
  width: min(480px, calc(100vw - 32px));
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  color: var(--color-card-foreground);
  background: var(--color-card);
  box-shadow: var(--shadow-lg);
}
.clear-dialog::backdrop {
  background: rgba(15, 23, 42, 0.56);
  backdrop-filter: blur(3px);
}
.clear-dialog-content {
  position: relative;
  display: grid;
  gap: 14px;
  padding: 24px;
}
.clear-warning-icon {
  display: grid;
  width: 40px;
  height: 40px;
  place-items: center;
  border-radius: var(--radius-md);
  color: var(--color-destructive);
  background: color-mix(in srgb, var(--color-destructive) 12%, var(--color-card));
}
.danger-kicker {
  display: block;
  margin-bottom: 4px;
  color: var(--color-destructive);
  font-size: 12px;
  font-weight: 650;
}
.clear-dialog header {
  padding-right: 30px;
}
.clear-dialog header h2 {
  margin: 0 0 6px;
  font-size: 18px;
  font-weight: 650;
}
.clear-dialog header p {
  margin: 0;
  color: var(--color-muted-foreground);
  font-size: 13px;
  line-height: 1.55;
}
.clear-slider-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 12px;
  color: var(--color-muted-foreground);
}
.clear-slider-label strong {
  color: var(--color-destructive);
}
.clear-slider {
  width: 100%;
  accent-color: var(--color-destructive);
}
.clear-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 4px;
}
.clear-dialog-actions .danger-button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

@media (max-width: 900px) {
  .data-grid,
  .link-list,
  .link-editor,
  .inline-link-editor {
    grid-template-columns: 1fr;
  }
  .inline-link-editor > div {
    justify-content: flex-end;
  }
}
@media (max-width: 640px) {
  .section-head,
  .toolbar {
    align-items: stretch;
    flex-direction: column;
  }
  .metrics-row {
    grid-template-columns: 1fr;
  }
  .link-backdrop {
    padding: 10px;
  }
  .link-modal {
    padding: 18px 14px;
  }
}
</style>
