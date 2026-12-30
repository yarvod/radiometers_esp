<template>
  <div class="device-feature-stack">
    <div class="card">
      <dl class="channels">
        <div v-for="entry in adcReadings" :key="entry.key" :class="entry.key">
          <dt>{{ entry.label }}</dt>
          <dd>{{ format(entry.value, 6) }}<small>{{ t.units.volt }}</small></dd>
        </div>
      </dl>
      <div class="reading-groups">
        <section v-if="temps.length">
          <h4>{{ t.temperatures }}</h4>
          <dl class="readout"><div v-for="sensor in temps" :key="sensor.key"><dt>{{ sensor.label }}</dt><dd class="nowrap">{{ format(sensor.value, 2) }}</dd></div></dl>
        </section>
        <section>
          <h4>{{ t.thermal }}</h4>
          <dl class="readout">
            <div><dt>{{ t.heater }}</dt><dd class="nowrap">{{ format(state.heaterPower, 1) }}{{ t.units.percent }}</dd></div>
            <div><dt>{{ t.fan }}</dt><dd class="nowrap">{{ format(state.fanPower, 1) }}{{ t.units.percent }}</dd></div>
            <div><dt>FAN1</dt><dd class="nowrap">{{ state.fan1Rpm ?? '—' }} {{ t.units.rpm }}</dd></div>
            <div><dt>FAN2</dt><dd class="nowrap">{{ state.fan2Rpm ?? '—' }} {{ t.units.rpm }}</dd></div>
          </dl>
        </section>
        <section>
          <h4>{{ t.supply }}</h4>
          <dl class="readout">
            <div><dt>{{ t.voltage }}</dt><dd class="nowrap">{{ format(state.inaBusVoltage, 3) }} {{ t.units.volt }}</dd></div>
            <div><dt>{{ t.current }}</dt><dd class="nowrap">{{ format(state.inaCurrent, 3) }} {{ t.units.ampere }}</dd></div>
            <div><dt>{{ t.power }}</dt><dd class="nowrap">{{ format(state.inaPower, 3) }} {{ t.units.watt }}</dd></div>
          </dl>
        </section>
        <section>
          <h4>Wi-Fi</h4>
          <dl class="readout">
            <div><dt>RSSI</dt><dd class="nowrap">{{ state.wifiRssi ?? '—' }} dBm</dd></div>
            <div><dt>{{ t.quality }}</dt><dd class="nowrap">{{ state.wifiQuality ?? '—' }}{{ t.units.percent }}</dd></div>
          </dl>
        </section>
      </div>
    </div>

    <div class="grid">
      <div class="card">
        <div class="card-head">
          <h3>{{ t.recording }}</h3>
          <span v-if="typeof state.logging === 'boolean'" class="chip" :class="state.logging ? 'online' : 'subtle'">{{ state.logging ? t.running : t.stopped }}</span>
        </div>
        <div class="field-row two">
          <label class="compact">{{ t.fileName }}<input v-model="log.filename" /></label>
          <label class="compact">{{ t.duration }}<input type="number" min="0.1" step="0.1" v-model.number="log.durationSec" /></label>
        </div>
        <label class="checkbox"><input type="checkbox" v-model="log.useMotor" /><span>{{ t.useMotor }}</span></label>
        <div class="actions">
          <button class="btn primary" type="button" @click="startLog">{{ t.start }}</button>
          <button class="btn" type="button" @click="stopLog">{{ t.stop }}</button>
        </div>
        <p v-if="logStatus.text" :class="statusClass(logStatus)" role="status">{{ logStatus.text() }}</p>
        <dl class="readout">
          <div><dt>{{ t.currentFile }}</dt><dd>{{ state.logFilename || '—' }}</dd></div>
          <div><dt>{{ t.sdUsed }}</dt><dd>{{ storageUsage }}</dd></div>
          <div><dt>{{ t.rootFiles }}</dt><dd>{{ optionalCount(state.sdRootDataFiles) }}</dd></div>
          <div><dt>{{ t.waitingFiles }}</dt><dd>{{ optionalCount(state.sdToUploadFiles) }}</dd></div>
          <div><dt>{{ t.sentFiles }}</dt><dd>{{ optionalCount(state.sdUploadedFiles) }}</dd></div>
        </dl>
      </div>

      <div class="card">
        <div class="card-head"><h3>{{ t.system }}</h3></div>
        <dl class="readout">
          <div><dt>{{ t.heapFree }}</dt><dd>{{ formatBytes(state.heapFreeBytes) }}</dd></div>
          <div><dt>{{ t.heapBlock }}</dt><dd>{{ formatBytes(state.heapLargestFreeBlockBytes) }}</dd></div>
          <div v-if="state.minioEnabled === false"><dt>{{ t.minio.upload }}</dt><dd>{{ t.minio.off }}</dd></div>
          <template v-else-if="hasMinioOutcomeCounters">
            <div><dt>{{ t.minio.attempts }}</dt><dd>{{ optionalCount(state.minioUploadAttempts) }}</dd></div>
            <div><dt>{{ t.minio.sent }}</dt><dd>{{ optionalCount(state.minioUploadSuccesses) }}</dd></div>
            <div><dt>{{ t.minio.failures }}</dt><dd :class="{ bad: Number(state.minioUploadFailures) > 0 }">{{ optionalCount(state.minioUploadFailures) }}</dd></div>
            <div v-if="Number(state.minioArchiveFailures) > 0"><dt>{{ t.minio.archiveFailures }}</dt><dd class="bad">{{ optionalCount(state.minioArchiveFailures) }}</dd></div>
            <div><dt>{{ t.minio.lastAttempt }}</dt><dd>{{ minioLastAttemptLabel }}</dd></div>
          </template>
          <div v-else><dt>{{ t.minio.statistics }}</dt><dd>{{ t.minio.oldFirmware }}</dd></div>
        </dl>
        <div class="control-group">
          <div class="card-head">
            <h4>{{ t.externalPower }}</h4>
            <span class="chip" :class="externalPowerOn ? 'online' : 'subtle'">EXT_PWR_ON: {{ externalPowerOn === null ? '—' : externalPowerOn ? 'ON' : 'OFF' }}</span>
          </div>
          <div class="field-actions">
            <button class="btn" type="button" :disabled="systemBusy" @click="setExternalPower(true)">{{ t.turnOn }}</button>
            <button class="btn warning ghost" type="button" :disabled="systemBusy" @click="setExternalPower(false)">{{ t.turnOff }}</button>
          </div>
          <div class="field-actions">
            <label class="compact pause">{{ t.offTime }}<input type="number" min="100" max="30000" step="100" v-model.number="externalPowerOffMs" /></label>
            <button class="btn warning ghost" type="button" :disabled="systemBusy" @click="cycleExternalPower">{{ t.powerCycle }}</button>
          </div>
        </div>
        <div class="actions">
          <button class="btn" type="button" :disabled="systemBusy" @click="syncConfig">{{ t.syncConfig }}</button>
          <button class="btn danger ghost" type="button" :disabled="systemBusy" @click="restart">{{ t.restart }}</button>
        </div>
        <p v-if="systemStatus.text" :class="statusClass(systemStatus)" role="status">{{ systemStatus.text() }}</p>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>{{ t.thermostat }}</h3>
          <span class="chip" :class="pidEnabled ? 'online' : 'subtle'">PID {{ pidEnabled === null ? '—' : pidEnabled ? t.on : t.off }}</span>
          <span class="chip subtle">{{ t.output }} {{ format(state.pidOutput, 1) }}{{ t.units.percent }}</span>
          <span class="chip subtle">{{ t.setpoint }} {{ format(state.pidSetpoint, 1) }} °C</span>
        </div>
        <div class="control-group">
          <label for="heater-power">{{ t.manualHeater }}</label>
          <div class="range-row">
            <input type="range" min="0" max="100" step="0.5" v-model.number="heaterPower" :aria-label="t.manualHeater" @input="heaterDirty = true" />
            <input id="heater-power" type="number" min="0" max="100" step="0.1" v-model.number="heaterPower" @input="heaterDirty = true" />
            <button class="btn warning ghost" type="button" @click="setHeater">{{ t.set }}</button>
          </div>
        </div>
        <div class="form-group">
          <span class="form-label">{{ t.pidSensors }}</span>
          <div class="chip-select">
            <button v-for="(sensor, index) in temps" :key="sensor.key" type="button" class="chip-option" :class="{ selected: pid.sensorIndices.includes(index) }" :aria-pressed="pid.sensorIndices.includes(index)" @click="togglePidSensor(index)">{{ sensor.label }}</button>
            <span v-if="!temps.length" class="muted">{{ t.noSensors }}</span>
          </div>
        </div>
        <div class="field-row four">
          <label class="compact">{{ t.setpoint }}, °C<input type="number" step="0.1" v-model.number="pid.setpoint" @input="pidDirty = true" /></label>
          <label class="compact">Kp<input type="number" step="0.01" v-model.number="pid.kp" @input="pidDirty = true" /></label>
          <label class="compact">Ki<input type="number" step="0.01" v-model.number="pid.ki" @input="pidDirty = true" /></label>
          <label class="compact">Kd<input type="number" step="0.01" v-model.number="pid.kd" @input="pidDirty = true" /></label>
        </div>
        <div class="actions">
          <button class="btn primary" type="button" @click="applyPid">{{ t.savePid }}</button>
          <button class="btn" type="button" @click="setPidEnabled(true)">{{ t.turnOn }}</button>
          <button class="btn" type="button" @click="setPidEnabled(false)">{{ t.turnOff }}</button>
        </div>
        <p v-if="pidStatus.text" :class="statusClass(pidStatus)" role="status">{{ pidStatus.text() }}</p>
        <dl class="readout tiles diagnostics"><div v-for="item in pidDiagnostics" :key="item.label"><dt>{{ item.label }}</dt><dd>{{ item.value }}</dd></div></dl>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>{{ t.stepper.title }}</h3>
          <span class="chip" :class="stepperEnabled ? 'online' : 'subtle'">{{ stepperEnabled === null ? '—' : stepperEnabled ? t.on : t.off }}</span>
          <span class="chip" :class="stepperMoving ? 'warn' : 'subtle'">{{ stepperMoving === null ? '—' : stepperMoving ? t.stepper.moving : t.stepper.idle }}</span>
        </div>
        <dl class="readout">
          <div><dt>{{ t.stepper.position }}</dt><dd>{{ optionalValue(state.stepperPosition) }}</dd></div>
          <div><dt>{{ t.stepper.target }}</dt><dd>{{ optionalValue(state.stepperTarget) }}</dd></div>
          <div><dt>{{ t.stepper.homing }}</dt><dd>{{ state.stepperHomeStatus || '—' }}</dd></div>
        </dl>
        <div class="actions">
          <button class="btn" type="button" @click="stepperEnable">{{ t.turnOn }}</button>
          <button class="btn" type="button" @click="stepperDisable">{{ t.turnOff }}</button>
          <button class="btn" type="button" @click="stepperHome">{{ t.stepper.findZero }}</button>
          <button class="btn" type="button" @click="stepperZero">{{ t.stepper.setZero }}</button>
        </div>
        <div class="control-group">
          <div class="field-row two">
            <label class="compact">{{ t.stepper.steps }}<input type="number" v-model.number="stepper.steps" /></label>
            <label class="checkbox"><input type="checkbox" v-model="stepper.reverse" /><span>{{ t.stepper.reverse }}</span></label>
          </div>
          <div class="actions"><button class="btn primary" type="button" @click="stepperMove">{{ t.stepper.move }}</button></div>
        </div>
        <div class="field-row two">
          <label class="compact">{{ t.stepper.speed }}<input type="number" v-model.number="stepper.speedUs" @input="stepperDirty = true" /></label>
          <label class="compact">{{ t.stepper.offset }}<input type="number" v-model.number="stepper.offsetSteps" @input="stepperDirty = true" /></label>
          <label class="compact">{{ t.stepper.loadSteps }}<input type="number" min="1" max="20000" v-model.number="stepper.loggingMotorSteps" @input="stepperDirty = true" /></label>
          <label class="compact">{{ t.stepper.returnMode }}<select v-model="stepper.loggingReturnMode" @change="stepperDirty = true"><option value="home">{{ t.stepper.returnHome }}</option><option value="steps">{{ t.stepper.returnSteps }}</option></select></label>
        </div>
        <div class="actions"><button class="btn" type="button" @click="saveStepper">{{ t.stepper.save }}</button></div>
        <p v-if="stepperStatus.text" :class="statusClass(stepperStatus)" role="status">{{ stepperStatus.text() }}</p>
      </div>

      <div class="card grid-wide">
        <div class="card-head"><h3>{{ t.net.title }}</h3></div>
        <dl class="readout tiles">
          <div><dt>IP</dt><dd>{{ state.wifiIp || '—' }}</dd></div>
          <div><dt>Wi-Fi STA</dt><dd>{{ state.wifiStaIp || '—' }}</dd></div>
          <div><dt>Wi-Fi AP</dt><dd>{{ state.wifiApIp || '—' }}</dd></div>
          <div><dt>Ethernet</dt><dd>{{ state.ethIp || '—' }}</dd></div>
        </dl>
        <div class="grid networks">
          <section class="control-group">
            <h4>{{ t.net.connection }}</h4>
            <div class="field-row two">
              <label class="compact">{{ t.net.mode }}<select v-model="network.mode" @change="networkDirty = true"><option value="wifi">{{ t.net.wifiOnly }}</option><option value="eth">{{ t.net.ethOnly }}</option><option value="both">Wi-Fi + Ethernet</option></select></label>
              <label class="compact">{{ t.net.priority }}<select v-model="network.priority" @change="networkDirty = true"><option value="wifi">Wi-Fi</option><option value="eth">Ethernet</option></select></label>
              <label class="compact">{{ t.net.ethAddress }}<select v-model="network.ethDhcp" @change="networkDirty = true"><option :value="true">DHCP</option><option :value="false">{{ t.net.manual }}</option></select></label>
              <template v-if="!network.ethDhcp">
                <label class="compact">{{ t.net.ip }}<input v-model.trim="network.ethIp" inputmode="decimal" placeholder="192.168.1.50" @input="networkDirty = true" /></label>
                <label class="compact">{{ t.net.netmask }}<input v-model.trim="network.ethNetmask" inputmode="decimal" placeholder="255.255.255.0" @input="networkDirty = true" /></label>
                <label class="compact">{{ t.net.gateway }}<input v-model.trim="network.ethGateway" inputmode="decimal" placeholder="192.168.1.1" @input="networkDirty = true" /></label>
                <label class="compact">DNS<input v-model.trim="network.ethDns" inputmode="decimal" placeholder="8.8.8.8" @input="networkDirty = true" /></label>
              </template>
            </div>
            <div class="actions"><button class="btn primary" type="button" @click="applyNetwork">{{ t.net.apply }}</button></div>
            <p v-if="networkStatus.text" :class="statusClass(networkStatus)" role="status">{{ networkStatus.text() }}</p>
          </section>
          <section class="control-group">
            <h4>Wi-Fi</h4>
            <div class="field-row two">
              <label class="compact">{{ t.net.mode }}<select v-model="wifi.mode" @change="wifiDirty = true"><option value="sta">{{ t.net.client }}</option><option value="ap">{{ t.net.accessPoint }}</option></select></label>
              <label class="compact">SSID<input v-model="wifi.ssid" autocomplete="off" @input="wifiDirty = true" /></label>
              <label class="compact">{{ t.net.password }}<input type="password" v-model="wifi.password" autocomplete="new-password" @input="wifiDirty = true" /></label>
            </div>
            <div class="actions"><button class="btn primary" type="button" @click="applyWifi">{{ t.net.applyWifi }}</button></div>
            <p v-if="wifiStatus.text" :class="statusClass(wifiStatus)" role="status">{{ wifiStatus.text() }}</p>
          </section>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useDevicesStore } from '~/stores/devices'

type TempEntry = { key: string; label: string; address?: string; value: number | null }
const props = defineProps<{ deviceId: string; state: Record<string, any>; adcLabels: Record<string, string>; temps: TempEntry[] }>()
const store = useDevicesStore(); const nuxtApp = useNuxtApp(); store.init(nuxtApp.$mqtt)
const { num } = useLocale()
const t = useText({
  ru: {
    units: { volt: 'В', ampere: 'А', watt: 'Вт', rpm: 'об/мин', percent: ' %', second: 'с' },
    temperatures: 'Температуры, °C', thermal: 'Нагрев и охлаждение', heater: 'Нагрев', fan: 'Вентилятор',
    supply: 'Питание, INA', voltage: 'Напряжение', current: 'Ток', power: 'Мощность', quality: 'Качество',
    on: 'включён', off: 'выключен', turnOn: 'Включить', turnOff: 'Выключить',

    recording: 'Запись измерений', running: 'идёт', stopped: 'остановлена',
    fileName: 'Имя файла', duration: 'Длительность, с', useMotor: 'Использовать мотор', start: 'Начать запись', stop: 'Остановить',
    currentFile: 'Текущий файл', sdUsed: 'Занято на SD', rootFiles: 'Файлов в корне', waitingFiles: 'Ждут отправки, to_upload', sentFiles: 'Отправлены, uploaded',
    started: 'Логирование запущено', startFailed: 'Ошибка запуска', stoppedNow: 'Логирование остановлено', stopFailed: 'Ошибка остановки',

    system: 'Система', heapFree: 'Память: свободно', heapBlock: 'Память: наибольший блок',
    minio: {
      upload: 'Отправка в MinIO', off: 'выключена', attempts: 'MinIO: попыток с запуска', sent: 'MinIO: отправлено',
      failures: 'MinIO: ошибок отправки', archiveFailures: 'MinIO: ошибок архива', lastAttempt: 'MinIO: последняя попытка',
      statistics: 'Статистика MinIO', oldFirmware: 'нужна новая прошивка',
      ago: (seconds: number) => `${seconds} сек назад`, afterBoot: (seconds: number) => `на ${seconds}-й секунде после запуска`,
      succeeded: (when: string) => `успешно, ${when}`, failed: (when: string) => `ошибка, ${when}`,
    },
    externalPower: 'Питание внешних модулей', offTime: 'Пауза, мс', powerCycle: 'Передёрнуть питание', syncConfig: 'Синхронизировать config', restart: 'Перезагрузить прибор',
    commandDone: 'Команда выполнена', commandFailed: 'Ошибка команды',
    confirmRestart: 'Перезагрузить устройство? Текущая запись может прерваться.', restarting: 'Перезагружаю...',
    confirmPowerOff: 'Выключить питание внешних модулей?', switchingPower: 'Переключаю питание...',
    confirmPowerCycle: (ms: number) => `Передёрнуть питание внешних модулей? OFF на ${ms} мс.`, cyclingPower: 'Передергиваю питание...',
    syncingConfig: 'Синхронизирую config...',

    thermostat: 'Термоконтроль', output: 'Выход', setpoint: 'Цель', manualHeater: 'Ручной нагрев, %', set: 'Установить',
    pidSensors: 'Датчики PID', noSensors: 'Датчиков нет', savePid: 'Сохранить PID', temperature: 'Температура', error: 'Ошибка',
    heaterSet: 'Нагрев установлен', heaterFailed: 'Ошибка нагрева', pickSensor: 'Выберите хотя бы один датчик',
    pidSaved: 'PID сохранен', pidFailed: 'Ошибка PID', pidOn: 'PID включен', pidOff: 'PID выключен',

    stepper: {
      title: 'Шаговый мотор', moving: 'движется', idle: 'стоит', position: 'Положение', target: 'Цель', homing: 'Поиск нуля',
      findZero: 'Найти 0: Hall + offset', setZero: 'Принять за 0', steps: 'Шаги', reverse: 'Реверс', move: 'Двигать',
      speed: 'Скорость, мкс', offset: 'Offset после Hall', loadSteps: 'Шагов до нагрузки',
      returnMode: 'Возврат', returnHome: 'Hall + offset каждый цикл', returnSteps: 'Назад по шагам', save: 'Сохранить настройки',
      sent: 'Команда отправлена', failed: 'Ошибка мотора', enabling: 'Включаю...', disabling: 'Выключаю...',
      searching: 'Ищу Hall...', zeroing: 'Ставлю 0...', movingNow: 'Двигаю...', saving: 'Сохраняю...',
    },

    net: {
      title: 'Сеть', connection: 'Подключение и Ethernet', mode: 'Режим', wifiOnly: 'Только Wi-Fi', ethOnly: 'Только Ethernet', priority: 'Приоритет',
      ethAddress: 'Адрес Ethernet', manual: 'Вручную', ip: 'IP-адрес', netmask: 'Маска', gateway: 'Шлюз', apply: 'Применить сеть',
      client: 'Клиент, STA', accessPoint: 'Точка доступа, AP', password: 'Пароль', applyWifi: 'Применить Wi-Fi',
      wifiUpdated: 'Wi-Fi обновлен', wifiFailed: 'Ошибка Wi-Fi', badAddress: 'Проверьте IP-адрес, маску, шлюз и DNS',
      updated: 'Настройки сети обновлены', failed: 'Ошибка сети',
    },
  },
  en: {
    units: { volt: 'V', ampere: 'A', watt: 'W', rpm: 'rpm', percent: '%', second: 's' },
    temperatures: 'Temperatures, °C', thermal: 'Heating and cooling', heater: 'Heater', fan: 'Fan',
    supply: 'Power supply, INA', voltage: 'Voltage', current: 'Current', power: 'Power', quality: 'Quality',
    on: 'on', off: 'off', turnOn: 'Turn on', turnOff: 'Turn off',

    recording: 'Recording', running: 'running', stopped: 'stopped',
    fileName: 'File name', duration: 'Duration, s', useMotor: 'Use the motor', start: 'Start recording', stop: 'Stop',
    currentFile: 'Current file', sdUsed: 'SD card used', rootFiles: 'Files in the root folder', waitingFiles: 'Waiting for upload, to_upload', sentFiles: 'Sent, uploaded',
    started: 'Recording started', startFailed: 'Could not start recording', stoppedNow: 'Recording stopped', stopFailed: 'Could not stop recording',

    system: 'System', heapFree: 'Free memory', heapBlock: 'Largest free block',
    minio: {
      upload: 'Upload to MinIO', off: 'off', attempts: 'MinIO: attempts since boot', sent: 'MinIO: uploaded',
      failures: 'MinIO: upload errors', archiveFailures: 'MinIO: archive errors', lastAttempt: 'MinIO: last attempt',
      statistics: 'MinIO statistics', oldFirmware: 'needs newer firmware',
      ago: (seconds: number) => `${seconds} s ago`, afterBoot: (seconds: number) => `${seconds} s after boot`,
      succeeded: (when: string) => `succeeded, ${when}`, failed: (when: string) => `failed, ${when}`,
    },
    externalPower: 'External module power', offTime: 'Off time, ms', powerCycle: 'Power-cycle', syncConfig: 'Sync config', restart: 'Restart the instrument',
    commandDone: 'Command completed', commandFailed: 'The command failed',
    confirmRestart: 'Restart the instrument? The current recording may be interrupted.', restarting: 'Restarting…',
    confirmPowerOff: 'Turn off the power of external modules?', switchingPower: 'Switching the power…',
    confirmPowerCycle: (ms: number) => `Power-cycle the external modules? They will be off for ${ms} ms.`, cyclingPower: 'Power-cycling…',
    syncingConfig: 'Syncing config…',

    thermostat: 'Temperature control', output: 'Output', setpoint: 'Setpoint', manualHeater: 'Manual heater power, %', set: 'Set',
    pidSensors: 'PID sensors', noSensors: 'No sensors', savePid: 'Save PID', temperature: 'Temperature', error: 'Error',
    heaterSet: 'Heater power set', heaterFailed: 'Could not set the heater power', pickSensor: 'Select at least one sensor',
    pidSaved: 'PID saved', pidFailed: 'PID error', pidOn: 'PID is on', pidOff: 'PID is off',

    stepper: {
      title: 'Stepper motor', moving: 'moving', idle: 'idle', position: 'Position', target: 'Target', homing: 'Homing',
      findZero: 'Find zero: Hall + offset', setZero: 'Set as zero', steps: 'Steps', reverse: 'Reverse', move: 'Move',
      speed: 'Step interval, µs', offset: 'Offset after Hall', loadSteps: 'Steps to the load',
      returnMode: 'Return', returnHome: 'Hall + offset every cycle', returnSteps: 'Step back', save: 'Save settings',
      sent: 'Command sent', failed: 'Motor error', enabling: 'Turning on…', disabling: 'Turning off…',
      searching: 'Looking for the Hall sensor…', zeroing: 'Setting zero…', movingNow: 'Moving…', saving: 'Saving…',
    },

    net: {
      title: 'Network', connection: 'Connection and Ethernet', mode: 'Mode', wifiOnly: 'Wi-Fi only', ethOnly: 'Ethernet only', priority: 'Priority',
      ethAddress: 'Ethernet address', manual: 'Manual', ip: 'IP address', netmask: 'Netmask', gateway: 'Gateway', apply: 'Apply network settings',
      client: 'Client, STA', accessPoint: 'Access point, AP', password: 'Password', applyWifi: 'Apply Wi-Fi settings',
      wifiUpdated: 'Wi-Fi updated', wifiFailed: 'Wi-Fi error', badAddress: 'Check the IP address, netmask, gateway and DNS',
      updated: 'Network settings updated', failed: 'Network error',
    },
  },
})
const log = reactive({ filename: 'data', useMotor: false, durationSec: 1 })
const stepper = reactive({ steps: 400, speedUs: 1500, offsetSteps: 0, loggingMotorSteps: 100, loggingReturnMode: 'home', reverse: false })
const pid = reactive({ setpoint: 25, sensorIndices: [] as number[], kp: 1, ki: 0, kd: 0 })
const wifi = reactive({ mode: 'sta', ssid: '', password: '' })
const network = reactive({ mode: 'wifi', priority: 'wifi', ethDhcp: true, ethIp: '192.168.1.50', ethNetmask: '255.255.255.0', ethGateway: '192.168.1.1', ethDns: '8.8.8.8' })
const heaterPower = ref(0); const externalPowerOffMs = ref(1000); const systemBusy = ref(false)
const heaterDirty = ref(false); const pidDirty = ref(false); const stepperDirty = ref(false); const wifiDirty = ref(false); const networkDirty = ref(false)
/** The text is a function, so that it follows a language switch. */
type Message = (() => string) | null
type CommandStatus = { text: Message; failed: boolean }
const commandStatus = () => reactive<CommandStatus>({ text: null, failed: false })
const logStatus = commandStatus(); const systemStatus = commandStatus(); const pidStatus = commandStatus(); const stepperStatus = commandStatus(); const wifiStatus = commandStatus(); const networkStatus = commandStatus()
const say = (status: CommandStatus, text: Message) => { Object.assign(status, { text, failed: false }) }
const fail = (status: CommandStatus, text: Message) => { Object.assign(status, { text, failed: true }) }
const statusClass = (status: CommandStatus) => (status.failed ? 'note error' : 'muted')
const adcReadings = computed(() => ['adc1', 'adc2', 'adc3'].map((key, index) => ({ key, label: props.adcLabels[key] || key.toUpperCase(), value: props.state[`voltage${index + 1}`] })))
const externalPowerOn = computed<boolean | null>(() => typeof props.state.externalPowerOn === 'boolean' ? props.state.externalPowerOn : null)
const pidEnabled = computed<boolean | null>(() => typeof props.state.pidEnabled === 'boolean' ? props.state.pidEnabled : null)
const stepperEnabled = computed<boolean | null>(() => typeof props.state.stepperEnabled === 'boolean' ? props.state.stepperEnabled : null)
const stepperMoving = computed<boolean | null>(() => typeof props.state.stepperMoving === 'boolean' ? props.state.stepperMoving : null)
const hasMinioOutcomeCounters = computed(() => Number.isFinite(Number(props.state.minioUploadSuccesses)) && Number.isFinite(Number(props.state.minioUploadFailures)))
const storageUsage = computed(() => { const total = Number(props.state.sdTotalBytes || 0); const used = Number(props.state.sdUsedBytes || 0); return total > 0 ? `${formatBytes(used)} / ${formatBytes(total)}` : '—' })
const format = (value: unknown, digits: number) => {
  if (value === null || value === undefined || value === '') return '—'
  return Number.isFinite(Number(value)) ? num(Number(value), digits) : '—'
}
const formatBytes = (value: unknown) => { const bytes = Number(value); if (!Number.isFinite(bytes) || bytes <= 0) return '—'; if (bytes >= 1024 ** 3) return `${num(bytes / 1024 ** 3, 1)} GB`; if (bytes >= 1024 ** 2) return `${num(bytes / 1024 ** 2, 1)} MB`; return `${num(bytes / 1024, 1)} KB` }
const optionalCount = (value: unknown) => value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? '—' : String(Math.max(0, Math.trunc(Number(value))))
const optionalValue = (value: unknown) => value === null || value === undefined || value === '' ? '—' : String(value)
const minioLastAttemptLabel = computed(() => {
  const attempts = Number(props.state.minioUploadAttempts)
  const attemptMs = Number(props.state.minioLastAttemptMs)
  if (!Number.isFinite(attempts) || attempts <= 0 || !Number.isFinite(attemptMs) || attemptMs <= 0) return '—'
  const successMs = Number(props.state.minioLastSuccessMs)
  const failureMs = Number(props.state.minioLastFailureMs)
  const succeeded = Number.isFinite(successMs) && successMs >= attemptMs && successMs >= failureMs
  const failed = Number.isFinite(failureMs) && failureMs >= attemptMs
  const resultMs = succeeded ? successMs : failed ? failureMs : attemptMs
  const uptimeMs = Number(props.state.uptimeMs)
  const age = Number.isFinite(uptimeMs) && uptimeMs >= resultMs
    ? t.value.minio.ago(Math.round((uptimeMs - resultMs) / 1000))
    : t.value.minio.afterBoot(Math.round(resultMs / 1000))
  return succeeded ? t.value.minio.succeeded(age) : failed ? t.value.minio.failed(age) : age
})
const message = (error: any, fallback: string) => error?.message || fallback
const percent = (value: unknown) => `${format(value, 2)}${t.value.units.percent}`
const pidDiagnostics = computed(() => [
  { label: t.value.temperature, value: `${format(props.state.pidTemperature, 2)} °C` },
  { label: t.value.error, value: `${format(props.state.pidError, 3)} °C` },
  { label: 'P', value: percent(props.state.pidPTerm) },
  { label: 'I', value: percent(props.state.pidITerm) },
  { label: 'D', value: percent(props.state.pidDTerm) },
  { label: 'Raw', value: percent(props.state.pidRawOutput) },
  { label: 'Integral', value: `${format(props.state.pidIntegral, 2)} °C·${t.value.units.second}` },
  { label: 'dError/dt', value: `${format(props.state.pidDerivative, 4)} °C/${t.value.units.second}` },
  { label: 'dt', value: `${format(props.state.pidDt, 3)} ${t.value.units.second}` },
  { label: 'Saturation', value: pidEnabled.value === null ? '—' : pidEnabled.value ? (props.state.pidSaturatedHigh ? 'HIGH' : props.state.pidSaturatedLow ? 'LOW' : 'NO') : 'OFF' },
  { label: 'Integrator', value: pidEnabled.value === null ? '—' : pidEnabled.value ? (props.state.pidIntegralHeld ? 'HELD' : 'UPDATING') : 'OFF' },
])

const startLog = async () => { try { await store.logStart(nuxtApp.$mqtt, props.deviceId, log); say(logStatus, () => t.value.started) } catch (e) { fail(logStatus, () => message(e, t.value.startFailed)) } }
const stopLog = async () => { try { await store.logStop(nuxtApp.$mqtt, props.deviceId); say(logStatus, () => t.value.stoppedNow) } catch (e) { fail(logStatus, () => message(e, t.value.stopFailed)) } }
const systemAction = async (label: Message, action: () => Promise<any>) => { systemBusy.value = true; say(systemStatus, label); try { await action(); say(systemStatus, () => t.value.commandDone) } catch (e) { fail(systemStatus, () => message(e, t.value.commandFailed)) } finally { systemBusy.value = false } }
const restart = () => {
  if (!window.confirm(t.value.confirmRestart)) return
  return systemAction(() => t.value.restarting, () => store.restartDevice(nuxtApp.$mqtt, props.deviceId))
}
const setExternalPower = (enabled: boolean) => {
  if (!enabled && !window.confirm(t.value.confirmPowerOff)) return
  return systemAction(() => t.value.switchingPower, () => store.externalPowerSet(nuxtApp.$mqtt, props.deviceId, enabled))
}
const cycleExternalPower = () => {
  const offMs = Math.max(100, Number(externalPowerOffMs.value) || 1000)
  if (!window.confirm(t.value.confirmPowerCycle(offMs))) return
  return systemAction(() => t.value.cyclingPower, () => store.externalPowerCycle(nuxtApp.$mqtt, props.deviceId, offMs))
}
const syncConfig = () => systemAction(() => t.value.syncingConfig, () => store.configSyncInternalFlash(nuxtApp.$mqtt, props.deviceId))
const setHeater = async () => { try { await store.heaterSet(nuxtApp.$mqtt, props.deviceId, heaterPower.value); heaterDirty.value = false; say(pidStatus, () => t.value.heaterSet) } catch (e) { fail(pidStatus, () => message(e, t.value.heaterFailed)) } }
const togglePidSensor = (index: number) => { pid.sensorIndices = pid.sensorIndices.includes(index) ? pid.sensorIndices.filter((item) => item !== index) : [...pid.sensorIndices, index]; pidDirty.value = true }
const applyPid = async () => { if (!pid.sensorIndices.length) { fail(pidStatus, () => t.value.pickSensor); return } try { await store.pidApply(nuxtApp.$mqtt, props.deviceId, { setpoint: pid.setpoint, sensors: pid.sensorIndices, kp: pid.kp, ki: pid.ki, kd: pid.kd }); pidDirty.value = false; say(pidStatus, () => t.value.pidSaved) } catch (e) { fail(pidStatus, () => message(e, t.value.pidFailed)) } }
const setPidEnabled = async (enabled: boolean) => { try { enabled ? await store.pidEnable(nuxtApp.$mqtt, props.deviceId) : await store.pidDisable(nuxtApp.$mqtt, props.deviceId); say(pidStatus, () => (enabled ? t.value.pidOn : t.value.pidOff)) } catch (e) { fail(pidStatus, () => message(e, t.value.pidFailed)) } }
const stepperCall = async (label: Message, action: () => Promise<any>) => { say(stepperStatus, label); try { await action(); say(stepperStatus, () => t.value.stepper.sent) } catch (e) { fail(stepperStatus, () => message(e, t.value.stepper.failed)) } }
const stepperEnable = () => stepperCall(() => t.value.stepper.enabling, () => store.stepperEnable(nuxtApp.$mqtt, props.deviceId)); const stepperDisable = () => stepperCall(() => t.value.stepper.disabling, () => store.stepperDisable(nuxtApp.$mqtt, props.deviceId)); const stepperHome = () => stepperCall(() => t.value.stepper.searching, () => store.stepperFindZero(nuxtApp.$mqtt, props.deviceId)); const stepperZero = () => stepperCall(() => t.value.stepper.zeroing, () => store.stepperZero(nuxtApp.$mqtt, props.deviceId))
const stepperMove = () => stepperCall(() => t.value.stepper.movingNow, () => store.stepperMove(nuxtApp.$mqtt, props.deviceId, { steps: stepper.steps, reverse: stepper.reverse, speedUs: stepper.speedUs }))
const saveStepper = () => stepperCall(() => t.value.stepper.saving, async () => { await store.stepperSettings(nuxtApp.$mqtt, props.deviceId, { speedUs: Math.max(1, stepper.speedUs), offsetSteps: stepper.offsetSteps, loggingMotorSteps: Math.min(20000, Math.max(1, stepper.loggingMotorSteps)), loggingHomeEachCycle: stepper.loggingReturnMode !== 'steps' }); stepperDirty.value = false })
const applyWifi = async () => { try { await store.wifiApply(nuxtApp.$mqtt, props.deviceId, wifi); wifiDirty.value = false; say(wifiStatus, () => t.value.net.wifiUpdated) } catch (e) { fail(wifiStatus, () => message(e, t.value.net.wifiFailed)) } }
const validIpv4 = (value: string) => {
  const parts = value.split('.')
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255)
}
const applyNetwork = async () => {
  if (!network.ethDhcp && ![network.ethIp, network.ethNetmask, network.ethGateway, network.ethDns].every(validIpv4)) {
    fail(networkStatus, () => t.value.net.badAddress)
    return
  }
  try {
    await store.netApply(nuxtApp.$mqtt, props.deviceId, { ...network })
    networkDirty.value = false
    say(networkStatus, () => t.value.net.updated)
  } catch (e) {
    fail(networkStatus, () => message(e, t.value.net.failed))
  }
}

const seed = () => {
  const state = props.state
  if (!heaterDirty.value) heaterPower.value = Number(state.heaterPower || 0)
  if (!pidDirty.value) {
    pid.setpoint = Number(state.pidSetpoint ?? pid.setpoint); pid.kp = Number(state.pidKp ?? pid.kp); pid.ki = Number(state.pidKi ?? pid.ki); pid.kd = Number(state.pidKd ?? pid.kd)
    const mask = Number(state.pidSensorMask)
    const indices = Number.isInteger(mask) && mask > 0
      ? Array.from({ length: props.temps.length }, (_, index) => index).filter((index) => (mask & (1 << index)) !== 0)
      : Number.isInteger(Number(state.pidSensorIndex)) && Number(state.pidSensorIndex) >= 0
        ? [Number(state.pidSensorIndex)]
        : []
    pid.sensorIndices = indices.filter((index: number) => index >= 0 && index < props.temps.length)
  }
  if (!stepperDirty.value) { stepper.speedUs = Number(state.stepperSpeedUs ?? stepper.speedUs); stepper.offsetSteps = Number(state.stepperHomeOffsetSteps ?? stepper.offsetSteps); stepper.loggingMotorSteps = Number(state.loggingMotorSteps ?? stepper.loggingMotorSteps); stepper.loggingReturnMode = state.loggingHomeEachCycle === false ? 'steps' : 'home' }
  if (!wifiDirty.value) { wifi.mode = (state.wifiMode === 'ap' || state.wifiApMode === true) ? 'ap' : 'sta'; wifi.ssid = String(state.wifiSsid || '') }
  if (!networkDirty.value) {
    network.mode = String(state.netMode || 'wifi')
    network.priority = state.netPriority === 'eth' ? 'eth' : 'wifi'
    network.ethDhcp = state.ethDhcp !== false
    network.ethIp = String(state.ethStaticIp || '192.168.1.50')
    network.ethNetmask = String(state.ethStaticNetmask || '255.255.255.0')
    network.ethGateway = String(state.ethStaticGateway || '192.168.1.1')
    network.ethDns = String(state.ethStaticDns || '8.8.8.8')
  }
}
watch(() => props.deviceId, () => { [logStatus, systemStatus, pidStatus, stepperStatus, wifiStatus, networkStatus].forEach((item) => say(item, null)); heaterDirty.value = false; pidDirty.value = false; stepperDirty.value = false; wifiDirty.value = false; networkDirty.value = false; seed() })
watch(() => props.state, seed, { deep: true, immediate: true })
</script>

<style scoped>
.channels { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(190px, 100%), 1fr)); gap: 14px 24px; padding-bottom: 18px; border-bottom: 1px solid var(--border); }
.channels dt { display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: 13px; font-weight: 500; }
.channels :is(.adc2, .adc3) dt::before { content: ''; flex: none; width: 9px; height: 9px; border-radius: 3px; background: var(--band-2mm); }
.channels .adc3 dt::before { background: var(--band-3mm); }
.channels dd { color: var(--text-strong); font-size: 28px; font-weight: 600; line-height: 1.3; letter-spacing: -0.01em; font-variant-numeric: tabular-nums; }
.channels small { margin-left: 6px; color: var(--muted); font-size: 14px; font-weight: 500; }
.reading-groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(210px, 100%), 1fr)); gap: 20px 32px; }
.reading-groups h4 { margin-bottom: 4px; font-size: 13px; }
.field-row.two { grid-template-columns: repeat(auto-fit, minmax(min(170px, 100%), 1fr)); }
.field-row.two .checkbox { min-height: 38px; }
.field-row.four { grid-template-columns: repeat(auto-fit, minmax(90px, 1fr)); }
.range-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; }
.range-row input[type='range'] { flex: 1 1 140px; min-width: 0; }
.range-row input[type='number'] { flex: 0 0 88px; width: 88px; }
.diagnostics { grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); padding-top: 16px; border-top: 1px solid var(--border); }
.field-actions > .pause { flex: 0 1 120px; }
.networks { align-items: start; }
</style>
