import { NextResponse } from "next/server";
import { fetchGoogleAdsData } from "@/lib/googleAds";
import { fetchMetaAdsData } from "@/lib/metaAds";
import { fetchHubspotLeads } from "@/lib/hubspot";
import { buildDashboard } from "@/lib/aggregate";
import { redis, DASHBOARD_KEY } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Este endpoint lo llama el botón "Actualizar ahora" del dashboard.
// No tiene autenticación propia: asume que protegés el sitio entero con
// Vercel Deployment Protection (Project Settings → Deployment Protection),
// ya que de todos modos vas a querer que solo tu equipo vea el dashboard.
const DAYS_BACK = 30;

export async function POST() {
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
