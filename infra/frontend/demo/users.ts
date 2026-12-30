/** Users of the demo cabinet. Passwords are checked for presence and thrown away. */
import { DAY } from './physics'
import { fail, isoTime, newId } from './support'

type User = { id: string; username: string; created_at: string }

const joined = Date.UTC(2025, 8, 1, 7, 20)

let users: User[] = [
  { id: 'demo-user-1', username: 'demo', created_at: isoTime(joined) },
  { id: 'demo-user-2', username: 'observer', created_at: isoTime(joined + 2 * DAY) },
  { id: 'demo-user-3', username: 'engineer', created_at: isoTime(joined + 44 * DAY) },
  { id: 'demo-user-4', username: 'data-analyst', created_at: isoTime(joined + 131 * DAY) },
]

const checkName = (raw: unknown, except?: User) => {
  const username = String(raw ?? '').trim()
  if (!username) fail(422, { ru: 'Введите логин', en: 'Enter a username' })
  if (users.some((user) => user !== except && user.username === username)) {
    fail(409, { ru: 'Такой логин уже занят', en: 'This username is already taken' })
  }
  return username
}

export const listUsers = () => users
export const currentUser = () => users[0] ?? null

export const createUser = (body: any) => {
  const username = checkName(body?.username)
  if (!body?.password) fail(422, { ru: 'Введите пароль', en: 'Enter a password' })
  const user = { id: newId('user'), username, created_at: isoTime(Date.now()) }
  users = [...users, user]
  return user
}

export const updateUser = (id: string, body: any) => {
  const user = users.find((item) => item.id === id) ?? fail(404, 'not_found')
  if (body?.username) user.username = checkName(body.username, user)
  return user
}

export const deleteUser = (id: string) => {
  users = users.filter((user) => user.id !== id)
  return { status: 'ok' }
}
