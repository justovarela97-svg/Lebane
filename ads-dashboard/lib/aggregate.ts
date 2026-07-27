import { GoogleAdRow } from "./googleAds";
import { MetaAdRow } from "./metaAds";
import { HubspotLeadRow } from "./hubspot";

export type AdRow = GoogleAdRow | MetaAdRow;

export type AdSummary = {
  platform: "google" | "meta";
  campaignId: string;
  campaignName: string;
  adId: string;
  adName: string;
  spend: number;
  leadsAds: number; // leads reportados por la plataforma de ads
  clicks: number;
  impressions: number;
  cpl: number | null;
  // cruce con HubSpot (por nombre de ad normalizado, ver matchKey())
  leadsCrm: number;
  meetingsBooked: number;
  noShows: number;
  qualified: number;
  meetingRate: number | null; // meetingsBooked / leadsCrm
  noShowRate: number | null; // noShows / meetingsBooked
  qualifiedRate: number | null; // qualified / leadsCrm
  costPerQualified: number | null; // spend / qualified
};

export type DashboardData = {
  generatedAt: string;
  daysBack: number;
  overview: {
    totalSpend: number;
    totalLeadsAds: number;
    blendedCpl: number | null;
    byPlatform: { platform: string; spend: number; leads: number; cpl: number | null }[];
  };
  ads: AdSummary[];
  unmatchedHubspotLeads: number; // leads en HubSpot cuyo nombre de ad no matchea ningún anuncio activo
  errors: string[];
};

// El UTM term guarda el NOMBRE del ad como texto libre, no un ID — así que
// el cruce es por nombre normalizado (minúsculas, sin espacios de más) en
// vez de por ID exacto. Si en Meta/Google el nombre del ad tiene espacios
// extra, mayúsculas distintas, etc. respecto al UTM, igual matchea.
function matchKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function buildDashboard(
  googleRows: GoogleAdRow[],
  metaRows: MetaAdRow[],
  hubspotRows: HubspotLeadRow[],
  daysBack: number,
  errors: string[] = []
): DashboardData {
  const adRows: AdRow[] = [...googleRows, ...metaRows];

  // Agrupar leads de HubSpot por nombre de ad normalizado
  const hsByAdName = new Map<string, HubspotLeadRow[]>();
  for (const lead of hubspotRows) {
    const key = matchKey(lead.adId);
    if (!hsByAdName.has(key)) hsByAdName.set(key, []);
    hsByAdName.get(key)!.push(lead);
  }

  const matchedKeys = new Set<string>();

  const ads: AdSummary[] = adRows.map((row) => {
    const key = matchKey(row.adName);
    const hsLeads = hsByAdName.get(key) ?? [];
    if (hsLeads.length > 0) matchedKeys.add(key);

    const leadsCrm = hsLeads.length;
    const meetingsBooked = hsLeads.filter((l) => l.meetingBooked).length;
    const noShows = hsLeads.filter((l) => l.noShow).length;
    const qualified = hsLeads.filter((l) => l.qualified).length;

    return {
      platform: row.platform,
      campaignId: row.campaignId,
      campaignName: row.campaignName,
      adId: row.adId,
      adName: row.adName,
      spend: row.spend,
      leadsAds: row.leads,
      clicks: row.clicks,
      impressions: row.impressions,
      cpl: row.leads > 0 ? row.spend / row.leads : null,
      leadsCrm,
      meetingsBooked,
      noShows,
      qualified,
      meetingRate: leadsCrm > 0 ? meetingsBooked / leadsCrm : null,
      noShowRate: meetingsBooked > 0 ? noShows / meetingsBooked : null,
      qualifiedRate: leadsCrm > 0 ? qualified / leadsCrm : null,
      costPerQualified: qualified > 0 ? row.spend / qualified : null,
    };
  });

  const unmatchedHubspotLeads = hubspotRows.filter(
    (l) => !matchedKeys.has(matchKey(l.adId))
  ).length;

  const totalSpend = adRows.reduce((s, r) => s + r.spend, 0);
  const totalLeadsAds = adRows.reduce((s, r) => s + r.leads, 0);

  const byPlatformMap = new Map<string, { spend: number; leads: number }>();
  for (const r of adRows) {
    const cur = byPlatformMap.get(r.platform) ?? { spend: 0, leads: 0 };
    cur.spend += r.spend;
    cur.leads += r.leads;
    byPlatformMap.set(r.platform, cur);
  }

  return {
    generatedAt: new Date().toISOString(),
    daysBack,
    overview: {
      totalSpend,
      totalLeadsAds,
      blendedCpl: totalLeadsAds > 0 ? totalSpend / totalLeadsAds : null,
      byPlatform: Array.from(byPlatformMap.entries()).map(([platform, v]) => ({
        platform,
        spend: v.spend,
        leads: v.leads,
        cpl: v.leads > 0 ? v.spend / v.leads : null,
      })),
    },
    ads: ads.sort((a, b) => b.spend - a.spend),
    unmatchedHubspotLeads,
    errors,
  };
}
