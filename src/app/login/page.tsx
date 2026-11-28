import type { Metadata } from "next";
import { LoginForm } from "@/components/login-form";
import { getClientEnv } from "@/lib/env";

export const metadata: Metadata = {
  title: "Login",
};

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; setup?: string }>;
}) {
  const params = await searchParams;
  const env = getClientEnv();

  const initialError =
    params.error === "auth_callback_failed"
      ? "Não foi possível validar o link de autenticação. Tente entrar novamente."
      : null;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-12">
      <LoginForm
        isSupabaseConfigured={env.isConfigured}
        nextPath={params.next ?? "/"}
        initialError={initialError}
      />
    </div>
  );
}
