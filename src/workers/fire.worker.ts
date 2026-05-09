/// <reference lib="webworker" />
import { simulateFireSpread, type FireFrontStep, type SimulationCell } from '../lib/fireSimulation'
import { atmosphereInterpolator, type SerializedWeatherGrid } from '../lib/weatherGrid'

export interface SimulateRequest {
  type: 'simulate'
  id: number
  cells: SimulationCell[]
  cols: number
  rows: number
  ignitionId: string
  weatherGrid: SerializedWeatherGrid
  femsTenHrPct: number | null
  dtHours: number
  steps: number
  slopeDegrees: number
}

export interface SimulateResponse {
  type: 'result'
  id: number
  steps: FireFrontStep[]
  /** Wall-clock simulation time in milliseconds (worker-side). */
  elapsedMs: number
}

const ctx = self as unknown as DedicatedWorkerGlobalScope

ctx.onmessage = (e: MessageEvent<SimulateRequest>) => {
  const req = e.data
  if (req.type !== 'simulate') return
  const t0 = performance.now()
  const weatherAt = atmosphereInterpolator(req.weatherGrid)
  const steps = simulateFireSpread({
    cells: req.cells,
    cols: req.cols,
    rows: req.rows,
    ignitionId: req.ignitionId,
    weatherAt,
    femsTenHrPct: req.femsTenHrPct,
    dtHours: req.dtHours,
    steps: req.steps,
    slopeDegrees: req.slopeDegrees,
  })
  const elapsedMs = performance.now() - t0
  const res: SimulateResponse = { type: 'result', id: req.id, steps, elapsedMs }
  ctx.postMessage(res)
}
