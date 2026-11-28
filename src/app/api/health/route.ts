import { NextResponse } from "next/server";
import { getClientEnv } from "@/lib/env";

export async function GET() {
  const env = getClientEnv();
  return NextResponse.json(
    {
      status: "ok",
      service: "central-de-achadinhos",
      phase: 1,
      supabaseConfigured: env.isConfigured,
      timestamp: new Date().toISOString(),
    },
    { status: 200 }
  );
}
