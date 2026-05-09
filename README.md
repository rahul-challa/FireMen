# County Fire Lab — San Diego County

A browser-side wildfire intelligence dashboard for San Diego County: open-data map
layers (LANDFIRE FBFM40 fuels, USGS 3DEP terrain, OSM landcover, fire stations) and
a Rothermel-style surface-fire spread engine driven by a NOAA HRRR-blended GFS
atmosphere grid (Open-Meteo) with optional USDA FEMS NFDRS fuel-stick observations.

## Stack

- **React 19 + TypeScript + Vite 8**, Tailwind CSS v4
- **MapLibre GL** for interactive 2D mapping
- **Web Worker** runs the spread simulation off the main thread
- 100% client-side — no backend, all data fetched on demand

## Local development

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production build
npm run preview  # serve dist/ locally
npm run lint
```

### Optional: USDA FEMS NFDRS sticks

Create `.env` with comma-separated WIMS/FEMS station numbers:

```env
VITE_FEMS_STATION_IDS=101222,101708
```

The dev/preview server proxies `/fems-api/*` → `https://fems.fs2c.usda.gov/*`.
Without this the dashboard still runs — fuel moisture is inferred from the GFS
atmosphere alone.

## Deploy (Vercel)

The repo ships with a `vercel.json` that:

- builds with `npm run build` and serves `dist/`
- declares the `vite` framework preset (SPA fallback is automatic)
- rewrites `/fems-api/*` → `https://fems.fs2c.usda.gov/*` so the FEMS NFDRS
  pull keeps working in production

### One-time CLI deploy

```bash
npm i -g vercel
vercel login
vercel              # preview deployment
vercel --prod       # production deployment
```

When prompted, set the env var (optional) in the Vercel project:

- `VITE_FEMS_STATION_IDS` — comma-separated WIMS/FEMS station numbers

### Git-based deploy (recommended)

1. Push the repo to GitHub / GitLab / Bitbucket.
2. In Vercel: **Add New Project** → import the repo → framework auto-detects as Vite.
3. (Optional) **Settings → Environment Variables** → add `VITE_FEMS_STATION_IDS`.
4. Every push to `main` deploys to production; PRs get preview URLs.

## Data sources

- **LANDFIRE LF2024 FBFM40 CONUS** — surface fuels (USDA / USGS)
- **USGS 3DEP** — elevation & slope
- **Open-Meteo `/v1/gfs`** — NOAA HRRR-blended GFS atmosphere
- **USDA FEMS / WIMS NFDRS** — optional 10-hr fuel-stick moisture
- **OpenStreetMap via Overpass** — coastline, water, urban landuse, fire stations,
  vegetation, buildings (4-mirror failover)
- **Nominatim** — county boundary; **CARTO + Esri** — basemap & hillshade tiles

## Disclaimer

Research / demo only. Not operational incident software.
