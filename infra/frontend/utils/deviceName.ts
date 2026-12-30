export type DeviceNameParts = {
  /** Short name for headings and map labels, never empty. */
  title: string
  serial: string | null
  macs: string[]
  /** The name as it is stored. */
  full: string
}

/** With its label, if there is one: «MAC: 92:70:…» */
const MAC = /(?:\bMAC\s*[:№#=]?\s*)?\b([0-9a-f]{2}([:-])(?:[0-9a-f]{2}\2){4}[0-9a-f]{2})\b/gi
const SERIAL_IN_BRACKETS = /[([]\s*S\/?N\b\s*[:№#]?\s*([a-z0-9][\w./-]*)\s*[)\]]/i
// Without brackets a serial needs a separator or a digit: «SN» alone may be a part of a name.
const SERIAL = /\bS\/?N(?:\s*[:№#]\s*([a-z0-9][\w./-]*)|\s+(\d[\w./-]*))/i

const tidy = (text: string) => text
  .replace(/([([])[\s,;:|·]+/g, '$1')
  .replace(/[\s,;:|·]+([)\]])/g, '$1')
  .replace(/\(\s*\)|\[\s*\]/g, ' ')
  .replace(/\s+/g, ' ')
  .replace(/^[\s,;:|·–—-]+|[\s,;:|·–—-]+$/g, '')

/**
 * Splits a display name such as `Site WMK-23 (SN:00-0001) aa:bb:cc:dd:ee:01`
 * into what a person reads and what only identifies the unit.
 */
export const parseDeviceName = (displayName: string | null | undefined, id: string): DeviceNameParts => {
  const full = (displayName || '').trim() || id
  const macs: string[] = []
  let rest = full.replace(MAC, (_, mac: string) => {
    macs.push(mac.toLowerCase())
    return ' '
  })
  const match = SERIAL_IN_BRACKETS.exec(rest) || SERIAL.exec(rest)
  const serial = match?.[1] || match?.[2] || null
  if (match) rest = `${rest.slice(0, match.index)} ${rest.slice(match.index + match[0].length)}`
  return { title: tidy(rest) || full, serial, macs, full }
}
