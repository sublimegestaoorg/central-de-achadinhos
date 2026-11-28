export interface ClientEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  appUrl: string;
  isConfigured: boolean;
}

export function getClientEnv(): ClientEnv {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? "";
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000";

  return {
    supabaseUrl,
    supabaseAnonKey,
    appUrl,
    isConfigured: Boolean(supabaseUrl && supabaseAnonKey),
  };
}
