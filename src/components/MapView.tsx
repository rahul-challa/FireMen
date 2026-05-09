import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef } from 'react'

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }

export interface MapLayerVisibility {
  baseMap: boolean
  hillshade: boolean
  boundary: boolean
  buildings: boolean
  vegetation: boolean
  stations: boolean
  fire: boolean
}

export interface MapViewProps {
  /** SW then NE corners */
  fitBounds: [[number, number], [number, number]]
  visibility: MapLayerVisibility
  boundary: Feature<Polygon | MultiPolygon> | null
  buildings: FeatureCollection
  vegetation: FeatureCollection
  stations: FeatureCollection
  fire: FeatureCollection
  ignition: { lng: number; lat: number } | null
  pickingIgnition: boolean
  onPickIgnition: (lng: number, lat: number) => void
}

function boundaryToFc(b: Feature<Polygon | MultiPolygon> | null): FeatureCollection {
  if (!b) return EMPTY
  return { type: 'FeatureCollection', features: [b] }
}

export function MapView(props: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const clickHandlerRef = useRef<(e: maplibregl.MapMouseEvent) => void>(() => {})

  useEffect(() => {
    const el = containerRef.current
    if (!el || mapRef.current) return

    const map = new maplibregl.Map({
      container: el,
      bounds: props.fitBounds,
      fitBoundsOptions: { padding: 32, maxZoom: 11 },
      style: {
        version: 8,
        glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
        sources: {
          basemap: {
            type: 'raster',
            tiles: ['https://a.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png'],
            tileSize: 256,
            attribution:
              '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © CARTO',
          },
          hillshade: {
            type: 'raster',
            tiles: [
              'https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}',
            ],
            tileSize: 256,
            attribution: 'Hillshade: <a href="https://www.esri.com/">Esri</a>',
          },
          boundary: { type: 'geojson', data: EMPTY },
          buildings: { type: 'geojson', data: EMPTY },
          vegetation: { type: 'geojson', data: EMPTY },
          stations: { type: 'geojson', data: EMPTY },
          fire: { type: 'geojson', data: EMPTY },
          ignition: { type: 'geojson', data: EMPTY },
        },
        layers: [
          { id: 'basemap', type: 'raster', source: 'basemap' },
          { id: 'hillshade', type: 'raster', source: 'hillshade', paint: { 'raster-opacity': 0.38 } },
          {
            id: 'boundary-haze',
            type: 'fill',
            source: 'boundary',
            paint: { 'fill-color': '#f59e0b', 'fill-opacity': 0.05 },
          },
          {
            id: 'boundary-glow',
            type: 'line',
            source: 'boundary',
            paint: {
              'line-color': '#f97316',
              'line-width': 6,
              'line-opacity': 0.25,
              'line-blur': 4,
            },
          },
          {
            id: 'boundary-line',
            type: 'line',
            source: 'boundary',
            paint: {
              'line-color': '#fbbf24',
              'line-width': 2,
              'line-opacity': 0.95,
            },
          },
          {
            id: 'vegetation-fill',
            type: 'fill',
            source: 'vegetation',
            paint: { 'fill-color': '#22c55e', 'fill-opacity': 0.28 },
          },
          {
            id: 'fire-fill',
            type: 'fill',
            source: 'fire',
            filter: ['==', ['get', 'burning'], 1],
            paint: {
              'fill-color': [
                'interpolate',
                ['linear'],
                ['get', 'age'],
                0,
                '#fde68a',
                0.4,
                '#fb923c',
                1,
                '#b45309',
              ],
              'fill-opacity': 0.78,
            },
          },
          {
            id: 'buildings-circle',
            type: 'circle',
            source: 'buildings',
            paint: {
              'circle-radius': 3,
              'circle-color': '#94a3b8',
              'circle-opacity': 0.85,
            },
          },
          {
            id: 'stations-circle',
            type: 'circle',
            source: 'stations',
            paint: {
              'circle-radius': 6,
              'circle-color': '#38bdf8',
              'circle-stroke-color': '#0f172a',
              'circle-stroke-width': 2,
            },
          },
          {
            id: 'ignition',
            type: 'circle',
            source: 'ignition',
            paint: {
              'circle-radius': 10,
              'circle-color': '#facc15',
              'circle-stroke-color': '#fef08a',
              'circle-stroke-width': 2,
            },
          },
        ],
      },
    })

    map.addControl(new maplibregl.NavigationControl(), 'top-right')
    map.addControl(
      new maplibregl.ScaleControl({ maxWidth: 120, unit: 'imperial' }),
      'bottom-left',
    )

    mapRef.current = map

    const onClick = (e: maplibregl.MapMouseEvent) => {
      clickHandlerRef.current(e)
    }
    map.on('click', onClick)

    return () => {
      map.off('click', onClick)
      map.remove()
      mapRef.current = null
    }
  }, [props.fitBounds])

  useEffect(() => {
    const pickingIgnition = props.pickingIgnition
    const onPickIgnition = props.onPickIgnition
    clickHandlerRef.current = (e) => {
      if (pickingIgnition) {
        onPickIgnition(e.lngLat.lng, e.lngLat.lat)
      }
    }
  }, [props.pickingIgnition, props.onPickIgnition])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    const sync = () => {
      const m = mapRef.current
      if (!m?.isStyleLoaded()) return

      const setVis = (id: string, on: boolean) => {
        if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
      }

      setVis('basemap', props.visibility.baseMap)
      setVis('hillshade', props.visibility.hillshade)
      setVis('boundary-haze', props.visibility.boundary)
      setVis('boundary-glow', props.visibility.boundary)
      setVis('boundary-line', props.visibility.boundary)
      setVis('buildings-circle', props.visibility.buildings)
      setVis('vegetation-fill', props.visibility.vegetation)
      setVis('stations-circle', props.visibility.stations)
      setVis('fire-fill', props.visibility.fire)
      setVis('ignition', true)

      const setData = (id: string, data: FeatureCollection) => {
        const src = m.getSource(id) as maplibregl.GeoJSONSource | undefined
        src?.setData(data)
      }
      setData('boundary', boundaryToFc(props.boundary))
      setData('buildings', props.buildings)
      setData('vegetation', props.vegetation)
      setData('stations', props.stations)
      setData('fire', props.fire)

      const ignSrc = m.getSource('ignition') as maplibregl.GeoJSONSource | undefined
      if (props.ignition) {
        ignSrc?.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'Point',
                coordinates: [props.ignition.lng, props.ignition.lat],
              },
            },
          ],
        })
      } else {
        ignSrc?.setData(EMPTY)
      }
    }

    if (map.isStyleLoaded()) sync()
    else map.once('load', sync)
  }, [
    props.visibility,
    props.boundary,
    props.buildings,
    props.vegetation,
    props.stations,
    props.fire,
    props.ignition,
  ])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const c = containerRef.current
    if (!c) return
    const ro = new ResizeObserver(() => map.resize())
    ro.observe(c)
    return () => ro.disconnect()
  }, [])

  return (
    <div className="relative h-full w-full min-h-[280px] md:min-h-0">
      <div
        ref={containerRef}
        className={`h-full w-full rounded-xl border border-slate-800/80 ${
          props.pickingIgnition ? 'cursor-crosshair ring-2 ring-amber-400/60' : ''
        }`}
      />
      {props.pickingIgnition ? (
        <div className="pointer-events-none absolute left-3 top-3 rounded-lg bg-amber-500/90 px-3 py-1.5 font-display text-xs font-semibold text-slate-950 shadow-lg">
          Click map to place ignition
        </div>
      ) : null}
      <div className="pointer-events-none absolute right-3 bottom-3 rounded-lg border border-slate-700/60 bg-slate-950/80 px-3 py-2 text-[10px] leading-tight text-slate-300 shadow-lg backdrop-blur">
        <div className="font-display text-[10px] font-semibold uppercase tracking-wider text-amber-300">
          San Diego County
        </div>
        <div className="mt-0.5 flex items-center gap-1.5">
          <span className="inline-block size-2 rounded bg-amber-400" />
          County boundary
        </div>
        <div className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="inline-block h-2 w-6 rounded"
            style={{
              background:
                'linear-gradient(90deg,#fde68a 0%,#fb923c 50%,#b45309 100%)',
            }}
          />
          Fire (head &rarr; oldest)
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-block size-2 rounded-full bg-sky-400" />
          Fire station
        </div>
      </div>
    </div>
  )
}
