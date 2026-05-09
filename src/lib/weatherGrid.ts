import type { AtmosphereSample } from './atmosphere'
import {
  effectiveWindFromDeg,
  midflameWindMsFromLayers,
} from './fuelMoistureInference'

const GFS_URL = 'https://api.open-meteo.com/v1/gfs'
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast'

export interface SerializedWeatherGrid {
  west: number
  south: number
  east: number
  north: number
  cols: number
  rows: number
  timeIso: string
  temp: Float32Array
  rh: Float32Array
  w10s: Float32Array
  w10d: Float32Array
  w80s: Float32Array
  w80d: Float32Array
  vpd: Float32Array
  soil: Float32Array
}

interface GfsCurrent {
  time: string
  temperature_2m?: number
  relative_humidity_2m?: number
  wind_speed_10m?: number
  wind_direction_10m?: number
  wind_speed_80m?: number
  wind_direction_80m?: number
}

interface GfsHourly {
  time: string[]
  soil_moisture_0_to_10cm?: (number | null)[]
}

interface GfsLocation {
  latitude: number
  longitude: number
  current?: GfsCurrent
  hourly?: GfsHourly
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function bilinear(
  q00: number,
  q10: number,
  q01: number,
  q11: number,
  fx: number,
  fy: number,
): number {
  const a = q00 + (q10 - q00) * fx
  const b = q01 + (q11 - q01) * fx
  return a + (b - a) * fy
}

/** Vapour pressure deficit (kPa) — Tetens formula, computed client-side
 *  because Open-Meteo's `/v1/gfs current=` does not expose this var. */
function vpdKpa(tempC: number, rhPct: number): number {
  const T = tempC
  const rh = clamp(rhPct, 0, 100)
  const es = 0.6108 * Math.exp((17.27 * T) / (T + 237.3))
  return Math.max(0, es * (1 - rh / 100))
}

/** Bilinear interpolation + vector wind blend at (lng, lat). */
export function atmosphereInterpolator(
  grid: SerializedWeatherGrid,
): (lng: number, lat: number) => AtmosphereSample {
  const { west, south, east, north, cols, rows, timeIso } = grid
  const lonSpan = east - west || 1
  const latSpan = north - south || 1

  return (lng: number, lat: number): AtmosphereSample => {
    const x = clamp(((lng - west) / lonSpan) * (cols - 1), 0, cols - 1)
    const y = clamp(((lat - south) / latSpan) * (rows - 1), 0, rows - 1)
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const x1 = Math.min(cols - 1, x0 + 1)
    const y1 = Math.min(rows - 1, y0 + 1)
    const fx = x - x0
    const fy = y - y0
    const idx = (xi: number, yi: number) => yi * cols + xi

    const i00 = idx(x0, y0)
    const i10 = idx(x1, y0)
    const i01 = idx(x0, y1)
    const i11 = idx(x1, y1)

    const temp = bilinear(grid.temp[i00]!, grid.temp[i10]!, grid.temp[i01]!, grid.temp[i11]!, fx, fy)
    const rh = bilinear(grid.rh[i00]!, grid.rh[i10]!, grid.rh[i01]!, grid.rh[i11]!, fx, fy)
    const w10s = bilinear(grid.w10s[i00]!, grid.w10s[i10]!, grid.w10s[i01]!, grid.w10s[i11]!, fx, fy)
    const w80s = bilinear(grid.w80s[i00]!, grid.w80s[i10]!, grid.w80s[i01]!, grid.w80s[i11]!, fx, fy)
    const w10d = bilinear(grid.w10d[i00]!, grid.w10d[i10]!, grid.w10d[i01]!, grid.w10d[i11]!, fx, fy)
    const w80d = bilinear(grid.w80d[i00]!, grid.w80d[i10]!, grid.w80d[i01]!, grid.w80d[i11]!, fx, fy)
    const vpd = bilinear(grid.vpd[i00]!, grid.vpd[i10]!, grid.vpd[i01]!, grid.vpd[i11]!, fx, fy)
    const soil = bilinear(grid.soil[i00]!, grid.soil[i10]!, grid.soil[i01]!, grid.soil[i11]!, fx, fy)

    const s: AtmosphereSample = {
      timeIso,
      temperatureC: temp,
      relativeHumidityPct: clamp(rh, 5, 99),
      windDirection10mDeg: ((w10d % 360) + 360) % 360,
      windSpeed10mMs: Math.max(0, w10s),
      windDirection80mDeg: ((w80d % 360) + 360) % 360,
      windSpeed80mMs: Math.max(0, w80s),
      vapourPressureDeficitKpa: Math.max(0, vpd),
      soilMoisture01: clamp(soil, 0, 0.6),
      midflameWindMs: 0,
      effectiveWindFromDeg: 0,
    }
    s.midflameWindMs = midflameWindMsFromLayers(s)
    s.effectiveWindFromDeg = effectiveWindFromDeg(s)
    return s
  }
}

const CURRENT_VARS = [
  'temperature_2m',
  'relative_humidity_2m',
  'wind_speed_10m',
  'wind_direction_10m',
  'wind_speed_80m',
  'wind_direction_80m',
].join(',')

const HOURLY_VARS = ['soil_moisture_0_to_10cm'].join(',')

async function fetchJsonWithRetry(url: string, attempts = 4): Promise<unknown> {
  let lastErr: unknown = null
  for (let i = 0; i < attempts; i++) {
    let lastStatus = 0
    try {
      const res = await fetch(url)
      lastStatus = res.status
      if (res.ok) return await res.json()
      lastErr = new Error(`HTTP ${res.status}`)
      /** Back off on rate limit / transient failure. */
      if (res.status !== 429 && res.status < 500) throw lastErr
    } catch (e) {
      lastErr = e
    }
    const base = lastStatus === 429 ? 1200 : 400
    await new Promise((r) => setTimeout(r, base * (i + 1)))
  }
  throw lastErr instanceof Error ? lastErr : new Error('fetch failed')
}

function pickHourIndex(hourTimes: string[], wantIso: string): number {
  if (!hourTimes.length) return 0
  const want = new Date(wantIso).getTime()
  let best = 0
  let bestDt = Infinity
  for (let i = 0; i < hourTimes.length; i++) {
    const t = new Date(hourTimes[i]!).getTime()
    const dt = Math.abs(t - want)
    if (dt < bestDt) {
      bestDt = dt
      best = i
    }
  }
  return best
}

/**
 * Single-point HRRR-blended forecast wrapped as a 1×1 grid. Used as a
 * fallback when the multi-location GFS endpoint rate-limits us.
 */
async function fetchSinglePointGrid(input: {
  west: number
  south: number
  east: number
  north: number
}): Promise<SerializedWeatherGrid> {
  const { west, south, east, north } = input
  const lng = (west + east) / 2
  const lat = (south + north) / 2
  const url = new URL(FORECAST_URL)
  url.searchParams.set('latitude', lat.toFixed(4))
  url.searchParams.set('longitude', lng.toFixed(4))
  url.searchParams.set('current', CURRENT_VARS)
  url.searchParams.set('hourly', HOURLY_VARS)
  url.searchParams.set('forecast_days', '1')
  url.searchParams.set('timezone', 'UTC')
  url.searchParams.set('wind_speed_unit', 'ms')
  url.searchParams.set('models', 'best_match')

  const json = (await fetchJsonWithRetry(url.toString())) as GfsLocation
  const c = json.current
  const t = c?.temperature_2m ?? 20
  const r = c?.relative_humidity_2m ?? 50
  let s = 0.1
  if (json.hourly?.soil_moisture_0_to_10cm && json.hourly.time && c) {
    const hi = pickHourIndex(json.hourly.time, c.time)
    const v = json.hourly.soil_moisture_0_to_10cm[hi]
    if (typeof v === 'number' && Number.isFinite(v)) s = v
  }
  const f1 = (x: number) => Float32Array.from([x])
  return {
    west,
    south,
    east,
    north,
    cols: 1,
    rows: 1,
    timeIso: c?.time ?? new Date().toISOString(),
    temp: f1(t),
    rh: f1(r),
    w10s: f1(c?.wind_speed_10m ?? 0),
    w10d: f1(c?.wind_direction_10m ?? 270),
    w80s: f1(c?.wind_speed_80m ?? c?.wind_speed_10m ?? 0),
    w80d: f1(c?.wind_direction_80m ?? c?.wind_direction_10m ?? 270),
    vpd: f1(vpdKpa(t, r)),
    soil: f1(s),
  }
}

export interface AtmosphereGridResult {
  grid: SerializedWeatherGrid
  /** 'spatial' = real multi-point HRRR/GFS sample, 'single' = fallback. */
  mode: 'spatial' | 'single'
}

/**
 * Sample NOAA HRRR-blended GFS (Open-Meteo) on a regular grid over the bbox.
 * Falls back to a single-point HRRR-blended forecast (same model family,
 * coarser in space) when multi-location requests get rate-limited.
 */
export async function fetchAtmosphereGrid(input: {
  west: number
  south: number
  east: number
  north: number
  cols: number
  rows: number
}): Promise<AtmosphereGridResult> {
  const { west, south, east, north, cols, rows } = input
  const n = cols * rows
  const temp = new Float32Array(n)
  const rh = new Float32Array(n)
  const w10s = new Float32Array(n)
  const w10d = new Float32Array(n)
  const w80s = new Float32Array(n)
  const w80d = new Float32Array(n)
  const vpd = new Float32Array(n)
  const soil = new Float32Array(n)

  type Pt = { lng: number; lat: number; k: number }
  const pts: Pt[] = []
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const lng = west + ((i + 0.5) / cols) * (east - west)
      const lat = south + ((j + 0.5) / rows) * (north - south)
      pts.push({ lng, lat, k: j * cols + i })
    }
  }

  const batchSize = Math.min(200, Math.max(1, n))
  const batches: Pt[][] = []
  for (let o = 0; o < pts.length; o += batchSize) {
    batches.push(pts.slice(o, o + batchSize))
  }

  let timeIso = ''
  let filled = 0

  /** Sequential to keep well under Open-Meteo rate limits and avoid 429s. */
  try {
    for (const batch of batches) {
      const latStr = batch.map((p) => p.lat.toFixed(4)).join(',')
      const lngStr = batch.map((p) => p.lng.toFixed(4)).join(',')
      const url = new URL(GFS_URL)
      url.searchParams.set('latitude', latStr)
      url.searchParams.set('longitude', lngStr)
      url.searchParams.set('current', CURRENT_VARS)
      url.searchParams.set('hourly', HOURLY_VARS)
      url.searchParams.set('forecast_days', '1')
      url.searchParams.set('timezone', 'UTC')
      url.searchParams.set('wind_speed_unit', 'ms')

      const json = await fetchJsonWithRetry(url.toString())
      /** Open-Meteo returns either an array (multi-location) or a single object. */
      const arr: GfsLocation[] = Array.isArray(json)
        ? (json as GfsLocation[])
        : [json as GfsLocation]

      for (let b = 0; b < batch.length; b++) {
        const loc = arr[b]
        const k = batch[b]!.k
        const c = loc?.current
        if (!c) continue
        if (!timeIso) timeIso = c.time
        const t = c.temperature_2m ?? 20
        const r = c.relative_humidity_2m ?? 50
        temp[k] = t
        rh[k] = r
        w10s[k] = c.wind_speed_10m ?? 0
        w10d[k] = c.wind_direction_10m ?? 270
        w80s[k] = c.wind_speed_80m ?? w10s[k]
        w80d[k] = c.wind_direction_80m ?? w10d[k]
        vpd[k] = vpdKpa(t, r)
        const h = loc?.hourly
        if (h?.soil_moisture_0_to_10cm && h.time) {
          const hi = pickHourIndex(h.time, c.time)
          const v = h.soil_moisture_0_to_10cm[hi]
          soil[k] = typeof v === 'number' && Number.isFinite(v) ? v : 0.1
        } else {
          soil[k] = 0.1
        }
        filled++
      }
    }
    if (filled < n || !timeIso) {
      const grid = await fetchSinglePointGrid({ west, south, east, north })
      return { grid, mode: 'single' }
    }
  } catch {
    /** Multi-location request rate-limited or rejected — fall back to a
     *  single point HRRR-blended forecast and wrap it as a 1×1 grid. The
     *  interpolator handles 1×1 grids correctly (returns the constant). */
    const grid = await fetchSinglePointGrid({ west, south, east, north })
    return { grid, mode: 'single' }
  }

  return {
    grid: {
      west,
      south,
      east,
      north,
      cols,
      rows,
      timeIso: timeIso || new Date().toISOString(),
      temp,
      rh,
      w10s,
      w10d,
      w80s,
      w80d,
      vpd,
      soil,
    },
    mode: 'spatial',
  }
}
