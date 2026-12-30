/**
 * Moving layer of the first screen. Water molecules drift over the instrument;
 * those inside its beam emit photons that slide down to the antenna, so more
 * water means a brighter sky for the receiver. That is how WMK-23 sees vapour.
 */
type SceneOptions = {
  root: HTMLElement
  photo: HTMLImageElement
  /** Satellites keep clear of it */
  text: HTMLElement
  sky: HTMLCanvasElement
  beam: HTMLCanvasElement
  still: boolean
}

type Point = { x: number; y: number }
type Star = Point & { r: number; phase: number }
type Molecule = Point & { speed: number; size: number; glow: number; rank: number }
type Photon = { t: number; from: Point; color: string }

/**
 * Points of interest in shares of the photo size. The instrument is seen from the side of its connectors, so the
 * PTFE window lies behind the heat sink: `aperture` is computed from the CAD model by the corners of the heat sink,
 * `r` is the half-width of the beam there, `ridge` is the far edge of the fins, which hides everything below it.
 */
const SPOTS = {
  desktop: {
    aperture: { x: 0.5034, y: 0.7812, r: 0.0085 },
    ridge: [{ x: 0.4741, y: 0.7833 }, { x: 0.5264, y: 0.7779 }],
    gnss: { x: 0.2935, y: 0.733 },
    hut: { x: 0.7035, y: 0.797 },
    mask: '/site/hero-sky.webp',
  },
  mobile: {
    aperture: { x: 0.5174, y: 0.5215, r: 0.027 },
    ridge: [{ x: 0.4391, y: 0.5243 }, { x: 0.6061, y: 0.5168 }],
    gnss: { x: 0.386, y: 0.354 },
    hut: { x: 0.72, y: 0.424 },
    mask: '/site/hero-m-sky.webp',
  },
}

const BAND_COLORS = ['116, 182, 242', '255, 178, 125'] // 2 mm and 3 mm
const CYCLE_S = 10
const MAX_MOLECULES = 420
const MAX_PWV = 30
const TILT = 0.045 // half-angle of the beam

const random = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}

export function createHeroScene({ root, photo, text, sky, beam, still }: SceneOptions) {
  const rnd = random(20260630)
  const stars: Star[] = Array.from({ length: 260 }, () => ({ x: rnd(), y: rnd() ** 1.4, r: 0.4 + rnd() ** 4 * 1.3, phase: rnd() * 6.28 }))
  // Vapour thins out with altitude, hence the power.
  const molecules: Molecule[] = Array.from({ length: MAX_MOLECULES }, (_, i) => ({
    x: rnd(), y: 1 - rnd() ** 2.1, speed: 0.004 + rnd() * 0.01, size: 0.8 + rnd() * 1.4, glow: 0, rank: i / MAX_MOLECULES,
  }))
  const satellites = [0, 0.37, 0.71].map((phase, i) => ({ phase, period: 90 + i * 24, height: i * 0.2 }))
  const photons: Photon[] = []
  let meteor: { t: number; from: Point; dx: number } | null = null
  let nextMeteor = 6

  let width = 0
  let height = 0
  let spots = { aperture: { x: 0, y: 0 }, ridge: [{ x: 0, y: 0 }, { x: 0, y: 0 }], gnss: { x: 0, y: 0 }, hut: { x: 0, y: 0 } }
  let apertureRadius = 0
  let openSky = { left: 0, right: 0, top: 0, bottom: 0 }
  let pwv = 4
  let night = false
  let nightLevel = 0
  let running = false
  let frame = 0
  let last = 0
  let time = 0

  const skyCtx = sky.getContext('2d')!
  const beamCtx = beam.getContext('2d')!

  function layout() {
    const box = root.getBoundingClientRect()
    const photoBox = photo.getBoundingClientRect()
    if (!box.width || !photo.naturalWidth) return
    width = box.width
    height = box.height
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    for (const canvas of [sky, beam]) {
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      canvas.getContext('2d')!.setTransform(ratio, 0, 0, ratio, 0, 0)
    }

    // The same arithmetic as object-fit: cover, to find spots of the photo on the screen.
    const scale = Math.max(photoBox.width / photo.naturalWidth, photoBox.height / photo.naturalHeight)
    const w = photo.naturalWidth * scale
    const h = photo.naturalHeight * scale
    const [px, py] = getComputedStyle(photo).objectPosition.split(' ').map((part) => parseFloat(part) / 100)
    const left = photoBox.left - box.left + (photoBox.width - w) * px
    const top = photoBox.top - box.top + (photoBox.height - h) * py
    const source = photo.currentSrc.includes('hero-m-') ? SPOTS.mobile : SPOTS.desktop
    const place = (p: Point) => ({ x: left + p.x * w, y: top + p.y * h })
    spots = { aperture: place(source.aperture), ridge: source.ridge.map(place), gnss: place(source.gnss), hut: place(source.hut) }
    apertureRadius = source.aperture.r * w

    // The text stands beside the instrument or, on a phone, above it.
    const textBox = text.getBoundingClientRect()
    const aside = textBox.left - box.left > width * 0.3
    openSky = aside
      ? { left: 0, right: textBox.left - box.left - 24, top: height * 0.06, bottom: spots.gnss.y * 0.72 }
      : { left: 0, right: width, top: textBox.bottom - box.top + 14, bottom: Math.max(textBox.bottom - box.top + 20, spots.gnss.y - 24) }

    // Stars and vapour stay behind the mountains. Above and to the right of the photo the sky is open.
    const above = Math.max(top, photoBox.top - box.top, 0) + 1
    const beside = Math.max(width - left - w, 0) + 1
    const open = 'linear-gradient(#000 0 0)'
    Object.assign(sky.style, {
      maskImage: `url(${source.mask}), ${open}, ${open}`,
      maskSize: `${w}px ${h}px, 100% ${above}px, ${beside}px ${top + h * 0.68}px`,
      maskPosition: `${left}px ${top}px, 0 0, 100% 0`,
      maskRepeat: 'no-repeat',
    })
    draw()
  }

  const beamHalfWidth = (y: number) => apertureRadius + Math.max(spots.aperture.y - y, 0) * TILT
  /** The mirror looks at the sky for five seconds and at the internal load for the next five. */
  const skyPhase = () => {
    if (still) return 1
    const t = time % CYCLE_S
    return Math.min(1, t * 2, Math.max(0, (CYCLE_S / 2 - t) * 2 + 1))
  }

  function update(dt: number) {
    time += dt
    nightLevel += ((night ? 1 : 0) - nightLevel) * Math.min(1, dt * 4)
    const looking = skyPhase()
    const count = visibleShare()
    for (const m of molecules) {
      m.x += m.speed * dt
      if (m.x > 1.02) m.x = -0.02
      m.glow = Math.max(0, m.glow - dt * 1.4)
      if (m.rank > count || looking < 0.5) continue
      const x = m.x * width
      const y = m.y * spots.aperture.y
      const inBeam = Math.abs(x - spots.aperture.x) < beamHalfWidth(y)
      if (inBeam && Math.random() < dt * 1.6 && photons.length < 60) {
        m.glow = 1
        // Water is brighter at 2 mm, so most photons belong to that channel.
        photons.push({ t: 0, from: { x, y }, color: BAND_COLORS[Math.random() < 0.7 ? 0 : 1] })
      }
    }
    for (const photon of photons) photon.t += dt * (0.9 + photon.t * 1.6)
    for (let i = photons.length - 1; i >= 0; i--) if (photons[i].t >= 1) photons.splice(i, 1)

    nextMeteor -= dt
    if (nextMeteor <= 0 && night) {
      meteor = { t: 0, from: { x: width * (0.1 + Math.random() * 0.4), y: height * Math.random() * 0.18 }, dx: 0.5 + Math.random() * 0.8 }
      nextMeteor = 14 + Math.random() * 16
    }
    if (meteor && (meteor.t += dt * 1.5) > 1) meteor = null
  }

  const visibleShare = () => 0.06 + 0.94 * Math.sqrt(pwv / MAX_PWV)

  function drawSky() {
    const c = skyCtx
    c.clearRect(0, 0, width, height)
    const clear = Math.exp(-pwv / 22)

    if (nightLevel > 0.02) {
      for (const s of stars) {
        const twinkle = 0.72 + 0.28 * Math.sin(time * 1.7 + s.phase)
        c.globalAlpha = nightLevel * clear * twinkle * (1 - s.y * 0.55)
        c.fillStyle = '#eaf2ff'
        c.beginPath()
        c.arc(s.x * width, s.y * spots.aperture.y, s.r, 0, 6.29)
        c.fill()
      }
    }
    if (meteor) {
      const length = 130
      const x = meteor.from.x + meteor.t * 260
      const y = meteor.from.y + meteor.t * 260 * meteor.dx * 0.5
      const tail = c.createLinearGradient(x, y, x - length, y - length * meteor.dx * 0.5)
      tail.addColorStop(0, '#fff')
      tail.addColorStop(1, 'rgba(255, 255, 255, 0)')
      c.globalAlpha = Math.sin(meteor.t * Math.PI) * clear
      c.strokeStyle = tail
      c.lineWidth = 1.6
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(x - length, y - length * meteor.dx * 0.5)
      c.stroke()
    }

    const count = visibleShare()
    for (const m of molecules) {
      if (m.rank > count) continue
      c.globalAlpha = Math.min(1, 0.34 + m.glow)
      c.fillStyle = m.glow > 0.05 ? '#ffffff' : '#dbe9f7'
      c.beginPath()
      c.arc(m.x * width, m.y * spots.aperture.y, m.size * (1 + m.glow * 1.2), 0, 6.29)
      c.fill()
    }

    // GNSS satellites cross the sky; their signal is delayed by the same vapour.
    for (const s of satellites) {
      const p = (time / s.period + s.phase) % 1
      const x = openSky.left + p * (openSky.right - openSky.left)
      const y = openSky.top + (openSky.bottom - openSky.top) * (s.height + 0.5 * (p * 2 - 1) ** 2)
      // They appear and vanish softly instead of jumping at the edge.
      const shown = Math.min(1, p * 14, (1 - p) * 14)
      const pulse = (time * 0.45 + s.phase) % 1
      c.globalAlpha = 0.2 * shown
      c.strokeStyle = '#e8f5d0'
      c.lineWidth = 1
      c.setLineDash([2, 7])
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(spots.gnss.x, spots.gnss.y)
      c.stroke()
      c.setLineDash([])
      c.globalAlpha = 0.9 * shown * Math.sin(pulse * Math.PI)
      c.fillStyle = '#e8f5d0'
      c.beginPath()
      c.arc(x + (spots.gnss.x - x) * pulse, y + (spots.gnss.y - y) * pulse, 1.8, 0, 6.29)
      c.fill()
      c.globalAlpha = 0.95 * shown
      c.fillRect(x - 2, y - 2, 4, 4)
      c.fillRect(x - 9, y - 1.2, 5, 2.4)
      c.fillRect(x + 4, y - 1.2, 5, 2.4)
    }
    c.globalAlpha = 1
  }

  /** Keeps what is above the far edge of the heat sink: the fins stand in front of the window. */
  function clipBehindFins(c: CanvasRenderingContext2D) {
    const [left, right] = spots.ridge
    const slope = (right.y - left.y) / (right.x - left.x)
    c.beginPath()
    c.moveTo(0, 0)
    c.lineTo(width, 0)
    c.lineTo(width, left.y + (width - left.x) * slope)
    c.lineTo(0, left.y - left.x * slope)
    c.clip()
  }

  function drawBeam() {
    const c = beamCtx
    const { x, y } = spots.aperture
    const looking = skyPhase()
    c.clearRect(0, 0, width, height)
    c.globalCompositeOperation = 'lighter'
    c.save()
    clipBehindFins(c)

    const top = beamHalfWidth(0)
    const light = c.createLinearGradient(0, y, 0, 0)
    const strength = (0.16 + 0.2 * Math.min(1, pwv / 15)) * (0.25 + 0.75 * looking)
    light.addColorStop(0, `rgba(255, 214, 178, ${strength * 1.7})`)
    light.addColorStop(0.35, `rgba(190, 217, 246, ${strength})`)
    light.addColorStop(1, `rgba(160, 200, 244, ${strength * 0.25})`)
    c.fillStyle = light
    for (const share of [1, 0.55]) {
      c.beginPath()
      c.moveTo(x - apertureRadius * share, y)
      c.lineTo(x - top * share, 0)
      c.lineTo(x + top * share, 0)
      c.lineTo(x + apertureRadius * share, y)
      c.fill()
    }

    for (const photon of photons) {
      // Rays come down inside the beam and enter over the whole window, not at one point.
      const landing = x + ((photon.from.x - x) / beamHalfWidth(photon.from.y)) * apertureRadius * 0.85
      const px = photon.from.x + (landing - photon.from.x) * photon.t
      const py = photon.from.y + (y - photon.from.y) * photon.t
      const tail = 26
      const streak = c.createLinearGradient(0, py - tail, 0, py)
      streak.addColorStop(0, `rgba(${photon.color}, 0)`)
      streak.addColorStop(1, `rgba(${photon.color}, 0.95)`)
      c.strokeStyle = streak
      c.lineWidth = 2
      c.lineCap = 'round'
      c.beginPath()
      c.moveTo(px + (photon.from.x - landing) * 0.04, py - tail)
      c.lineTo(px, py)
      c.stroke()
    }

    const glow = (p: Point, radius: number, color: string, alpha: number) => {
      const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius)
      g.addColorStop(0, `rgba(${color}, ${alpha})`)
      g.addColorStop(1, `rgba(${color}, 0)`)
      c.fillStyle = g
      c.fillRect(p.x - radius, p.y - radius, radius * 2, radius * 2)
    }
    glow(spots.aperture, apertureRadius * 3.2, '255, 214, 178', 0.3 + 0.35 * looking)
    c.restore()
    if (nightLevel > 0.02) glow(spots.hut, 46, '255, 184, 96', nightLevel * (0.62 + 0.05 * Math.sin(time * 2.3)))
    c.globalCompositeOperation = 'source-over'
  }

  function draw() {
    if (!width) return
    drawSky()
    drawBeam()
  }

  function tick(now: number) {
    const dt = Math.min((now - last) / 1000, 0.05)
    last = now
    update(dt)
    draw()
    if (running) frame = requestAnimationFrame(tick)
  }

  const observer = new ResizeObserver(layout)
  observer.observe(root)
  photo.addEventListener('load', layout)

  return {
    setPwv(value: number) {
      pwv = value
      if (!running) draw()
    },
    setNight(value: boolean) {
      night = value
      if (!running || still) {
        nightLevel = value ? 1 : 0
        draw()
      }
    },
    setRunning(value: boolean) {
      if (still || value === running) return
      running = value
      cancelAnimationFrame(frame)
      if (!value) return
      last = performance.now()
      frame = requestAnimationFrame(tick)
    },
    destroy() {
      running = false
      cancelAnimationFrame(frame)
      observer.disconnect()
      photo.removeEventListener('load', layout)
    },
  }
}
