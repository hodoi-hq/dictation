/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_HODOI_CONNECT_ISSUER?: string;
  readonly VITE_HODOI_CONNECT_CLIENT_ID?: string;
  readonly VITE_HODOI_DEV_ALLOW_LOCAL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
