import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SAN_DIEGO_COUNTY, bboxAround } from '../constants/region'
import {
  SAN_DIEGO_COUNTY_FALLBACK,
  fetchSanDiegoCountyBoundary,
} from '../lib/countyBoundary'
import {
  type FireFrontStep,
  buildGridCells,
  burningCellsToGeoJSON,
  closestCellId,
} from '../lib/fireSimulation'
import {
  NULL_CELL_CLASSIFIER,
  fetchCellClassifier,
  type CellClassifier,
} from '../lib/landWater'
import {
  type LandfireRaster,
  fetchLandfireFuelRaster,
} from '../lib/landfireFuels'
import { type ElevationRaster, fetchElevationRaster } from '../lib/terrain'
import {
  buildingsQuery,
  fetchOverpassJson,
  fireStationsQuery,
  osmToPointGeoJSON,
  osmToPolygonGeoJSON,
  vegetationQuery,
} from '../lib/overpass'
import { fetchFemsTenHourMoisture, parseFemsStationIdsFromEnv } from '../lib/femsFuelMoisture'
import {
  atmosphereInterpolator,
  fetchAtmosphereGrid,
  type SerializedWeatherGrid,
} from '../lib/weatherGrid'
import type { SimulateRequest, SimulateResponse } from '../workers/fire.worker'
import { MapView, type MapLayerVisibility } from './MapView'

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }
const COUNTY = SAN_DIEGO_COUNTY.bounds
/** With the simulation now off the main thread, we can comfortably run a much
 *  finer grid. 280×196 ≈ 55k cells before clipping (~22k after the county
 *  polygon clip), giving roughly 500 m per cell across SD County. */
const GRID_COLS = 280
const GRID_ROWS = 196
/** Raster sampling resolution for LANDFIRE & 3DEP. We oversample relative to
 *  the grid so each sim cell gets a stable mode/mean rather than aliasing. */
const RASTER_W = 540
const RASTER_H = 380
const SIM_STEPS = 36
const DT_HOURS = 1.0
/** Open-Meteo GFS (HRRR-blended over CONUS) sample points across the county
 *  bbox. Kept small to stay well under the public free-tier rate limit; the
 *  fetcher gracefully falls back to a single-point HRRR-blended forecast if
 *  the multi-location endpoint rate-limits us. */
const WEATHER_GRID_COLS = 4
const WEATHER_GRID_ROWS = 3
/** Default ignition: Cuyamaca area (chaparral, historically fire-prone). */
const DEFAULT_IGNITION = { lng: -116.62, lat: 32.94 }

type LoadStatus = 'idle' | 'loading' | 'ready' | 'failed'

function ToggleRow(props: {
  label: string
  hint?: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2.5 transition hover:border-slate-700">
      <input
        type="checkbox"
        checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)}
        className="mt-1 size-4 rounded border-slate-600 bg-slate-800 text-amber-500 focus:ring-amber-500/40"
      />
      <span className="min-w-0">
        <span className="block font-medium text-slate-100">{props.label}</span>
        {props.hint ? (
          <span className="mt-0.5 block text-xs leading-snug text-slate-500">{props.hint}</span>
        ) : null}
      </span>
    </label>
  )
}

function StatusPill(props: { label: string; status: LoadStatus; detail?: string }) {
  const tone =
    props.status === 'ready'
      ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/40'
      : props.status === 'loading'
        ? 'bg-amber-500/15 text-amber-200 border-amber-400/40'
        : props.status === 'failed'
          ? 'bg-red-500/15 text-red-200 border-red-400/40'
          : 'bg-slate-700/30 text-slate-400 border-slate-600/40'
  const dot =
    props.status === 'ready'
      ? 'bg-emerald-400'
      : props.status === 'loading'
        ? 'bg-amber-400 animate-pulse'
        : props.status === 'failed'
          ? 'bg-red-400'
          : 'bg-slate-500'
  return (
    <div
      className={`flex items-center gap-2 rounded-md border px-2 py-1 text-[10px] leading-tight ${tone}`}
    >
      <span className={`inline-block size-1.5 rounded-full ${dot}`} />
      <div className="min-w-0">
        <div className="font-medium tracking-wide">{props.label}</div>
        {props.detail ? <div className="text-[9px] opacity-80">{props.detail}</div> : null}
      </div>
    </div>
  )
}

/** Stable-identity function wrappers so React useMemo can dedupe. */
function makeIdentity<T>(value: T): T {
  return value
}

export function Dashboard() {
  const [layers, setLayers] = useState<MapLayerVisibility>({
    baseMap: true,
    hillshade: true,
    boundary: true,
    buildings: false,
    vegetation: false,
    stations: true,
    fire: true,
  })

  const [weatherGrid, setWeatherGrid] = useState<SerializedWeatherGrid | null>(null)
  const [weatherGridStatus, setWeatherGridStatus] = useState<LoadStatus>('loading')
  const [weatherGridMode, setWeatherGridMode] = useState<'spatial' | 'single' | null>(null)
  const [femsTenHrPct, setFemsTenHrPct] = useState<number | null>(null)
  const [weatherErr, setWeatherErr] = useState<string | null>(null)
  const [boundary, setBoundary] = useState<Feature<Polygon | MultiPolygon> | null>(null)
  const [boundarySource, setBoundarySource] = useState<LoadStatus>('loading')

  const [classifier, setClassifier] = useState<CellClassifier>(NULL_CELL_CLASSIFIER)
  const [classifierStatus, setClassifierStatus] = useState<LoadStatus>('idle')
  const [landfire, setLandfire] = useState<LandfireRaster | null>(null)
  const [landfireStatus, setLandfireStatus] = useState<LoadStatus>('idle')
  const [terrain, setTerrain] = useState<ElevationRaster | null>(null)
  const [terrainStatus, setTerrainStatus] = useState<LoadStatus>('idle')

  const [buildings, setBuildings] = useState<FeatureCollection>(EMPTY)
  const [vegetation, setVegetation] = useState<FeatureCollection>(EMPTY)
  const [stations, setStations] = useState<FeatureCollection>(EMPTY)
  const [stationsErr, setStationsErr] = useState<string | null>(null)

  const [slopeDeg, setSlopeDeg] = useState(10)
  const [ignition, setIgnition] = useState<{ lng: number; lat: number }>(DEFAULT_IGNITION)
  const [picking, setPicking] = useState(false)
  const [simStep, setSimStep] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [simSeries, setSimSeries] = useState<FireFrontStep[]>([])
  const [simElapsedMs, setSimElapsedMs] = useState<number | null>(null)
  const playRef = useRef<number | null>(null)

  // ------------------------------------------------------------------
  // Boundary
  // ------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const fetched = await fetchSanDiegoCountyBoundary()
      if (cancelled) return
      if (fetched) {
        setBoundary(fetched)
        setBoundarySource('ready')
      } else {
        setBoundary(SAN_DIEGO_COUNTY_FALLBACK as Feature<Polygon | MultiPolygon>)
        setBoundarySource('failed')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // ------------------------------------------------------------------
  // OSM landcover classifier (water + urban)
  // ------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setClassifierStatus('loading')
      const cls = await fetchCellClassifier({
        south: COUNTY.south,
        west: COUNTY.west,
        north: COUNTY.north,
        east: COUNTY.east,
      })
      if (cancelled) return
      const ok =
        cls.stats.coastlineSegments > 0 ||
        cls.stats.waterPolygons > 0 ||
        cls.stats.urbanPolygons > 0
      setClassifier(cls)
      setClassifierStatus(ok ? 'ready' : 'failed')
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // ------------------------------------------------------------------
  // LANDFIRE FBFM40 fuel raster (USDA / USGS)
  // ------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLandfireStatus('loading')
      const r = await fetchLandfireFuelRaster({
        south: COUNTY.south,
        west: COUNTY.west,
        north: COUNTY.north,
        east: COUNTY.east,
        width: RASTER_W,
        height: RASTER_H,
      })
      if (cancelled) return
      setLandfire(r)
      setLandfireStatus(r && r.classifiedPixels > 0 ? 'ready' : 'failed')
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // ------------------------------------------------------------------
  // USGS 3DEP elevation
  // ------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setTerrainStatus('loading')
      const r = await fetchElevationRaster({
        south: COUNTY.south,
        west: COUNTY.west,
        north: COUNTY.north,
        east: COUNTY.east,
        width: RASTER_W,
        height: RASTER_H,
      })
      if (cancelled) return
      setTerrain(r)
      setTerrainStatus(r && r.stats.maxM > 0 ? 'ready' : 'failed')
    })()
    return () => {
      cancelled = true
    }
  }, [])

  /** Build the simulation grid from county polygon + LANDFIRE fuel raster +
   *  OSM water/urban override + 3DEP elevation. */
  const cells = useMemo(() => {
    const rasterFuel = landfire ? landfire.lookup : undefined
    const elevationAt = terrain ? terrain.elevationAt : undefined
    return buildGridCells({
      south: COUNTY.south,
      west: COUNTY.west,
      north: COUNTY.north,
      east: COUNTY.east,
      cols: GRID_COLS,
      rows: GRID_ROWS,
      clip: boundary,
      classifyOverride: classifier.override,
      rasterFuel: rasterFuel ? makeIdentity(rasterFuel) : undefined,
      elevationAt: elevationAt ? makeIdentity(elevationAt) : undefined,
    })
  }, [boundary, classifier, landfire, terrain])

  const ignitionId = useMemo(
    () => closestCellId(cells, ignition.lng, ignition.lat),
    [cells, ignition],
  )

  const wxCenter = useMemo(() => {
    if (!weatherGrid) return null
    return atmosphereInterpolator(weatherGrid)(SAN_DIEGO_COUNTY.center.lng, SAN_DIEGO_COUNTY.center.lat)
  }, [weatherGrid])

  // ------------------------------------------------------------------
  // Web Worker — runs Dijkstra-style spread off the main thread
  // ------------------------------------------------------------------
  const workerRef = useRef<Worker | null>(null)
  const reqIdRef = useRef(0)

  useEffect(() => {
    const w = new Worker(new URL('../workers/fire.worker.ts', import.meta.url), {
      type: 'module',
    })
    workerRef.current = w
    return () => {
      w.terminate()
      workerRef.current = null
    }
  }, [])

  useEffect(() => {
    const w = workerRef.current
    if (!w || cells.length === 0 || !weatherGrid) return
    reqIdRef.current += 1
    const id = reqIdRef.current
    const onMsg = (e: MessageEvent<SimulateResponse>) => {
      if (e.data.type !== 'result' || e.data.id !== id) return
      setSimSeries(e.data.steps)
      setSimElapsedMs(e.data.elapsedMs)
      w.removeEventListener('message', onMsg)
    }
    w.addEventListener('message', onMsg)
    const req: SimulateRequest = {
      type: 'simulate',
      id,
      cells,
      cols: GRID_COLS,
      rows: GRID_ROWS,
      ignitionId,
      weatherGrid,
      femsTenHrPct,
      dtHours: DT_HOURS,
      steps: SIM_STEPS,
      slopeDegrees: slopeDeg,
    }
    w.postMessage(req)
    return () => {
      w.removeEventListener('message', onMsg)
    }
  }, [cells, ignitionId, weatherGrid, femsTenHrPct, slopeDeg])

  const fireGeo = useMemo(() => {
    const step = simSeries[Math.min(simStep, Math.max(0, simSeries.length - 1))]
    return burningCellsToGeoJSON(
      cells,
      GRID_COLS,
      GRID_ROWS,
      step,
      COUNTY.south,
      COUNTY.west,
      COUNTY.north,
      COUNTY.east,
    )
  }, [cells, simSeries, simStep])

  const headRos =
    simSeries[Math.min(simStep, Math.max(0, simSeries.length - 1))]?.headRosMPerH ?? 0

  // ------------------------------------------------------------------
  // Live atmosphere grid (NOAA HRRR-blended GFS) + optional FEMS NFDRS sticks
  // ------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setWeatherGridStatus('loading')
      try {
        const [result, fems] = await Promise.all([
          fetchAtmosphereGrid({
            west: COUNTY.west,
            south: COUNTY.south,
            east: COUNTY.east,
            north: COUNTY.north,
            cols: WEATHER_GRID_COLS,
            rows: WEATHER_GRID_ROWS,
          }),
          fetchFemsTenHourMoisture(parseFemsStationIdsFromEnv()),
        ])
        if (cancelled) return
        setWeatherGrid(result.grid)
        setWeatherGridMode(result.mode)
        setFemsTenHrPct(fems)
        setWeatherGridStatus('ready')
        setWeatherErr(null)
      } catch (e) {
        if (!cancelled) {
          setWeatherGrid(null)
          setWeatherGridMode(null)
          setWeatherGridStatus('failed')
          setWeatherErr(e instanceof Error ? e.message : 'Weather unavailable')
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // ------------------------------------------------------------------
  // OSM map layers
  // ------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const raw = await fetchOverpassJson(
          fireStationsQuery(COUNTY.south, COUNTY.west, COUNTY.north, COUNTY.east),
        )
        if (!cancelled) {
          setStations(osmToPointGeoJSON(raw))
          setStationsErr(null)
        }
      } catch (e) {
        if (!cancelled) {
          setStations(EMPTY)
          setStationsErr(e instanceof Error ? e.message : 'Overpass unavailable')
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!layers.buildings) return
    let cancelled = false
    ;(async () => {
      try {
        const b = bboxAround(ignition.lng, ignition.lat, SAN_DIEGO_COUNTY.buildingsBboxRadiusDeg)
        const raw = await fetchOverpassJson(buildingsQuery(b.south, b.west, b.north, b.east))
        if (!cancelled) setBuildings(osmToPointGeoJSON(raw))
      } catch {
        if (!cancelled) setBuildings(EMPTY)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [layers.buildings, ignition])

  useEffect(() => {
    if (!layers.vegetation) return
    let cancelled = false
    ;(async () => {
      try {
        const rawV = await fetchOverpassJson(
          vegetationQuery(COUNTY.south, COUNTY.west, COUNTY.north, COUNTY.east),
        )
        if (!cancelled) setVegetation(osmToPolygonGeoJSON(rawV))
      } catch {
        if (!cancelled) setVegetation(EMPTY)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [layers.vegetation])

  // ------------------------------------------------------------------
  // Animation
  // ------------------------------------------------------------------
  useEffect(() => {
    if (!playing || simSeries.length === 0) return
    playRef.current = window.setInterval(() => {
      setSimStep((s) => (s + 1 >= simSeries.length ? 0 : s + 1))
    }, 600)
    return () => {
      if (playRef.current) clearInterval(playRef.current)
    }
  }, [playing, simSeries.length])

  const onPickIgnition = useCallback((lng: number, lat: number) => {
    setIgnition({ lng, lat })
    setPicking(false)
    setSimStep(0)
  }, [])

  const fitBounds: [[number, number], [number, number]] = useMemo(
    () => [
      [COUNTY.west, COUNTY.south],
      [COUNTY.east, COUNTY.north],
    ],
    [],
  )

  const buildingsForMap = layers.buildings ? buildings : EMPTY
  const vegetationForMap = layers.vegetation ? vegetation : EMPTY
  const stationsForMap = layers.stations ? stations : EMPTY

  /** Top-3 fuel classes from LANDFIRE for the data-source detail line. */
  const landfireDetail = useMemo(() => {
    if (!landfire) return undefined
    const top = [...landfire.histogram.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([code]) => code)
      .join(' · ')
    const pct = ((landfire.classifiedPixels / landfire.totalPixels) * 100).toFixed(0)
    return `${pct}% classified · top: ${top}`
  }, [landfire])

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <aside className="flex max-h-[48vh] w-full shrink-0 flex-col gap-4 overflow-y-auto border-b border-slate-800 bg-slate-950/95 p-4 md:max-h-none md:h-full md:w-[min(100%,24rem)] md:border-b-0 md:border-r">
        <header>
          <p className="font-display text-[10px] font-semibold uppercase tracking-[0.2em] text-amber-500/90">
            San Diego County, CA
          </p>
          <h1 className="font-display text-xl font-semibold tracking-tight text-white">
            County Fire Lab
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Open-data dashboard with a Rothermel-style surface-fire spread engine using
            Scott &amp; Burgan FBFM40 fuel models (USDA RMRS-GTR-153) sampled from
            LANDFIRE, slope from USGS 3DEP, and a spatial NOAA HRRR-blended GFS
            atmosphere (Open-Meteo) with optional USDA FEMS NFDRS fuel-moisture bias.
          </p>
        </header>

        <section>
          <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-500">
            Data sources
          </h2>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <StatusPill
              label="County boundary"
              status={boundarySource}
              detail={boundarySource === 'failed' ? 'offline approx.' : 'OSM Nominatim'}
            />
            <StatusPill
              label="OSM landcover"
              status={classifierStatus}
              detail={
                classifierStatus === 'ready'
                  ? `${classifier.stats.coastlineSegments.toLocaleString()} coast · ${classifier.stats.waterPolygons + classifier.stats.urbanPolygons} polys`
                  : undefined
              }
            />
            <StatusPill
              label="LANDFIRE FBFM40"
              status={landfireStatus}
              detail={landfireStatus === 'ready' ? landfireDetail : undefined}
            />
            <StatusPill
              label="USGS 3DEP slope"
              status={terrainStatus}
              detail={
                terrainStatus === 'ready' && terrain
                  ? `${terrain.stats.minM.toFixed(0)}–${terrain.stats.maxM.toFixed(0)} m`
                  : undefined
              }
            />
            <StatusPill
              label="HRRR-blended atmosphere"
              status={weatherGridStatus}
              detail={
                weatherGridStatus === 'ready' && weatherGrid
                  ? `${
                      weatherGridMode === 'spatial'
                        ? `${WEATHER_GRID_COLS}×${WEATHER_GRID_ROWS} GFS grid`
                        : 'single-point HRRR fallback'
                    } · ${femsTenHrPct != null ? `FEMS 10-h ${femsTenHrPct.toFixed(0)}%` : 'inferred fuels'}`
                  : weatherGridStatus === 'failed'
                    ? 'Open-Meteo unreachable'
                    : undefined
              }
            />
          </div>
        </section>

        <section className="space-y-2">
          <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-500">
            Map layers
          </h2>
          <div className="space-y-2">
            <ToggleRow
              label="Basemap (OSM via CARTO)"
              checked={layers.baseMap}
              onChange={(v) => setLayers((L) => ({ ...L, baseMap: v }))}
            />
            <ToggleRow
              label="Topography / relief"
              hint="Esri World Hillshade."
              checked={layers.hillshade}
              onChange={(v) => setLayers((L) => ({ ...L, hillshade: v }))}
            />
            <ToggleRow
              label="County boundary"
              checked={layers.boundary}
              onChange={(v) => setLayers((L) => ({ ...L, boundary: v }))}
            />
            <ToggleRow
              label="Buildings (near ignition)"
              hint="OSM building ways within ~10 km of the ignition."
              checked={layers.buildings}
              onChange={(v) => setLayers((L) => ({ ...L, buildings: v }))}
            />
            <ToggleRow
              label="Vegetation (OSM proxy)"
              hint="Forest, scrub, meadow, wood."
              checked={layers.vegetation}
              onChange={(v) => setLayers((L) => ({ ...L, vegetation: v }))}
            />
            <ToggleRow
              label="Firefighting resources"
              hint={`OSM amenity=fire_station${stations.features.length ? ` (${stations.features.length} found)` : ''}.`}
              checked={layers.stations}
              onChange={(v) => setLayers((L) => ({ ...L, stations: v }))}
            />
            <ToggleRow
              label="Fire growth model"
              checked={layers.fire}
              onChange={(v) => setLayers((L) => ({ ...L, fire: v }))}
            />
          </div>
          {stationsErr ? (
            <p className="text-[10px] text-red-400">Stations: {stationsErr}</p>
          ) : null}
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-3">
          <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-500">
            Atmosphere (GFS / HRRR-blended)
          </h2>
          <p className="mt-1 text-[10px] leading-snug text-slate-500">
            County-wide grid from Open-Meteo; spread samples each edge at its midpoint. Optional{' '}
            <code className="rounded bg-slate-800 px-0.5">VITE_FEMS_STATION_IDS</code> pulls USDA
            FEMS NFDRS 10-hr moisture (same national pipeline as WIMS).
          </p>
          {weatherErr ? (
            <p className="mt-2 text-sm text-red-400">{weatherErr}</p>
          ) : wxCenter ? (
            <dl className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
              <dt className="text-slate-500">Model time</dt>
              <dd className="text-right font-mono text-[10px] text-slate-300">{wxCenter.timeIso}</dd>
              <dt className="text-slate-500">Air temp (centroid)</dt>
              <dd className="text-right font-medium text-slate-100">
                {wxCenter.temperatureC.toFixed(1)} °C
              </dd>
              <dt className="text-slate-500">RH</dt>
              <dd className="text-right font-medium text-slate-100">
                {wxCenter.relativeHumidityPct.toFixed(0)}%
              </dd>
              <dt className="text-slate-500">VPD</dt>
              <dd className="text-right font-medium text-slate-100">
                {wxCenter.vapourPressureDeficitKpa.toFixed(2)} kPa
              </dd>
              <dt className="text-slate-500">Soil 0–10 cm</dt>
              <dd className="text-right font-medium text-slate-100">
                {(wxCenter.soilMoisture01 * 100).toFixed(1)}% v/v
              </dd>
              <dt className="text-slate-500">Wind @10 m</dt>
              <dd className="text-right font-medium text-slate-100">
                {(wxCenter.windSpeed10mMs * 3.6).toFixed(1)} km/h from{' '}
                {Math.round(wxCenter.windDirection10mDeg)}°
              </dd>
              <dt className="text-slate-500">Midflame (blend)</dt>
              <dd className="text-right font-medium text-amber-200/90">
                {(wxCenter.midflameWindMs * 3.6).toFixed(1)} km/h @ {Math.round(wxCenter.effectiveWindFromDeg)}°
              </dd>
              <dt className="text-slate-500">NFDRS 10-hr (FEMS)</dt>
              <dd className="text-right font-medium text-slate-100">
                {femsTenHrPct != null ? `${femsTenHrPct.toFixed(0)}%` : '— (inferred only)'}
              </dd>
            </dl>
          ) : (
            <p className="mt-2 text-sm text-slate-500">Loading atmosphere grid…</p>
          )}
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-3">
          <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-500">
            Fire simulation
          </h2>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
            Dijkstra-style spread on a {cells.length.toLocaleString()}-cell county grid (~500 m).
            Per-edge slope from 3DEP feeds Rothermel φ_s; midflame wind alignment scales
            φ_w; herbaceous curing follows RMRS-GTR-153 dynamic grass logic. Runs in a
            Web Worker so the UI stays interactive.
          </p>
          <div className="mt-3 space-y-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPicking((p) => !p)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  picking
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-800 text-slate-100 hover:bg-slate-700'
                }`}
              >
                {picking ? 'Cancel pick' : 'Place ignition'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSimStep(0)
                  setPlaying((p) => !p)
                }}
                className="rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-500"
              >
                {playing ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIgnition(DEFAULT_IGNITION)
                  setSimStep(0)
                }}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                Reset
              </button>
            </div>
            <label className="block text-[11px] text-slate-400">
              Fallback slope (used where DEM is missing): {slopeDeg}°
              <input
                type="range"
                min={0}
                max={35}
                value={slopeDeg}
                onChange={(e) => {
                  setSlopeDeg(Number(e.target.value))
                  setSimStep(0)
                }}
                className="mt-1 w-full accent-amber-500"
              />
            </label>
            <label className="block text-[11px] text-slate-400">
              Time step ({simStep + 1} / {Math.max(1, simSeries.length)}) —{' '}
              {(simSeries[simStep]?.hours ?? 0).toFixed(1)} h elapsed
              <input
                type="range"
                min={0}
                max={Math.max(0, simSeries.length - 1)}
                value={Math.min(simStep, Math.max(0, simSeries.length - 1))}
                onChange={(e) => setSimStep(Number(e.target.value))}
                className="mt-1 w-full accent-orange-500"
              />
            </label>
            <p className="text-[11px] text-slate-500">
              Reference head ROS ≈{' '}
              <span className="font-mono text-amber-200/90">{headRos.toFixed(0)} m/h</span>
              {simElapsedMs != null ? (
                <>
                  {' · '}
                  worker sim {simElapsedMs.toFixed(0)} ms
                </>
              ) : null}
            </p>
          </div>
        </section>

        <footer className="mt-auto text-[10px] leading-relaxed text-slate-600">
          Fuels: USDA FS RMRS-GTR-153 + LANDFIRE LF2024 FBFM40 CONUS. Slope: USGS 3DEP.
          Atmosphere: Open-Meteo GFS (HRRR-blended). Map: MapLibre + OSM/CARTO + Esri. Not
          operational incident software.
        </footer>
      </aside>

      <main className="relative min-h-[min(100dvh-12rem,520px)] flex-1 p-2 md:min-h-0 md:p-3">
        <MapView
          fitBounds={fitBounds}
          visibility={layers}
          boundary={boundary}
          buildings={buildingsForMap}
          vegetation={vegetationForMap}
          stations={stationsForMap}
          fire={fireGeo}
          ignition={ignition}
          pickingIgnition={picking}
          onPickIgnition={onPickIgnition}
        />
      </main>
    </div>
  )
}
