import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getClientEnv } from "@/lib/env";

/**
 * Cliente administrativo Supabase (service_role) exclusivo do backend.
 * Utilizado APENAS para o cofre `integration_tokens` e o worker `/api/scheduler/process`.
 * NUNCA importar em Client Components nem expor SUPABASE_SERVICE_ROLE_KEY.
 */
export function createSupabaseAdminClient() {
  const { supabaseUrl } = getClientEnv();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";

  if (!supabaseUrl || !serviceRoleKey) {
    return null;
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
