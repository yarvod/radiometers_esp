<template>
  <section class="retrieval">
    <div class="wrap">
      <h2>{{ t.title }}</h2>
      <ol class="chain" :aria-label="t.chain">
        <li>
          <span class="chain-value">{{ Math.round(skyTemperature('2mm', pwv)) }} {{ t.kelvin }}</span>
          <h3>{{ t.brightness }}</h3>
          <p>{{ t.brightnessNote }}</p>
        </li>
        <li>
          <span class="chain-value">τ = {{ num(bandOpacity('2mm', pwv), 3) }}</span>
          <h3>{{ t.opacity }}</h3>
          <p class="formula">τ = ln <span class="frac"><i>T<sub>{{ t.eff }}</sub> − {{ num(2.73, 2) }}</i><i>T<sub>{{ t.eff }}</sub> − T<sub>{{ t.sky }}</sub></i></span></p>
        </li>
        <li>
          <span class="chain-value">{{ num(pwv, 1) }} {{ t.mm }}</span>
          <h3>{{ t.water }}</h3>
          <p class="formula">W = <span class="frac"><i>τ − τ<sub>{{ t.dry }}</sub></i><i>β</i></span></p>
        </li>
      </ol>
      <h3 id="specs" class="specs">{{ t.specsTitle }}</h3>
      <dl>
        <div v-for="item in t.specs" :key="item[0]"><dt>{{ item[0] }}</dt><dd>{{ item[1] }}</dd></div>
      </dl>
    </div>
  </section>
</template>

<script setup lang="ts">
import { bandOpacity, skyTemperature } from '~/utils/atmosphereModel'

const pwv = useSitePwv()
const { num } = useLocale()
const t = useText({
  ru: {
    title: 'От кельвинов к миллиметрам воды',
    chain: 'От сигнала к миллиметрам воды',
    kelvin: 'К',
    mm: 'мм',
    eff: 'эф',
    sky: 'я',
    dry: 'сух',
    brightness: 'Яркостная температура',
    brightnessNote: 'Калибровка по азоту (77 К) и комнатной нагрузке переводит вольты в кельвины.',
    opacity: 'Оптическая толщина',
    water: 'Осаждённая вода',
    specsTitle: 'Характеристики WMK-23',
    specs: [
      ['Каналы', '2 мм (121–186 ГГц) и 3 мм (65–116 ГГц), место под третий'],
      ['Чувствительность', 'лучше 0,4 К за 100 мс'],
      ['Шумовая температура', '547 К на 2 мм, 456 К на 3 мм'],
      ['Термостат', '20–40 °C, держит ±0,2 °C'],
      ['Зеркало', 'шаговый привод, повторяемость ±0,1°'],
      ['Связь', 'Ethernet, Wi-Fi, MQTT и MQTTS, S3'],
      ['Рядом', 'метеостанция по RS-485 и антенна ГНСС'],
      ['Корпус', 'герметичный, 262 × 238 × 123 мм, 2 кг'],
    ],
  },
  en: {
    title: 'From kelvins to millimetres of water',
    chain: 'From the signal to millimetres of water',
    kelvin: 'K',
    mm: 'mm',
    eff: 'eff',
    sky: 'b',
    dry: 'dry',
    brightness: 'Brightness temperature',
    brightnessNote: 'Calibration against liquid nitrogen (77 K) and a room-temperature load turns volts into kelvins.',
    opacity: 'Opacity',
    water: 'Precipitable water',
    specsTitle: 'WMK-23 specifications',
    specs: [
      ['Channels', '2 mm (121–186 GHz) and 3 mm (65–116 GHz), room for a third'],
      ['Sensitivity', 'better than 0.4 K in 100 ms'],
      ['Noise temperature', '547 K at 2 mm, 456 K at 3 mm'],
      ['Thermostat', '20–40 °C, stable to ±0.2 °C'],
      ['Mirror', 'stepper drive, repeatable to ±0.1°'],
      ['Connection', 'Ethernet, Wi-Fi, MQTT and MQTTS, S3'],
      ['Alongside', 'RS-485 weather station and a GNSS antenna'],
      ['Housing', 'sealed, 262 × 238 × 123 mm, 2 kg'],
    ],
  },
})
</script>

<style scoped>
.retrieval { position: relative; padding: clamp(56px, 7vw, 100px) var(--gutter) clamp(70px, 9vw, 130px); background: var(--surface); }
.wrap { max-width: 1240px; margin: 0 auto; }
h2 { max-width: 760px; }
.chain { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0; margin: clamp(32px, 4vw, 56px) 0 0; padding: 0; list-style: none; border-block: 1px solid var(--border); }
.chain li { position: relative; padding: 28px 32px 30px; }
.chain li:first-child { padding-left: 0; }
.chain li + li { border-left: 1px solid var(--border); }
.chain li + li::before { content: ''; position: absolute; left: -7px; top: 44px; width: 12px; height: 12px; border: solid var(--border-strong); border-width: 1px 1px 0 0; background: var(--surface); transform: rotate(45deg); }
.chain-value { font-size: clamp(26px, 2.7vw, 38px); font-weight: 600; letter-spacing: -0.03em; color: var(--text-strong); font-variant-numeric: tabular-nums; }
h3 { margin: 6px 0 0; font-size: 16px; font-weight: 600; color: var(--text); }
.chain p { margin: 10px 0 0; font-size: 15px; color: var(--muted); }
.formula { display: flex; align-items: center; gap: 8px; }
.frac { display: inline-grid; text-align: center; line-height: 1.35; }
.frac i { padding: 0 6px; font-style: normal; }
.frac i + i { border-top: 1px solid currentColor; }
sub { font-size: 0.72em; }
.specs { margin-top: clamp(48px, 6vw, 84px); font-size: clamp(22px, 2.1vw, 30px); letter-spacing: -0.02em; color: var(--text-strong); scroll-margin-top: 90px; }
dl { columns: 2; column-gap: 72px; margin: 18px 0 0; }
dl div { display: grid; grid-template-columns: 11.5em 1fr; gap: 4px 16px; padding: 13px 0; border-bottom: 1px solid var(--border); font-size: 15px; break-inside: avoid; }
dt { color: var(--muted); }
dd { margin: 0; color: var(--text-strong); }

@media (max-width: 900px) {
  .chain { grid-template-columns: 1fr; }
  .chain li { padding: 22px 0; }
  .chain li + li { border-left: 0; border-top: 1px solid var(--border); }
  .chain li + li::before { left: 20px; top: -7px; transform: rotate(135deg); }
  dl { columns: 1; }
}
@media (max-width: 480px) {
  dl div { grid-template-columns: 1fr; }
}
</style>
