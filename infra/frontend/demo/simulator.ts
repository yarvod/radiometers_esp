/** A working device: its thermostat, motor, measurement and network react to commands and change with time. */
import { addError, updateGps, type DemoDevice } from './devices'
import { clamp, gauss, round, seedOf, uniform } from './noise'
import { DAY, HOUR, KELVIN, MINUTE, SECOND, surfaceWeather } from './physics'
import {
  boxTemperature,
  CHANNELS,
  HEATER_GAIN_C,
  readingAt,
  REFERENCE_V,
  ROW_STEP,
  sensorTemps,
  SETPOINT_C,
  thermalAt,
  voltageOf,
  withNoise,
  type Channel,
} from './receiver'
import { isoTime, say, type Text } from './support'

type Topic = 'state' | 'measure' | 'resp' | 'error'
type Command = Record<string, any>
type Answer = { ok: boolean; message: string; data?: Record<string, unknown> }

const done = (message: string, data?: Record<string, unknown>): Answer => ({ ok: true, message, data })
/** The page shows the message of a refusal as it is. */
const refuse = (message: Text): Answer => ({ ok: false, message: say(message) })

const STATE_EVERY = 2 * SECOND
const REBOOT_MS = 9 * SECOND
/** The thermostat answers in minutes, so a visitor sees a new setpoint being reached. */
const THERMAL_LAG_S = 240
const FAN_RPM = 3300
const NITROGEN_K = 77
const SD_BYTES = 31_914_983_424

const ACTUAL_MODES: Record<string, string> = {
  base_time_60: 'MODE BASE TIME 60',
  base: 'MODE BASE',
  rover_uav: 'MODE ROVER UAV',
  rover: 'MODE ROVER',
}

const HOMING: Text = { ru: 'Зеркало ещё ищет ноль', en: 'The mirror is still finding its zero position' }
const CLOCK: Text = { ru: 'Не удалось получить время по NTP', en: 'NTP sync timed out' }

const numberOr = (value: unknown, fallback: number) => {
  const parsed = Number(value)
  return value !== null && value !== undefined && Number.isFinite(parsed) ? parsed : fallback
}

const isIpv4 = (value: unknown) =>
  typeof value === 'string' && /^\d+\.\d+\.\d+\.\d+$/.test(value) && value.split('.').every((part) => Number(part) < 256)

export class LiveDevice {
  private bootedAt: number
  private bootId: number
  private offlineUntil = 0
  private resumeLogging = false
  private onlineSince = 0
  private lastState = 0
  private later: Array<{ at: number; run: () => void }> = []

  private thermalTime: number
  /** Temperature of the module plate, °C */
  private plate = SETPOINT_C
  private heater: number
  private pid = {
    enabled: true, setpoint: SETPOINT_C, mask: 0b11, kp: 12, ki: 0.06, kd: 4,
    integral: 0, candidate: 0, error: 0, derivative: 0, raw: 0, output: 0, temperature: SETPOINT_C, held: false,
  }
  private fanPower = 60
  private fanRpm = [0.6 * FAN_RPM, 0.59 * FAN_RPM]
  private powerOn = true

  private motorTime: number
  private motor = {
    enabled: true, position: 0, target: 0, speedUs: 1500, forward: true, homed: true, status: 'at_user_zero',
    offset: 24, loggingSteps: 200, homeEachCycle: false,
  }
  private homing: { phase: 'seek' | 'found' | 'offset'; until: number } | null = null

  private log = { active: true, useMotor: true, duration: 5, filename: '' }
  private cycle: number
  private lastLoad: Record<Channel, number>

  private net: Record<string, any>
  private meteo = { poll: 9, file: 60 }
  /** When the calibration panel last asked for the state, and how many times in a row */
  private sampling = { last: 0, count: 0 }

  constructor(
    private readonly device: DemoDevice,
    private readonly send: (topic: Topic, payload: unknown) => void,
  ) {
    const now = Date.now()
    // The last power cut, at its own time for every device.
    const period = 11 * DAY
    const shift = (device.seed % 250) * HOUR
    const boots = Math.floor((now - shift) / period)
    this.bootedAt = Math.min(boots * period + shift, now - 2 * HOUR)
    this.bootId = 100 + ((boots + device.seed) % 800)
    this.heater = thermalAt(device, now).heater
    this.pid.integral = this.heater / this.pid.ki
    this.pid.candidate = this.pid.integral
    this.pid.output = this.heater
    this.thermalTime = now
    this.motorTime = now
    const rotated = Math.floor((now - 7 * MINUTE) / DAY) * DAY + 7 * MINUTE
    this.log.filename = this.fileName('', Math.max(rotated, this.bootedAt))
    this.cycle = Math.floor(now / this.cycleMs())
    this.lastLoad = readingAt(device, now).load
    const host = 10 + (seedOf(device.id) % 200)
    // Addresses are from the ranges reserved for documentation.
    this.net = {
      wifiMode: 'sta', wifiApMode: false, wifiSsid: 'demo-station', wifiStaIp: `192.0.2.${host}`, wifiApIp: '',
      ethIp: `198.51.100.${host}`, netMode: 'both', netPriority: 'eth', ethDhcp: true,
      ethStaticIp: `198.51.100.${host}`, ethStaticNetmask: '255.255.255.0',
      ethStaticGateway: '198.51.100.1', ethStaticDns: '198.51.100.1',
    }
  }

  // --- Time ------------------------------------------------------------------------

  tick(now = Date.now()) {
    const due = this.later.filter((item) => item.at <= now)
    this.later = this.later.filter((item) => item.at > now)
    due.forEach((item) => item.run())

    this.moveHeat(now)
    if (this.offlineUntil) {
      if (now < this.offlineUntil) return
      this.comeBack(now)
    }
    const wasMoving = this.isMoving()
    this.moveMotor(now)
    if (this.log.active && this.powerOn) this.measure(now)
    if (wasMoving || this.isMoving() || now - this.lastState >= STATE_EVERY) this.publishState(now)
  }

  private after(delay: number, run: () => void) {
    this.later.push({ at: Date.now() + delay, run })
  }

  private moveHeat(now: number) {
    // A browser freezes timers of a hidden tab; after a long pause the thermostat has settled anyway.
    if (now - this.thermalTime > 20 * MINUTE) {
      this.thermalTime = now
      if (this.pid.enabled) this.plate = this.pid.setpoint
    }
    while (this.thermalTime + SECOND <= now) {
      this.thermalTime += SECOND
      this.thermalStep(this.thermalTime)
    }
    const fanTarget = (this.fanPower / 100) * FAN_RPM
    this.fanRpm = this.fanRpm.map((rpm, i) => rpm + (fanTarget * (i ? 0.985 : 1) - rpm) * 0.12)
  }

  private thermalStep(time: number) {
    const { device, pid } = this
    const box = boxTemperature(device, time) - 0.05 * (this.fanPower - 60)
    this.plate += (box + (HEATER_GAIN_C * this.heater) / 100 - this.plate) / THERMAL_LAG_S
    const thermal = { offset: this.plate - SETPOINT_C, heater: this.heater }

    if (this.offlineUntil) {
      this.heater = 0
    } else if (pid.enabled) {
      const temps = sensorTemps(device, time, thermal).filter((_, i) => pid.mask & (1 << i))
      pid.temperature = temps.reduce((sum, value) => sum + value, 0) / temps.length
      const error = pid.setpoint - pid.temperature
      pid.derivative = error - pid.error
      pid.error = error
      pid.candidate = clamp(pid.integral + error, 0, 1500)
      pid.raw = pid.kp * error + pid.ki * pid.candidate + pid.kd * pid.derivative
      pid.output = clamp(pid.raw, 0, 100)
      pid.held = (pid.raw > 100 && error >= 0) || (pid.raw < 0 && error <= 0)
      if (!pid.held) pid.integral = pid.candidate
      this.heater = pid.output
    }
    const log = device.thermalLog
    if (!log.length || time - log[log.length - 1].time >= ROW_STEP) log.push({ time, ...thermal })
  }

  private isMoving() {
    return this.homing !== null || this.motor.position !== this.motor.target
  }

  private moveMotor(now: number) {
    const { motor } = this
    const steps = Math.floor(((now - this.motorTime) * 1000) / motor.speedUs)
    if (!steps && motor.position !== motor.target) return
    this.motorTime = now
    if (this.homing) {
      this.home(now, steps)
      return
    }
    const distance = motor.target - motor.position
    motor.forward = distance === 0 ? motor.forward : distance > 0
    motor.position += Math.sign(distance) * Math.min(steps, Math.abs(distance))
  }

  private home(now: number, steps: number) {
    const { motor } = this
    const homing = this.homing!
    if (homing.phase === 'seek') {
      motor.position -= steps
      motor.forward = false
      if (now < homing.until) return
      motor.status = 'hall_found'
      this.homing = { phase: 'found', until: now + 500 }
    } else if (homing.phase === 'found') {
      if (now < homing.until) return
      motor.status = 'applying_offset'
      this.homing = { phase: 'offset', until: now + Math.max(300, (Math.abs(motor.offset) * motor.speedUs) / 1000) }
    } else if (now >= homing.until) {
      Object.assign(motor, { status: 'at_user_zero', position: 0, target: 0, homed: true })
      this.homing = null
      if (this.resumeLogging) this.startLog(this.log.useMotor)
    }
  }

  // --- Measurement ---------------------------------------------------------------------

  private cycleMs() {
    return this.log.duration * SECOND * (this.log.useMotor ? 2 : 1)
  }

  private fileName(postfix: string, time: number) {
    const stamp = isoTime(time).slice(0, 19).replace(/[-:]/g, '').replace('T', '_')
    const safe = postfix.trim().replace(/[^A-Za-z0-9_-]+/g, '_')
    return `data_${stamp}${safe ? `_${safe}` : ''}_${this.bootId}.txt`
  }

  /** Half a cycle on the sky, half on the load; a finished cycle is one row. */
  private measure(now: number) {
    const { log, motor, device } = this
    const period = this.cycleMs()
    if (log.useMotor && !this.homing) motor.target = now % period < period / 2 ? 0 : motor.loggingSteps
    const cycle = Math.floor(now / period)
    if (cycle === this.cycle) return
    this.cycle = cycle
    const time = cycle * period
    const reading = withNoise(device, readingAt(device, time), Math.floor(time / ROW_STEP))
    this.lastLoad = reading.load
    const meteo = device.hasMeteo ? surfaceWeather(device.climate, time) : null
    this.send('measure', {
      timestampIso: isoTime(time),
      timestampMs: time,
      timeSource: device.gps.has_gps ? 'gps' : 'sntp',
      adc1: REFERENCE_V,
      adc2: round(reading.sky[2], 6),
      adc3: round(reading.sky[3], 6),
      temps: reading.temps.map((value) => round(value, 2)),
      tempSensors: this.sensors(reading.temps),
      busV: round(reading.busV, 3),
      busI: round(reading.busI, 3),
      busP: round(reading.busV * reading.busI, 3),
      logUseMotor: log.useMotor,
      logDuration: log.duration,
      logFilename: log.filename,
      ...(log.useMotor ? { adc1Cal: REFERENCE_V, adc2Cal: round(reading.load[2], 6), adc3Cal: round(reading.load[3], 6) } : {}),
      ...this.position(now),
      ...(meteo ? { meteo: { online: true, timestampMs: time, tempC: round(meteo.temp, 2) } } : {}),
    })
  }

  private openSpan() {
    this.device.logSpans.push({ from: Date.now(), to: null, useMotor: this.log.useMotor })
    this.cycle = Math.floor(Date.now() / this.cycleMs())
  }

  private closeSpan() {
    const last = this.device.logSpans[this.device.logSpans.length - 1]
    if (last && last.to === null) last.to = Date.now()
  }

  private startLog(useMotor: boolean, postfix = '') {
    this.closeSpan()
    this.resumeLogging = false
    Object.assign(this.log, { active: true, useMotor, filename: this.fileName(postfix, Date.now()) })
    if (useMotor) this.motor.enabled = true
    this.device.calibrationBody = 'cold'
    if (this.powerOn) this.openSpan()
  }

  private stopLog() {
    if (this.log.active && this.powerOn) this.closeSpan()
    this.log.active = false
    this.motor.target = this.motor.position
    this.device.calibrationBody = 'cold'
    this.sampling = { last: 0, count: 0 }
  }

  /**
   * While the measurement is stopped, nitrogen stands in front of the horn. A visitor cannot
   * carry black bodies, so after a finished series of samples the next one gets the warm load.
   */
  private watchSampling(now: number) {
    if (this.log.active) return
    const { sampling, device } = this
    if (now - sampling.last > 1300) {
      if (sampling.count >= 3) device.calibrationBody = device.calibrationBody === 'cold' ? 'warm' : 'cold'
      sampling.count = 0
    }
    sampling.count += 1
    sampling.last = now
  }

  private volts(now: number): Record<Channel, number> {
    const { device, log, motor } = this
    const reading = readingAt(device, now)
    const onLoad = log.active && log.useMotor && motor.position > motor.loggingSteps / 2
    const bodyK = device.calibrationBody === 'cold' ? NITROGEN_K : reading.temps[2] + KELVIN
    const result = {} as Record<Channel, number>
    for (const channel of CHANNELS) {
      const { seed, noise, slope } = device.receivers[channel]
      const flicker = (1.3 * noise * gauss(seed + 30, Math.floor(now / 250))) / slope
      const signal = onLoad ? reading.load[channel] : reading.sky[channel]
      const body = log.active ? signal : voltageOf(device, channel, bodyK, now, reading.temps[channel - 2])
      result[channel] = this.powerOn ? body + flicker : Math.abs(flicker)
    }
    return result
  }

  // --- State -----------------------------------------------------------------------------

  private sensors(temps: number[]) {
    return Object.fromEntries(
      temps.map((value, i) => [`t${i + 1}`, { value: round(value, 2), address: this.device.sensorAddresses[i], label: `t${i + 1}` }]),
    )
  }

  private position(now: number) {
    const { gnssPosition, gps, seed } = this.device
    if (!gnssPosition || !gps.has_gps || now - this.onlineSince < 12 * SECOND) return { gpsPositionValid: false }
    const second = Math.floor(now / SECOND)
    return {
      gpsPositionValid: true,
      gpsLat: round(gnssPosition.latitude + 4e-6 * gauss(seed + 71, second), 8),
      gpsLon: round(gnssPosition.longitude + 5e-6 * gauss(seed + 72, second), 8),
      gpsAlt: round((gnssPosition.altitude_m ?? 0) + 0.8 * gauss(seed + 73, second), 2),
      gpsFixQuality: 1,
      gpsSatellites: 21 + Math.round(2 * gauss(seed + 74, Math.floor(now / MINUTE))),
      gpsPositionAgeMs: 200 + Math.round(600 * uniform(seed + 75, second)),
      gpsFixAgeMs: 200 + Math.round(600 * uniform(seed + 75, second)),
    }
  }

  private gpsState(now: number) {
    const { gps, seed } = this.device
    if (!gps.has_gps) return { gpsPositionValid: false, gpsTimeValid: false }
    return {
      gpsRtcmTypes: [...gps.rtcm_types],
      gpsMode: gps.mode,
      gpsActualMode: gps.actual_mode ?? '',
      gpsAntennaShortRaw: 1,
      gpsAntennaShort: false,
      ...this.position(now),
      gpsTimeValid: true,
      gpsTimeIso: isoTime(Math.floor(now / SECOND) * SECOND),
      gpsTimeAgeMs: 100 + Math.round(700 * uniform(seed + 76, Math.floor(now / SECOND))),
    }
  }

  private meteoState(now: number) {
    const { device, meteo } = this
    if (!device.hasMeteo) return { meteoOnline: false }
    const polled = Math.floor(now / (meteo.poll * SECOND)) * meteo.poll * SECOND
    const weather = surfaceWeather(device.climate, polled)
    return {
      meteoOnline: true,
      meteoTimestampMs: polled,
      meteoTemp: round(weather.temp, 2),
      meteoHumidity: round(weather.humidity, 1),
      meteoPressure: round(weather.pressure, 2),
      meteoWindSpeed: round(weather.windSpeed, 2),
      meteoGustSpeed: round(weather.gust, 2),
      meteoWindDir: weather.windDir,
      meteoRainfall: round(weather.rainfall, 2),
      meteoLight: round(weather.light, 1),
      meteoUvi: round(weather.uvi, 2),
    }
  }

  private storageState(now: number) {
    const uptimeMs = now - this.bootedAt
    const uploads = Math.floor(uptimeMs / (10 * MINUTE))
    const failures = Math.floor(uploads / 210)
    const lastUpload = uploads * 10 * MINUTE + 3 * SECOND
    const files = Math.floor((now - this.device.installedAt) / HOUR) % 6000
    return {
      uptimeMs,
      sdTotalBytes: SD_BYTES,
      sdUsedBytes: Math.round(SD_BYTES * 0.06 + files * 410_000),
      sdRootDataFiles: this.log.active ? 1 : 0,
      sdToUploadFiles: uptimeMs % (10 * MINUTE) > 7 * MINUTE ? 1 : 0,
      sdUploadedFiles: files,
      heapFreeBytes: 7_940_000 + Math.round(9000 * gauss(this.device.seed + 77, Math.floor(now / 5000))),
      heapMinFreeBytes: 7_610_000,
      heapLargestFreeBlockBytes: 7_733_248,
      heapInternalFreeBytes: 118_000,
      heapInternalLargestFreeBlockBytes: 61_440,
      minioEnabled: true,
      minioUploadAttempts: uploads,
      minioUploadSuccesses: uploads - failures,
      minioUploadFailures: failures,
      minioArchiveFailures: 0,
      minioLastAttemptMs: uploads ? Math.min(lastUpload, uptimeMs) : 0,
      minioLastSuccessMs: uploads ? Math.min(lastUpload + SECOND, uptimeMs) : 0,
      minioLastFailureMs: failures ? failures * 210 * 10 * MINUTE : 0,
    }
  }

  private pidState() {
    const { pid } = this
    const index = [0, 1, 2, 3, 4].find((i) => pid.mask & (1 << i)) ?? 0
    return {
      pidEnabled: pid.enabled,
      pidSetpoint: pid.setpoint,
      pidSensorIndex: index,
      pidSensorMask: pid.mask,
      pidKp: pid.kp,
      pidKi: pid.ki,
      pidKd: pid.kd,
      pidOutput: round(pid.output, 3),
      pidTemperature: round(pid.temperature, 3),
      pidError: round(pid.error, 3),
      pidIntegral: round(pid.integral, 3),
      pidIntegralCandidate: round(pid.candidate, 3),
      pidDerivative: round(pid.derivative, 6),
      pidPTerm: round(pid.kp * pid.error, 3),
      pidITerm: round(pid.ki * pid.candidate, 3),
      pidDTerm: round(pid.kd * pid.derivative, 3),
      pidRawOutput: round(pid.raw, 3),
      pidDt: 1,
      pidSaturatedHigh: pid.raw > 100,
      pidSaturatedLow: pid.raw < 0,
      pidIntegralHeld: pid.held,
    }
  }

  private motorState() {
    const { motor } = this
    const atHall = motor.homed && motor.position === -motor.offset
    return {
      stepperEnabled: motor.enabled,
      stepperHoming: this.homing !== null,
      stepperDirForward: motor.forward,
      stepperMoving: this.isMoving(),
      stepperHomed: motor.homed,
      stepperPosition: motor.position,
      stepperTarget: motor.target,
      stepperSpeedUs: motor.speedUs,
      stepperHomeOffsetSteps: motor.offset,
      stepperHomeStatus: motor.status,
      loggingMotorSteps: motor.loggingSteps,
      loggingHomeEachCycle: motor.homeEachCycle,
      motorHallActiveLevel: 0,
      motorHallRawLevel: atHall ? 0 : 1,
      motorHallTriggered: atHall,
    }
  }

  snapshot(now = Date.now()) {
    const { device, log, net } = this
    const volts = this.volts(now)
    const reading = withNoise(device, readingAt(device, now), Math.floor(now / SECOND))
    const rssi = -58 + Math.round(3 * gauss(device.seed + 78, Math.floor(now / 5000)))
    const wifiUp = net.netMode !== 'eth'
    const wifiIp = net.wifiApMode ? net.wifiApIp : net.wifiStaIp
    return {
      voltage1: this.powerOn ? REFERENCE_V : 0,
      voltage2: round(volts[2], 6),
      voltage3: round(volts[3], 6),
      voltage1_cal: REFERENCE_V,
      voltage2_cal: round(this.lastLoad[2], 6),
      voltage3_cal: round(this.lastLoad[3], 6),
      inaBusVoltage: round(reading.busV, 3),
      inaCurrent: round(reading.busI - (this.powerOn ? 0 : 0.35), 3),
      inaPower: round(reading.busV * (reading.busI - (this.powerOn ? 0 : 0.35)), 3),
      heaterPower: round(this.heater, 1),
      fanPower: this.fanPower,
      fan1Rpm: Math.round(this.fanRpm[0] / 30) * 30,
      fan2Rpm: Math.round(this.fanRpm[1] / 30) * 30,
      externalPowerOn: this.powerOn,
      tempSensorCount: reading.temps.length,
      tempSensors: this.sensors(reading.temps),
      logging: log.active,
      logFilename: log.filename,
      logUseMotor: log.useMotor,
      logDuration: log.duration,
      ...this.pidState(),
      ...this.motorState(),
      ...net,
      wifiRssi: wifiUp ? rssi : 0,
      wifiQuality: wifiUp ? clamp(2 * (rssi + 100), 0, 100) : 0,
      wifiIp: wifiUp ? wifiIp : '',
      wifiStaIp: wifiUp ? net.wifiStaIp : '',
      ethIp: net.netMode === 'wifi' ? '' : net.ethDhcp ? net.ethIp : net.ethStaticIp,
      ethLink: net.netMode !== 'wifi',
      ethIpUp: net.netMode !== 'wifi',
      ...this.storageState(now),
      meteoPollIntervalS: this.meteo.poll,
      meteoFileIntervalS: this.meteo.file,
      ...this.meteoState(now),
      ...this.gpsState(now),
      deviceId: device.id,
      mqttEnabled: true,
      timestamp: now - this.bootedAt,
      timestampIso: isoTime(now),
      timestampMs: now,
      timeSource: device.gps.has_gps ? 'gps' : 'sntp',
    }
  }

  private publishState(now = Date.now()) {
    this.lastState = now
    this.send('state', this.snapshot(now))
  }

  // --- Going away and back -----------------------------------------------------------------

  private goOffline(duration: number) {
    if (this.log.active && this.powerOn) this.closeSpan()
    this.offlineUntil = Date.now() + duration
  }

  private reboot(duration = REBOOT_MS) {
    this.resumeLogging = this.log.active
    this.goOffline(duration)
    this.log.active = false
    this.homing = null
    this.bootedAt = this.offlineUntil - 3 * SECOND
    this.bootId += 1
    this.pid.integral = 0
    Object.assign(this.motor, { position: 0, target: 0, homed: false, status: 'idle', enabled: this.resumeLogging })
  }

  private comeBack(now: number) {
    const rebooted = this.bootedAt === this.offlineUntil - 3 * SECOND
    this.offlineUntil = 0
    this.powerOn = true
    if (!rebooted) {
      if (this.log.active) this.openSpan()
      return
    }
    this.onlineSince = now
    this.trouble('time_sync', CLOCK)
    if (this.resumeLogging) this.findZero()
  }

  /** An error that the device clears itself in a few seconds. */
  private trouble(code: string, message: Text) {
    const report = (active: boolean) => {
      const event = addError(this.device, code, 'warning', message, active)
      this.send('error', {
        code, severity: 'warning', message: say(message), active,
        timestampIso: event.timestamp, timestampMs: event.timestamp_ms, timeSource: 'sntp',
      })
    }
    report(true)
    this.after(5 * SECOND, () => report(false))
  }

  private findZero() {
    this.motor.enabled = true
    this.motor.homed = false
    this.motor.status = 'seeking_hall'
    this.homing = { phase: 'seek', until: Date.now() + 2200 }
    this.motorTime = Date.now()
  }

  // --- Commands ------------------------------------------------------------------------------

  /** Runs the command after a delay of the network; a device that is away does not answer. */
  receive(command: Command) {
    // At once: a state published before the answer must already show the new body.
    if (command.type === 'get_state') this.watchSampling(Date.now())
    const slow = command.type === 'config_sync_internal_flash' || command.type === 'meteo_config_apply' ? 600 : 0
    this.after(110 + 190 * Math.random() + slow, () => {
      if (this.offlineUntil) return
      const { ok, message, data } = this.execute(command)
      this.send('resp', { ok, reqId: command.reqId ?? '', message, ...(data ? { data } : {}) })
      if (command.type !== 'get_state' && !this.offlineUntil) this.publishState()
    })
  }

  private execute(command: Command): Answer {
    const handler = this.handlers[command.type]
    return handler ? handler(command) : refuse({ ru: 'Прибор не знает такой команды', en: 'The instrument does not know this command' })
  }

  private readonly handlers: Record<string, (command: Command) => Answer> = {
    get_state: () => {
      const now = Date.now()
      const data = this.snapshot(now)
      this.lastState = now
      this.send('state', data)
      return done('state_published', data)
    },
    log_start: ({ filename, useMotor, durationSec }) => {
      this.log.duration = clamp(numberOr(durationSec, 1) || 1, 1, 3600)
      this.startLog(!!useMotor, String(filename ?? ''))
      return done('logging_started')
    },
    log_stop: () => {
      this.stopLog()
      return done('logging_stopped')
    },
    stepper_enable: () => {
      this.motor.enabled = true
      return done('stepper_enabled')
    },
    stepper_disable: () => {
      this.homing = null
      Object.assign(this.motor, { enabled: false, target: this.motor.position })
      return done('stepper_disabled')
    },
    stepper_move: ({ steps, reverse, speedUs }) => {
      const { motor } = this
      if (!motor.enabled) return refuse({ ru: 'Двигатель выключен', en: 'The motor is off' })
      if (this.homing) return refuse(HOMING)
      motor.speedUs = Math.max(1, numberOr(speedUs, motor.speedUs))
      motor.target = motor.position + (reverse ? -1 : 1) * clamp(Math.round(numberOr(steps, 400)), 1, 10000)
      motor.status = 'idle'
      this.motorTime = Date.now()
      return done('movement_started')
    },
    stepper_stop: () => {
      this.homing = null
      this.motor.target = this.motor.position
      return done('movement_stopped')
    },
    stepper_find_zero: () => {
      if (this.homing) return refuse(HOMING)
      this.findZero()
      return done('homing_started')
    },
    stepper_zero: () => {
      Object.assign(this.motor, { position: 0, target: 0, homed: true, status: 'manual_zero' })
      return done('position_zeroed')
    },
    stepper_home_offset: ({ speedUs, offsetSteps, loggingMotorSteps, loggingHomeEachCycle }) => {
      const { motor } = this
      motor.speedUs = Math.max(1, numberOr(speedUs, motor.speedUs))
      motor.offset = Math.round(numberOr(offsetSteps, motor.offset))
      motor.loggingSteps = clamp(Math.round(numberOr(loggingMotorSteps, motor.loggingSteps)), 1, 20000)
      if (typeof loggingHomeEachCycle === 'boolean') motor.homeEachCycle = loggingHomeEachCycle
      return done('stepper_settings_saved')
    },
    heater_set: ({ power }) => {
      this.heater = clamp(numberOr(power, 0), 0, 100)
      return done('heater_set')
    },
    fan_set: ({ power }) => {
      this.fanPower = clamp(numberOr(power, 0), 0, 100)
      return done('fan_set')
    },
    pid_apply: ({ setpoint, sensors, kp, ki, kd }) => {
      const { pid } = this
      const indices = (Array.isArray(sensors) ? sensors : []).filter((i) => Number.isInteger(i) && i >= 0 && i < 5)
      pid.mask = indices.reduce((mask: number, i: number) => mask | (1 << i), 0) || pid.mask
      pid.setpoint = numberOr(setpoint, pid.setpoint)
      const gain = numberOr(ki, pid.ki)
      // The heater keeps its power at the moment when the gain changes.
      if (gain > 0 && pid.ki > 0) pid.integral = clamp((pid.integral * pid.ki) / gain, 0, 1500)
      Object.assign(pid, { kp: numberOr(kp, pid.kp), ki: gain, kd: numberOr(kd, pid.kd) })
      return done('pid_applied')
    },
    pid_enable: () => {
      if (!this.pid.enabled && this.pid.ki > 0) this.pid.integral = clamp(this.heater / this.pid.ki, 0, 1500)
      this.pid.enabled = true
      return done('pid_enabled')
    },
    pid_disable: () => {
      this.pid.enabled = false
      return done('pid_disabled')
    },
    restart: () => {
      this.after(700, () => this.reboot())
      return done('restarting')
    },
    external_power_set: ({ enabled }) => {
      const next = enabled !== false
      if (next !== this.powerOn && this.log.active) next ? this.openSpan() : this.closeSpan()
      this.powerOn = next
      return done(next ? 'external_power_on' : 'external_power_off')
    },
    external_power_cycle: ({ offMs }) => {
      if (!this.powerOn) return refuse({ ru: 'Внешнее питание уже выключено', en: 'External power is already off' })
      const pause = clamp(numberOr(offMs, 1000), 100, 30000)
      this.after(300, () => {
        if (this.log.active) this.closeSpan()
        this.powerOn = false
        this.publishState()
        this.reboot(pause + 6 * SECOND)
      })
      return done('external_power_cycle_started')
    },
    config_sync_internal_flash: () => done('config_synced_to_internal_flash'),
    wifi_apply: ({ mode, ssid, password }) => {
      const name = String(ssid ?? '')
      if (!name || name.length >= 33) return refuse({ ru: 'Имя сети: от 1 до 32 символов', en: 'The network name must be 1 to 32 characters long' })
      if (String(password ?? '').length >= 65) return refuse({ ru: 'Пароль: не длиннее 64 символов', en: 'The password must be at most 64 characters long' })
      const ap = String(mode).toLowerCase() === 'ap'
      this.reconnect({ wifiMode: ap ? 'ap' : 'sta', wifiApMode: ap, wifiSsid: name, wifiApIp: ap ? '192.168.4.1' : '' })
      return done('wifi_saved_reconnect_scheduled')
    },
    net_apply: (command) => {
      const { mode, priority, ethDhcp } = command
      if (mode && !['wifi', 'eth', 'both'].includes(mode)) return refuse({ ru: 'Неизвестный режим сети', en: 'Unknown network mode' })
      if (priority && !['wifi', 'eth'].includes(priority)) return refuse({ ru: 'Неизвестный приоритет сети', en: 'Unknown network priority' })
      const dhcp = typeof ethDhcp === 'boolean' ? ethDhcp : this.net.ethDhcp
      const fixed = {
        ethStaticIp: command.ethIp || this.net.ethStaticIp,
        ethStaticNetmask: command.ethNetmask || this.net.ethStaticNetmask,
        ethStaticGateway: command.ethGateway || this.net.ethStaticGateway,
        ethStaticDns: command.ethDns || this.net.ethStaticDns,
      }
      if (!dhcp && !Object.values(fixed).every(isIpv4)) {
        return refuse({
          ru: 'Проверьте адрес, маску, шлюз и DNS: нужны адреса IPv4',
          en: 'Check the address, netmask, gateway and DNS: they must be IPv4 addresses',
        })
      }
      this.reconnect({
        netMode: mode || this.net.netMode, netPriority: priority || this.net.netPriority, ethDhcp: dhcp, ...(dhcp ? {} : fixed),
      })
      return done('net_saved_reconnect_scheduled')
    },
    gps_apply: ({ mode, rtcmTypes }) => {
      if (!Array.isArray(rtcmTypes) || !rtcmTypes.length) return refuse({ ru: 'Выберите хотя бы одно сообщение RTCM', en: 'Choose at least one RTCM message' })
      if (mode && mode !== 'keep' && !ACTUAL_MODES[mode]) return refuse({ ru: 'Неизвестный режим приёмника', en: 'Unknown receiver mode' })
      updateGps(this.device, { rtcm_types: rtcmTypes, mode: mode || 'base_time_60' })
      this.reportGpsMode(3 * SECOND)
      return done('gps_applied')
    },
    gps_probe: () => {
      this.reportGpsMode(1200)
      return done('gps_probe_sent')
    },
    meteo_config_apply: ({ pollIntervalS, fileIntervalS }) => {
      if (!Number.isInteger(pollIntervalS) || pollIntervalS < 1 || pollIntervalS > 3600) {
        return refuse({ ru: 'Период опроса: от 1 до 3600 с', en: 'The polling interval must be from 1 to 3600 s' })
      }
      if (!Number.isInteger(fileIntervalS) || fileIntervalS < 10 || fileIntervalS > 86400) {
        return refuse({ ru: 'Период записи: от 10 до 86400 с', en: 'The recording interval must be from 10 to 86400 s' })
      }
      this.meteo = { poll: pollIntervalS, file: fileIntervalS }
      return done('meteo_config_saved', { meteoPollIntervalS: pollIntervalS, meteoFileIntervalS: fileIntervalS })
    },
  }

  private reconnect(settings: Record<string, unknown>) {
    this.after(500, () => {
      Object.assign(this.net, settings)
      this.goOffline(4 * SECOND)
    })
  }

  private reportGpsMode(delay: number) {
    this.after(delay, () => {
      const { gps, gnssPosition } = this.device
      // Without a receiver nobody answers the MODE request.
      if (gnssPosition && ACTUAL_MODES[gps.mode]) updateGps(this.device, { actual_mode: ACTUAL_MODES[gps.mode] })
      if (!this.offlineUntil) this.publishState()
    })
  }
}
