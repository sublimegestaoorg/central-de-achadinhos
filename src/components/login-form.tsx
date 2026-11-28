"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Lock, Mail, ShieldCheck, User, UserPlus } from "lucide-react";
import { Alert, Button, Card, CardContent, Input, Label } from "@/components/ui/primitives";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { loginSchema, registerSchema } from "@/lib/validations";

export function LoginForm({
  isSupabaseConfigured,
  nextPath,
  initialError,
}: {
  isSupabaseConfigured: boolean;
  nextPath: string;
  initialError?: string | null;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError ?? null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!isSupabaseConfigured) {
      setErrorMessage(
        "Configure NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY no arquivo .env.local antes de entrar."
      );
      return;
    }

    if (mode === "login") {
      const parsed = loginSchema.safeParse({ email, password });
      if (!parsed.success) {
        setErrorMessage(parsed.error.issues[0]?.message ?? "Dados de acesso inválidos.");
        return;
      }

      setLoading(true);
      try {
        const supabase = createSupabaseBrowserClient();
        const { error } = await supabase.auth.signInWithPassword({
          email: parsed.data.email,
          password: parsed.data.password,
        });

        if (error) {
          setErrorMessage(
            error.message === "Invalid login credentials"
              ? "E-mail ou senha incorretos."
              : error.message
          );
          return;
        }

        const safeNext = nextPath.startsWith("/") && !nextPath.startsWith("//") ? nextPath : "/";
        router.push(safeNext);
        router.refresh();
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : "Erro ao conectar ao serviço de autenticação."
        );
      } finally {
        setLoading(false);
      }
      return;
    }

    // Cadastro inicial do proprietário
    const parsed = registerSchema.safeParse({ full_name: fullName, email, password });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "Revise os dados de cadastro.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase.auth.signUp({
        email: parsed.data.email,
        password: parsed.data.password,
        options: {
          data: {
            full_name: parsed.data.full_name,
          },
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });

      if (error) {
        setErrorMessage(error.message);
        return;
      }

      if (data.session) {
        router.push("/");
        router.refresh();
      } else {
        setSuccessMessage(
          "Conta criada! Verifique seu e-mail para confirmar o cadastro ou faça login caso a confirmação esteja desativada no Supabase."
        );
        setMode("login");
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Erro ao criar conta.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="w-full max-w-md border-slate-200 shadow-md">
      <CardContent className="p-6 sm:p-8">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-900 text-sm font-bold text-white shadow-sm">
            CA
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Central de Achadinhos
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Acesso restrito — gerenciamento de links de afiliados e publicações
          </p>
        </div>

        {!isSupabaseConfigured ? (
          <Alert tone="warning" title="Ambiente Supabase pendente" className="mb-4">
            Crie o arquivo <code className="font-mono">.env.local</code> a partir de{" "}
            <code className="font-mono">.env.example</code> com a URL e a chave anon do seu
            projeto Supabase, depois aplique as migrations em{" "}
            <code className="font-mono">supabase/migrations/</code>.
          </Alert>
        ) : null}

        {errorMessage ? (
          <Alert tone="danger" className="mb-4">
            {errorMessage}
          </Alert>
        ) : null}

        {successMessage ? (
          <Alert tone="success" className="mb-4">
            {successMessage}
          </Alert>
        ) : null}

        <div className="mb-5 grid grid-cols-2 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setErrorMessage(null);
            }}
            className={`rounded-md py-1.5 text-xs font-medium transition ${
              mode === "login"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Entrar
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setErrorMessage(null);
            }}
            className={`rounded-md py-1.5 text-xs font-medium transition ${
              mode === "register"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Criar conta
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" ? (
            <div>
              <Label htmlFor="full_name" className="mb-1.5">
                Nome do proprietário
              </Label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <Input
                  id="full_name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Seu nome"
                  className="pl-9"
                  autoComplete="name"
                  required
                />
              </div>
            </div>
          ) : null}

          <div>
            <Label htmlFor="email" className="mb-1.5">
              E-mail
            </Label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="voce@seudominio.com"
                className="pl-9"
                autoComplete="email"
                required
              />
            </div>
          </div>

          <div>
            <Label htmlFor="password" className="mb-1.5">
              Senha
            </Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="pl-9"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
              />
            </div>
          </div>

          <Button type="submit" className="w-full" disabled={loading}>
            {mode === "login" ? (
              <>
                <ShieldCheck className="h-4 w-4" />
                {loading ? "Validando acesso..." : "Entrar no sistema"}
              </>
            ) : (
              <>
                <UserPlus className="h-4 w-4" />
                {loading ? "Criando conta..." : "Criar conta do proprietário"}
              </>
            )}
          </Button>
        </form>

        <p className="mt-5 text-center text-[11px] text-slate-400">
          Protegido por Supabase Auth e Row Level Security (RLS).
        </p>
      </CardContent>
    </Card>
  );
}
