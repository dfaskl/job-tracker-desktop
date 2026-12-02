<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { api } from './api'
import AppIcon from './AppIcon.vue'

type ConfigView = { apiUrl: string; model: string; hasApiKey: boolean; lastFour: string }

const config = ref<ConfigView | null>(null)
const form = reactive({ apiUrl: 'https://api.deepseek.com', model: 'deepseek-chat', apiKey: '', clearApiKey: false })
const loading = ref(false)
const revealing = ref(false)
const showStoredKey = ref(false)
const showTypedKey = ref(false)
const storedKey = ref('')
const message = ref('')
const error = ref('')

onMounted(loadConfig)

function hideStoredKey() {
  showStoredKey.value = false
  storedKey.value = ''
}

async function loadConfig() {
  try {
    config.value = await api<ConfigView>('/api/poc/ai-sandbox/config')
    Object.assign(form, { apiUrl: config.value.apiUrl, model: config.value.model, apiKey: '', clearApiKey: false })
    hideStoredKey()
    showTypedKey.value = false
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '读取 AI 配置失败'
  }
}

async function toggleKeyVisibility() {
  error.value = ''
  if (showStoredKey.value) {
    hideStoredKey()
    return
  }
  if (showTypedKey.value) {
    showTypedKey.value = false
    return
  }
  if (form.apiKey || !config.value?.hasApiKey) {
    showTypedKey.value = true
    return
  }
  revealing.value = true
  try {
    const result = await api<{ apiKey: string }>('/api/poc/ai-sandbox/config/reveal', { method: 'POST' })
    storedKey.value = result.apiKey
    showStoredKey.value = true
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '读取 API Key 失败'
  } finally {
    revealing.value = false
  }
}

async function saveConfig() {
  loading.value = true
  message.value = ''
  error.value = ''
  try {
    config.value = await api<ConfigView>('/api/poc/ai-sandbox/config', { method: 'POST', body: JSON.stringify(form) })
    form.apiKey = ''
    form.clearApiKey = false
    hideStoredKey()
    showTypedKey.value = false
    message.value = '大模型 API 配置已保存'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '保存 AI 配置失败'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <section class="card preference-card api-card">
    <p class="hint-text">支持任意 OpenAI 兼容接口。API Key 加密保存在服务器中，点击右侧眼睛图标可查看已保存密钥。</p>
    <form class="api-form" @submit.prevent="saveConfig">
      <label class="wide">
        <span>API 地址</span>
        <input v-model="form.apiUrl" type="url" maxlength="2048" required />
      </label>
      <label>
        <span>模型名称</span>
        <input v-model="form.model" maxlength="200" required />
      </label>
      <label>
        <span>API Key {{ config?.hasApiKey ? `（已配置，末四位 ${config.lastFour}）` : '' }}</span>
        <span class="api-key-field">
          <input v-if="showStoredKey" :value="storedKey" type="text" readonly aria-label="已保存的 API Key" autocomplete="off" />
          <input
            v-else
            v-model="form.apiKey"
            :type="showTypedKey ? 'text' : 'password'"
            :class="{ 'saved-key-mask': config?.hasApiKey && !form.apiKey }"
            autocomplete="off"
            :placeholder="config?.hasApiKey ? '已保存（留空则保持不变）' : '输入 API Key'"
          />
          <button
            type="button"
            class="key-visibility icon-button"
            :disabled="revealing || loading"
            :aria-label="showStoredKey || showTypedKey ? '隐藏 API Key' : '显示 API Key'"
            :title="showStoredKey || showTypedKey ? '隐藏 API Key' : '显示 API Key'"
            :aria-pressed="showStoredKey || showTypedKey"
            @click="toggleKeyVisibility"
          >
            <AppIcon :name="showStoredKey || showTypedKey ? 'eye-off' : 'eye'" :size="16" />
          </button>
        </span>
      </label>
      <div class="api-actions wide">
        <button type="submit" class="primary-action" :disabled="loading || revealing">{{ loading ? '正在保存…' : '保存配置' }}</button>
        <label v-if="config?.hasApiKey" class="check">
          <input v-model="form.clearApiKey" type="checkbox" />
          <span>清除现有 API Key</span>
        </label>
      </div>
    </form>
    <p v-if="message" class="success" role="status">{{ message }}</p>
    <p v-if="error" class="danger" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.preference-card {
  display: grid;
  gap: 16px;
}
.hint-text {
  margin: 0;
  color: var(--color-muted-foreground);
  font-size: 13px;
  line-height: 1.55;
}
.api-form {
  display: grid;
  max-width: 680px;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
.api-form label {
  display: grid;
  gap: 6px;
  color: var(--color-foreground);
  font-size: 13px;
  font-weight: 600;
}
.api-form .wide {
  grid-column: 1 / -1;
}
.api-form .check {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--color-muted-foreground);
  font-weight: 500;
  cursor: pointer;
}
.check input {
  width: 16px;
  height: 16px;
  min-height: 16px;
  accent-color: var(--color-primary);
}
.api-key-field {
  display: flex;
  min-width: 0;
}
.api-key-field input {
  min-width: 0;
  flex: 1;
  border-radius: var(--radius-md) 0 0 var(--radius-md);
}
.api-key-field .key-visibility {
  width: 42px;
  min-width: 42px;
  min-height: 38px;
  flex: none;
  padding: 0;
  border: 1px solid var(--color-border);
  border-left: 0;
  border-radius: 0 var(--radius-md) var(--radius-md) 0;
  color: var(--color-muted-foreground);
  background: var(--color-surface-subtle);
}
.api-key-field .key-visibility:hover {
  color: var(--color-foreground);
}
.api-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 16px;
  padding-top: 4px;
}
.api-actions button {
  width: fit-content;
  min-width: 112px;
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
  .api-form {
    grid-template-columns: 1fr;
  }
  .api-form .wide {
    grid-column: auto;
  }
}
</style>
