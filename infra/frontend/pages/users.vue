<template>
  <div class="page users-page">
    <div class="header">
      <div>
        <h1>{{ t.title }}</h1>
        <p class="muted">{{ t.lead }}</p>
      </div>
      <button class="btn primary" type="button" @click="openCreate"><UiIcon name="plus" />{{ t.add }}</button>
    </div>

    <div class="card">
      <UiState v-if="loadError" kind="error" retry @retry="loadUsers">{{ loadError() }}</UiState>
      <UiState v-else-if="loading && users.length === 0" kind="loading">{{ t.loading }}</UiState>
      <UiState v-else-if="users.length === 0" kind="empty">{{ t.empty }}</UiState>
      <div v-else class="table-wrap">
        <table class="table stack interactive">
          <thead>
            <tr>
              <th>{{ t.username }}</th>
              <th>{{ t.created }}</th>
              <th>{{ t.status }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="user in users"
              :key="user.id"
              tabindex="0"
              @click="openEdit(user)"
              @keydown.enter="openEdit(user)"
            >
              <td>
                <div>
                  <strong>{{ user.username }}</strong>
                  <div class="muted small">ID: {{ user.id }}</div>
                </div>
              </td>
              <td :data-label="t.created">{{ formatDate(user.created_at) }}</td>
              <td :data-label="t.status"><span class="chip online">{{ t.active }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <UiModal v-if="createModalOpen" :title="t.newUser" @close="closeCreate">
      <form class="modal-form" novalidate @submit.prevent="createUser">
        <div class="form-group">
          <label for="create-username">{{ t.username }}</label>
          <input id="create-username" v-model="createForm.username" type="text" autocomplete="off" autocapitalize="none" />
        </div>
        <div class="form-group">
          <label for="create-password">{{ t.password }}</label>
          <input id="create-password" v-model="createForm.password" type="password" autocomplete="new-password" />
        </div>
        <p v-if="createStatus" class="note error" role="alert">{{ createStatus() }}</p>
        <div class="actions">
          <button class="btn primary" type="submit" :disabled="saving">{{ t.create }}</button>
          <button class="btn ghost" type="button" @click="closeCreate">{{ t.cancel }}</button>
        </div>
      </form>
    </UiModal>

    <UiModal v-if="editModalOpen" :title="editTitle" @close="closeEdit">
      <form class="modal-form" novalidate @submit.prevent="saveEdit">
        <div class="form-group">
          <label for="edit-username">{{ t.username }}</label>
          <input id="edit-username" v-model="editForm.username" type="text" autocomplete="off" autocapitalize="none" />
        </div>
        <div class="form-group">
          <label for="edit-password">{{ t.newPassword }}</label>
          <input id="edit-password" v-model="editForm.password" type="password" autocomplete="new-password" :placeholder="t.keepPassword" />
        </div>
        <p v-if="editStatus" class="note error" role="alert">{{ editStatus() }}</p>
        <div class="actions">
          <button class="btn primary" type="submit" :disabled="saving">{{ t.save }}</button>
          <button class="btn ghost" type="button" @click="closeEdit">{{ t.cancel }}</button>
          <button class="btn danger ghost delete" type="button" :disabled="saving" @click="confirmDelete">{{ t.remove }}</button>
        </div>
      </form>
    </UiModal>
  </div>
</template>

<script setup lang="ts">
import { apiErrorText } from '~/utils/apiError'

definePageMeta({ layout: 'admin' })
const t = useText({
  ru: {
    title: 'Пользователи',
    lead: 'У всех одинаковый доступ: приборы, измерения и команды.',
    add: 'Добавить',
    loading: 'Загружаем пользователей…',
    empty: 'Пользователей пока нет',
    username: 'Логин',
    created: 'Создан',
    status: 'Статус',
    active: 'Активен',
    newUser: 'Новый пользователь',
    password: 'Пароль',
    newPassword: 'Новый пароль',
    keepPassword: 'Пусто — не менять',
    create: 'Создать',
    save: 'Сохранить',
    cancel: 'Отмена',
    remove: 'Удалить',
    confirmRemove: (name: string) => `Удалить пользователя ${name}?`,
    incomplete: 'Введите логин и пароль',
    loadFailed: 'Не удалось загрузить пользователей',
    createFailed: 'Не удалось создать пользователя',
    saveFailed: 'Не удалось обновить пользователя',
    removeFailed: 'Не удалось удалить пользователя',
  },
  en: {
    title: 'Users',
    lead: 'Everyone has the same access: instruments, measurements and commands.',
    add: 'Add user',
    loading: 'Loading users…',
    empty: 'No users yet',
    username: 'Username',
    created: 'Created',
    status: 'Status',
    active: 'Active',
    newUser: 'New user',
    password: 'Password',
    newPassword: 'New password',
    keepPassword: 'Leave blank to keep the current one',
    create: 'Create',
    save: 'Save',
    cancel: 'Cancel',
    remove: 'Delete',
    confirmRemove: (name: string) => `Delete user ${name}?`,
    incomplete: 'Enter a username and a password',
    loadFailed: 'Could not load users',
    createFailed: 'Could not create the user',
    saveFailed: 'Could not update the user',
    removeFailed: 'Could not delete the user',
  },
})
useHead(() => ({ title: t.value.title }))

const { apiFetch } = useApi()

const users = ref<any[]>([])
const createForm = reactive({ username: '', password: '' })
/** Messages are functions, so that they follow a language switch. */
type Message = (() => string) | null
const createStatus = ref<Message>(null)
const loading = ref(true)
const loadError = ref<Message>(null)
const saving = ref(false)
const createModalOpen = ref(false)
const editModalOpen = ref(false)
const editStatus = ref<Message>(null)
const editForm = reactive({ id: '', username: '', password: '' })
const editTitle = ref('')

async function loadUsers() {
  loading.value = true
  try {
    users.value = await apiFetch<any[]>('/api/users')
    loadError.value = null
  } catch (e: any) {
    loadError.value = () => apiErrorText(e, t.value.loadFailed)
  } finally {
    loading.value = false
  }
}

function formatDate(value: string) {
  return new Date(value).toLocaleString(currentFormat())
}

function openCreate() {
  createModalOpen.value = true
  createStatus.value = null
  createForm.username = ''
  createForm.password = ''
}

function closeCreate() {
  createModalOpen.value = false
}

function openEdit(user: any) {
  editModalOpen.value = true
  editStatus.value = null
  editForm.id = user.id
  editForm.username = user.username
  editTitle.value = user.username
  editForm.password = ''
}

function closeEdit() {
  editModalOpen.value = false
}

async function createUser() {
  if (!createForm.username || !createForm.password) {
    createStatus.value = () => t.value.incomplete
    return
  }
  createStatus.value = null
  saving.value = true
  try {
    await apiFetch('/api/users', {
      method: 'POST',
      body: { ...createForm },
    })
    closeCreate()
    await loadUsers()
  } catch (e: any) {
    createStatus.value = () => apiErrorText(e, t.value.createFailed)
  } finally {
    saving.value = false
  }
}

async function saveEdit() {
  saving.value = true
  try {
    await apiFetch(`/api/users/${editForm.id}`, {
      method: 'PATCH',
      body: {
        username: editForm.username,
        password: editForm.password || undefined,
      },
    })
    closeEdit()
    await loadUsers()
  } catch (e: any) {
    editStatus.value = () => apiErrorText(e, t.value.saveFailed)
  } finally {
    saving.value = false
  }
}

async function confirmDelete() {
  if (!confirm(t.value.confirmRemove(editForm.username))) return
  saving.value = true
  try {
    await apiFetch(`/api/users/${editForm.id}`, { method: 'DELETE' })
    closeEdit()
    await loadUsers()
  } catch (e: any) {
    editStatus.value = () => apiErrorText(e, t.value.removeFailed)
  } finally {
    saving.value = false
  }
}

onMounted(loadUsers)
</script>

<style scoped>
.users-page { max-width: 960px; }
.modal-form { display: flex; flex-direction: column; gap: 16px; }
.delete { margin-left: auto; }
</style>
