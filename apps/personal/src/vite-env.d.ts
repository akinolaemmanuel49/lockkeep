/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PERSONAL_API_URL?: string;
  readonly VITE_ORG_APP_URL?: string;
  readonly VITE_EXTENSION_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
