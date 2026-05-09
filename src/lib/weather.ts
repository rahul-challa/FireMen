/**
 * Dead-fuel equilibrium moisture helpers (Simard / Fosberg style).
 * Used by `fuelMoistureInference` alongside atmosphere fields from Open-Meteo.
 */

/** Equilibrium moisture content for dead 1-hr fuels (Simard 1968 / Fosberg style simplification). */
export function estimateDead1hrMoisturePct(tempC: number, rhPct: number): number {
  const T = tempC
  const H = Math.min(99, Math.max(5, rhPct))
  const emc =
    (330 + 0.452 * T * H - (T * H) / 5000) / (330 - 1.595 * T + 0.452 * H - (T * H) / 5000)
  return Math.max(2, Math.min(45, emc))
}
