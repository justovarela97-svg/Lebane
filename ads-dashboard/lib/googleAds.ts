// Cliente mínimo para la Google Ads API (REST) usando GAQL.
// Docs: https://developers.google.com/google-ads/api/rest/overview

export type GoogleAdRow = {
  platform: "google";
  campaignId: string;
  campaignName: string;
  adId: string;
  adName: string;
  spend: number;
  leads: number;
  clicks: number;
  impressions: number;
};

async function getAccessToken(): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_ADS_CLIENT_ID!,
      client_secret: process.env.GOOGLE_ADS_CLIENT_SECRET!,
      refresh_token: process.env.GOOGLE_ADS_REFRESH_TOKEN!,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    throw new Error(`Google OAuth error: ${res.status} ${await res.text()}`);
  }
  const data = await res.json();
  return data.access_token as string;
}

export async function fetchGoogleAdsData(daysBack = 30): Promise<GoogleAdRow[]> {
  const customerId = process.env.GOOGLE_ADS_CUSTOMER_ID!;
  const accessToken = await getAccessToken();

  // GAQL: agregamos a nivel ad_group_ad, que es el "anuncio" individual.
  // metrics.conversions asume que tenés configurada una acción de conversión = lead
  // (form fill, llamada, etc). Si tenés varias, puede que quieras filtrar por
  // conversion_action.name en vez de usar el total.
  const query = `
    SELECT
      campaign.id,
      campaign.name,
      ad_group_ad.ad.id,
      ad_group_ad.ad.name,
      metrics.cost_micros,
      metrics.conversions,
      metrics.clicks,
      metrics.impressions
    FROM ad_group_ad
    WHERE segments.date DURING LAST_${daysBack}_DAYS
      AND campaign.advertising_channel_type != 'UNKNOWN'
  `;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    "developer-token": process.env.GOOGLE_ADS_DEVELOPER_TOKEN!,
    "Content-Type": "application/json",
  };
  if (process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID) {
    headers["login-customer-id"] = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID;
  }

  const res = await fetch(
    `https://googleads.googleapis.com/v17/customers/${customerId}/googleAds:searchStream`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ query }),
    }
  );

  if (!res.ok) {
    throw new Error(`Google Ads API error: ${res.status} ${await res.text()}`);
  }

  const chunks = await res.json();
  const rows: GoogleAdRow[] = [];

  // searchStream devuelve un array de "batches"
  for (const batch of chunks) {
    for (const r of batch.results ?? []) {
      rows.push({
        platform: "google",
        campaignId: String(r.campaign?.id ?? ""),
        campaignName: r.campaign?.name ?? "(sin nombre)",
        adId: String(r.adGroupAd?.ad?.id ?? ""),
        adName: r.adGroupAd?.ad?.name || r.campaign?.name || "(sin nombre)",
        spend: Number(r.metrics?.costMicros ?? 0) / 1_000_000,
        leads: Number(r.metrics?.conversions ?? 0),
        clicks: Number(r.metrics?.clicks ?? 0),
        impressions: Number(r.metrics?.impressions ?? 0),
      });
    }
  }

  return rows;
}
