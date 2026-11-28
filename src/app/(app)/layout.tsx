import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { BrandProvider } from "@/components/brand-provider";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";

export const dynamic = "force-dynamic";

export default async function AuthenticatedAppLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { userEmail, brand } = await requireAuthenticatedWorkspace();

  return (
    <BrandProvider brand={brand}>
      <AppShell userEmail={userEmail}>{children}</AppShell>
    </BrandProvider>
  );
}
