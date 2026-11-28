"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ComponentType, type ReactNode } from "react";
import {
  BarChart3,
  Bot,
  CalendarDays,
  CheckSquare,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Package,
  Palette,
  PlusCircle,
  Radar,
  Radio,
  Send,
  Settings,
  Store,
  X,
} from "lucide-react";
import { useBrand } from "@/components/brand-provider";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  shortLabel: string;
  icon: ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Dashboard", shortLabel: "Início", icon: LayoutDashboard },
  {
    href: "/central-inteligencia",
    label: "Central de Inteligência",
    shortLabel: "IA",
    icon: Bot,
  },
  { href: "/produtos/novo", label: "Novo achadinho", shortLabel: "Novo", icon: PlusCircle },
  { href: "/produtos", label: "Produtos", shortLabel: "Produtos", icon: Package },
  { href: "/radar", label: "Radar de ofertas", shortLabel: "Radar", icon: Radar },
  { href: "/estudio", label: "Estúdio de criação", shortLabel: "Estúdio", icon: Palette },
  { href: "/aprovacao", label: "Aprovações", shortLabel: "Aprovações", icon: CheckSquare },
  { href: "/publicacoes", label: "Publicações", shortLabel: "Posts", icon: Send },
  { href: "/calendario", label: "Calendário", shortLabel: "Agenda", icon: CalendarDays },
  { href: "/marketplaces", label: "Marketplaces", shortLabel: "Lojas", icon: Store },
  { href: "/contas-afiliados", label: "Contas de afiliados", shortLabel: "Afiliados", icon: Link2 },
  { href: "/canais", label: "Canais", shortLabel: "Canais", icon: Radio },
  { href: "/relatorios", label: "Relatórios", shortLabel: "Relatórios", icon: BarChart3 },
  { href: "/configuracoes", label: "Configurações", shortLabel: "Config.", icon: Settings },
];

const MOBILE_BOTTOM_ITEMS = [NAV_ITEMS[0]!, NAV_ITEMS[1]!, NAV_ITEMS[2]!, NAV_ITEMS[6]!, NAV_ITEMS[13]!];

export function AppShell({
  userEmail,
  children,
}: {
  userEmail: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const brand = useBrand();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    if (href === "/produtos") return pathname === "/produtos";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.signOut();
      router.push("/login");
      router.refresh();
    } catch {
      router.push("/login");
    } finally {
      setSigningOut(false);
    }
  }

  const initials = brand.profileName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

  const renderBrandHeader = () => (
    <div className="flex items-center gap-3 px-4 py-4">
      {brand.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={brand.logoUrl}
          alt={brand.profileName}
          className="h-9 w-9 rounded-lg border border-slate-200 object-cover"
        />
      ) : (
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold shadow-sm"
          style={{
            backgroundColor: "var(--brand-primary)",
            color: "var(--brand-primary-foreground)",
          }}
        >
          {initials || "CA"}
        </div>
      )}
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-slate-900">{brand.profileName}</p>
        <p className="truncate text-xs text-slate-500">
          {brand.instagramHandle
            ? brand.instagramHandle.startsWith("@")
              ? brand.instagramHandle
              : `@${brand.instagramHandle}`
            : "Identidade configurável"}
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Sidebar Desktop */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="border-b border-slate-100">{renderBrandHeader()}</div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Menu principal">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition",
                  active
                    ? "bg-brand-primary text-brand-primary-foreground shadow-sm"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-100 p-3">
          <div className="mb-2 flex items-center gap-2.5 rounded-lg bg-slate-50 px-3 py-2">
            {brand.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={brand.avatarUrl}
                alt="Perfil"
                className="h-8 w-8 rounded-full border border-slate-200 object-cover"
              />
            ) : (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-700">
                {userEmail.slice(0, 2).toUpperCase() || "US"}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-slate-800">{userEmail}</p>
              <p className="text-[11px] text-slate-500">Proprietário</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            {signingOut ? "Saindo..." : "Encerrar sessão"}
          </button>
        </div>
      </aside>

      {/* Topbar Mobile */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          {brand.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={brand.logoUrl}
              alt={brand.profileName}
              className="h-8 w-8 rounded-lg border border-slate-200 object-cover"
            />
          ) : (
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold"
              style={{
                backgroundColor: "var(--brand-primary)",
                color: "var(--brand-primary-foreground)",
              }}
            >
              {initials || "CA"}
            </div>
          )}
          <span className="truncate text-sm font-semibold text-slate-900">
            {brand.profileName}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Abrir menu"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {/* Drawer Mobile */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pr-3">
              {renderBrandHeader()}
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Fechar menu"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition",
                      active
                        ? "bg-brand-primary text-brand-primary-foreground"
                        : "text-slate-600 hover:bg-slate-100"
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
            <div className="border-t border-slate-100 p-3">
              <p className="mb-2 truncate px-2 text-xs text-slate-500">{userEmail}</p>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                {signingOut ? "Saindo..." : "Encerrar sessão"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Conteúdo principal */}
      <main className="pb-20 lg:pb-10 lg:pl-64">
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">{children}</div>
      </main>

      {/* Navegação inferior mobile (PWA) */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white/95 backdrop-blur lg:hidden"
        aria-label="Navegação rápida mobile"
      >
        {MOBILE_BOTTOM_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium transition",
                active ? "text-brand-primary" : "text-slate-500"
              )}
            >
              <Icon className="h-4 w-4" />
              <span className="truncate">{item.shortLabel}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
