// Cliente mínimo para la Meta Marketing API (Graph API).
// Docs: https://developers.facebook.com/docs/marketing-api/insights

export type MetaAdRow = {
  platform: "meta";
  campaignId: string;
  campaignName: string;
  adId: string;
  adName: string;
  spend: number;
  leads: number;
  clicks: number;
  impressions: number;
};

export async function fetchMetaAdsData(daysBack = 30): Promise<MetaAdRow[]> {
  const accountId = process.env.META_AD_ACCOUNT_ID!; // formato: act_XXXXXXXXX
  const token = process.env.META_ACCESS_TOKEN!;

  const fields = [
    "campaign_id",
    "campaign_name",
    "ad_id",
    "ad_name",
    "spend",
    "clicks",
    "impressions",
    "actions",
  ].join(",");

  const url = new URL(`https://graph.facebook.com/v20.0/${accountId}/insights`);
  url.searchParams.set("level", "ad");
  url.searchParams.set("fields", fields);
  url.searchParams.set("date_preset", daysBack <= 30 ? "last_30d" : "last_90d");
  url.searchParams.set("access_token", token);
  url.searchParams.set("limit", "500");

  const rows: MetaAdRow[] = [];
  let nextUrl: string | null = url.toString();

  while (nextUrl) {
    const res: Response = await fetch(nextUrl);
    if (!res.ok) {
      throw new Error(`Meta API error: ${res.status} ${await res.text()}`);
    }
    const data = await res.json();

    for (const r of data.data ?? []) {
      // "leads" = sumamos las actions de tipo lead (formulario nativo) u
      // offsite_conversion.fb_pixel_lead (pixel en tu landing). Ajustá el
      // action_type según cómo estés trackeando conversiones.
      const leadActions = (r.actions ?? []).filter((a: any) =>
        ["lead", "offsite_conversion.fb_pixel_lead", "onsite_conversion.lead_grouped"].includes(
          a.action_type
        )
      );
      const leads = leadActions.reduce((sum: number, a: any) => sum + Number(a.value ?? 0), 0);

      rows.push({
        platform: "meta",
        campaignId: r.campaign_id ?? "",
        campaignName: r.campaign_name ?? "(sin nombre)",
        adId: r.ad_id ?? "",
        adName: r.ad_name ?? "(sin nombre)",
        spend: Number(r.spend ?? 0),
        leads,
        clicks: Number(r.clicks ?? 0),
        impressions: Number(r.impressions ?? 0),
      });
    }

    nextUrl = data.paging?.next ?? null;
  }

  return rows;
}
