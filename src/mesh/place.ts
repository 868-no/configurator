// Where a fixed node is mounted, as the user types it: decimal degrees, the
// form maps and phones show. Like the names, this belongs to one node, so it
// is never part of a patch and never remembered between nodes.

/** A position as the firmware stores it: degrees times ten million. */
export interface Coordinates {
  latitudeI: number
  longitudeI: number
}

/** What is typed in the two fields. Both empty means "keep the position the node has". */
export interface Place {
  latitude: string
  longitude: string
}

export const noPlace: Place = { latitude: '', longitude: '' }

const SCALE = 1e7

/** A coordinate typed with a point or a comma, or undefined when it is not a number in range. */
function degrees(text: string, limit: number): number | undefined {
  // A copied coordinate may carry the typographic minus (U+2212) instead of a hyphen.
  const cleaned = text.trim().replace('\u2212', '-').replace(',', '.').replace(/°$/, '')
  if (!/^[+-]?\d+(\.\d+)?$/.test(cleaned)) return undefined
  const value = Number(cleaned)
  return Math.abs(value) <= limit ? value : undefined
}

const isBlank = (place: Place) => place.latitude.trim() === '' && place.longitude.trim() === ''

/** Problems with what is typed, per field. Empty when it can be written, or when both are left empty. */
export function validatePlace(place: Place): Partial<Record<keyof Place, string>> {
  if (isBlank(place)) return {}
  const problems: Partial<Record<keyof Place, string>> = {}
  if (degrees(place.latitude, 90) === undefined) problems.latitude = 'Enter a latitude in decimal degrees, such as 59.9139.'
  if (degrees(place.longitude, 180) === undefined) problems.longitude = 'Enter a longitude in decimal degrees, such as 10.7522.'
  return problems
}

/** The coordinates typed, or undefined when the fields are empty or not valid. */
export function coordinatesOf(place: Place): Coordinates | undefined {
  const latitude = degrees(place.latitude, 90)
  const longitude = degrees(place.longitude, 180)
  if (isBlank(place) || latitude === undefined || longitude === undefined) return undefined
  return { latitudeI: Math.round(latitude * SCALE), longitudeI: Math.round(longitude * SCALE) }
}

/** Coordinates as they would be typed, in full: for putting a position back as it was. */
export const placeOf = (c: Coordinates): Place => ({ latitude: (c.latitudeI / SCALE).toFixed(7), longitude: (c.longitudeI / SCALE).toFixed(7) })

export const sameCoordinates = (a: Coordinates | undefined, b: Coordinates | undefined) =>
  a?.latitudeI === b?.latitudeI && a?.longitudeI === b?.longitudeI

/** Five decimals is about a metre: enough to say where a node is mounted. */
export const formatCoordinates = (c: Coordinates) => `${(c.latitudeI / SCALE).toFixed(5)}, ${(c.longitudeI / SCALE).toFixed(5)}`
