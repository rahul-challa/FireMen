import type { FuelModelCode } from './fuelModels'
import { fetchOverpassJson } from './overpass'

/**
 * Classifies grid cells as ocean / lake / urban / land using OpenStreetMap
 * coastline + water-body + landuse polygons. Cells classified as water or
 * urban become Scott & Burgan nonburnable models (NB8 / NB1) so the
 * Rothermel-style simulation refuses to spread into them.
 */

interface OsmGeomNode {
  lat: number
  lon: number
}
interface OsmWayWithGeom {
  type: 'way'
  id: number
  geometry?: OsmGeomNode[]
  tags?: Record<string, string>
}
interface OsmRel {
  type: 'relation'
  id: number
  members?: { type: string; role: string; geometry?: OsmGeomNode[] }[]
  tags?: Record<string, string>
}

interface CoastlineSegment {
  x1: number
  y1: number
  x2: number
  y2: number
  /** min/max latitude — used for fast skip during ray-cast. */
  yMin: number
  yMax: number
}

export interface CellClassifier {
  /** Returns NB8 / NB1 if classified, otherwise null (the cell keeps its
   *  fuel-noise assignment). */
  override: (lng: number, lat: number) => FuelModelCode | null
  stats: {
    coastlineSegments: number
    waterPolygons: number
    urbanPolygons: number
  }
}

const NULL_CLASSIFIER: CellClassifier = {
  override: () => null,
  stats: { coastlineSegments: 0, waterPolygons: 0, urbanPolygons: 0 },
}

function ringFromCoords(coords: [number, number][]): number[][] | null {
  if (coords.length < 3) return null
  const first = coords[0]!
  const last = coords[coords.length - 1]!
  const ring: number[][] = coords.map((c) => [c[0], c[1]])
  if (first[0] !== last[0] || first[1] !== last[1]) ring.push([first[0], first[1]])
  return ring.length >= 4 ? ring : null
}

function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!
    const b = ring[j]!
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

/**
 * Build a classifier for a bbox using a single Overpass query that bundles
 * coastline, water bodies, and major urban landuse polygons.
 */
export async function fetchCellClassifier(input: {
  south: number
  west: number
  north: number
  east: number
}): Promise<CellClassifier> {
  const { south, west, north, east } = input
  const bbox = `${south},${west},${north},${east}`
  /** Coastline + named water bodies. Small payload, almost always succeeds. */
  const waterQuery = `
[out:json][timeout:90];
(
  way["natural"="coastline"](${bbox});
  way["natural"="water"](${bbox});
  way["landuse"="reservoir"](${bbox});
  way["waterway"="riverbank"](${bbox});
);
out geom 4000;
`.trim()
  /** Urban landuse polygons. Much bigger payload; treated as best-effort so a
   *  failure here still leaves coastline/water classification intact. */
  const urbanQuery = `
[out:json][timeout:90];
(
  way["landuse"="residential"](${bbox});
  way["landuse"="industrial"](${bbox});
  way["landuse"="commercial"](${bbox});
  way["landuse"="retail"](${bbox});
);
out geom 4000;
`.trim()

  type OverpassDoc = { elements?: (OsmWayWithGeom | OsmRel)[] }
  let waterDoc: OverpassDoc | null = null
  let urbanDoc: OverpassDoc | null = null
  const [waterResult, urbanResult] = await Promise.allSettled([
    fetchOverpassJson(waterQuery) as Promise<OverpassDoc>,
    fetchOverpassJson(urbanQuery) as Promise<OverpassDoc>,
  ])
  if (waterResult.status === 'fulfilled') waterDoc = waterResult.value
  if (urbanResult.status === 'fulfilled') urbanDoc = urbanResult.value
  if (!waterDoc && !urbanDoc) return NULL_CLASSIFIER

  const coastSegments: CoastlineSegment[] = []
  const waterRings: number[][][] = []
  const urbanRings: number[][][] = []

  const allElements = [...(waterDoc?.elements ?? []), ...(urbanDoc?.elements ?? [])]
  for (const el of allElements) {
    if (el.type !== 'way' || !el.geometry?.length) continue
    const tags = el.tags ?? {}
    const coords = el.geometry.map((p) => [p.lon, p.lat] as [number, number])
    if (coords.length < 2) continue

    if (tags.natural === 'coastline') {
      for (let i = 0; i < coords.length - 1; i++) {
        const a = coords[i]!
        const b = coords[i + 1]!
        coastSegments.push({
          x1: a[0],
          y1: a[1],
          x2: b[0],
          y2: b[1],
          yMin: Math.min(a[1], b[1]),
          yMax: Math.max(a[1], b[1]),
        })
      }
      continue
    }
    const isWaterPoly =
      tags.natural === 'water' ||
      tags.landuse === 'reservoir' ||
      tags.waterway === 'riverbank'
    const isUrbanPoly =
      tags.landuse === 'residential' ||
      tags.landuse === 'industrial' ||
      tags.landuse === 'commercial' ||
      tags.landuse === 'retail'
    if (isWaterPoly || isUrbanPoly) {
      const ring = ringFromCoords(coords)
      if (!ring) continue
      if (isWaterPoly) waterRings.push(ring)
      else urbanRings.push(ring)
    }
  }

  /**
   * Ray-cast east from (lng, lat). For SD County the Pacific lies west of the
   * coastline; a half-line going east will cross the OSM coastline an odd
   * number of times if and only if the starting point is on the ocean side.
   * Inland cells either don't cross the coastline (0) or cross it an even
   * number of times (e.g. across San Diego Bay onto Coronado and back).
   */
  function isOcean(lng: number, lat: number): boolean {
    if (coastSegments.length === 0) return false
    let crossings = 0
    for (const s of coastSegments) {
      if (lat < s.yMin || lat > s.yMax) continue
      if (s.y1 > lat === s.y2 > lat) continue
      const x = s.x1 + ((lat - s.y1) / (s.y2 - s.y1)) * (s.x2 - s.x1)
      if (x > lng) crossings++
    }
    return crossings % 2 === 1
  }

  function inAnyRing(lng: number, lat: number, rings: number[][][]): boolean {
    for (const r of rings) if (pointInRing(lng, lat, r)) return true
    return false
  }

  return {
    override: (lng, lat) => {
      if (isOcean(lng, lat)) return 'NB8'
      if (inAnyRing(lng, lat, waterRings)) return 'NB8'
      if (inAnyRing(lng, lat, urbanRings)) return 'NB1'
      return null
    },
    stats: {
      coastlineSegments: coastSegments.length,
      waterPolygons: waterRings.length,
      urbanPolygons: urbanRings.length,
    },
  }
}

export const NULL_CELL_CLASSIFIER = NULL_CLASSIFIER
