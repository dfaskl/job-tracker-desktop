<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import { api } from './api'
import { useJobTrackerStore, type User } from './jobTrackerStore'

const store = useJobTrackerStore()
const profile = reactive({ displayName: '', avatar: '' })
const password = reactive({ current: '', next: '', confirm: '' })
const savingProfile = ref(false)
const savingPassword = ref(false)
const loggingOut = ref(false)
const processingAvatar = ref(false)
const showCurrent = ref(false)
const showNext = ref(false)
const message = ref('')
const profileError = ref('')
const passwordError = ref('')
const avatarInput = ref<HTMLInputElement | null>(null)
const passwordDialog = ref<HTMLDialogElement | null>(null)
const currentPasswordInput = ref<HTMLInputElement | null>(null)

const defaultName = computed(() => String(store.user.value?.email || '').split('@')[0] || '未命名用户')
const savedDisplayName = computed(() => store.user.value?.displayName || defaultName.value)
const savedAvatar = computed(() => store.user.value?.avatar || '')
const avatarInitial = computed(() => (profile.displayName || defaultName.value).trim().slice(0, 1).toUpperCase())
const hasProfileChanges = computed(() => profile.displayName.trim() !== savedDisplayName.value || profile.avatar !== savedAvatar.value)

watch(() => store.user.value, user => {
  profile.displayName = user?.displayName || defaultName.value
  profile.avatar = user?.avatar || ''
}, { immediate: true })

async function saveProfile() {
  savingProfile.value = true
  message.value = ''
  profileError.value = ''
  try {
    const result = await api<{ user: User; message: string }>('/api/poc/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({ displayName: profile.displayName, avatar: profile.avatar })
    })
    store.setUser(result.user)
    profile.displayName = result.user.displayName || defaultName.value
    profile.avatar = result.user.avatar || ''
    message.value = '个人资料已更新'
  } catch (cause) {
    profileError.value = cause instanceof Error ? cause.message : '个人资料更新失败'
  } finally {
    savingProfile.value = false
  }
}

function selectAvatar() { avatarInput.value?.click() }

async function handleAvatar(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  profileError.value = ''
  message.value = ''
  if (!file.type.startsWith('image/')) { profileError.value = '请选择图片文件'; return }
  if (file.size > 12 * 1024 * 1024) { profileError.value = '原始图片不能超过 12 MB'; return }
  processingAvatar.value = true
  try {
    profile.avatar = await resizeAvatar(file)
  } catch (cause) {
    console.warn('Avatar processing failed', cause)
    profileError.value = '无法读取这张图片，请换用 PNG、JPEG 或 WebP 图片重试'
  } finally {
    processingAvatar.value = false
  }
}

async function resizeAvatar(file: File) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const context = canvas.getContext('2d')
  if (!context) throw new Error('canvas unavailable')
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'

  let source: CanvasImageSource
  let width = 0
  let height = 0
  let bitmap: ImageBitmap | null = null
  let objectUrl = ''
  try {
    if ('createImageBitmap' in window) {
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
        source = bitmap
        width = bitmap.width
        height = bitmap.height
      } catch {
        const decoded = await loadImage(file)
        source = decoded.image
        width = decoded.image.naturalWidth
        height = decoded.image.naturalHeight
        objectUrl = decoded.url
      }
    } else {
      const decoded = await loadImage(file)
      source = decoded.image
      width = decoded.image.naturalWidth
      height = decoded.image.naturalHeight
      objectUrl = decoded.url
    }
    if (!width || !height) throw new Error('empty image')
    const size = Math.min(width, height)
    context.drawImage(source, (width - size) / 2, (height - size) / 2, size, size, 0, 0, 256, 256)
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('image encoding failed')), 'image/jpeg', 0.88))
    return await blobToDataUrl(blob)
  } finally {
    bitmap?.close()
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  }
}

function loadImage(file: File) {
  return new Promise<{ image: HTMLImageElement; url: string }>((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => resolve({ image, url })
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image decode failed')) }
    image.src = url
  })
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('image read failed'))
    reader.onerror = () => reject(reader.error || new Error('image read failed'))
    reader.readAsDataURL(blob)
  })
}

function removeAvatar() { profile.avatar = ''; message.value = ''; profileError.value = '' }

async function changePassword() {
  message.value = ''
  passwordError.value = ''
  if (password.next !== password.confirm) { passwordError.value = '两次输入的新密码不一致'; return }
  savingPassword.value = true
  try {
    await api('/api/poc/auth/password', { method: 'POST', body: JSON.stringify({ currentPassword: password.current, newPassword: password.next }) })
    resetPasswordForm()
    passwordDialog.value?.close()
    message.value = '密码已更新，其他设备上的登录已退出'
  } catch (cause) {
    passwordError.value = cause instanceof Error ? cause.message : '密码更新失败'
  } finally {
    savingPassword.value = false
  }
}

async function logout() {
  loggingOut.value = true
  try { await store.logout() } finally { loggingOut.value = false }
}

async function openPasswordDialog() {
  resetPasswordForm()
  passwordError.value = ''
  message.value = ''
  passwordDialog.value?.showModal()
  await nextTick()
  currentPasswordInput.value?.focus()
}

function closePasswordDialog() { if (!savingPassword.value) passwordDialog.value?.close() }
function closePasswordFromBackdrop(event: MouseEvent) { if (event.target === passwordDialog.value) closePasswordDialog() }
function handlePasswordCancel(event: Event) { if (savingPassword.value) event.preventDefault() }
function resetPasswordForm() { password.current = ''; password.next = ''; password.confirm = ''; showCurrent.value = false; showNext.value = false }
</script>

<template>
  <section class="card account-card">
    <div class="identity-row">
      <button type="button" class="avatar-button" :disabled="processingAvatar" aria-label="选择新头像" title="点击更换头像" @click="selectAvatar">
        <img v-if="profile.avatar" :src="profile.avatar" alt="当前头像">
        <span v-else aria-hidden="true">{{ avatarInitial }}</span>
        <i aria-hidden="true"><AppIcon name="edit" :size="13" /></i>
      </button>
      <div class="identity-copy">
        <strong>{{ profile.displayName || defaultName }}</strong>
        <span>{{ store.user.value?.email }}</span>
        <div class="avatar-inline-actions">
          <button type="button" class="secondary compact-btn" :disabled="processingAvatar" @click="selectAvatar">
            {{ processingAvatar ? '正在处理…' : '更换头像' }}
          </button>
          <button v-if="profile.avatar" type="button" class="ghost-btn compact-btn" @click="removeAvatar">移除头像</button>
        </div>
      </div>
      <input ref="avatarInput" class="avatar-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" @change="handleAvatar">
    </div>

    <form class="account-form" @submit.prevent="saveProfile">
      <label class="field-group">
        <span>昵称</span>
        <input v-model.trim="profile.displayName" maxlength="32" autocomplete="nickname" required :placeholder="defaultName">
        <small>用于首页问候、小组日程与个人主页展示。</small>
      </label>

      <div class="form-submit-row">
        <button type="submit" class="primary-action" :disabled="savingProfile || processingAvatar || !hasProfileChanges">
          {{ savingProfile ? '正在保存…' : '保存个人资料' }}
        </button>
        <span v-if="hasProfileChanges" class="dirty-hint">有未保存的修改</span>
      </div>
    </form>

    <p v-if="message" class="success" role="status">{{ message }}</p>
    <p v-if="profileError" class="danger" role="alert">{{ profileError }}</p>

    <div class="security-divider">
      <div class="security-row">
        <div>
          <strong>登录密码</strong>
          <small>建议定期更新密码，修改后其他设备会自动退出登录。</small>
        </div>
        <button type="button" class="secondary" @click="openPasswordDialog">修改密码</button>
      </div>

      <div class="security-row">
        <div>
          <strong>退出当前账号</strong>
          <small>退出后需要重新输入邮箱和密码才能访问你的数据。</small>
        </div>
        <button type="button" class="logout-button" :disabled="loggingOut" @click="logout">
          <AppIcon name="logout" :size="15" />
          <span>{{ loggingOut ? '正在退出…' : '退出登录' }}</span>
        </button>
      </div>
    </div>
  </section>

  <dialog ref="passwordDialog" class="password-dialog" aria-labelledby="password-dialog-title" @click="closePasswordFromBackdrop" @cancel="handlePasswordCancel">
    <div class="password-dialog-content">
      <button type="button" class="modal-close icon-button" :disabled="savingPassword" aria-label="关闭修改密码窗口" title="关闭" @click="closePasswordDialog">
        <AppIcon name="close" :size="16" />
      </button>
      <header>
        <h2 id="password-dialog-title">修改密码</h2>
        <p>请输入当前密码，并设置一个至少 10 位的新密码。</p>
      </header>
      <form class="password-form" @submit.prevent="changePassword">
        <label class="field-group">
          <span>当前密码</span>
          <span class="password-field">
            <input ref="currentPasswordInput" v-model="password.current" :type="showCurrent ? 'text' : 'password'" autocomplete="current-password" required>
            <button type="button" class="visibility icon-button" :aria-label="showCurrent ? '隐藏当前密码' : '显示当前密码'" :title="showCurrent ? '隐藏密码' : '显示密码'" @click="showCurrent = !showCurrent">
              <AppIcon :name="showCurrent ? 'eye-off' : 'eye'" :size="16" />
            </button>
          </span>
        </label>
        <label class="field-group">
          <span>新密码</span>
          <span class="password-field">
            <input v-model="password.next" :type="showNext ? 'text' : 'password'" minlength="10" maxlength="128" autocomplete="new-password" required placeholder="至少 10 位">
            <button type="button" class="visibility icon-button" :aria-label="showNext ? '隐藏新密码' : '显示新密码'" :title="showNext ? '隐藏密码' : '显示密码'" @click="showNext = !showNext">
              <AppIcon :name="showNext ? 'eye-off' : 'eye'" :size="16" />
            </button>
          </span>
        </label>
        <label class="field-group">
          <span>确认新密码</span>
          <input v-model="password.confirm" :type="showNext ? 'text' : 'password'" minlength="10" maxlength="128" autocomplete="new-password" required>
        </label>
        <p v-if="passwordError" class="danger" role="alert">{{ passwordError }}</p>
        <div class="dialog-actions">
          <button type="button" class="secondary" :disabled="savingPassword" @click="closePasswordDialog">取消</button>
          <button type="submit" class="primary-action" :disabled="savingPassword">{{ savingPassword ? '正在更新…' : '确认修改' }}</button>
        </div>
      </form>
    </div>
  </dialog>
</template>

<style scoped>
.account-card {
  display: grid;
  align-content: start;
  gap: 20px;
}

.identity-row {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.avatar-button {
  position: relative;
  display: grid;
  width: 68px;
  min-width: 68px;
  height: 68px;
  place-items: center;
  padding: 0;
  overflow: hidden;
  border: 2px solid var(--color-card);
  border-radius: 50%;
  color: var(--color-on-primary);
  background: var(--color-primary);
  font-size: 24px;
  font-weight: 700;
  cursor: pointer;
}
.avatar-button img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.avatar-button > i {
  position: absolute;
  right: 0;
  bottom: 0;
  display: grid;
  width: 22px;
  height: 22px;
  place-items: center;
  border: 1.5px solid var(--color-card);
  border-radius: 50%;
  color: var(--color-foreground);
  background: var(--color-card);
}
.identity-copy {
  display: grid;
  min-width: 0;
  gap: 3px;
}
.identity-copy strong {
  overflow: hidden;
  font-size: 16px;
  font-weight: 650;
  color: var(--color-foreground);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.identity-copy span {
  overflow: hidden;
  color: var(--color-muted-foreground);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.avatar-inline-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 6px;
}
.compact-btn {
  min-height: 32px;
  padding: 5px 11px;
  font-size: 12px;
}
.ghost-btn {
  border: 1px solid transparent;
  color: var(--color-muted-foreground);
  background: transparent;
}
.ghost-btn:hover {
  color: var(--color-foreground);
  background: var(--color-surface-hover);
}
.avatar-input {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
}

.account-form {
  display: grid;
  max-width: 480px;
  gap: 14px;
}
.field-group {
  display: grid;
  gap: 6px;
}
.field-group > span {
  color: var(--color-foreground);
  font-size: 13px;
  font-weight: 600;
}
.field-group small {
  color: var(--color-muted-foreground);
  font-size: 12px;
  line-height: 1.5;
}
.form-submit-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.form-submit-row .primary-action {
  width: fit-content;
  min-width: 124px;
}
.form-submit-row .primary-action:disabled {
  color: var(--color-muted-foreground);
  background: var(--color-muted);
  border-color: var(--color-border);
  opacity: 0.9;
  cursor: not-allowed;
}
.dirty-hint {
  font-size: 12px;
  color: var(--color-warning);
  font-weight: 500;
}

.security-divider {
  display: grid;
  gap: 14px;
  padding-top: 18px;
  border-top: 1px solid var(--color-border);
}
.security-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.security-row > div {
  display: grid;
  gap: 3px;
  min-width: 0;
}
.security-row strong {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-foreground);
}
.security-row small {
  color: var(--color-muted-foreground);
  font-size: 12px;
  line-height: 1.45;
}
.security-row button {
  flex: none;
  white-space: nowrap;
}
.logout-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--color-destructive);
  border: 1px solid color-mix(in srgb, var(--color-destructive) 32%, var(--color-border));
  background: color-mix(in srgb, var(--color-destructive) 6%, var(--color-card));
}
.logout-button:hover {
  border-color: color-mix(in srgb, var(--color-destructive) 52%, var(--color-border));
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

.password-dialog {
  width: min(460px, calc(100vw - 32px));
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  color: var(--color-card-foreground);
  background: var(--color-card);
  box-shadow: var(--shadow-lg);
}
.password-dialog::backdrop {
  background: rgba(15, 23, 42, 0.56);
  backdrop-filter: blur(3px);
}
.password-dialog-content {
  position: relative;
  display: grid;
  gap: 18px;
  padding: 24px;
}
.password-dialog .modal-close {
  position: absolute;
  top: 14px;
  right: 14px;
  width: 34px;
  height: 34px;
  min-width: 34px;
  min-height: 34px;
  padding: 0;
}
.password-dialog header {
  display: grid;
  gap: 4px;
  padding-right: 40px;
}
.password-dialog header h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 650;
}
.password-dialog header p {
  margin: 0;
  font-size: 13px;
  color: var(--color-muted-foreground);
}
.password-form {
  display: grid;
  gap: 14px;
}
.password-field {
  display: flex;
  min-width: 0;
}
.password-field input {
  min-width: 0;
  flex: 1;
  border-radius: var(--radius-md) 0 0 var(--radius-md);
}
.password-field .visibility {
  width: 44px;
  min-width: 44px;
  min-height: 38px;
  padding: 0;
  border: 1px solid var(--color-border);
  border-left: 0;
  border-radius: 0 var(--radius-md) var(--radius-md) 0;
  color: var(--color-muted-foreground);
  background: var(--color-surface-subtle);
}
.password-field .visibility:hover {
  color: var(--color-foreground);
}
.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 4px;
}

@media (max-width: 560px) {
  .identity-row {
    align-items: flex-start;
  }
  .security-row {
    flex-direction: column;
    align-items: flex-start;
  }
  .security-row button {
    width: 100%;
    justify-content: center;
  }
  .password-dialog-content {
    padding: 20px 16px;
  }
}
</style>
