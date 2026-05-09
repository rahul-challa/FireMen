/**
 * Local atmospheric state used by the spread model (NOAA HRRR-blended GFS via
 * Open-Meteo `/v1/gfs`, 3 km class over CONUS).
 */
export interface AtmosphereSample {
  timeIso: string
  temperatureC: number
  relativeHumidityPct: number
  /** Wind FROM direction (meteorological convention), degrees. */
  windDirection10mDeg: number
  windSpeed10mMs: number
  windDirection80mDeg: number
  windSpeed80mMs: number
  /** Vapour pressure deficit (kPa) — drives live-fuel drying. */
  vapourPressureDeficitKpa: number
  /** Soil moisture 0–10 cm (m³/m³) from HRRR land-surface. */
  soilMoisture01: number
  /** Effective midflame wind (m/s) — blend of 10 m and 80 m for open / mixed canopy. */
  midflameWindMs: number
  /** Effective wind FROM direction (deg) — vector blend of 10 m & 80 m layers. */
  effectiveWindFromDeg: number
}
