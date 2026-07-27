"use client";

import { useEffect, useState, useCallback } from "react";
import type { DashboardData, AdSummary } from "@/lib/aggregate";

function money(n: number | null | undefined) {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("es-AR", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

function pct(n: number | null | undefined) {
  if (n === null || n === undefined) return "—";
  return `${(n * 100).toFixed(0)}%`;
}

function FunnelBar({ ad }: { ad: AdSummary }) {
  if (ad.leadsCrm === 0) {
    return <span className="funnel-label">sin leads en CRM</span>;
  }
  const meetingPct = (ad.meetingsBooked / ad.leadsCrm) * 100;
  const qualifiedPct = (ad.qualified / ad.leadsCrm) * 100;
  return (
    <div className="funnel">
      <div className="funnel-bar">
        <div className="seg meeting" style={{ width: `${meetingPct}%` }} />
        <div className="seg qualified" style={{ width: `${qualifiedPct}%` }} />
      </div>
      <span className="funnel-label">{ad.qualified}/{ad.leadsCrm}</span>
    </div>
  );
}

export default function Page() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [sortBy, setSortBy] = useState<"spend" | "leads" | "cpl" | "costPerQualified">("spend");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard");
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.error || "No se pudo cargar el dashboard.");
        setData(null);
        return;
      }
      setError(null);
      setData(await res.json());
    } catch (e) {
      setError("No se pudo conectar con el servidor.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function refreshNow() {
    setSyncing(true);
    try {
      await fetch("/api/sync-now", { method: "POST" });
      await load();
    } finally {
      setSyncing(false);
    }
  }

  const ads = data?.ads ?? [];
  const sorted = [...ads].sort((a, b) => {
    if (sortBy === "spend") return b.spend - a.spend;
    if (sortBy === "leads") return b.leadsAds - a.leadsAds;
    if (sortBy === "cpl") return (a.cpl ?? Infinity) - (b.cpl ?? Infinity);
    return (a.costPerQualified ?? Infinity) - (b.costPerQualified ?? Infinity);
  });

  return (
    <div className="wrap">
      <header className="top">
        <div>
          <h1>Reporte de campañas</h1>
          <div className="meta-line">
            {data
              ? `Actualizado ${new Date(data.generatedAt).toLocaleString("es-AR")} · últimos ${data.daysBack} días`
              : "Google Ads · Meta · HubSpot"}
          </div>
        </div>
        <button className="refresh" onClick={refreshNow} disabled={syncing}>
          {syncing ? "Actualizando…" : "Actualizar ahora"}
        </button>
      </header>

      {error && <div className="error-banner">{error}</div>}
      {data && data.errors.length > 0 && (
        <div className="error-banner">
          Algunas fuentes fallaron en la última sync: {data.errors.join(" · ")}
        </div>
      )}

      {!data && !error && <div className="state-msg">Cargando…</div>}

      {data && (
        <>
          <div className="kpi-row">
            <div className="kpi">
              <div className="label">Spend total</div>
              <div className="value">{money(data.overview.totalSpend)}</div>
              <div className="platform-split">
                {data.overview.byPlatform.map((p) => (
                  <span key={p.platform} className={`chip ${p.platform}`}>
                    {p.platform}: {money(p.spend)}
                  </span>
                ))}
              </div>
            </div>
            <div className="kpi">
              <div className="label">Leads (plataformas)</div>
              <div className="value">{data.overview.totalLeadsAds}</div>
            </div>
            <div className="kpi">
              <div className="label">CPL blended</div>
              <div className="value">{money(data.overview.blendedCpl)}</div>
            </div>
            <div className="kpi">
              <div className="label">Leads sin match en CRM</div>
              <div className="value">{data.unmatchedHubspotLeads}</div>
            </div>
          </div>

          <section>
            <h2>Anuncios</h2>
            <div className="sub">
              Ordenado por{" "}
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)}>
                <option value="spend">spend</option>
                <option value="leads">leads</option>
                <option value="cpl">CPL (menor primero)</option>
                <option value="costPerQualified">costo por calificado (menor primero)</option>
              </select>
              . La barra muestra qué proporción de los leads llegó a reunión (azul) y quedó calificado (verde).
            </div>
            <table>
              <thead>
                <tr>
                  <th>Anuncio</th>
                  <th className="num">Spend</th>
                  <th className="num">Leads</th>
                  <th className="num">CPL</th>
                  <th className="num">Meeting rate</th>
                  <th className="num">No-show</th>
                  <th className="num">Costo / calificado</th>
                  <th>Calidad</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((ad) => (
                  <tr key={`${ad.platform}-${ad.adId}`}>
                    <td>
                      <span className={`platform-dot ${ad.platform}`} />
                      <span className="ad-name">{ad.adName}</span>
                      <div className="ad-campaign">{ad.campaignName}</div>
                    </td>
                    <td className="num">{money(ad.spend)}</td>
                    <td className="num">{ad.leadsAds}</td>
                    <td className="num">{money(ad.cpl)}</td>
                    <td className="num">{pct(ad.meetingRate)}</td>
                    <td className="num">{pct(ad.noShowRate)}</td>
                    <td className="num">{money(ad.costPerQualified)}</td>
                    <td>
                      <FunnelBar ad={ad} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
