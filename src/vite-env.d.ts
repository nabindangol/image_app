/// <reference types="vite/client" />

// Public by design: the Supabase project URL and publishable key ship in the bundle.
// Never add server secrets (the n8n variables) here.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
