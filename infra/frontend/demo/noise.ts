/**
 * Seeded noise that depends only on (seed, index) or (seed, time), so the same
 * moment has the same value after a reload and in any requested range.
 */

const hash = (seed: number, index: number) => {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(index | 0, 0xc2b2ae35)
  h ^= h >>> 15
  h = Math.imul(h, 0x2c1b3c6d)
  h ^= h >>> 12
  h = Math.imul(h, 0x297a2d39)
  h ^= h >>> 15
  return h >>> 0
}

export const seedOf = (text: string) => {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/** Uniform in [0, 1). */
export const uniform = (seed: number, index: number) => hash(seed, index) / 4294967296

// A table is several times faster than Box-Muller, and history needs millions of values.
const GAUSS = Float64Array.from({ length: 4096 }, (_, i) => {
  const radius = Math.sqrt(-2 * Math.log(1 - uniform(101, i)))
  return Math.max(-2.5, Math.min(2.5, radius * Math.cos(2 * Math.PI * uniform(202, i))))
})

/** Normal with unit variance, cut at 2.5 sigma. */
export const gauss = (seed: number, index: number) => GAUSS[hash(seed, index) & 4095]

/** Smooth random curve: a new random node every `period`, eased in between. */
export const wave = (seed: number, time: number, period: number) => {
  const x = time / period
  const node = Math.floor(x)
  const f = x - node
  const ease = f * f * (3 - 2 * f)
  return gauss(seed, node) * (1 - ease) + gauss(seed, node + 1) * ease
}

export const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

export const round = (value: number, digits: number) => {
  const scale = 10 ** digits
  return Math.round(value * scale) / scale
}
