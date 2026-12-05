<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue'
import ProductHome from './ProductHome.vue'
import { pageFromRoute, readHashRoute } from './routes'
import { profileToggleDestination } from './profileNavigation'
import { createConsecutiveClickTrigger } from './secretTrigger'
import { findUnlinkedOfferApplications, type OfferRecord } from './offerCalculation'
import { useJobTrackerStore } from './jobTrackerStore'
import { api } from './api'

type Page = 'home' | 'applications' | 'calendar' | 'mail' | 'stats' | 'interview-summary' | 'offers' | 'profile' | 'admin' | 'guide' | 'bead'

const pages: { id: Page; label: string; icon: string }[] = [
  { id: 'home', label: '首页', icon: 'home' },
  { id: 'applications', label: '投递记录', icon: 'applications' },
  { id: 'calendar', label: '日程', icon: 'calendar' },
  { id: 'mail', label: '邮件识别', icon: 'mail' },
  { id: 'stats', label: '统计', icon: 'stats' },
  { id: 'interview-summary', label: '面试总结', icon: 'file-text' },
  { id: 'offers', label: 'Offer 对比', icon: 'award' },
  { id: 'admin', label: '管理员', icon: 'shield' },
]

const pageComponents: Record<Page, Component> = {
  home: ProductHome,
  applications: defineAsyncComponent(() => import('./ProductApplicationWorkspace.vue')),
  calendar: defineAsyncComponent(() => import('./ProductCalendarWorkspace.vue')),
  mail: defineAsyncComponent(() => import('./MailRecognition.vue')),
  stats: defineAsyncComponent(() => import('./ProductAnalytics.vue')),
  'interview-summary': defineAsyncComponent(() => import('./ProductInterviewSummary.vue')),
  offers: defineAsyncComponent(() => import('./ProductOfferComparison.vue')),
  profile: defineAsyncComponent(() => import('./ProductSettingsWorkspace.vue')),
  admin: defineAsyncComponent(() => import('./AdminDashboard.vue')),
  guide: defineAsyncComponent(() => import('./UserGuide.vue')),
  bead: defineAsyncComponent(() => import('./ProductBeadStudio.vue')),
}

const activePage = ref<Page>('home')
const lastPageBeforeProfile = ref<Page>('home')
const isAdmin = ref(false)
const adminAccessLoaded = ref(false)
const visiblePages = computed(() => pages.filter(item => item.id !== 'admin' || isAdmin.value))
const mobilePages = computed(() => visiblePages.value.filter(item => item.id !== 'admin'))
const guidePage = { id: 'guide' as Page, label: '新手指南', icon: 'help-circle' }
const lastPageBeforeGuide = ref<Page>('home')
const guideCloseRequest = ref(0)
const navigationItems = computed(() => mobileViewport.value ? [...mobilePages.value, guidePage] : [...visiblePages.value, guidePage])
const focusApplicationId = ref('')
const applicationWorkspaceReady = ref(false)
const primaryNavigation = ref<HTMLElement | null>(null)
const navIndicatorStyle = ref<Record<string, string>>({ width: '0px', height: '0px', transform: 'translate3d(0,0,0)', opacity: '0' })
const mainContent = ref<HTMLElement | null>(null)
const store = useJobTrackerStore()

const MAIL_LAST_OBSERVED_KEY = 'careerflow:mail:last-observed-pending-count'
const MAIL_NOTICE_VISIBLE_KEY = 'careerflow:mail:notice-visible'
const SUMMARY_UPDATED_KEY = 'careerflow:interview-summary:updated-at'
const SUMMARY_DISMISSED_KEY = 'careerflow:interview-summary:dismissed-at'

function readStoredNumber(key: string): number | null {
  try {
    const value = localStorage.getItem(key)
    if (value === null) return null
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch { return null }
}
function writeStoredNumber(key: string, value: number) {
  try { localStorage.setItem(key, String(value)) } catch { /* ignore */ }
}

const mailBadgeVisible = ref(false)
let mailNoticeReady = false
let lastObservedMailCount = 0
const summaryUpdatedAt = ref(readStoredNumber(SUMMARY_UPDATED_KEY) || 0)
const summaryDismissedAt = ref(readStoredNumber(SUMMARY_DISMISSED_KEY) || 0)
const summaryBadgeVisible = ref(summaryUpdatedAt.value > summaryDismissedAt.value)
const theme = ref<'light' | 'dark'>(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')
const sidebarDisplayName = computed(() => store.user.value?.displayName || store.user.value?.email.split('@')[0] || '个人主页')
const mobileViewport = ref(window.matchMedia('(max-width: 820px)').matches)
const mailBadgeLabel = computed(() => store.pendingMailCount.value > 99 ? '99+' : String(store.pendingMailCount.value))
const pendingOfferCount = computed(() => {
  const workbench = store.data.value.settings?.offerWorkbench as { offers?: OfferRecord[] } | undefined
  const recordedOffers = Array.isArray(workbench?.offers) ? workbench.offers : []
  return findUnlinkedOfferApplications(store.applications.value, recordedOffers).length
})
const offerBadgeLabel = computed(() => pendingOfferCount.value > 99 ? '99+' : String(pendingOfferCount.value))

function syncViewport() { mobileViewport.value = window.matchMedia('(max-width: 820px)').matches }
function syncNavIndicator() {
  const navigation = primaryNavigation.value
  const activeButton = navigation?.querySelector<HTMLButtonElement>('button[aria-current="page"]')
  if (!navigation || !activeButton || mobileViewport.value) {
    navIndicatorStyle.value = { ...navIndicatorStyle.value, opacity: '0' }
    return
  }
  navIndicatorStyle.value = {
    width: `${activeButton.offsetWidth}px`,
    height: `${activeButton.offsetHeight}px`,
    transform: `translate3d(${activeButton.offsetLeft}px,${activeButton.offsetTop}px,0)`,
    opacity: '1',
  }
}
function handleWindowResize() {
  syncViewport()
  void nextTick(syncNavIndicator)
}

let workspaceRefreshTimer: number | undefined
let resumeFocusTimer: number | undefined
let lastBusinessRefresh = 0
let lastMailInboxRefresh = 0
const mailInboxRefreshInterval = 5 * 60_000

function routeFromHash() {
  const route = readHashRoute(window.location.hash)
  const pageValue = pageFromRoute(route)
  const query = route.split('?')[1] || ''
  const normalizedPage = pageValue === 'settings' ? 'profile' : pageValue
  const page = Object.prototype.hasOwnProperty.call(pageComponents, normalizedPage) ? (normalizedPage as Page) : 'home'
  const applicationId = page === 'applications' ? new URLSearchParams(query).get('application') || '' : ''
  return { page, applicationId }
}

function syncHash() {
  const route = routeFromHash()
  if (route.page === 'admin' && (!adminAccessLoaded.value || !isAdmin.value)) {
    if (adminAccessLoaded.value) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/home`)
    activePage.value = 'home'
    focusApplicationId.value = ''
    return
  }
  activePage.value = route.page
  focusApplicationId.value = route.page === 'applications' ? new URLSearchParams(window.location.hash.split('?')[1] || '').get('focus') || '' : ''
  if (route.applicationId) store.requestApplicationDetail(route.applicationId)
}

async function createApplication() {
  if (activePage.value !== 'applications') {
    navigate('applications')
    await nextTick()
  }
  store.requestNewApplication()
}

function navigate(page: Page, applicationId?: string, behavior: 'detail' | 'focus' = 'detail') {
  if (page === 'admin' && !isAdmin.value) return
  if (page === 'profile' && activePage.value !== 'profile') lastPageBeforeProfile.value = activePage.value
  if (page === 'guide' && activePage.value !== 'guide') lastPageBeforeGuide.value = activePage.value
  const targetHash = page === 'applications' && applicationId
    ? `applications?${behavior === 'focus' ? 'focus' : 'application'}=${encodeURIComponent(applicationId)}`
    : page
  if (window.location.hash.replace(/^#\/?/, '') === targetHash) {
    if (applicationId && behavior === 'detail') store.requestApplicationDetail(applicationId)
    return
  }
  window.location.hash = targetHash
  activePage.value = page
  focusApplicationId.value = page === 'applications' && behavior === 'focus' ? applicationId || '' : ''
  window.scrollTo({ top: 0, behavior: 'auto' })
}

function toggleProfile() {
  navigate(profileToggleDestination(activePage.value, lastPageBeforeProfile.value) as Page)
}
function exitApplicationLocation() {
  window.history.replaceState(null, '', '#/applications')
  syncHash()
}
const beadEntryTrigger = createConsecutiveClickTrigger(10, 1500)

function handleBrandClick() {
  if (beadEntryTrigger.recordClick()) {
    navigate('bead')
    return
  }
  navigate('home')
}

function closeGuide() { navigate(lastPageBeforeGuide.value === 'guide' ? 'home' : lastPageBeforeGuide.value) }
function handleNavigation(page: Page) {
  beadEntryTrigger.reset()
  if (page === 'guide' && activePage.value === 'guide') {
    guideCloseRequest.value += 1
    return
  }
  navigate(page)
}

async function focusResumeSettings() {
  if (activePage.value !== 'profile') navigate('profile')
  window.location.hash = '/profile?section=resume'
  for (let attempt = 0; attempt < 15; attempt++) {
    await nextTick()
    const resumeSection = document.getElementById('resume-settings')
    if (resumeSection) {
      resumeSection.scrollIntoView({ behavior: 'smooth', block: 'center' })
      resumeSection.classList.remove('resume-highlight')
      void resumeSection.offsetWidth
      resumeSection.classList.add('resume-highlight')
      if (resumeFocusTimer !== undefined) window.clearTimeout(resumeFocusTimer)
      resumeFocusTimer = window.setTimeout(() => {
        resumeSection.classList.remove('resume-highlight')
        resumeFocusTimer = undefined
      }, 1500)
      return
    }
    await new Promise(resolve => window.setTimeout(resolve, 40))
  }
}

function toggleTheme() {
  const nextTheme = theme.value === 'light' ? 'dark' : 'light'
  theme.value = nextTheme
  if (nextTheme === 'dark') document.documentElement.dataset.theme = 'dark'
  else delete document.documentElement.dataset.theme
  try { localStorage.setItem('job-tracker-theme', nextTheme) } catch { /* ignore */ }
}

function refreshWorkspaceData(forceBusiness = false) {
  if (!store.user.value || document.visibilityState === 'hidden') return
  const now = Date.now()
  if ((forceBusiness && now - lastBusinessRefresh >= 15_000) || now - lastBusinessRefresh >= 60_000) {
    lastBusinessRefresh = now
    void store.refresh(false, false, false)
  }
  if (now - lastMailInboxRefresh >= mailInboxRefreshInterval) {
    lastMailInboxRefresh = now
    void store.refreshMailInbox()
  }
}
function handleWindowFocus() { refreshWorkspaceData(true) }
function handleVisibilityChange() { if (document.visibilityState === 'visible') refreshWorkspaceData(true) }

function dismissMailBadge() {
  mailBadgeVisible.value = false
  lastObservedMailCount = store.pendingMailCount.value
  writeStoredNumber(MAIL_LAST_OBSERVED_KEY, lastObservedMailCount)
  writeStoredNumber(MAIL_NOTICE_VISIBLE_KEY, 0)
}
function dismissSummaryBadge(updatedAt = summaryUpdatedAt.value) {
  summaryBadgeVisible.value = false
  summaryDismissedAt.value = Math.max(summaryDismissedAt.value, updatedAt)
  writeStoredNumber(SUMMARY_DISMISSED_KEY, summaryDismissedAt.value)
}
function handleSummaryUpdated(event: Event) {
  const updatedAt = Number((event as CustomEvent<number>).detail) || Date.now()
  summaryUpdatedAt.value = Math.max(summaryUpdatedAt.value, updatedAt)
  if (activePage.value === 'interview-summary') dismissSummaryBadge(summaryUpdatedAt.value)
  else summaryBadgeVisible.value = summaryUpdatedAt.value > summaryDismissedAt.value
}
function initializeMailBadge() {
  const count = store.pendingMailCount.value
  const previouslyObserved = readStoredNumber(MAIL_LAST_OBSERVED_KEY)
  const previouslyVisible = readStoredNumber(MAIL_NOTICE_VISIBLE_KEY) === 1
  lastObservedMailCount = count
  mailNoticeReady = true
  if (activePage.value === 'mail') dismissMailBadge()
  else if (previouslyObserved === null) mailBadgeVisible.value = count > 0
  else if (count > previouslyObserved) mailBadgeVisible.value = count > 0
  else mailBadgeVisible.value = previouslyVisible && count > 0
  writeStoredNumber(MAIL_LAST_OBSERVED_KEY, count)
  writeStoredNumber(MAIL_NOTICE_VISIBLE_KEY, mailBadgeVisible.value ? 1 : 0)
}
function handleStoredNotice(event: StorageEvent) {
  if (event.key === MAIL_NOTICE_VISIBLE_KEY) mailBadgeVisible.value = event.newValue === '1' && store.pendingMailCount.value > 0
  if (event.key === SUMMARY_UPDATED_KEY) {
    summaryUpdatedAt.value = Number(event.newValue) || 0
    if (activePage.value === 'interview-summary') dismissSummaryBadge(summaryUpdatedAt.value)
    else summaryBadgeVisible.value = summaryUpdatedAt.value > summaryDismissedAt.value
  }
  if (event.key === SUMMARY_DISMISSED_KEY) {
    summaryDismissedAt.value = Number(event.newValue) || 0
    summaryBadgeVisible.value = summaryUpdatedAt.value > summaryDismissedAt.value
  }
}

onMounted(async () => {
  syncHash()
  window.addEventListener('hashchange', syncHash)
  window.addEventListener('focus', handleWindowFocus)
  document.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('resize', handleWindowResize)
  window.addEventListener('careerflow:interview-summary-updated', handleSummaryUpdated)
  window.addEventListener('storage', handleStoredNotice)
  await store.initialize()
  if (store.user.value) {
    try { isAdmin.value = (await api<{ isAdmin: boolean }>('/api/poc/admin-sandbox/access')).isAdmin === true }
    catch { isAdmin.value = false }
  }
  adminAccessLoaded.value = true
  syncHash()
  await nextTick()
  syncNavIndicator()
  if (store.user.value) {
    await Promise.all([store.refresh(), store.refreshMailInbox()])
    lastMailInboxRefresh = Date.now()
  }
  initializeMailBadge()
  lastBusinessRefresh = Date.now()
  workspaceRefreshTimer = window.setInterval(() => refreshWorkspaceData(false), 60_000)
})

watch(store.pendingMailCount, count => {
  if (!mailNoticeReady) return
  if (count > lastObservedMailCount) mailBadgeVisible.value = count > 0
  else if (count === 0) mailBadgeVisible.value = false
  lastObservedMailCount = count
  writeStoredNumber(MAIL_LAST_OBSERVED_KEY, count)
  writeStoredNumber(MAIL_NOTICE_VISIBLE_KEY, mailBadgeVisible.value ? 1 : 0)
})

watch(activePage, async page => {
  if (page !== 'applications') applicationWorkspaceReady.value = false
  await nextTick()
  mainContent.value?.focus({ preventScroll: true })
  syncNavIndicator()
  if (page === 'mail') dismissMailBadge()
  if (page === 'interview-summary') dismissSummaryBadge()
})

watch(visiblePages, () => { void nextTick(syncNavIndicator) }, { flush: 'post' })

onBeforeUnmount(() => {
  window.removeEventListener('hashchange', syncHash)
  window.removeEventListener('focus', handleWindowFocus)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  window.removeEventListener('resize', handleWindowResize)
  window.removeEventListener('careerflow:interview-summary-updated', handleSummaryUpdated)
  window.removeEventListener('storage', handleStoredNotice)
  if (workspaceRefreshTimer !== undefined) window.clearInterval(workspaceRefreshTimer)
  if (resumeFocusTimer !== undefined) window.clearTimeout(resumeFocusTimer)
})
</script>

<template>
  <div class="product-shell" :data-page="activePage">
    <a class="skip-link" href="#main-content" @click.prevent="mainContent?.focus()">跳到主内容</a>

    <aside class="sidebar">
      <div class="sidebar-top">
        <button class="brand" type="button" aria-label="返回首页" @click="handleBrandClick">
          <img src="/favicon.svg" alt="" aria-hidden="true">
          <strong>求职进度本</strong>
        </button>

        <div class="mobile-actions">
          <button
            class="icon-button mobile-action"
            type="button"
            :aria-label="theme === 'dark' ? '切换为浅色模式' : '切换为暗色模式'"
            :aria-pressed="theme === 'dark'"
            :title="theme === 'dark' ? '切换为浅色模式' : '切换为暗色模式'"
            @click="toggleTheme"
          >
            <AppIcon :name="theme === 'dark' ? 'sun' : 'moon'" :size="18" />
          </button>
          <button
            v-if="store.user.value"
            type="button"
            class="icon-button mobile-action profile-shortcut"
            :class="{ active: activePage === 'profile' }"
            :aria-label="activePage === 'profile' ? '返回上一个页面' : '个人主页'"
            :title="activePage === 'profile' ? '返回上一个页面' : '个人主页'"
            :aria-current="activePage === 'profile' ? 'page' : undefined"
            @click="toggleProfile"
          >
            <img v-if="store.user.value.avatar" :src="store.user.value.avatar" alt="">
            <AppIcon v-else name="user" :size="18" />
          </button>
          <button
            v-if="isAdmin"
            type="button"
            class="icon-button mobile-action admin-shortcut"
            :class="{ active: activePage === 'admin' }"
            aria-label="管理员"
            title="管理员"
            :aria-current="activePage === 'admin' ? 'page' : undefined"
            @click="navigate('admin')"
          >
            <AppIcon name="shield" :size="18" />
          </button>
        </div>
      </div>

      <nav id="primary-navigation" ref="primaryNavigation" :style="{ '--mobile-nav-count': String(navigationItems.length) }" aria-label="主要导航">
        <span class="nav-active-indicator" :style="navIndicatorStyle" aria-hidden="true"></span>
        <button
          v-for="item in navigationItems"
          :key="item.id"
          type="button"
          :data-guide="item.id === 'guide' ? '' : undefined"
          :class="{
            active: activePage === item.id,
            'guide-nav-item': item.id === 'guide',
            'has-badge': (item.id === 'mail' && mailBadgeVisible && store.pendingMailCount.value > 0) || (item.id === 'offers' && pendingOfferCount > 0)
          }"
          :aria-label="item.id === 'mail' && mailBadgeVisible && store.pendingMailCount.value > 0
            ? `${item.label}，${store.pendingMailCount.value} 封待处理邮件`
            : item.id === 'offers' && pendingOfferCount > 0
              ? `${item.label}，有 ${pendingOfferCount} 个新 Offer 待录入`
              : item.id === 'interview-summary' && summaryBadgeVisible
                ? `${item.label}，有更新`
                : item.label"
          :aria-current="activePage === item.id ? 'page' : undefined"
          @click="handleNavigation(item.id)"
        >
          <span class="nav-icon" aria-hidden="true"><AppIcon :name="item.icon" :size="18" /></span>
          <span class="nav-copy"><strong>{{ item.label }}</strong></span>
          <b v-if="item.id === 'mail' && mailBadgeVisible && store.pendingMailCount.value > 0" class="nav-badge" aria-hidden="true">{{ mailBadgeLabel }}</b>
          <b v-if="item.id === 'offers' && pendingOfferCount > 0" class="nav-badge" aria-hidden="true">{{ offerBadgeLabel }}</b>
          <span v-if="item.id === 'interview-summary' && summaryBadgeVisible" class="nav-status-dot" aria-hidden="true"></span>
        </button>
      </nav>

      <span class="sr-status" role="status" aria-live="polite" aria-atomic="true">
        {{ store.pendingMailCount.value > 0 ? `有 ${store.pendingMailCount.value} 封待处理邮件` : '没有待处理邮件' }}
      </span>

      <div class="sidebar-account" :inert="mobileViewport">
        <button
          v-if="store.user.value"
          type="button"
          class="profile-entry"
          :class="{ active: activePage === 'profile' }"
          :aria-label="activePage === 'profile' ? `返回上一个页面，当前用户 ${sidebarDisplayName}` : `进入个人主页，当前用户 ${sidebarDisplayName}`"
          :title="activePage === 'profile' ? '返回上一个页面' : sidebarDisplayName"
          @click="toggleProfile"
        >
          <span class="profile-entry-avatar">
            <img v-if="store.user.value.avatar" :src="store.user.value.avatar" alt="">
            <AppIcon v-else name="user" :size="17" />
          </span>
          <span class="profile-entry-copy">
            <strong>{{ sidebarDisplayName }}</strong>
            <small>{{ activePage === 'profile' ? '返回上一页' : '个人主页' }}</small>
          </span>
        </button>

        <button
          class="theme-toggle icon-button"
          type="button"
          :aria-label="theme === 'dark' ? '切换为浅色模式' : '切换为暗色模式'"
          :aria-pressed="theme === 'dark'"
          :title="theme === 'dark' ? '切换为浅色模式' : '切换为暗色模式'"
          @click="toggleTheme"
        >
          <AppIcon :name="theme === 'dark' ? 'sun' : 'moon'" :size="18" />
        </button>
      </div>
    </aside>

    <main
      id="main-content"
      ref="mainContent"
      tabindex="-1"
      class="product-main"
      :class="{
        'application-page': activePage === 'applications',
        'calendar-page': activePage === 'calendar',
        'mail-page-shell': activePage === 'mail',
        'profile-page-shell': activePage === 'profile',
        'admin-page-shell': activePage === 'admin',
        'interview-summary-page': activePage === 'interview-summary',
        'bead-page-shell': activePage === 'bead'
      }"
    >
      <header v-show="activePage === 'applications'" class="topbar">
        <div id="application-toolbar-slot" class="application-toolbar-slot" :class="{ active: activePage === 'applications' }"></div>
        <button v-if="activePage === 'applications'" type="button" class="primary-action topbar-create" :disabled="!applicationWorkspaceReady" @click="createApplication">
          <AppIcon name="plus" :size="16" />
          <span>新建投递</span>
        </button>
      </header>

      <div
        class="page-content"
        :class="{
          'home-content': activePage === 'home',
          'application-content': activePage === 'applications',
          'calendar-content': activePage === 'calendar',
          'mail-content': activePage === 'mail',
          'profile-content': activePage === 'profile',
          'admin-content': activePage === 'admin',
          'stats-content': activePage === 'stats',
          'guide-content-shell': activePage === 'guide',
          'interview-summary-content': activePage === 'interview-summary',
          'bead-content': activePage === 'bead'
        }"
      >
        <KeepAlive :max="8">
          <component
            :is="pageComponents[activePage]"
            :key="activePage"
            v-bind="activePage === 'applications' ? { focusApplicationId } : activePage === 'guide' ? { closeRequest: guideCloseRequest } : {}"
            @workspace-ready="applicationWorkspaceReady = true"
            @exit-location="exitApplicationLocation"
            @navigate="navigate"
            @close="closeGuide"
            @focus-resume="focusResumeSettings"
          />
        </KeepAlive>
      </div>
    </main>
  </div>
</template>

<style scoped>
.product-shell {
  min-height: 100dvh;
  background: var(--color-background);
}

.skip-link {
  position: fixed;
  z-index: 100;
  top: 8px;
  left: 232px;
  padding: 10px 16px;
  transform: translateY(-150%);
  border-radius: var(--radius-md);
  color: var(--color-on-primary);
  background: var(--color-primary);
  text-decoration: none;
}
.skip-link:focus { transform: none; }

.sidebar {
  position: fixed;
  inset: 0 auto 0 0;
  z-index: 20;
  display: flex;
  width: var(--sidebar-width);
  flex-direction: column;
  padding: 16px 12px 14px;
  border-right: 1px solid var(--color-border);
  color: var(--rail-text);
  background: var(--rail-surface);
}

.sidebar-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 14px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 36px;
  padding: 4px 8px;
  border: 0;
  border-radius: var(--radius-md);
  color: var(--rail-current);
  background: transparent;
  text-align: left;
}
.brand:hover { background: var(--rail-hover); }
.brand > img { width: 28px; height: 28px; flex: none; border-radius: 7px; }
.brand strong { font-size: 16px; font-weight: 650; letter-spacing: -0.02em; white-space: nowrap; }

.mobile-actions { display: none; }

.sidebar nav {
  position: relative;
  isolation: isolate;
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  padding-top: 10px;
  border-top: 1px solid var(--color-border);
  overflow-y: auto;
  scrollbar-width: thin;
}

.nav-active-indicator {
  position: absolute;
  z-index: 0;
  top: 0;
  left: 0;
  border-radius: var(--radius-md);
  background: var(--rail-selected);
  box-shadow: inset 3px 0 0 var(--rail-marker);
  pointer-events: none;
  transition: transform 140ms var(--ease-out), opacity 140ms ease-out;
}

nav button {
  position: relative;
  z-index: 1;
  display: flex;
  width: 100%;
  min-height: 38px;
  align-items: center;
  gap: 10px;
  padding: 7px 10px;
  border: 0;
  border-radius: var(--radius-md);
  color: var(--rail-text);
  background: transparent;
  text-align: left;
}
nav button:hover { color: var(--rail-current); background: var(--rail-hover); }
nav button.active { color: var(--rail-active-text); background: transparent; }
nav button.active:hover { background: transparent; }

.sidebar nav button.guide-nav-item {
  margin-top: auto;
  color: var(--rail-muted);
}
.sidebar nav button.guide-nav-item:hover { color: var(--rail-current); }
.sidebar nav button.guide-nav-item.active { color: var(--rail-active-text); }

.nav-icon { display: inline-grid; width: 20px; height: 20px; flex: none; place-items: center; }
.nav-copy { min-width: 0; flex: 1; }
.nav-copy strong { font-size: 13.5px; font-weight: 550; }

.nav-badge {
  display: inline-grid;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  flex: none;
  place-items: center;
  border-radius: 999px;
  color: var(--color-on-primary);
  background: var(--color-primary);
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
}

.nav-status-dot {
  width: 7px;
  height: 7px;
  flex: none;
  margin-inline: 4px;
  border-radius: 50%;
  background: var(--color-primary);
}

.sr-status {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.sidebar-account {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  padding-top: 12px;
  margin-top: 10px;
  border-top: 1px solid var(--color-border);
}

.profile-entry {
  display: flex;
  min-width: 0;
  flex: 1;
  min-height: 44px;
  align-items: center;
  gap: 9px;
  padding: 6px 8px;
  border: 0;
  border-radius: var(--radius-md);
  color: var(--rail-current);
  background: transparent;
  text-align: left;
}
.profile-entry:hover { background: var(--rail-hover); }
.profile-entry.active { background: var(--rail-selected); }

.profile-entry-avatar {
  display: grid;
  width: 30px;
  height: 30px;
  flex: none;
  place-items: center;
  overflow: hidden;
  border: 1px solid var(--color-avatar-border);
  border-radius: 50%;
  color: var(--color-avatar-foreground);
  background: var(--color-avatar-background);
}
.profile-entry-avatar img { width: 100%; height: 100%; object-fit: cover; }

.profile-entry-copy { display: grid; min-width: 0; flex: 1; gap: 1px; }
.profile-entry-copy strong {
  overflow: hidden;
  color: var(--rail-current);
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.profile-entry-copy small { color: var(--rail-muted); font-size: 11.5px; font-weight: 450; }

.theme-toggle {
  flex: none;
  border: 1px solid var(--color-border);
  color: var(--rail-text);
  background: var(--rail-control-surface);
}
.theme-toggle:hover {
  color: var(--rail-current);
  border-color: var(--color-border-strong);
  background: var(--surface-hover);
}

/* Main content area */
.product-main {
  --workspace-gutter: clamp(20px, 2vw, 32px);
  --workspace-inset: 0px;
  width: auto;
  min-width: 0;
  margin-left: var(--sidebar-width);
  padding: 20px var(--workspace-gutter) 32px;
  background: var(--color-background);
}

.topbar {
  position: sticky;
  top: 0;
  z-index: 12;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 16px;
  margin-bottom: 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-card);
}

.topbar-create {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 14px;
  white-space: nowrap;
  flex: none;
}

.application-toolbar-slot { display: none; min-width: 0; flex: 1; }
.application-toolbar-slot.active { display: flex; }

.page-content {
  width: min(1440px, 100%);
  margin: 0 auto;
}
.page-content.application-content {
  width: 100%;
}

@media (min-width: 960px) and (min-height: 640px) {
  .product-main.application-page {
    display: grid;
    height: 100dvh;
    min-height: 0;
    padding-bottom: 16px;
    grid-template-rows: auto minmax(0, 1fr);
    overflow: hidden;
  }
  .product-main.calendar-page,
  .product-main.mail-page-shell,
  .product-main.interview-summary-page,
  .product-main.bead-page-shell {
    display: flex;
    height: 100dvh;
    min-height: 0;
    flex-direction: column;
    padding-bottom: 16px;
    overflow: hidden;
  }
  .product-main.bead-page-shell {
    padding: 16px;
  }
  .page-content.application-content,
  .page-content.calendar-content,
  .page-content.mail-content,
  .page-content.interview-summary-content,
  .page-content.bead-content {
    flex: 1;
    height: 100%;
    min-height: 0;
  }
  .page-content.bead-content {
    width: 100%;
  }
  .page-content.application-content :deep(.workspace) {
    height: 100%;
    margin-top: 0;
  }
}

@media (max-width: 820px) {
  .product-shell { width: 100%; max-width: 100%; overflow-x: clip; }
  .skip-link { left: 12px; }

  .sidebar {
    inset: 0 0 auto;
    z-index: 30;
    width: 100%;
    padding: 8px 14px;
    border-right: 0;
    border-bottom: 1px solid var(--color-border);
  }
  .sidebar-top { padding-bottom: 0; }
  .brand { padding: 4px 2px; }
  .brand strong { font-size: 15.5px; }

  .mobile-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .mobile-action {
    width: 38px;
    min-width: 38px;
    height: 38px;
    min-height: 38px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-foreground);
    background: var(--color-card);
  }
  .mobile-action.active {
    color: var(--color-primary);
    border-color: color-mix(in srgb, var(--color-primary) 45%, var(--color-border));
    background: var(--surface-selected);
  }
  .profile-shortcut img { width: 26px; height: 26px; border-radius: 50%; object-fit: cover; }

  .sidebar nav {
    position: fixed;
    inset: auto 0 0;
    z-index: 45;
    display: grid;
    width: 100%;
    min-height: calc(58px + env(safe-area-inset-bottom));
    grid-template-columns: repeat(var(--mobile-nav-count, 8), minmax(0, 1fr));
    align-content: center;
    gap: 2px;
    padding: 4px 6px calc(4px + env(safe-area-inset-bottom));
    border-top: 1px solid var(--color-border);
    background: var(--rail-surface);
    overflow: visible;
  }
  .nav-active-indicator { display: none; }

  nav button {
    display: grid;
    min-width: 0;
    min-height: 46px;
    height: 46px;
    place-items: center;
    padding: 4px 0;
    color: var(--rail-text);
    background: transparent;
  }
  nav button.guide-nav-item { margin-top: 0; color: var(--rail-text); }
  nav button.active,
  nav button.guide-nav-item.active {
    color: var(--color-primary);
    background: var(--rail-selected);
  }
  .nav-copy { display: none; }
  .nav-badge {
    position: absolute;
    top: 3px;
    right: calc(50% - 18px);
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    font-size: 10px;
  }
  .nav-status-dot { position: absolute; top: 5px; right: calc(50% - 14px); margin: 0; }
  .sidebar-account { display: none; }

  .product-main,
  .product-main.application-page,
  .product-main.calendar-page,
  .product-main.mail-page-shell,
  .product-main.profile-page-shell,
  .product-main.admin-page-shell,
  .product-main.interview-summary-page {
    --workspace-gutter: 14px;
    height: auto;
    min-height: 100dvh;
    margin-left: 0;
    padding: 68px var(--workspace-gutter) calc(84px + env(safe-area-inset-bottom));
    overflow: visible;
  }
  .product-main.bead-page-shell {
    height: 100dvh;
    min-height: 100dvh;
    margin-left: 0;
    padding: 55px 0 calc(58px + env(safe-area-inset-bottom));
    overflow: hidden;
  }

  .topbar { position: relative; top: auto; flex-wrap: wrap; gap: 10px; padding: 12px; }
  .application-toolbar-slot { width: 100%; flex: 0 0 100%; }
  .topbar-create { width: 100%; justify-content: center; }
}
</style>
