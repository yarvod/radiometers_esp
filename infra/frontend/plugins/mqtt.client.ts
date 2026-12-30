import { defineNuxtPlugin, useRuntimeConfig } from '#app'
import type { MqttClient } from 'mqtt'
import { areaOf, servedLocally } from '~/utils/area'

type MqttCredentials = { username: string | null; password: string | null }

const CREDENTIALS_RETRY_MS = 5000

/** The broker is behind `/mqtt` of every public domain; the configured address is for development. */
const mqttUrl = (configured: string) => {
  if (servedLocally() && configured) return configured
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}/mqtt`
}

/**
 * The broker password must not be in the page: anyone can open the site.
 * Only a signed-in user gets it, so the client is created idle and connects
 * after the API has returned the credentials.
 */
async function connectWithCredentials(client: MqttClient, load: () => Promise<MqttCredentials>) {
  try {
    const credentials = await load()
    client.options.username = credentials.username || undefined
    client.options.password = credentials.password || undefined
    client.connect()
  } catch (error: any) {
    // 401 has already sent the user to the login page.
    if (error?.response?.status === 401) return
    console.warn('MQTT credentials are unavailable, retrying', error)
    setTimeout(() => void connectWithCredentials(client, load), CREDENTIALS_RETRY_MS)
  }
}

export default defineNuxtPlugin(async (nuxtApp) => {
  const area = areaOf(window.location.pathname)
  if (area === 'site') return

  if (area === 'demo') {
    const { createDemoMqtt } = await import('~/demo/mqtt')
    nuxtApp.provide('mqtt', createDemoMqtt())
    return
  }

  const token = useCookie('access_token')
  if (!token.value) return

  const { default: mqtt } = await import('mqtt')
  const client = mqtt.connect(mqttUrl(useRuntimeConfig().public.mqttUrl), {
    manualConnect: true,
    protocolVersion: 4,
    reconnectPeriod: 3000,
    connectTimeout: 8000,
    clean: true,
    resubscribe: true,
    queueQoSZero: false,
  })
  nuxtApp.provide('mqtt', client)

  const { apiFetch } = useApi()
  void connectWithCredentials(client, () => apiFetch<MqttCredentials>('/api/mqtt/credentials'))
})

declare module '#app' {
  interface NuxtApp {
    $mqtt: MqttClient
  }
}
