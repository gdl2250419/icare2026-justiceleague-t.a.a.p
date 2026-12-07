/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the backend API, without /api. Empty = same origin (the Vite dev proxy). */
  readonly VITE_API_BASE?: string;
}
interface ImportMeta { readonly env: ImportMetaEnv }
