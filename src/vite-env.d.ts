/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Comma-separated WIMS/FEMS station numbers for optional NFDRS 10-hr moisture. */
  readonly VITE_FEMS_STATION_IDS?: string
}
