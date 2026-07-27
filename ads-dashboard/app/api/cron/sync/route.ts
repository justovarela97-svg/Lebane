import { NextRequest, NextResponse } from "next/server";
import { fetchGoogleAdsData } from "@/lib/googleAds";
import { fetchMetaAdsData } from "@/lib/metaAds";
import { fetchHubspotLeads } from "@/lib/hubspot";
import { buildDashboard } from "@/lib/aggregate";
import { redis, DASHBOARD_KEY } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DAYS_BACK = 30;

export async function GET(req: NextRequest) {
  // Vercel Cron manda este header automáticamente. Si llamás a mano, pasá
  // ?secret=TU_CRON_SECRET en la URL.
  const authHeader = req.headers.get("authorization");
  const secretParam = req.nextUrl.searchParams.get("secret");
  const isVercelCron = authHeader === `Bearer ${process.env.CRON_SECRET}`;
  const isManual = secretParam === process.env.CRON_SECRET;

  if (!isVercelCron && !isManual) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const errors: string[] = [];

  const [googleRows, metaRows, hubspotRows] = await Promise.all([
    fetchGoogleAdsData(DAYS_BACK).catch((e) => {
      errors.push(`Google Ads: ${e.message}`);
      return [];
    }),
    fetchMetaAdsData(DAYS_BACK).catch((e) => {
      errors.push(`Meta: ${e.message}`);
      return [];
    }),
    fetchHubspotLeads(DAYS_BACK).catch((e) => {
      errors.push(`HubSpot: ${e.message}`);
      return [];
    }),
  ]);

  const dashboard = buildDashboard(googleRows, metaRows, hubspotRows, DAYS_BACK, errors);

  await redis.set(DASHBOARD_KEY, JSON.stringify(dashboard));

  return NextResponse.json({ ok: true, errors, adsCount: dashboard.ads.length });
}
