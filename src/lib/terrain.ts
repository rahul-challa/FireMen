import { fromArrayBuffer } from 'geotiff'

/**
 * Fetches a USGS 3DEP elevation raster for a bbox and exposes per-cell
 * elevation, slope, and aspect lookups.
 *
 * Source: https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer
 *
 * 3DEP is a 1/3 arc-second (~10 m) seamless DEM for CONUS — we resample to
 * the simulation grid (~250–750 m per cell) which is plenty for a Rothermel-
 * style spread model.
 */

const ELEV_URL =
  'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage'

export interface ElevationRaster {
  width: number
  height: number
  bbox: { west: number; south: number; east: number; north: number }
  elevations: Float32Array
  /** Linear interpolation of elevation in meters at lng/lat (NaN if outside). */
  elevationAt: (lng: number, lat: number) => number
  /** Slope (radians) along the unit vector (dx,dy) at lng/lat (0 if no data). */
  slopeAlong: (lng: number, lat: number, dx: number, dy: number) => number
  stats: {
    minM: number
    maxM: number
    meanM: number
  }
}

export async function fetchElevationRaster(input: {
  south: number
  west: number
  north: number
  east: number
  width: number
  height: number
}): Promise<ElevationRaster | null> {
  const { south, west, north, east, width, height } = input
  const url = new URL(ELEV_URL)
  url.searchParams.set('bbox', `${west},${south},${east},${north}`)
  url.searchParams.set('bboxSR', '4326')
  url.searchParams.set('imageSR', '4326')
  url.searchParams.set('size', `${width},${height}`)
  url.searchParams.set('format', 'tiff')
  url.searchParams.set('pixelType', 'F32')
  url.searchParams.set('interpolation', 'RSP_BilinearInterpolation')
  url.searchParams.set('noDataInterpretation', 'esriNoDataMatchAny')
  url.searchParams.set('f', 'image')

  let buf: ArrayBuffer
  try {
    const res = await fetch(url.toString())
    if (!res.ok) return null
    buf = await res.arrayBuffer()
  } catch {
    return null
  }

  let raster: ArrayLike<number>
  let actualW: number
  let actualH: number
  try {
    const tiff = await fromArrayBuffer(buf)
    const image = await tiff.getImage()
    actualW = image.getWidth()
    actualH = image.getHeight()
    const arr = await image.readRasters({ interleave: true })
    raster = arr as unknown as ArrayLike<number>
  } catch {
    return null
  }

  const elevations = new Float32Array(actualW * actualH)
  let minM = Infinity
  let maxM = -Infinity
  let sum = 0
  let validCount = 0
  for (let i = 0; i < elevations.length; i++) {
    const v = raster[i]!
    /** ArcGIS often returns -3.4e38 for NoData over ocean. Treat anything
     *  below sea-level-minus-margin as NoData and clamp to 0. */
    const z = Number.isFinite(v) && v > -1000 ? v : 0
    elevations[i] = z
    if (z !== 0) {
      if (z < minM) minM = z
      if (z > maxM) maxM = z
      sum += z
      validCount++
    }
  }
  if (validCount === 0) {
    minM = 0
    maxM = 0
  }

  const lonSpan = east - west
  const latSpan = north - south
  /** Approximate meters per degree at the bbox center (works for sub-county scales). */
  const midLat = (north + south) / 2
  const M_PER_DEG_LAT = 111_320
  const M_PER_DEG_LNG = 111_320 * Math.cos((midLat * Math.PI) / 180)

  function pixelAt(lng: number, lat: number): { x: number; y: number } | null {
    if (lng < west || lng > east || lat < south || lat > north) return null
    const x = ((lng - west) / lonSpan) * (actualW - 1)
    /** Row 0 is the northernmost row. */
    const y = ((north - lat) / latSpan) * (actualH - 1)
    return { x, y }
  }

  function bilinear(x: number, y: number): number {
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const x1 = Math.min(actualW - 1, x0 + 1)
    const y1 = Math.min(actualH - 1, y0 + 1)
    const fx = x - x0
    const fy = y - y0
    const a = elevations[y0 * actualW + x0]!
    const b = elevations[y0 * actualW + x1]!
    const c = elevations[y1 * actualW + x0]!
    const d = elevations[y1 * actualW + x1]!
    const ab = a + (b - a) * fx
    const cd = c + (d - c) * fx
    return ab + (cd - ab) * fy
  }

  function elevationAt(lng: number, lat: number): number {
    const p = pixelAt(lng, lat)
    if (!p) return Number.NaN
    return bilinear(p.x, p.y)
  }

  /**
   * Slope along a horizontal unit vector (dx_east, dy_north). Positive ⇒
   * uphill in that direction. Computed via finite differences over the
   * raster (~150–400 m baseline depending on grid size), which captures
   * meaningful local slope for a fire-spread model without exaggerating
   * pixel noise the way 30-m DEMs sometimes do.
   */
  function slopeAlong(lng: number, lat: number, dx: number, dy: number): number {
    const norm = Math.hypot(dx, dy) || 1
    const nx = dx / norm
    const ny = dy / norm
    /** Sample baseline in meters — approximately one DEM pixel. */
    const dPxLng = lonSpan / actualW
    const dPxLat = latSpan / actualH
    const stepM = Math.max(50, Math.min(400, Math.hypot(dPxLng * M_PER_DEG_LNG, dPxLat * M_PER_DEG_LAT)))
    const dLng = (nx * stepM) / M_PER_DEG_LNG
    const dLat = (ny * stepM) / M_PER_DEG_LAT
    const z0 = elevationAt(lng - dLng, lat - dLat)
    const z1 = elevationAt(lng + dLng, lat + dLat)
    if (!Number.isFinite(z0) || !Number.isFinite(z1)) return 0
    const dz = z1 - z0
    return Math.atan2(dz, 2 * stepM)
  }

  return {
    width: actualW,
    height: actualH,
    bbox: { west, south, east, north },
    elevations,
    elevationAt,
    slopeAlong,
    stats: {
      minM: minM === Infinity ? 0 : minM,
      maxM: maxM === -Infinity ? 0 : maxM,
      meanM: validCount > 0 ? sum / validCount : 0,
    },
  }
}
