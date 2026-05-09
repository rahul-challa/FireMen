import type { AtmosphereSample } from './atmosphere'
import { estimateDead1hrMoisturePct } from './weather'

/**
 * Infer dead & live *fuel moisture* (%) from the local atmospheric + shallow
 * soil state delivered by NOAA HRRR-blended models (Open-Meteo GFS API).
 *
 * This is **not** a substitute for a field stick reading from a CAL FIRE /
 * WIMS station — it approximates the *environmental response* of fuels to
 * heat, humidity, VPD, and near-surface soil moisture, which are the same
 * drivers briefing meteorologists use when sticks are sparse.
 *
 * When `femsTenHrPct` is supplied (from USDA FEMS NFDRS daily observation CSV
 * for a nearby WIMS station), it nudges the 1-hr / 10-hr / 100-hr ladder toward
 * that observation.
 */
export function deadMoistureFromAtmosphere(
  s: AtmosphereSample,
  femsTenHrPct: number | null,
): { m1: number; m10: number; m100: number } {
  const base = estimateDead1hrMoisturePct(s.temperatureC, s.relativeHumidityPct)
  const vpd = Math.max(0, s.vapourPressureDeficitKpa)
  /** Extra drying on hot–dry–low-RH days (Santa Ana–like VPD). */
  const vpdDry = 1 - 0.12 * Math.min(vpd / 3.5, 1)
  /** Wet soils modestly raise dead fuel moisture (fog / recovery nights). */
  const soilWet = 1 + 0.18 * Math.min(s.soilMoisture01 * 6, 1)
  let m1 = base * vpdDry * soilWet
  let m10 = (base + 1) * vpdDry * soilWet
  let m100 = (base + 2) * vpdDry * soilWet

  if (femsTenHrPct != null && Number.isFinite(femsTenHrPct)) {
    const t = Math.max(2, Math.min(35, femsTenHrPct))
    const blend = 0.35
    m10 = m10 * (1 - blend) + t * blend
    m1 = m1 * (1 - blend * 0.6) + Math.max(2, t - 1) * (blend * 0.6)
    m100 = m100 * (1 - blend * 0.4) + (t + 1) * (blend * 0.4)
  }

  return {
    m1: Math.max(2, Math.min(35, m1)),
    m10: Math.max(2, Math.min(38, m10)),
    m100: Math.max(2, Math.min(42, m100)),
  }
}

/** Live herbaceous moisture (%) — high VPD & low soil moisture ⇒ curing. */
export function liveHerbaceousFromAtmosphere(s: AtmosphereSample): number {
  const rh = s.relativeHumidityPct
  const vpd = Math.max(0, s.vapourPressureDeficitKpa)
  const sm = Math.max(0, s.soilMoisture01)
  /** Start from a RH ladder, then push toward cured fuels under high VPD. */
  let m: number
  if (rh >= 85) m = 110
  else if (rh >= 70) m = 92
  else if (rh >= 55) m = 75
  else if (rh >= 40) m = 58
  else m = 42
  m -= Math.min(45, vpd * 12)
  m += Math.min(25, sm * 80)
  return Math.max(30, Math.min(120, m))
}

/** Live woody moisture (%) — slower than herbaceous; tied to RH & VPD. */
export function liveWoodyFromAtmosphere(s: AtmosphereSample): number {
  const rh = s.relativeHumidityPct
  const vpd = Math.max(0, s.vapourPressureDeficitKpa)
  const base = 60 + (100 - rh) * 0.35
  return Math.max(55, Math.min(150, base + vpd * 6))
}

export function midflameWindMsFromLayers(s: AtmosphereSample): number {
  /** Open / mixed chaparral: weight aloft wind more than 10 m alone. */
  return Math.max(0.05, 0.38 * s.windSpeed10mMs + 0.58 * s.windSpeed80mMs)
}

/** Vector-average wind FROM direction using 10 m & 80 m speeds as weights. */
export function effectiveWindFromDeg(s: AtmosphereSample): number {
  const d10 = (s.windDirection10mDeg * Math.PI) / 180
  const d80 = (s.windDirection80mDeg * Math.PI) / 180
  const x = s.windSpeed10mMs * Math.sin(d10) + s.windSpeed80mMs * Math.sin(d80)
  const y = s.windSpeed10mMs * Math.cos(d10) + s.windSpeed80mMs * Math.cos(d80)
  const deg = (Math.atan2(x, y) * 180) / Math.PI
  return ((deg % 360) + 360) % 360
}
