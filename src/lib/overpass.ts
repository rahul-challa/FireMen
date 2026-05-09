import type { Feature, FeatureCollection } from 'geojson'

/**
 * Overpass API (OpenStreetMap data, ODbL).
 * https://wiki.openstreetmap.org/wiki/Overpass_API
 */

const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
] as const

export async function fetchOverpassJson(query: string): Promise<unknown> {
  let lastErr: unknown = null
  for (const url of OVERPASS_MIRRORS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        body: `data=${encodeURIComponent(query)}`,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      })
      if (res.ok) return await res.json()
      lastErr = new Error(`Overpass ${new URL(url).host} HTTP ${res.status}`)
    } catch (e) {
      lastErr = e
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Overpass: all mirrors failed')
}

/** Building footprints / centers in bbox (may be large — use modest bbox). */
export function buildingsQuery(south: number, west: number, north: number, east: number): string {
  return `
[out:json][timeout:120];
(
  way["building"](${south},${west},${north},${east});
);
out center tags;
`.trim()
}

export function fireStationsQuery(south: number, west: number, north: number, east: number): string {
  return `
[out:json][timeout:60];
(
  node["amenity"="fire_station"](${south},${west},${north},${east});
  way["amenity"="fire_station"](${south},${west},${north},${east});
);
out center tags;
`.trim()
}

/** Vegetation-related landcover from OSM ways (simplified proxy for wildland fuels). */
export function vegetationQuery(south: number, west: number, north: number, east: number): string {
  return `
[out:json][timeout:90];
(
  way["landuse"="forest"](${south},${west},${north},${east});
  way["natural"="wood"](${south},${west},${north},${east});
  way["natural"="scrub"](${south},${west},${north},${east});
  way["natural"="grassland"](${south},${west},${north},${east});
  way["landuse"="meadow"](${south},${west},${north},${east});
);
out tags geom;
`.trim()
}

interface OsmElement {
  type: string
  id: number
  lat?: number
  lon?: number
  center?: { lat: number; lon: number }
  geometry?: { lat: number; lon: number }[]
  tags?: Record<string, string>
}

interface OsmJson {
  elements: OsmElement[]
}

export function osmToPointGeoJSON(data: unknown): FeatureCollection {
  const j = data as OsmJson
  const features: Feature[] = []
  for (const el of j.elements ?? []) {
    if (el.type === 'node' && el.lat != null && el.lon != null) {
      features.push({
        type: 'Feature',
        properties: { ...(el.tags ?? {}), osm_id: el.id },
        geometry: { type: 'Point', coordinates: [el.lon, el.lat] },
      })
    } else if ((el.type === 'way' || el.type === 'relation') && el.center) {
      features.push({
        type: 'Feature',
        properties: { ...(el.tags ?? {}), osm_id: el.id },
        geometry: { type: 'Point', coordinates: [el.center.lon, el.center.lat] },
      })
    }
  }
  return { type: 'FeatureCollection', features }
}

export function osmToPolygonGeoJSON(data: unknown): FeatureCollection {
  const j = data as OsmJson
  const features: Feature[] = []
  for (const el of j.elements ?? []) {
    if (el.type !== 'way' || !el.geometry?.length) continue
    const ring = el.geometry.map((p) => [p.lon, p.lat] as [number, number])
    if (ring.length < 3) continue
    const first = ring[0]
    const last = ring[ring.length - 1]
    if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push([first[0], first[1]])
    features.push({
      type: 'Feature',
      properties: { ...(el.tags ?? {}), osm_id: el.id },
      geometry: { type: 'Polygon', coordinates: [ring] },
    })
  }
  return { type: 'FeatureCollection', features }
}
