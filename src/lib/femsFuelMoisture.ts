/**
 * Optional USDA FEMS (Fire Environment Mapping System) NFDRS observation
 * pull — the same national pipeline CAL FIRE & cooperators use for WIMS /
 * NFDRS fuel sticks (Field Sample Database / NFMD successor).
 *
 * Browser requests are proxied through Vite to avoid CORS blocks:
 *   `/fems-api/...` → `https://fems.fs2c.usda.gov/...`
 *
 * Set `VITE_FEMS_STATION_IDS` to a comma-separated list of WIMS station
 * numbers (e.g. `101222,101708`) in `.env` — pick stations near your demo
 * area from the FEMS map.
 *
 * Tech reference: FEMS Get Data Manipulation (Sept 2025), USDA Forest Service.
 */

function pickTenHourColumn(headers: string[]): number {
  const norm = headers.map((h) => h.toUpperCase().replace(/\s+/g, '_'))
  for (let i = 0; i < norm.length; i++) {
    const h = norm[i]!
    if (h.includes('10') && (h.includes('H') || h.includes('HR') || h.includes('TL'))) return i
    if (h.includes('FM_10') || h.includes('FUELM_10') || h.includes('TL10')) return i
  }
  /** Fallback: common NFDRS export positions vary — try last numeric column heuristic. */
  return -1
}

function parseLastNumericRow(lines: string[], colIdx: number): number | null {
  for (let li = lines.length - 1; li >= 0; li--) {
    const line = lines[li]!.trim()
    if (!line || line.startsWith('#')) continue
    const cells = line.split(',').map((c) => c.trim())
    if (colIdx >= 0 && colIdx < cells.length) {
      const v = Number.parseFloat(cells[colIdx]!)
      if (Number.isFinite(v)) return v
    }
    /** Last-resort: last numeric cell in row. */
    for (let j = cells.length - 1; j >= 0; j--) {
      const v = Number.parseFloat(cells[j]!)
      if (Number.isFinite(v) && v > 1 && v < 60) return v
    }
  }
  return null
}

/**
 * Returns a representative **10-hr fuel moisture (%)** from the most recent
 * daily NFDRS observation row in the CSV (fuel model **Y** = 10-hr timelag).
 */
export async function fetchFemsTenHourMoisture(stationIds: string[]): Promise<number | null> {
  if (stationIds.length === 0) return null
  const ids = stationIds.map((s) => s.trim()).filter(Boolean)
  if (ids.length === 0) return null

  const path =
    '/fems-api/api/ext-climatology/download-nfdr-daily-summary/?dataset=observation&presetDate=-5Days7Days&dataFormat=csv&fuelModels=Y&stationIds=' +
    encodeURIComponent(ids.join(','))

  let text: string
  try {
    const res = await fetch(path)
    if (!res.ok) return null
    text = await res.text()
  } catch {
    return null
  }

  const lines = text.split(/\r?\n/).filter((l) => l.length > 0)
  if (lines.length < 2) return null
  const header = lines[0]!.split(',').map((h) => h.trim())
  const col = pickTenHourColumn(header)
  const v = parseLastNumericRow(lines, col)
  return v
}

export function parseFemsStationIdsFromEnv(): string[] {
  const raw = import.meta.env.VITE_FEMS_STATION_IDS as string | undefined
  if (!raw || typeof raw !== 'string') return []
  return raw.split(',').map((s) => s.trim()).filter(Boolean)
}
