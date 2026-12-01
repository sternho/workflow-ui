/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the workflow engine. Defaults to `/api` (the dev-server proxy). */
  readonly VITE_ENGINE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
