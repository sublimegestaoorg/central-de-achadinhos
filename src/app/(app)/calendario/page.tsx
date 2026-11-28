import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { CalendarView, type CalendarJobItem } from "@/components/calendar-view";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { PublicationJobStatus } from "@/types/database";

export const metadata: Metadata = {
  title: "Calendário",
};

interface CalendarQueryRow {
  id: string;
  status: PublicationJobStatus;
  caption: string;
  scheduled_for: string | null;
  products: { title: string } | null;
  social_channels: { name: string } | null;
}

export default async function CalendarPage() {
  const { supabase, userId } = await requireAuthenticatedWorkspace();

  const { data } = await supabase
    .from("publication_jobs")
    .select("id, status, caption, scheduled_for, products(title), social_channels(name)")
    .eq("user_id", userId)
    .in("status", ["approved", "scheduled", "published"])
    .order("scheduled_for", { ascending: true });

  const jobs: CalendarJobItem[] = ((data ?? []) as unknown as CalendarQueryRow[]).map(
    (item) => ({
      id: item.id,
      status: item.status,
      caption: item.caption,
      scheduled_for: item.scheduled_for,
      product_title: item.products?.title ?? "Produto",
      channel_name: item.social_channels?.name ?? "Canal",
    })
  );

  return (
    <div>
      <PageHeader
        title="Calendário"
        description="Estrutura inicial do calendário editorial de publicações aprovadas e agendadas."
      />
      <CalendarView jobs={jobs} />
    </div>
  );
}
