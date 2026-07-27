import { NextResponse } from "next/server";
import { redis, DASHBOARD_KEY } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const raw = await redis.get(DASHBOARD_KEY);

  if (!raw) {
    return NextResponse.json(
      { error: "Todavía no hay datos sincronizados. Corré el sync manual primero." },
      { status: 404 }
    );
  }

  const data = typeof raw === "string" ? JSON.parse(raw) : raw;
  return NextResponse.json(data);
}
