/**
 * WMK-23 in three dimensions. The model comes from the CAD assembly: millimetres, the Y axis up,
 * antennas look along +X at the mirror, the mirror turns around an axis parallel to Z.
 *
 * `stage` runs through four pictures: 0 assembled, 1 exploded, 2 optics at work, 3 electronics.
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

export type MirrorPhase = 'sky' | 'load'

type PartName =
  | 'body' | 'ports' | 'lid' | 'cooler' | 'window' | 'clamp' | 'screws' | 'gasket'
  | 'plate' | 'rx2mm' | 'rx3mm' | 'motor' | 'mirror' | 'fans' | 'adc' | 'mainboard' | 'load'

type Part = {
  /** Height above the assembled position at every stage, mm */
  lift: [number, number, number, number]
  /** Opacity at every stage */
  show: [number, number, number, number]
  metal: number
  rough: number
  /** Multiplies the CAD colour: grey aluminium of the drawings is darker than the real one */
  tint?: number
  alpha?: number
}

const PARTS: Record<PartName, Part> = {
  body: { lift: [0, -150, 0, 0], show: [1, 1, 1, 1], metal: 0, rough: 0.5 },
  ports: { lift: [0, -150, 0, 0], show: [1, 1, 1, 1], metal: 0.35, rough: 0.42 },
  load: { lift: [0, -150, 0, 0], show: [0, 1, 1, 0], metal: 0, rough: 0.9 },
  mainboard: { lift: [0, -95, 0, 0], show: [1, 1, 1, 1], metal: 0.15, rough: 0.45 },
  adc: { lift: [0, -50, 0, 92], show: [1, 1, 1, 1], metal: 0.15, rough: 0.45 },
  fans: { lift: [0, 8, 0, 110], show: [1, 1, 1, 0], metal: 0, rough: 0.5 },
  plate: { lift: [0, 8, 0, 130], show: [1, 1, 1, 0], metal: 0.75, rough: 0.4, tint: 1.7 },
  rx2mm: { lift: [0, 8, 0, 130], show: [1, 1, 1, 0], metal: 0.85, rough: 0.26 },
  rx3mm: { lift: [0, 8, 0, 130], show: [1, 1, 1, 0], metal: 0.85, rough: 0.26 },
  motor: { lift: [0, 8, 0, 130], show: [1, 1, 1, 0], metal: 0.45, rough: 0.4 },
  mirror: { lift: [0, 8, 0, 130], show: [1, 1, 1, 0], metal: 1, rough: 0.12 },
  gasket: { lift: [0, 80, 150, 150], show: [1, 1, 0, 0], metal: 0, rough: 0.6 },
  screws: { lift: [0, 66, 150, 150], show: [1, 1, 0, 0], metal: 0.9, rough: 0.3 },
  lid: { lift: [0, 112, 210, 210], show: [1, 1, 0, 0], metal: 0, rough: 0.5 },
  cooler: { lift: [0, 168, 260, 260], show: [1, 1, 0, 0], metal: 0.6, rough: 0.36 },
  window: { lift: [0, 150, 46, 200], show: [1, 1, 1, 0], metal: 0, rough: 0.3, alpha: 0.72 },
  clamp: { lift: [0, 178, 46, 200], show: [1, 1, 1, 0], metal: 0.1, rough: 0.45 },
}

/** Camera of every stage: angles, the point it looks at and the size of what must fit, mm. */
const VIEWS = [
  { azimuth: 0.62, elevation: 0.5, target: [0, 46, 0], frame: [360, 260] },
  { azimuth: 0.7, elevation: 0.24, target: [0, 66, 0], frame: [360, 500] },
  { azimuth: 0.3, elevation: 0.56, target: [12, 72, 8], frame: [345, 300] },
  { azimuth: -0.22, elevation: 0.86, target: [-8, 34, 6], frame: [320, 300] },
] as const

/** Point of a part that its label points at. */
const ANCHORS = {
  window: { part: 'window', at: [112, 103, 40] },
  cooler: { part: 'cooler', at: [30, 108, 40] },
  mirror: { part: 'mirror', at: [98, 82, 60] },
  receivers: { part: 'rx3mm', at: [44, 66, 24] },
  adc: { part: 'adc', at: [-22, 22, 70] },
  mainboard: { part: 'mainboard', at: [6, 12, 52] },
  body: { part: 'body', at: [122, 40, 60] },
  load: { part: 'load', at: [92, 24, 52] },
} as const satisfies Record<string, { part: PartName; at: readonly [number, number, number] }>

export type InstrumentLabel = keyof typeof ANCHORS

const FOV = 26
const HORN = { x: 46.5, y: 66 }
const CHANNELS = [
  { z: -4.8, color: { light: '#1c69ba', dark: '#7fbcf5' } },
  { z: 22.5, color: { light: '#c4602a', dark: '#f5a673' } },
]
const LOAD_COLOR = { light: '#e07f3a', dark: '#ffb070' }
const MIRROR_AXIS = { x: 82.5, y: 70 }
/** Centre of the plate relative to the axis while it looks at the sky, mm */
const PLATE = { x: -1.87, y: 1.87 }
const LOAD_TURN = Math.PI / 2
const TURN_S = 0.7

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))
const smooth = (value: number) => { const x = clamp01(value); return x * x * (3 - 2 * x) }
const between = (values: readonly number[], stage: number) => {
  const from = Math.min(Math.floor(stage), values.length - 1)
  const to = Math.min(from + 1, values.length - 1)
  return values[from] + (values[to] - values[from]) * smooth(stage - from)
}

/** Rays from the horn to the mirror and then up to the sky or down to the load, each reflected exactly. */
const beamGeometry = (z: number, pose: MirrorPhase, endY: number) => {
  const RAYS = 48
  const STEPS = 28
  const START_R = 7
  const SPREAD = 0.2
  const turned = pose === 'sky' ? PLATE : { x: -PLATE.y, y: PLATE.x }
  const centre = { x: MIRROR_AXIS.x + turned.x, y: MIRROR_AXIS.y + turned.y }
  const up = pose === 'sky' ? 1 : -1
  const positions: number[] = []
  const along: number[] = []
  const index: number[] = []
  for (let i = 0; i <= RAYS; i++) {
    const angle = (i / RAYS) * Math.PI * 2
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    const start = [HORN.x, HORN.y + START_R * c, z + START_R * s]
    const direction = [1, SPREAD * c, SPREAD * s]
    // The mirror plane is n·(p − centre) = 0 with n = (−1, up).
    const hit = (up * (start[1] - centre.y) - (start[0] - centre.x)) / (direction[0] - up * direction[1])
    const corner = start.map((value, k) => value + direction[k] * hit)
    // Reflection swaps x and y with the sign of the pose.
    const reflected = [up * direction[1], up * direction[0], direction[2]]
    const rest = (endY - corner[1]) / reflected[1]
    for (let k = 0; k <= STEPS; k++) {
      const first = k <= 8
      const share = first ? k / 8 : (k - 8) / (STEPS - 8)
      const from = first ? start : corner
      const step = first ? direction : reflected
      const length = (first ? hit : rest) * share
      positions.push(...from.map((value, axis) => value + step[axis] * length))
      along.push((first ? 0 : hit) + length)
    }
  }
  const row = STEPS + 1
  for (let i = 0; i < RAYS; i++) {
    for (let k = 0; k < STEPS; k++) {
      const a = i * row + k
      index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('along', new THREE.Float32BufferAttribute(along, 1))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

const beamMaterial = (length: number) => new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  uniforms: {
    color: { value: new THREE.Color() },
    opacity: { value: 0 },
    time: { value: 0 },
    reach: { value: length },
  },
  vertexShader: `
    attribute float along;
    varying float vAlong;
    varying float vFacing;
    void main() {
      vAlong = along;
      vec4 place = modelViewMatrix * vec4(position, 1.0);
      vFacing = dot(normalize(normalMatrix * normal), normalize(place.xyz));
      gl_Position = projectionMatrix * place;
    }`,
  // Dense in the middle and gone at the rim, like a volume. Broad waves run towards the horn: the instrument only listens.
  fragmentShader: `
    uniform vec3 color;
    uniform float opacity;
    uniform float time;
    uniform float reach;
    varying float vAlong;
    varying float vFacing;
    void main() {
      float volume = pow(abs(vFacing), 1.6);
      float wave = 0.5 + 0.5 * sin(vAlong * 0.17 + time * 2.6);
      float fade = 1.0 - smoothstep(reach * 0.3, reach, vAlong);
      gl_FragColor = vec4(color, opacity * fade * volume * (0.16 + 0.26 * wave * wave));
      #include <colorspace_fragment>
    }`,
})

/** A photo studio around the instrument: metals need something bright and soft to reflect. */
const createStudio = () => {
  const studio = new THREE.Scene()
  const dome = new THREE.SphereGeometry(10, 32, 24)
  const colors: number[] = []
  const height = dome.getAttribute('position')
  const [floor, wall, ceiling] = ['#8b97a6', '#a9b4c2', '#f4f8ff'].map((value) => new THREE.Color(value))
  for (let i = 0; i < height.count; i++) {
    const y = height.getY(i) / 10
    const color = y > 0 ? wall.clone().lerp(ceiling, smooth(y * 1.3)) : wall.clone().lerp(floor, smooth(-y * 2))
    colors.push(color.r, color.g, color.b)
  }
  dome.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  studio.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })))
  for (const [x, y, z, width, tall, power] of [[0, 8, 2, 7, 5, 5], [-8, 3, 3, 3, 6, 3.4], [7, 2.5, 5, 2.4, 6, 3]]) {
    const softbox = new THREE.Mesh(
      new THREE.PlaneGeometry(width, tall),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power, power), side: THREE.DoubleSide }),
    )
    softbox.position.set(x, y, z)
    softbox.lookAt(0, 0, 0)
    studio.add(softbox)
  }
  return studio
}

const disposeMeshes = (scene: THREE.Scene) => scene.traverse((object) => {
  if (!(object instanceof THREE.Mesh)) return
  object.geometry.dispose()
  for (const material of [object.material].flat()) material.dispose()
})

/** The internal load: a tile of black absorbing pyramids under the mirror. */
const createLoad = () => {
  const group = new THREE.Group()
  const material = new THREE.MeshStandardMaterial({ color: '#2a2f36' })
  const COLUMNS = 6
  const ROWS = 9
  const PITCH = 11
  const centre = { x: 82.5, z: 9 }
  const base = new THREE.Mesh(new THREE.BoxGeometry(COLUMNS * PITCH, 5, ROWS * PITCH), material)
  base.position.set(centre.x, 9, centre.z)
  const cone = new THREE.ConeGeometry(PITCH / Math.SQRT2, 17, 4, 1).toNonIndexed()
  cone.computeVertexNormals()
  const spikes = new THREE.InstancedMesh(cone, material, COLUMNS * ROWS)
  const matrix = new THREE.Matrix4().makeRotationY(Math.PI / 4)
  for (let i = 0; i < COLUMNS * ROWS; i++) {
    matrix.setPosition(
      centre.x + ((i % COLUMNS) - (COLUMNS - 1) / 2) * PITCH,
      20,
      centre.z + (Math.floor(i / COLUMNS) - (ROWS - 1) / 2) * PITCH,
    )
    spikes.setMatrixAt(i, matrix)
  }
  group.add(base, spikes)
  return { group, material }
}

const createShadow = () => {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const context = canvas.getContext('2d')!
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, 'rgba(8, 18, 34, 0.55)')
  gradient.addColorStop(0.55, 'rgba(8, 18, 34, 0.26)')
  gradient.addColorStop(1, 'rgba(8, 18, 34, 0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, size, size)
  const material = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(390, 370), material)
  mesh.rotation.x = -Math.PI / 2
  return { mesh, material }
}

/** Free part of the canvas where the model stands, px from its edges. */
export type InstrumentFrame = { left: number; right: number; top: number; bottom: number }

/** Follows a target without a jump of speed at the start or at the end. */
const createSpring = (value: number, stiffness: number) => {
  let speed = 0
  return {
    value,
    target: value,
    step(dt: number) {
      const offset = this.value - this.target
      const pull = (speed + stiffness * offset) * dt
      const decay = Math.exp(-stiffness * dt)
      speed = (speed - stiffness * pull) * decay
      this.value = this.target + (offset + pull) * decay
    },
    jump() { this.value = this.target; speed = 0 },
  }
}

export type InstrumentScene = Awaited<ReturnType<typeof createInstrumentScene>>

export const createInstrumentScene = async (options: {
  canvas: HTMLCanvasElement
  modelUrl: string
  /** No drift, no inertia: every stage is a still picture. */
  still: boolean
  /** Free room at every stage, asked on every resize. */
  frames: (width: number, height: number) => InstrumentFrame[]
  onLabels: (points: Record<InstrumentLabel, { x: number; y: number }>, dt: number) => void
}) => {
  const { canvas, still } = options
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.shadowMap.enabled = true

  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(options.modelUrl).catch((error) => {
    renderer.dispose()
    throw error
  })

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(FOV, 1, 100, 9000)
  const generator = new THREE.PMREMGenerator(renderer)
  const studio = createStudio()
  const reflections = generator.fromScene(studio, 0.02)
  scene.environment = reflections.texture
  generator.dispose()
  disposeMeshes(studio)

  const lamp = new THREE.DirectionalLight('#ffffff', 1.6)
  lamp.position.set(230, 620, 330)
  lamp.target.position.set(0, 60, 0)
  lamp.castShadow = true
  lamp.shadow.mapSize.set(2048, 2048)
  lamp.shadow.normalBias = 0.6
  lamp.shadow.radius = 3
  Object.assign(lamp.shadow.camera, { left: -260, right: 260, top: 330, bottom: -330, near: 100, far: 1300 })
  scene.add(lamp, lamp.target)

  const parts = new Map<PartName, { group: THREE.Group; meshes: THREE.Mesh[]; material: THREE.MeshStandardMaterial }>()
  for (const name of Object.keys(PARTS) as PartName[]) {
    const group = new THREE.Group()
    const meshes: THREE.Mesh[] = []
    const { metal, rough, tint = 1 } = PARTS[name]
    let material = new THREE.MeshStandardMaterial({ vertexColors: true })
    if (name === 'load') {
      const load = createLoad()
      group.add(load.group)
      material = load.material
    } else {
      const source = gltf.scene.getObjectByName(name)
      if (source && name === 'mirror') {
        // The plate turns around the motor shaft, not around the origin of the model.
        const shaft = new THREE.Group()
        shaft.position.set(MIRROR_AXIS.x, MIRROR_AXIS.y, 0)
        source.position.sub(shaft.position)
        shaft.add(source)
        group.add(shaft)
      } else if (source) {
        group.add(source)
      }
      material.color.setScalar(tint)
    }
    // Always "transparent": switching the flag on the way would make the browser build a new shader in mid-flight.
    Object.assign(material, { metalness: metal, roughness: rough, transparent: true, envMapIntensity: 1 + metal * 0.5 })
    group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      object.material = material
      object.receiveShadow = true
      meshes.push(object)
    })
    parts.set(name, { group, meshes, material })
    scene.add(group)
  }
  const shaft = parts.get('mirror')!.group.children[0]
  const shadow = createShadow()
  shadow.mesh.renderOrder = -1
  scene.add(shadow.mesh)

  const SKY_Y = 420
  const beams = CHANNELS.flatMap((channel) => (['sky', 'load'] as const).map((pose) => {
    const geometry = beamGeometry(channel.z, pose, pose === 'sky' ? SKY_Y : 24)
    const material = beamMaterial(pose === 'sky' ? 370 : 190)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.renderOrder = 3
    scene.add(mesh)
    return { pose, colors: pose === 'sky' ? channel.color : LOAD_COLOR, mesh, material }
  }))

  const stage = createSpring(0, 8)
  const yaw = createSpring(0, 16)
  const pitch = createSpring(0, 16)
  const size = { width: 1, height: 1 }
  let frames = options.frames(size.width, size.height)
  let phase: MirrorPhase = 'sky'
  let turn = 0
  let frame = 0
  let last = 0
  let clock = 0
  let dragging = false
  const pointer = { x: 0, y: 0 }
  const point = new THREE.Vector3()
  const half = Math.tan(THREE.MathUtils.degToRad(FOV / 2))

  const place = (dt: number) => {
    const { width, height } = size
    const at = stage.value
    const edge = (side: keyof InstrumentFrame) => between(frames.map((frame) => frame[side]), at)
    const room = { left: edge('left'), top: edge('top'), width: width - edge('left') - edge('right'), height: height - edge('top') - edge('bottom') }

    const sway = still ? 0 : Math.sin(clock * 0.35) * 0.09
    const azimuth = between(VIEWS.map((view) => view.azimuth), at) + sway + yaw.value
    const elevation = Math.min(1.45, Math.max(-0.1, between(VIEWS.map((view) => view.elevation), at) + pitch.value))
    const target = [0, 1, 2].map((axis) => between(VIEWS.map((view) => view.target[axis]), at))
    // Every view knows its own distance, and the camera travels between ready numbers.
    const distance = between(VIEWS.map(({ frame: [w, h] }, index) => {
      const { left, right, top, bottom } = frames[index]
      return (Math.max(w / Math.max(width - left - right, 1), h / Math.max(height - top - bottom, 1)) * height) / 2 / half
    }), at) + 90
    camera.position.set(
      target[0] + distance * Math.sin(azimuth) * Math.cos(elevation),
      target[1] + distance * Math.sin(elevation),
      target[2] + distance * Math.cos(azimuth) * Math.cos(elevation),
    )
    camera.lookAt(target[0], target[1], target[2])
    camera.setViewOffset(width, height, width / 2 - room.left - room.width / 2, height / 2 - room.top - room.height / 2, width, height)

    for (const [name, { group, meshes, material }] of parts) {
      const { lift, show, alpha = 1 } = PARTS[name]
      const visible = between(show, at)
      group.position.y = between(lift, at)
      group.visible = visible > 0.01
      material.opacity = visible * alpha
      for (const mesh of meshes) {
        // Whatever is seen through comes after what stands behind it.
        mesh.renderOrder = visible * alpha < 0.995 ? 2 : 1
        mesh.castShadow = visible * alpha > 0.6 && name !== 'window'
      }
    }

    shaft.rotation.z = smooth(turn) * LOAD_TURN
    const working = smooth(1 - Math.abs(at - 2) * 2.2)
    for (const beam of beams) {
      const facing = beam.pose === 'sky' ? 1 - turn : turn
      const opacity = working * smooth((facing - 0.7) / 0.3)
      beam.mesh.visible = opacity > 0.005
      beam.material.uniforms.opacity.value = opacity
      beam.material.uniforms.time.value = still ? 0 : clock
    }
    shadow.mesh.position.y = parts.get('body')!.group.position.y - 3
    shadow.material.opacity = 1 - 0.4 * smooth(1 - Math.abs(at - 1))

    camera.updateMatrixWorld()
    const labels = {} as Record<InstrumentLabel, { x: number; y: number }>
    for (const key of Object.keys(ANCHORS) as InstrumentLabel[]) {
      const { part, at: anchor } = ANCHORS[key]
      point.set(anchor[0], anchor[1] + parts.get(part)!.group.position.y, anchor[2]).project(camera)
      labels[key] = { x: ((point.x + 1) / 2) * width, y: ((1 - point.y) / 2) * height }
    }
    options.onLabels(labels, dt)
    renderer.render(scene, camera)
  }

  const step = (dt: number) => {
    clock += dt
    const wanted = phase === 'sky' ? 0 : 1
    if (still) {
      for (const spring of [stage, yaw, pitch]) spring.jump()
      turn = wanted
      return
    }
    // A turn made by hand holds until the page is scrolled further.
    if (!dragging && Math.abs(stage.target - stage.value) > 0.05) yaw.target = pitch.target = 0
    for (const spring of [stage, yaw, pitch]) spring.step(dt)
    turn = wanted > turn ? Math.min(wanted, turn + dt / TURN_S) : Math.max(wanted, turn - dt / TURN_S)
  }

  // A slow graphics chip first gets fewer pixels, then no shadows.
  const QUALITY = [{ pixels: 3.2e6, shadows: true }, { pixels: 1.8e6, shadows: true }, { pixels: 1.6e6, shadows: false }]
  const SAMPLE = 45
  const SLOW_MS = 25
  let quality = 0
  let sampled = 0
  let spent = 0
  const applyQuality = () => {
    const { pixels, shadows } = QUALITY[quality]
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2, Math.sqrt(pixels / (size.width * size.height))))
    renderer.setSize(size.width, size.height, false)
    lamp.castShadow = shadows
  }
  const watchSpeed = (ms: number) => {
    // A long pause is a hidden tab or a page being loaded, not a slow chip.
    if (ms > 250 || quality === QUALITY.length - 1) return
    spent += ms
    if (++sampled < SAMPLE) return
    if (spent / sampled > SLOW_MS) { quality += 1; applyQuality() }
    sampled = spent = 0
  }

  const tick = (now: number) => {
    const ms = now - last
    last = now
    const dt = Math.min(ms / 1000, 0.05)
    step(dt)
    place(dt)
    watchSpeed(ms)
    frame = requestAnimationFrame(tick)
  }
  const isRunning = () => frame !== 0
  /** Redraws a scene that is not animated right now. */
  const refresh = () => { if (!isRunning()) { step(0); place(0) } }

  const resize = () => {
    if (!canvas.clientWidth || !canvas.clientHeight) return
    size.width = canvas.clientWidth
    size.height = canvas.clientHeight
    frames = options.frames(size.width, size.height)
    camera.aspect = size.width / size.height
    applyQuality()
    refresh()
  }

  // Shaders and buffers are prepared before the first picture is shown.
  for (const beam of beams) beam.mesh.visible = true
  for (const { meshes } of parts.values()) for (const mesh of meshes) { mesh.castShadow = true; mesh.frustumCulled = false }
  resize()
  await renderer.compileAsync(scene, camera)
  for (const { group } of parts.values()) group.visible = true
  renderer.render(scene, camera)
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)

  const onDown = (event: PointerEvent) => {
    dragging = true
    Object.assign(pointer, { x: event.clientX, y: event.clientY })
    canvas.setPointerCapture(event.pointerId)
  }
  const onMove = (event: PointerEvent) => {
    if (!dragging) return
    yaw.target -= (event.clientX - pointer.x) * 0.007
    if (event.pointerType === 'mouse') pitch.target = Math.min(0.9, Math.max(-0.6, pitch.target + (event.clientY - pointer.y) * 0.005))
    Object.assign(pointer, { x: event.clientX, y: event.clientY })
    refresh()
  }
  const onUp = () => { dragging = false }
  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointercancel', onUp)

  return {
    /** The scroll sets the stage; the picture follows smoothly. */
    setStage(value: number) {
      stage.target = Math.min(VIEWS.length - 1, Math.max(0, still ? Math.round(value) : value))
      refresh()
    },
    /** Shows the stage at once, for a page opened in the middle. */
    jump() {
      stage.jump()
      refresh()
    },
    setPhase(value: MirrorPhase) {
      phase = value
      refresh()
    },
    setNight(night: boolean) {
      scene.environmentIntensity = night ? 0.5 : 0.8
      lamp.color.set(night ? '#bcd4f5' : '#ffffff')
      lamp.intensity = night ? 1.5 : 1.7
      for (const beam of beams) beam.material.uniforms.color.value.set(night ? beam.colors.dark : beam.colors.light)
      refresh()
    },
    setRunning(running: boolean) {
      if (running === isRunning()) return
      cancelAnimationFrame(frame)
      frame = 0
      if (!running || still) return
      last = performance.now()
      sampled = spent = 0
      frame = requestAnimationFrame(tick)
    },
    destroy() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
      disposeMeshes(scene)
      shadow.material.map?.dispose()
      reflections.dispose()
      lamp.dispose()
      renderer.dispose()
    },
  }
}
