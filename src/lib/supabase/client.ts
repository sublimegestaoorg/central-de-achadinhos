import { createBrowserClient } from "@supabase/ssr";
import { getClientEnv } from "@/lib/env";

export function createSupabaseBrowserClient() {
  const { supabaseUrl, supabaseAnonKey, isConfigured } = getClientEnv();
  if (!isConfigured) {
    throw new Error(
      "Supabase não configurado. Preencha NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY no arquivo .env.local."
    );
  }
  return createBrowserClient(supabaseUrl, supabaseAnonKey);
}
