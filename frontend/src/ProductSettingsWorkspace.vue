<script setup lang="ts">
import { onActivated, onBeforeUnmount, onMounted, ref } from 'vue'
import AccountManagement from './AccountManagement.vue'
import ResumeSettings from './ResumeSettings.vue'
import AppIcon from './AppIcon.vue'
import ProductPreferences from './ProductPreferences.vue'
import ProductDataManagement from './ProductDataManagement.vue'
import MailAccountSettings from './MailAccountSettings.vue'
import BackupManagement from './BackupManagement.vue'
import McpAccessSettings from './McpAccessSettings.vue'

type SectionId = 'center' | 'resume' | 'ai' | 'mail' | 'mcp' | 'data'
type SectionMeta = { id: SectionId; label: string; icon: string; title: string; subtitle: string }

const sections: SectionMeta[] = [
  { id: 'center', label: '个人中心', icon: 'user', title: '个人中心', subtitle: '管理头像、显示昵称与账户安全设置。' },
  { id: 'resume', label: '我的简历', icon: 'file-text', title: '我的简历', subtitle: '维护教育、实习与项目经历，供 AI 面试考点汇总参考。' },
  { id: 'ai', label: '大模型 API', icon: 'sparkles', title: '大模型 API', subtitle: '配置 OpenAI 兼容接口，用于邮件解析、排期建议与考点汇总。' },
  { id: 'mail', label: '邮件配置', icon: 'mail', title: '邮件配置', subtitle: '通过 IMAP 客户端授权码接入邮箱，自动同步招聘邮件。' },
  { id: 'mcp', label: 'MCP 访问', icon: 'key', title: 'MCP 访问', subtitle: '创建和管理个人访问令牌，供本地 AI 工具读取或更新求职进度。' },
  { id: 'data', label: '数据管理', icon: 'database', title: '数据管理', subtitle: '管理公司官网库、导入导出业务数据以及恢复云端历史备份。' }
]

function sectionFromHash(): SectionId {
  const query = new URLSearchParams(window.location.hash.split('?')[1] || '')
  const section = query.get('section')
  return sections.some(item => item.id === section) ? (section as SectionId) : 'center'
}

const activeSection = ref<SectionId>(sectionFromHash())
let pendingSectionHash: string | null = null

function selectSection(section: SectionId) {
  activeSection.value = section
  const nextHash = `#/profile?section=${section}`
  if (window.location.hash !== nextHash) {
    pendingSectionHash = nextHash
    window.location.hash = `/profile?section=${section}`
  }
}

function syncSectionFromHash() {
  activeSection.value = sectionFromHash()
}

const onHashChange = () => {
  const page = window.location.hash.replace(/^#\/?/, '').split('?')[0]
  if (page === 'profile' || page === 'settings') {
    if (pendingSectionHash === window.location.hash) {
      pendingSectionHash = null
      return
    }
    syncSectionFromHash()
  } else {
    pendingSectionHash = null
  }
}

onMounted(() => {
  window.addEventListener('hashchange', onHashChange)
  syncSectionFromHash()
})
onActivated(() => {
  syncSectionFromHash()
})
onBeforeUnmount(() => {
  window.removeEventListener('hashchange', onHashChange)
})
</script>

<template>
  <div class="profile-workspace">
    <header class="profile-page-head">
      <h1>个人与设置</h1>
      <p>管理账号资料、简历背景、模型接口与数据同步配置。</p>
    </header>

    <div class="profile-layout">
      <nav class="settings-nav" role="tablist" aria-label="个人设置目录">
        <a
          v-for="section in sections"
          :id="`profile-nav-${section.id}`"
          :key="section.id"
          role="tab"
          :href="`#/profile?section=${section.id}`"
          :aria-selected="activeSection === section.id"
          :aria-controls="`profile-section-${section.id}`"
          :class="{ active: activeSection === section.id }"
          @click.left.exact.prevent="selectSection(section.id)"
        >
          <AppIcon :name="section.icon" :size="16" />
          <span>{{ section.label }}</span>
        </a>
      </nav>

      <div class="settings-content">
        <section
          v-for="section in sections"
          v-show="activeSection === section.id"
          :id="`profile-section-${section.id}`"
          :key="section.id"
          role="tabpanel"
          :aria-labelledby="`profile-nav-${section.id}`"
          class="profile-section"
          :class="{ 'data-sections': section.id === 'data' }"
        >
          <header class="section-panel-header">
            <h2>{{ section.title }}</h2>
            <p>{{ section.subtitle }}</p>
          </header>

          <AccountManagement v-if="section.id === 'center'" />
          <ResumeSettings v-else-if="section.id === 'resume'" />
          <ProductPreferences v-else-if="section.id === 'ai'" />
          <MailAccountSettings v-else-if="section.id === 'mail'" />
          <McpAccessSettings v-else-if="section.id === 'mcp'" />
          <div v-else class="data-stack">
            <ProductDataManagement />
            <BackupManagement />
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.profile-workspace {
  width: min(1080px, 100%);
  min-height: 100%;
  margin: 0 auto;
  padding: var(--space-lg) 0 var(--space-xl);
}
.profile-page-head {
  display: grid;
  gap: 4px;
  margin-bottom: 20px;
}
.profile-page-head h1 {
  margin: 0;
  font-size: 20px;
  font-weight: 650;
  color: var(--color-foreground);
  letter-spacing: -0.01em;
}
.profile-page-head p {
  margin: 0;
  font-size: 13px;
  color: var(--color-muted-foreground);
}

.profile-layout {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr);
  align-items: start;
  gap: 24px;
}

.settings-nav {
  position: sticky;
  top: 20px;
  display: grid;
  gap: 4px;
  padding: 6px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-card);
}
.settings-nav a {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 38px;
  padding: 8px 12px;
  border-radius: var(--radius-md);
  color: var(--color-muted-foreground);
  font-size: 13px;
  font-weight: 500;
  text-decoration: none;
  transition: color 0.15s ease, background-color 0.15s ease;
}
.settings-nav a:hover {
  color: var(--color-foreground);
  background: var(--color-surface-hover);
}
.settings-nav a.active {
  color: var(--color-primary);
  background: var(--surface-selected);
  font-weight: 600;
}
.settings-nav a:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: -2px;
}

.settings-content {
  min-width: 0;
}
.profile-section {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 20px;
  min-width: 0;
  padding: 24px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-card);
}
.section-panel-header {
  display: grid;
  gap: 4px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--color-border);
}
.section-panel-header h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 650;
  color: var(--color-foreground);
}
.section-panel-header p {
  margin: 0;
  font-size: 13px;
  color: var(--color-muted-foreground);
  line-height: 1.5;
}

.profile-section > :deep(.card) {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}
.data-stack {
  display: grid;
  gap: 20px;
}
.data-stack > :deep(.card) {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}
.data-stack > :deep(.backup-card) {
  padding-top: 20px;
  border-top: 1px solid var(--color-border);
}

@media (max-width: 860px) {
  .profile-layout {
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
  }
  .settings-nav {
    position: static;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px;
  }
  .settings-nav a {
    justify-content: center;
    padding: 8px 6px;
    font-size: 12px;
  }
}

@media (max-width: 600px) {
  .profile-workspace {
    padding-top: 12px;
  }
  .settings-nav {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .profile-section {
    padding: 16px;
  }
}
</style>

<style src="./ProductSettingsWorkspace.presentation.css"></style>
