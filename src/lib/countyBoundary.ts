import type { Feature, MultiPolygon, Polygon } from 'geojson'

/**
 * Fetch the San Diego County administrative polygon from OpenStreetMap via
 * Nominatim. Free service, attribution required, please rate-limit (we call
 * once per session). Returns null if the request fails.
 */
export async function fetchSanDiegoCountyBoundary(): Promise<Feature<
  Polygon | MultiPolygon
> | null> {
  try {
    const url = new URL('https://nominatim.openstreetmap.org/search')
    url.searchParams.set('q', 'San Diego County, California, USA')
    url.searchParams.set('format', 'jsonv2')
    url.searchParams.set('polygon_geojson', '1')
    url.searchParams.set('limit', '1')
    const res = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return null
    const arr = (await res.json()) as Array<{
      geojson?: Polygon | MultiPolygon
      display_name?: string
    }>
    const hit = arr.find((r) => r.geojson?.type === 'Polygon' || r.geojson?.type === 'MultiPolygon')
    if (!hit?.geojson) return null
    return {
      type: 'Feature',
      properties: { name: hit.display_name ?? 'San Diego County' },
      geometry: hit.geojson,
    }
  } catch {
    return null
  }
}

/**
 * Coarse offline fallback (clockwise polygon, ~16 vertices, hand-traced from
 * the published county outline). Used only when Nominatim is unreachable so
 * the demo always has a visible border.
 */
export const SAN_DIEGO_COUNTY_FALLBACK: Feature<Polygon> = {
  type: 'Feature',
  properties: { name: 'San Diego County (approx)' },
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-117.595, 33.504],
        [-117.295, 33.505],
        [-117.103, 33.435],
        [-116.847, 33.430],
        [-116.5, 33.425],
        [-116.105, 33.430],
        [-116.105, 32.741],
        [-116.106, 32.618],
        [-116.106, 32.534],
        [-116.846, 32.534],
        [-117.124, 32.534],
        [-117.262, 32.6],
        [-117.255, 32.66],
        [-117.275, 32.85],
        [-117.34, 33.0],
        [-117.5, 33.2],
        [-117.595, 33.504],
      ],
    ],
  },
}

/** Ray-casting point-in-polygon for a single ring (lng/lat). */
function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]
    const b = ring[j]
    if (!a || !b) continue
    const xi = a[0]!
    const yi = a[1]!
    const xj = b[0]!
    const yj = b[1]!
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi
    if (intersect) inside = !inside
  }
  return inside
}

export function pointInFeature(
  lng: number,
  lat: number,
  feature: Feature<Polygon | MultiPolygon>,
): boolean {
  const g = feature.geometry
  if (g.type === 'Polygon') {
    const [outer, ...holes] = g.coordinates
    if (!outer || !pointInRing(lng, lat, outer)) return false
    for (const h of holes) {
      if (pointInRing(lng, lat, h)) return false
    }
    return true
  }
  for (const poly of g.coordinates) {
    const [outer, ...holes] = poly
    if (!outer || !pointInRing(lng, lat, outer)) continue
    let inHole = false
    for (const h of holes) {
      if (pointInRing(lng, lat, h)) {
        inHole = true
        break
      }
    }
    if (!inHole) return true
  }
  return false
}
