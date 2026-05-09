import { fromArrayBuffer } from 'geotiff'
import type { FuelModelCode } from './fuelModels'

/**
 * Fetches a Scott & Burgan FBFM40 fuel-model raster for a bbox from the
 * LANDFIRE 2024 (LF240) public ArcGIS Image Server, decodes the GeoTIFF in
 * the browser, and exposes a fast lng/lat → FuelModelCode lookup.
 *
 * Source: https://lfps.usgs.gov/arcgis/rest/services/Landfire_LF2024/LF2024_FBFM40_CONUS/ImageServer
 *
 * Encoding (LANDFIRE FBFM40 numeric codes):
 *   91=NB1, 92=NB2, 93=NB3, 98=NB8, 99=NB9
 *   101–109 = GR1–GR9   121–124 = GS1–GS4
 *   141–149 = SH1–SH9   161–165 = TU1–TU5
 *   181–189 = TL1–TL9   201–204 = SB1–SB4
 *   < 90 / NoData ⇒ unknown (we fall back to noise-based fuel mix).
 */

const LANDFIRE_URL =
  'https://lfps.usgs.gov/arcgis/rest/services/Landfire_LF2024/LF2024_FBFM40_CONUS/ImageServer/exportImage'

export interface LandfireRaster {
  data: Uint16Array
  width: number
  height: number
  bbox: { west: number; south: number; east: number; north: number }
  lookup: (lng: number, lat: number) => FuelModelCode | null
  /** Distribution of FBFM codes inside the requested bbox, for the UI summary. */
  histogram: Map<FuelModelCode, number>
  /** Number of pixels classified (excludes NoData). */
  classifiedPixels: number
  totalPixels: number
}

function fbfm40ToFuelCode(value: number): FuelModelCode | null {
  if (value === 91) return 'NB1'
  if (value === 92) return 'NB2'
  if (value === 93) return 'NB3'
  if (value === 98) return 'NB8'
  if (value === 99) return 'NB9'
  if (value >= 101 && value <= 109) return (`GR${value - 100}`) as FuelModelCode
  if (value >= 121 && value <= 124) return (`GS${value - 120}`) as FuelModelCode
  if (value >= 141 && value <= 149) return (`SH${value - 140}`) as FuelModelCode
  if (value >= 161 && value <= 165) return (`TU${value - 160}`) as FuelModelCode
  if (value >= 181 && value <= 189) return (`TL${value - 180}`) as FuelModelCode
  if (value >= 201 && value <= 204) return (`SB${value - 200}`) as FuelModelCode
  return null
}

export async function fetchLandfireFuelRaster(input: {
  south: number
  west: number
  north: number
  east: number
  /** Output raster width in pixels. ~360 over SD County ≈ 400 m sampling. */
  width: number
  height: number
}): Promise<LandfireRaster | null> {
  const { south, west, north, east, width, height } = input
  const url = new URL(LANDFIRE_URL)
  url.searchParams.set('bbox', `${west},${south},${east},${north}`)
  url.searchParams.set('bboxSR', '4326')
  url.searchParams.set('imageSR', '4326')
  url.searchParams.set('size', `${width},${height}`)
  url.searchParams.set('format', 'tiff')
  url.searchParams.set('pixelType', 'U16')
  // FBFM40 is categorical; nearest-neighbor preserves the actual class values.
  url.searchParams.set('interpolation', 'RSP_NearestNeighbor')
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

  const data = new Uint16Array(actualW * actualH)
  for (let i = 0; i < data.length; i++) {
    const v = raster[i]!
    data[i] = v >= 0 && v < 65535 ? (v as number) : 0
  }

  const bbox = { west, south, east, north }
  const lonSpan = east - west
  const latSpan = north - south

  const histogram = new Map<FuelModelCode, number>()
  let classifiedPixels = 0
  for (let i = 0; i < data.length; i++) {
    const code = fbfm40ToFuelCode(data[i]!)
    if (code) {
      histogram.set(code, (histogram.get(code) ?? 0) + 1)
      classifiedPixels++
    }
  }

  function lookup(lng: number, lat: number): FuelModelCode | null {
    if (lng < west || lng > east || lat < south || lat > north) return null
    const x = Math.min(actualW - 1, Math.max(0, Math.floor(((lng - west) / lonSpan) * actualW)))
    /** GeoTIFF rows are top-to-bottom: row 0 is the northernmost pixel. */
    const y = Math.min(actualH - 1, Math.max(0, Math.floor(((north - lat) / latSpan) * actualH)))
    return fbfm40ToFuelCode(data[y * actualW + x]!)
  }

  return {
    data,
    width: actualW,
    height: actualH,
    bbox,
    lookup,
    histogram,
    classifiedPixels,
    totalPixels: data.length,
  }
}
