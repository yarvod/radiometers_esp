/** The part of the mqtt.js client that the cabinet uses, with simulated devices instead of a broker. */
import type { MqttClient } from 'mqtt'
import { devices } from './devices'
import { LiveDevice } from './simulator'

type Listener = (...args: any[]) => void
type Callback = (error?: Error | null, ...rest: any[]) => void

const TICK_MS = 250

const matches = (filter: string, topic: string) => {
  const wanted = filter.split('/')
  const parts = topic.split('/')
  return wanted.length === parts.length && wanted.every((part, i) => part === '+' || part === parts[i])
}

const callbackOf = (args: unknown[]) => args.find((arg): arg is Callback => typeof arg === 'function')

class DemoMqttClient {
  connected = true
  private readonly listeners = new Map<string, Set<Listener>>()
  private readonly filters = new Set<string>()
  private readonly live = new Map<string, LiveDevice>()
  private readonly timer: ReturnType<typeof setInterval>

  constructor() {
    for (const device of devices) {
      if (device.silentSince !== null) continue
      this.live.set(device.id, new LiveDevice(device, (topic, payload) => this.deliver(`${device.id}/${topic}`, payload)))
    }
    this.timer = setInterval(() => this.live.forEach((device) => device.tick()), TICK_MS)
  }

  on(event: string, listener: Listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event)!.add(listener)
    return this
  }

  off(event: string, listener: Listener) {
    this.listeners.get(event)?.delete(listener)
    return this
  }

  subscribe(topic: string | string[], ...rest: unknown[]) {
    const topics = [topic].flat()
    topics.forEach((item) => this.filters.add(item))
    const callback = callbackOf(rest)
    if (callback) setTimeout(() => callback(null, topics.map((item) => ({ topic: item, qos: 0 }))))
    return this
  }

  unsubscribe(topic: string | string[], ...rest: unknown[]) {
    ;[topic].flat().forEach((item) => this.filters.delete(item))
    const callback = callbackOf(rest)
    if (callback) setTimeout(() => callback(null))
    return this
  }

  publish(topic: string, message: unknown, ...rest: unknown[]) {
    const callback = callbackOf(rest)
    if (callback) setTimeout(() => callback(this.connected ? null : new Error('client disconnecting')))
    const [id, channel] = topic.split('/')
    if (this.connected && channel === 'cmd') this.live.get(id)?.receive(JSON.parse(String(message)))
    return this
  }

  end(...args: unknown[]) {
    if (this.connected) {
      this.connected = false
      clearInterval(this.timer)
      this.emit('close')
    }
    callbackOf(args)?.()
    return this
  }

  private emit(event: string, ...args: unknown[]) {
    this.listeners.get(event)?.forEach((listener) => listener(...args))
  }

  private deliver(topic: string, payload: unknown) {
    if (![...this.filters].some((filter) => matches(filter, topic))) return
    this.emit('message', topic, JSON.stringify(payload))
  }
}

export const createDemoMqtt = () => new DemoMqttClient() as unknown as MqttClient
