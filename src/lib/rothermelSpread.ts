import type { FuelModelRow } from './fuelModels'
import {
  bulkDensityLbPerFt3,
  characteristicSav,
  fineFuelLoadTonsPerAcre,
  isNonburnable,
} from './fuelModels'

const SAV_REF = 1800
const CHAINS_PER_HOUR_TO_M_PER_H = 20.1168

/**
 * Reduced Rothermel (1972) head-fire surface spread, parameterised by Scott &
 * Burgan FBFM40 fuel models (RMRS-GTR-153). This is a teaching-grade form —
 * full BehavePlus / FARSITE solve the complete reaction–propagation system —
 * but it preserves the qualitative behaviour:
 *
 *   ROS = R_0 · (1 + φ_w + φ_s)
 *
 * where
 *   R_0  ≈ 2.4 · w_f^0.82 · σ_norm · β^-0.25 · η_M · η_h · η_w  (chains/h)
 *   φ_w  =  C · U^B                  (wind factor on midflame wind, mph)
 *   φ_s  = 5.275 · β^-0.3 · tan²(θ)  (Rothermel 1972 slope coefficient)
 */
export function rothermelHeadRosChainsPerHour(input: {
  fuel: FuelModelRow
  /** weighted dead moistures (%) */
  dead1: number
  dead10: number
  dead100: number
  liveHerbMoisturePct: number
  liveWoodyMoisturePct: number
  midflameWindMph: number
  /** Slope along direction of fire spread, in radians (positive = uphill). */
  slopeRadians: number
}): number {
  const f = input.fuel
  if (isNonburnable(f.code)) return 0

  const Mx = f.extinctionMoisturePct
  const wDead = 0.5 * input.dead1 + 0.35 * input.dead10 + 0.15 * input.dead100
  const moistureDamp =
    Mx <= 0
      ? 0
      : Math.max(0, Math.min(1, Math.pow(Math.max(0.01, (Mx - wDead) / Mx), 1.35)))

  let herbFactor = 1
  if (f.dynamic && f.loadLiveHerb > 0) {
    /** RMRS-GTR-153 Table 2: 100% cured at MC≤30, uncured at MC≥120. */
    const m = input.liveHerbMoisturePct
    const curing = Math.max(0, Math.min(1, (120 - m) / 90))
    herbFactor = 0.15 + 0.85 * curing
  }

  let woodyDamp = 1
  if (f.loadLiveWoody > 0 && f.savWoody < 9000) {
    const mw = input.liveWoodyMoisturePct
    woodyDamp = Math.max(0.2, Math.min(1, (200 - mw) / 110))
  }

  const wf = fineFuelLoadTonsPerAcre(f)
  const sigma = characteristicSav(f)
  const rhoB = bulkDensityLbPerFt3(f)
  const packing = rhoB > 0 ? rhoB / 32 : 0.01
  const sigmaNorm = Math.pow(Math.max(400, sigma) / SAV_REF, 0.35)
  const packingTerm = Math.pow(Math.max(0.002, packing), -0.25)

  /** R_0: no-wind / no-slope spread rate proxy. */
  const r0 =
    2.4 * Math.pow(Math.max(0.05, wf), 0.82) * sigmaNorm * packingTerm * moistureDamp * herbFactor * woodyDamp

  /** φ_w: wind addition (additive in Rothermel). */
  const U = Math.max(0, input.midflameWindMph)
  const phiW = 1.15 * Math.pow(Math.min(U, 35), 0.85)

  /** φ_s: slope coefficient. Only positive (uphill) slope accelerates fire;
   *  downhill spread is handled by the directional alignment factor instead.
   *  Capped to prevent unphysical runaway near vertical (cliffs). */
  const tanS = Math.tan(Math.max(0, input.slopeRadians))
  const phiSraw = 5.275 * Math.pow(Math.max(0.005, packing), -0.3) * tanS * tanS
  const phiS = Math.min(phiSraw, 5)

  return Math.max(0, r0 * (1 + phiW + phiS))
}

export function chainsPerHourToMetersPerHour(rosCh: number): number {
  return rosCh * CHAINS_PER_HOUR_TO_M_PER_H
}

export function msToMph(ms: number): number {
  return ms * 2.2369362920544
}
