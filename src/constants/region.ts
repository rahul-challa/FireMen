/** San Diego County, California — outer bbox + per-layer query bboxes (open data). */
export const SAN_DIEGO_COUNTY = {
  name: 'San Diego County',
  /** Geographic centroid (approx) */
  center: { lng: -116.85, lat: 33.05 } as const,
  /** Generous bbox covering the whole county incl. coastline + eastern desert */
  bounds: {
    west: -117.6,
    south: 32.53,
    east: -116.08,
    north: 33.51,
  },
  /**
   * Buildings are far too dense to query for the entire county against the
   * public Overpass API. We use a smaller demo window (~0.2°) around a point
   * the user can move with the ignition pin.
   */
  buildingsBboxRadiusDeg: 0.1,
} as const

export function bboxAround(lng: number, lat: number, r: number) {
  return { south: lat - r, west: lng - r, north: lat + r, east: lng + r }
}
