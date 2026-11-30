import { createClient } from "@supabase/supabase-js";

/** Supabase client for email/password sign-in. The session is kept in localStorage and refreshed automatically. */
export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
);
