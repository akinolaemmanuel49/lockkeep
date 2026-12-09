/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PERSONAL_API_URL?: string;
  readonly VITE_ORG_API_URL?: string;
  readonly VITE_PERSONAL_APP_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
