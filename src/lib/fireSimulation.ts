import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import type { FuelModelCode } from './fuelModels'
import { FUEL_MODELS, isNonburnable } from './fuelModels'
import { pointInFeature } from './countyBoundary'
import {
  chainsPerHourToMetersPerHour,
  msToMph,
  rothermelHeadRosChainsPerHour,
} from './rothermelSpread'
import type { AtmosphereSample } from './atmosphere'
import {
  deadMoistureFromAtmosphere,
  liveHerbaceousFromAtmosphere,
  liveWoodyFromAtmosphere,
} from './fuelMoistureInference'

export interface SimulationCell {
  id: string
  /** column index */
  i: number
  /** row index */
  j: number
  fuel: FuelModelCode
  center: { lng: number; lat: number }
  /** Elevation in meters (mean sea level). Optional; falls back to the
   *  global slope slider when unavailable. */
  elevationM?: number
}

export interface FireFrontStep {
  burning: Set<string>
  /** time-of-arrival per cell, in hours since ignition (only burning cells) */
  arrivalHours: Map<string, number>
  hours: number
  /** head ROS at ignition cell (m/h) */
  headRosMPerH: number
}

function lngLatToMeters(lng: number, lat: number): { x: number; y: number } {
  const x = (lng * Math.PI) / 180
  const y = (lat * Math.PI) / 180
  const earth = 6378137
  return { x: earth * x, y: earth * Math.log(Math.tan(Math.PI / 4 + y / 2)) }
}

function bearingRad(from: { lng: number; lat: number }, to: { lng: number; lat: number }): number {
  const φ1 = (from.lat * Math.PI) / 180
  const φ2 = (to.lat * Math.PI) / 180
  const Δλ = ((to.lng - from.lng) * Math.PI) / 180
  const y = Math.sin(Δλ) * Math.cos(φ2)
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ)
  return Math.atan2(y, x)
}

/**
 * Smooth pseudo-random noise in [0, 1) using bilinear interpolation between
 * deterministic hash values. Avoids the lattice/polka-dot artifact that comes
 * from picking a fuel via `(i*13 + j*7) % N` and lets us paint fuel "patches"
 * of a given spatial scale without pulling in a noise library.
 */
function hash01(ix: number, iy: number, salt: number): number {
  let h = ix * 374761393 + iy * 668265263 + salt * 2147483647
  h = (h ^ (h >>> 13)) * 1274126177
  h = h ^ (h >>> 16)
  return ((h >>> 0) % 1_000_003) / 1_000_003
}
function smooth(t: number): number {
  return t * t * (3 - 2 * t)
}
function valueNoise(x: number, y: number, salt: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = smooth(x - xi)
  const yf = smooth(y - yi)
  const a = hash01(xi, yi, salt)
  const b = hash01(xi + 1, yi, salt)
  const c = hash01(xi, yi + 1, salt)
  const d = hash01(xi + 1, yi + 1, salt)
  const ab = a + (b - a) * xf
  const cd = c + (d - c) * xf
  return ab + (cd - ab) * yf
}

/**
 * Stylized fuel mix for a SD County demo. Two noise channels paint contiguous
 * patches: low-frequency "biome" noise picks between chaparral / grass /
 * timber-understory belts; high-frequency noise mixes within each.
 *
 * In production this would be a LANDFIRE Scott & Burgan FBFM40 raster sampled
 * per cell — see https://landfire.gov for the open source dataset.
 */
function pickFuel(i: number, j: number, scale: number): FuelModelCode {
  const biome = valueNoise(i / (scale * 6), j / (scale * 6), 1)
  const detail = valueNoise(i / (scale * 1.5), j / (scale * 1.5), 7)
  if (biome < 0.32) {
    // Coastal sage / low chaparral
    return detail < 0.5 ? 'SH4' : 'SH5'
  }
  if (biome < 0.6) {
    // Heavy chaparral interior
    return detail < 0.4 ? 'SH7' : detail < 0.75 ? 'SH5' : 'GS2'
  }
  if (biome < 0.85) {
    // Grass + grass-shrub mosaic
    return detail < 0.5 ? 'GR4' : 'GR2'
  }
  // Timber-understory / litter pockets in the eastern mountains
  return detail < 0.5 ? 'TU3' : 'TL5'
}

/**
 * Build a regular lng/lat grid across the bbox, optionally clipped to a polygon
 * so only cells whose centers lie inside the county are simulated.
 *
 * `classifyOverride` lets the caller force specific cells to a Scott & Burgan
 * nonburnable model (NB8 ocean / NB1 urban / NB9 bare ground) based on real
 * OSM landcover data, before the noise-based fuel mix is applied.
 */
export function buildGridCells(input: {
  south: number
  west: number
  north: number
  east: number
  cols: number
  rows: number
  clip?: Feature<Polygon | MultiPolygon> | null
  /** Patch size for fuel noise; ~6 cells per patch by default. */
  fuelPatchScale?: number
  classifyOverride?: (lng: number, lat: number) => FuelModelCode | null
  /** Authoritative fuel from a real raster (LANDFIRE FBFM40). When this
   *  returns a code, it overrides both `classifyOverride` and the noise
   *  fallback — except for NoData (null) where we drop back to the
   *  classifier (water/urban) and ultimately the noise fuel mix. */
  rasterFuel?: (lng: number, lat: number) => FuelModelCode | null
  /** Elevation lookup in meters (e.g. USGS 3DEP). */
  elevationAt?: (lng: number, lat: number) => number
}): SimulationCell[] {
  const { south, west, north, east, cols, rows, clip } = input
  const fuelPatchScale = input.fuelPatchScale ?? 6
  const classifyOverride = input.classifyOverride
  const rasterFuel = input.rasterFuel
  const elevationAt = input.elevationAt
  const cells: SimulationCell[] = []
  const dLng = (east - west) / cols
  const dLat = (north - south) / rows
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const lng = west + (i + 0.5) * dLng
      const lat = south + (j + 0.5) * dLat
      if (clip && !pointInFeature(lng, lat, clip)) continue
      const fromRaster = rasterFuel?.(lng, lat) ?? null
      const fromOverride = classifyOverride?.(lng, lat) ?? null
      /** Precedence: real LANDFIRE pixel ➜ OSM water/urban override ➜ noise. */
      const fuel: FuelModelCode = fromRaster ?? fromOverride ?? pickFuel(i, j, fuelPatchScale)
      const elev = elevationAt?.(lng, lat)
      cells.push({
        id: `${i},${j}`,
        i,
        j,
        fuel,
        center: { lng, lat },
        elevationM: Number.isFinite(elev) ? elev : undefined,
      })
    }
  }
  return cells
}

function neighbors8(i: number, j: number, cols: number, rows: number): [number, number][] {
  const n: [number, number][] = []
  if (i > 0) n.push([i - 1, j])
  if (i < cols - 1) n.push([i + 1, j])
  if (j > 0) n.push([i, j - 1])
  if (j < rows - 1) n.push([i, j + 1])
  if (i > 0 && j > 0) n.push([i - 1, j - 1])
  if (i < cols - 1 && j > 0) n.push([i + 1, j - 1])
  if (i > 0 && j < rows - 1) n.push([i - 1, j + 1])
  if (i < cols - 1 && j < rows - 1) n.push([i + 1, j + 1])
  return n
}

function parseId(id: string): [number, number] {
  const [a, b] = id.split(',').map(Number)
  return [a!, b!]
}

export function closestCellId(
  cells: SimulationCell[],
  lng: number,
  lat: number,
): string {
  let best = cells[0]
  if (!best) return '0,0'
  let bestD = Infinity
  for (const c of cells) {
    const d = (c.center.lng - lng) ** 2 + (c.center.lat - lat) ** 2
    if (d < bestD) {
      bestD = d
      best = c
    }
  }
  return best.id
}

/** Tiny binary min-heap keyed on .t */
class MinHeap {
  private data: { id: string; t: number }[] = []
  size(): number {
    return this.data.length
  }
  push(item: { id: string; t: number }) {
    this.data.push(item)
    this.bubbleUp(this.data.length - 1)
  }
  pop(): { id: string; t: number } | undefined {
    if (this.data.length === 0) return undefined
    const top = this.data[0]
    const last = this.data.pop()!
    if (this.data.length > 0) {
      this.data[0] = last
      this.bubbleDown(0)
    }
    return top
  }
  private bubbleUp(i: number) {
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.data[i]!.t < this.data[p]!.t) {
        ;[this.data[i], this.data[p]] = [this.data[p]!, this.data[i]!]
        i = p
      } else break
    }
  }
  private bubbleDown(i: number) {
    const n = this.data.length
    while (true) {
      const l = 2 * i + 1
      const r = 2 * i + 2
      let s = i
      if (l < n && this.data[l]!.t < this.data[s]!.t) s = l
      if (r < n && this.data[r]!.t < this.data[s]!.t) s = r
      if (s === i) break
      ;[this.data[i], this.data[s]] = [this.data[s]!, this.data[i]!]
      i = s
    }
  }
}

/**
 * Multi-source Dijkstra-style wildfire growth on a cell graph using directional
 * spread modifiers. ROS is computed per *cell-pair*: wind alignment scales the
 * effective midflame wind, and the per-edge slope (from cell elevations) feeds
 * Rothermel's slope coefficient φ_s. Each edge samples atmosphere at its
 * midpoint (spatial GFS grid); fuel moisture is inferred from that sample plus
 * an optional FEMS 10-hr observation.
 */
export function simulateFireSpread(input: {
  cells: SimulationCell[]
  cols: number
  rows: number
  ignitionId: string
  /** Bilinear atmosphere sample at (lng, lat) — typically NOAA HRRR-blended GFS (Open-Meteo). */
  weatherAt: (lng: number, lat: number) => AtmosphereSample
  /** Optional USDA FEMS NFDRS 10-hr observation (%) to nudge dead-fuel ladder. */
  femsTenHrPct: number | null
  /** hours per visualization tick */
  dtHours: number
  steps: number
  /** Fallback uniform slope when per-cell elevation is unavailable. */
  slopeDegrees: number
}): FireFrontStep[] {
  const { cells, cols, rows, ignitionId, weatherAt, femsTenHrPct, dtHours, steps, slopeDegrees } =
    input
  const cellMap = new Map(cells.map((c) => [c.id, c]))
  const fallbackSlopeRad = (slopeDegrees * Math.PI) / 180

  const ig = cellMap.get(ignitionId)
  let headRos = 0
  if (ig) {
    const wx0 = weatherAt(ig.center.lng, ig.center.lat)
    const dead0 = deadMoistureFromAtmosphere(wx0, femsTenHrPct)
    const liveHerb0 = liveHerbaceousFromAtmosphere(wx0)
    const liveWoody0 = liveWoodyFromAtmosphere(wx0)
    headRos = chainsPerHourToMetersPerHour(
      rothermelHeadRosChainsPerHour({
        fuel: FUEL_MODELS[ig.fuel],
        dead1: dead0.m1,
        dead10: dead0.m10,
        dead100: dead0.m100,
        liveHerbMoisturePct: liveHerb0,
        liveWoodyMoisturePct: liveWoody0,
        midflameWindMph: msToMph(wx0.midflameWindMs),
        slopeRadians: fallbackSlopeRad,
      }),
    )
  }

  const dist = new Map<string, number>()
  const heap = new MinHeap()

  if (cellMap.has(ignitionId)) {
    heap.push({ id: ignitionId, t: 0 })
    dist.set(ignitionId, 0)
  }

  while (heap.size() > 0) {
    const cur = heap.pop()!
    const curT = dist.get(cur.id)
    if (curT === undefined || cur.t > curT) continue
    const [ci, cj] = parseId(cur.id)
    for (const [ni, nj] of neighbors8(ci, cj, cols, rows)) {
      const nid = `${ni},${nj}`
      const a = cellMap.get(cur.id)
      const b = cellMap.get(nid)
      if (!a || !b) continue
      if (isNonburnable(b.fuel)) continue
      const wx = weatherAt((a.center.lng + b.center.lng) / 2, (a.center.lat + b.center.lat) / 2)
      const dead = deadMoistureFromAtmosphere(wx, femsTenHrPct)
      const liveHerb = liveHerbaceousFromAtmosphere(wx)
      const liveWoody = liveWoodyFromAtmosphere(wx)
      /** Same convention as legacy single-point weather: vector points downwind (wind blows toward). */
      const windFromRad = ((wx.effectiveWindFromDeg + 180) * Math.PI) / 180
      const windVec = { x: Math.sin(windFromRad), y: Math.cos(windFromRad) }
      const midflameMph = msToMph(wx.midflameWindMs)
      const brg = bearingRad(a.center, b.center)
      const dirx = Math.sin(brg)
      const diry = Math.cos(brg)
      const align = Math.max(0.08, dirx * windVec.x + diry * windVec.y)
      const effMidflame = midflameMph * (0.35 + 0.65 * align)
      const p0 = lngLatToMeters(a.center.lng, a.center.lat)
      const p1 = lngLatToMeters(b.center.lng, b.center.lat)
      const edgeM = Math.hypot(p1.x - p0.x, p1.y - p0.y)
      /** Per-edge slope: dz / horizontal distance, in radians. Uphill = positive
       *  ⇒ Rothermel φ_s amplification; downhill is treated as flat. */
      let edgeSlopeRad = fallbackSlopeRad
      if (a.elevationM !== undefined && b.elevationM !== undefined && edgeM > 0) {
        edgeSlopeRad = Math.atan2(b.elevationM - a.elevationM, edgeM)
      }
      const rosA = chainsPerHourToMetersPerHour(
        rothermelHeadRosChainsPerHour({
          fuel: FUEL_MODELS[a.fuel],
          dead1: dead.m1,
          dead10: dead.m10,
          dead100: dead.m100,
          liveHerbMoisturePct: liveHerb,
          liveWoodyMoisturePct: liveWoody,
          midflameWindMph: effMidflame,
          slopeRadians: edgeSlopeRad,
        }),
      )
      const rosB = chainsPerHourToMetersPerHour(
        rothermelHeadRosChainsPerHour({
          fuel: FUEL_MODELS[b.fuel],
          dead1: dead.m1,
          dead10: dead.m10,
          dead100: dead.m100,
          liveHerbMoisturePct: liveHerb,
          liveWoodyMoisturePct: liveWoody,
          midflameWindMph: effMidflame,
          slopeRadians: edgeSlopeRad,
        }),
      )
      const ros = Math.max(0.35, (rosA + rosB) / 2)
      const travel = edgeM / ros
      const nt = cur.t + travel
      const prev = dist.get(nid)
      if (prev === undefined || nt < prev) {
        dist.set(nid, nt)
        heap.push({ id: nid, t: nt })
      }
    }
  }

  let maxT = 0
  for (const t of dist.values()) if (t > maxT) maxT = t
  const out: FireFrontStep[] = []
  const hoursPerStep = dtHours
  for (let s = 1; s <= steps; s++) {
    const limit = Math.min(maxT, s * hoursPerStep)
    const burning = new Set<string>()
    const arrivalHours = new Map<string, number>()
    for (const [id, t] of dist) {
      if (t <= limit) {
        burning.add(id)
        arrivalHours.set(id, t)
      }
    }
    out.push({ burning, arrivalHours, hours: limit, headRosMPerH: headRos })
  }
  return out
}

/**
 * Emit polygon features only for cells that are currently burning. With ~10k+
 * cells, sending the unburned grid to the GPU as well would obscure the
 * basemap and slow the demo with no information gain.
 */
export function burningCellsToGeoJSON(
  cells: SimulationCell[],
  cols: number,
  rows: number,
  step: FireFrontStep | undefined,
  south: number,
  west: number,
  north: number,
  east: number,
): FeatureCollection {
  if (!step || step.burning.size === 0) {
    return { type: 'FeatureCollection', features: [] }
  }
  const dLng = (east - west) / cols
  const dLat = (north - south) / rows
  const cellById = new Map(cells.map((c) => [c.id, c]))
  /** Normalize age so the oldest burning cell at this step reads as 1.0. */
  const tNow = step.hours <= 0 ? 1 : step.hours
  const features: { type: 'Feature'; properties: Record<string, unknown>; geometry: Polygon }[] = []
  for (const id of step.burning) {
    const c = cellById.get(id)
    if (!c) continue
    const w = west + c.i * dLng
    const s = south + c.j * dLat
    const arrival = step.arrivalHours.get(id) ?? tNow
    const age = Math.max(0, Math.min(1, (tNow - arrival) / tNow))
    features.push({
      type: 'Feature',
      properties: { fuel: c.fuel, burning: 1, age },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [w, s],
            [w + dLng, s],
            [w + dLng, s + dLat],
            [w, s + dLat],
            [w, s],
          ],
        ],
      },
    })
  }
  return { type: 'FeatureCollection', features }
}
