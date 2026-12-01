interface ImportMetaEnv {
  readonly VITE_ICE_SERVERS?: string;
  readonly VITE_ICE_SERVERS_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
