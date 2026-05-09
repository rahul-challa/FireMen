/**
 * Standard fire behavior fuel model parameters from:
 * Scott, J.H.; Burgan, R.E. 2005. Standard fire behavior fuel models: a comprehensive set
 * for use with Rothermel's surface fire spread model. Gen. Tech. Rep. RMRS-GTR-153.
 * USDA Forest Service, Rocky Mountain Research Station. Table 7.
 *
 * 10-hr SAV 109 1/ft, 100-hr SAV 30 1/ft (report constants). Heat 8000 BTU/lb except GR6.
 * SAV 9999 = no load in that class.
 */
export type FuelModelCode =
  | 'GR1'
  | 'GR2'
  | 'GR3'
  | 'GR4'
  | 'GR5'
  | 'GR6'
  | 'GR7'
  | 'GR8'
  | 'GR9'
  | 'GS1'
  | 'GS2'
  | 'GS3'
  | 'GS4'
  | 'SH1'
  | 'SH2'
  | 'SH3'
  | 'SH4'
  | 'SH5'
  | 'SH6'
  | 'SH7'
  | 'SH8'
  | 'SH9'
  | 'TU1'
  | 'TU2'
  | 'TU3'
  | 'TU4'
  | 'TU5'
  | 'TL1'
  | 'TL2'
  | 'TL3'
  | 'TL4'
  | 'TL5'
  | 'TL6'
  | 'TL7'
  | 'TL8'
  | 'TL9'
  | 'SB1'
  | 'SB2'
  | 'SB3'
  | 'SB4'
  | 'NB1'
  | 'NB2'
  | 'NB3'
  | 'NB8'
  | 'NB9'

export interface FuelModelRow {
  code: FuelModelCode
  /** tons per acre */
  load1hr: number
  load10hr: number
  load100hr: number
  loadLiveHerb: number
  loadLiveWoody: number
  dynamic: boolean
  sav1hr: number
  savHerb: number
  savWoody: number
  depthFt: number
  /** dead fuel moisture of extinction (percent), Rothermel M_x */
  extinctionMoisturePct: number
  heatContentBtuPerLb: number
}

/** Table 7 — burnable models + nonburnable (no load, no spread). */
export const FUEL_MODELS: Record<FuelModelCode, FuelModelRow> = {
  GR1: { code: 'GR1', load1hr: 0.1, load10hr: 0, load100hr: 0, loadLiveHerb: 0.3, loadLiveWoody: 0, dynamic: true, sav1hr: 2200, savHerb: 2000, savWoody: 9999, depthFt: 0.4, extinctionMoisturePct: 15, heatContentBtuPerLb: 8000 },
  GR2: { code: 'GR2', load1hr: 0.1, load10hr: 0, load100hr: 0, loadLiveHerb: 1.0, loadLiveWoody: 0, dynamic: true, sav1hr: 2000, savHerb: 1800, savWoody: 9999, depthFt: 1.0, extinctionMoisturePct: 15, heatContentBtuPerLb: 8000 },
  GR3: { code: 'GR3', load1hr: 0.1, load10hr: 0.4, load100hr: 0, loadLiveHerb: 1.5, loadLiveWoody: 0, dynamic: true, sav1hr: 1500, savHerb: 1300, savWoody: 9999, depthFt: 2.0, extinctionMoisturePct: 30, heatContentBtuPerLb: 8000 },
  GR4: { code: 'GR4', load1hr: 0.25, load10hr: 0, load100hr: 0, loadLiveHerb: 1.9, loadLiveWoody: 0, dynamic: true, sav1hr: 2000, savHerb: 1800, savWoody: 9999, depthFt: 2.0, extinctionMoisturePct: 15, heatContentBtuPerLb: 8000 },
  GR5: { code: 'GR5', load1hr: 0.4, load10hr: 0, load100hr: 0, loadLiveHerb: 2.5, loadLiveWoody: 0, dynamic: true, sav1hr: 1800, savHerb: 1600, savWoody: 9999, depthFt: 1.5, extinctionMoisturePct: 40, heatContentBtuPerLb: 8000 },
  GR6: { code: 'GR6', load1hr: 0.1, load10hr: 0, load100hr: 0, loadLiveHerb: 3.4, loadLiveWoody: 0, dynamic: true, sav1hr: 2200, savHerb: 2000, savWoody: 9999, depthFt: 1.5, extinctionMoisturePct: 40, heatContentBtuPerLb: 9000 },
  GR7: { code: 'GR7', load1hr: 1.0, load10hr: 0, load100hr: 0, loadLiveHerb: 5.4, loadLiveWoody: 0, dynamic: true, sav1hr: 2000, savHerb: 1800, savWoody: 9999, depthFt: 3.0, extinctionMoisturePct: 15, heatContentBtuPerLb: 8000 },
  GR8: { code: 'GR8', load1hr: 0.5, load10hr: 1.0, load100hr: 0, loadLiveHerb: 7.3, loadLiveWoody: 0, dynamic: true, sav1hr: 1500, savHerb: 1300, savWoody: 9999, depthFt: 4.0, extinctionMoisturePct: 30, heatContentBtuPerLb: 8000 },
  GR9: { code: 'GR9', load1hr: 1.0, load10hr: 1.0, load100hr: 0, loadLiveHerb: 9.0, loadLiveWoody: 0, dynamic: true, sav1hr: 1800, savHerb: 1600, savWoody: 9999, depthFt: 5.0, extinctionMoisturePct: 40, heatContentBtuPerLb: 8000 },
  GS1: { code: 'GS1', load1hr: 0.2, load10hr: 0, load100hr: 0, loadLiveHerb: 0.5, loadLiveWoody: 0.65, dynamic: true, sav1hr: 2000, savHerb: 1800, savWoody: 1800, depthFt: 0.9, extinctionMoisturePct: 15, heatContentBtuPerLb: 8000 },
  GS2: { code: 'GS2', load1hr: 0.5, load10hr: 0.5, load100hr: 0, loadLiveHerb: 0.6, loadLiveWoody: 1.0, dynamic: true, sav1hr: 2000, savHerb: 1800, savWoody: 1800, depthFt: 1.5, extinctionMoisturePct: 15, heatContentBtuPerLb: 8000 },
  GS3: { code: 'GS3', load1hr: 0.3, load10hr: 0.25, load100hr: 0, loadLiveHerb: 1.45, loadLiveWoody: 1.25, dynamic: true, sav1hr: 1800, savHerb: 1600, savWoody: 1600, depthFt: 1.8, extinctionMoisturePct: 40, heatContentBtuPerLb: 8000 },
  GS4: { code: 'GS4', load1hr: 1.9, load10hr: 0.3, load100hr: 0.1, loadLiveHerb: 3.4, loadLiveWoody: 7.1, dynamic: true, sav1hr: 1800, savHerb: 1600, savWoody: 1600, depthFt: 2.1, extinctionMoisturePct: 40, heatContentBtuPerLb: 8000 },
  SH1: { code: 'SH1', load1hr: 0.25, load10hr: 0.25, load100hr: 0, loadLiveHerb: 0.15, loadLiveWoody: 1.3, dynamic: true, sav1hr: 2000, savHerb: 1800, savWoody: 1600, depthFt: 1.0, extinctionMoisturePct: 15, heatContentBtuPerLb: 8000 },
  SH2: { code: 'SH2', load1hr: 1.35, load10hr: 2.4, load100hr: 0.75, loadLiveHerb: 0, loadLiveWoody: 3.85, dynamic: false, sav1hr: 2000, savHerb: 9999, savWoody: 1600, depthFt: 1.0, extinctionMoisturePct: 15, heatContentBtuPerLb: 8000 },
  SH3: { code: 'SH3', load1hr: 0.45, load10hr: 3.0, load100hr: 0, loadLiveHerb: 0, loadLiveWoody: 6.2, dynamic: false, sav1hr: 1600, savHerb: 9999, savWoody: 1400, depthFt: 2.4, extinctionMoisturePct: 40, heatContentBtuPerLb: 8000 },
  SH4: { code: 'SH4', load1hr: 0.85, load10hr: 1.15, load100hr: 0.2, loadLiveHerb: 0, loadLiveWoody: 2.55, dynamic: false, sav1hr: 2000, savHerb: 1800, savWoody: 1600, depthFt: 3.0, extinctionMoisturePct: 30, heatContentBtuPerLb: 8000 },
  SH5: { code: 'SH5', load1hr: 3.6, load10hr: 2.1, load100hr: 0, loadLiveHerb: 0, loadLiveWoody: 2.9, dynamic: false, sav1hr: 750, savHerb: 9999, savWoody: 1600, depthFt: 6.0, extinctionMoisturePct: 15, heatContentBtuPerLb: 8000 },
  SH6: { code: 'SH6', load1hr: 2.9, load10hr: 1.45, load100hr: 0, loadLiveHerb: 0, loadLiveWoody: 1.4, dynamic: false, sav1hr: 750, savHerb: 9999, savWoody: 1600, depthFt: 2.0, extinctionMoisturePct: 30, heatContentBtuPerLb: 8000 },
  SH7: { code: 'SH7', load1hr: 3.5, load10hr: 5.3, load100hr: 2.2, loadLiveHerb: 0, loadLiveWoody: 3.4, dynamic: false, sav1hr: 750, savHerb: 9999, savWoody: 1600, depthFt: 6.0, extinctionMoisturePct: 15, heatContentBtuPerLb: 8000 },
  SH8: { code: 'SH8', load1hr: 2.05, load10hr: 3.4, load100hr: 0.85, loadLiveHerb: 0, loadLiveWoody: 4.35, dynamic: false, sav1hr: 750, savHerb: 9999, savWoody: 1600, depthFt: 3.0, extinctionMoisturePct: 40, heatContentBtuPerLb: 8000 },
  SH9: { code: 'SH9', load1hr: 4.5, load10hr: 2.45, load100hr: 0, loadLiveHerb: 1.55, loadLiveWoody: 7.0, dynamic: true, sav1hr: 750, savHerb: 1800, savWoody: 1500, depthFt: 4.4, extinctionMoisturePct: 40, heatContentBtuPerLb: 8000 },
  TU1: { code: 'TU1', load1hr: 0.2, load10hr: 0.9, load100hr: 1.5, loadLiveHerb: 0.2, loadLiveWoody: 0.9, dynamic: true, sav1hr: 2000, savHerb: 1800, savWoody: 1600, depthFt: 0.6, extinctionMoisturePct: 20, heatContentBtuPerLb: 8000 },
  TU2: { code: 'TU2', load1hr: 0.95, load10hr: 1.8, load100hr: 1.25, loadLiveHerb: 0, loadLiveWoody: 0.2, dynamic: false, sav1hr: 2000, savHerb: 9999, savWoody: 1600, depthFt: 1.0, extinctionMoisturePct: 30, heatContentBtuPerLb: 8000 },
  TU3: { code: 'TU3', load1hr: 1.1, load10hr: 0.15, load100hr: 0.25, loadLiveHerb: 0.65, loadLiveWoody: 1.1, dynamic: true, sav1hr: 1800, savHerb: 1600, savWoody: 1400, depthFt: 1.3, extinctionMoisturePct: 30, heatContentBtuPerLb: 8000 },
  TU4: { code: 'TU4', load1hr: 4.5, load10hr: 0, load100hr: 0, loadLiveHerb: 0, loadLiveWoody: 2.0, dynamic: false, sav1hr: 2300, savHerb: 9999, savWoody: 2000, depthFt: 0.5, extinctionMoisturePct: 12, heatContentBtuPerLb: 8000 },
  TU5: { code: 'TU5', load1hr: 4.0, load10hr: 4.0, load100hr: 3.0, loadLiveHerb: 0, loadLiveWoody: 3.0, dynamic: false, sav1hr: 1500, savHerb: 9999, savWoody: 750, depthFt: 1.0, extinctionMoisturePct: 25, heatContentBtuPerLb: 8000 },
  TL1: { code: 'TL1', load1hr: 1.0, load10hr: 2.2, load100hr: 3.6, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 2000, savHerb: 9999, savWoody: 9999, depthFt: 0.2, extinctionMoisturePct: 30, heatContentBtuPerLb: 8000 },
  TL2: { code: 'TL2', load1hr: 1.4, load10hr: 2.3, load100hr: 2.2, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 2000, savHerb: 9999, savWoody: 9999, depthFt: 0.2, extinctionMoisturePct: 25, heatContentBtuPerLb: 8000 },
  TL3: { code: 'TL3', load1hr: 0.5, load10hr: 2.2, load100hr: 2.8, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 2000, savHerb: 9999, savWoody: 9999, depthFt: 0.3, extinctionMoisturePct: 20, heatContentBtuPerLb: 8000 },
  TL4: { code: 'TL4', load1hr: 0.5, load10hr: 1.5, load100hr: 4.2, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 2000, savHerb: 9999, savWoody: 9999, depthFt: 0.4, extinctionMoisturePct: 25, heatContentBtuPerLb: 8000 },
  TL5: { code: 'TL5', load1hr: 1.15, load10hr: 2.5, load100hr: 4.4, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 2000, savHerb: 9999, savWoody: 1600, depthFt: 0.6, extinctionMoisturePct: 25, heatContentBtuPerLb: 8000 },
  TL6: { code: 'TL6', load1hr: 2.4, load10hr: 1.2, load100hr: 1.2, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 2000, savHerb: 9999, savWoody: 9999, depthFt: 0.3, extinctionMoisturePct: 25, heatContentBtuPerLb: 8000 },
  TL7: { code: 'TL7', load1hr: 0.3, load10hr: 1.4, load100hr: 8.1, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 2000, savHerb: 9999, savWoody: 9999, depthFt: 0.4, extinctionMoisturePct: 25, heatContentBtuPerLb: 8000 },
  TL8: { code: 'TL8', load1hr: 5.8, load10hr: 1.4, load100hr: 1.1, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 1800, savHerb: 9999, savWoody: 9999, depthFt: 0.3, extinctionMoisturePct: 35, heatContentBtuPerLb: 8000 },
  TL9: { code: 'TL9', load1hr: 6.65, load10hr: 3.3, load100hr: 4.15, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 1800, savHerb: 9999, savWoody: 1600, depthFt: 0.6, extinctionMoisturePct: 35, heatContentBtuPerLb: 8000 },
  SB1: { code: 'SB1', load1hr: 1.5, load10hr: 3.0, load100hr: 11.0, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 2000, savHerb: 9999, savWoody: 9999, depthFt: 1.0, extinctionMoisturePct: 25, heatContentBtuPerLb: 8000 },
  SB2: { code: 'SB2', load1hr: 4.5, load10hr: 4.25, load100hr: 4.0, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 2000, savHerb: 9999, savWoody: 9999, depthFt: 1.0, extinctionMoisturePct: 25, heatContentBtuPerLb: 8000 },
  SB3: { code: 'SB3', load1hr: 5.5, load10hr: 2.75, load100hr: 3.0, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 2000, savHerb: 9999, savWoody: 9999, depthFt: 1.2, extinctionMoisturePct: 25, heatContentBtuPerLb: 8000 },
  SB4: { code: 'SB4', load1hr: 5.25, load10hr: 3.5, load100hr: 5.25, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 2000, savHerb: 9999, savWoody: 9999, depthFt: 2.7, extinctionMoisturePct: 25, heatContentBtuPerLb: 8000 },
  NB1: { code: 'NB1', load1hr: 0, load10hr: 0, load100hr: 0, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 9999, savHerb: 9999, savWoody: 9999, depthFt: 0.01, extinctionMoisturePct: 100, heatContentBtuPerLb: 8000 },
  NB2: { code: 'NB2', load1hr: 0, load10hr: 0, load100hr: 0, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 9999, savHerb: 9999, savWoody: 9999, depthFt: 0.01, extinctionMoisturePct: 100, heatContentBtuPerLb: 8000 },
  NB3: { code: 'NB3', load1hr: 0, load10hr: 0, load100hr: 0, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 9999, savHerb: 9999, savWoody: 9999, depthFt: 0.01, extinctionMoisturePct: 100, heatContentBtuPerLb: 8000 },
  NB8: { code: 'NB8', load1hr: 0, load10hr: 0, load100hr: 0, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 9999, savHerb: 9999, savWoody: 9999, depthFt: 0.01, extinctionMoisturePct: 100, heatContentBtuPerLb: 8000 },
  NB9: { code: 'NB9', load1hr: 0, load10hr: 0, load100hr: 0, loadLiveHerb: 0, loadLiveWoody: 0, dynamic: false, sav1hr: 9999, savHerb: 9999, savWoody: 9999, depthFt: 0.01, extinctionMoisturePct: 100, heatContentBtuPerLb: 8000 },
}

export function isNonburnable(code: FuelModelCode): boolean {
  return code.startsWith('NB')
}

/** Fine fuel load (t/ac): 1-hr + live herb + live woody (report definition). */
export function fineFuelLoadTonsPerAcre(row: FuelModelRow): number {
  return row.load1hr + row.loadLiveHerb + row.loadLiveWoody
}

/** Area-weighted characteristic SAV (1/ft), ignoring 9999 classes with zero load. */
export function characteristicSav(row: FuelModelRow): number {
  const parts: { w: number; sav: number }[] = [
    { w: row.load1hr, sav: row.sav1hr },
    { w: row.load10hr, sav: 109 },
    { w: row.load100hr, sav: 30 },
    { w: row.loadLiveHerb, sav: row.savHerb < 9000 ? row.savHerb : 0 },
    { w: row.loadLiveWoody, sav: row.savWoody < 9000 ? row.savWoody : 0 },
  ]
  let num = 0
  let den = 0
  for (const p of parts) {
    if (p.w > 0 && p.sav > 0) {
      num += p.w * p.sav
      den += p.w
    }
  }
  return den > 0 ? num / den : 1500
}

/** Ovendry bulk density lb/ft³ from total load and depth (Rothermel fuel bed). */
export function bulkDensityLbPerFt3(row: FuelModelRow): number {
  const totalTonsPerAcre =
    row.load1hr + row.load10hr + row.load100hr + row.loadLiveHerb + row.loadLiveWoody
  if (totalTonsPerAcre <= 0 || row.depthFt <= 0) return 0
  const lbPerFt2 = (totalTonsPerAcre * 2000) / 43560
  return lbPerFt2 / row.depthFt
}
