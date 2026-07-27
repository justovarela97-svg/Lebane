// Cliente para la API de HubSpot (CRM v3/v4).
// Trae contactos con su ad de origen, y para cada uno busca sus
// **meetings** y **deals** asociados para armar la señal de calidad:
//   - meetingBooked: el contacto tiene al menos 1 meeting asociado
//   - noShow: alguno de los meetings tiene hs_meeting_outcome = NO_SHOW,
//     O alguno de los deals asociados está en el dealstage de "NO SHOW"
//     (en esta cuenta, ese es el criterio real que usa el equipo de ventas)
//   - qualified: algún deal asociado tiene la propiedad
//     `calificado_postdemo` (HUBSPOT_QUALIFIED_PROPERTY) = "Si"
//     (HUBSPOT_QUALIFIED_VALUE) — esto ya lo carga el equipo de ventas a
//     mano después de cada demo, así que es la señal más confiable.
//
// Docs:
//   https://developers.hubspot.com/docs/api/crm/contacts
//   https://developers.hubspot.com/docs/api-reference/crm-meetings-v3/guide
//   https://developers.hubspot.com/docs/api/crm/associations

export type HubspotLeadRow = {
  contactId: string;
  adId: string; // valor de HUBSPOT_AD_ID_PROPERTY — típicamente el UTM term,
  // que en general guarda el NOMBRE del ad como texto (no un ID numérico).
  // El cruce contra Meta/Google se hace por nombre normalizado, ver
  // matchKey() en lib/aggregate.ts.
  createdAt: string;
  meetingBooked: boolean;
  noShow: boolean;
  qualified: boolean;
};

const HUBSPOT_BASE = "https://api.hubapi.com";

function authHeaders(token: string) {
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// Trae, para cada id en `ids`, la lista de ids asociados del otro objeto.
// ej: batchReadAssociations("contacts", "meetings", [...contactIds], token)
async function batchReadAssociations(
  fromType: string,
  toType: string,
  ids: string[],
  token: string
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  if (ids.length === 0) return result;

  for (const batch of chunk(ids, 100)) {
    const res = await fetch(
      `${HUBSPOT_BASE}/crm/v4/associations/${fromType}/${toType}/batch/read`,
      {
        method: "POST",
        headers: authHeaders(token),
        body: JSON.stringify({ inputs: batch.map((id) => ({ id })) }),
      }
    );
    if (!res.ok) {
      throw new Error(
        `HubSpot associations (${fromType}->${toType}) error: ${res.status} ${await res.text()}`
      );
    }
    const data = await res.json();
    for (const r of data.results ?? []) {
      const toIds = (r.to ?? []).map((t: any) => String(t.toObjectId));
      result.set(String(r.from.id), toIds);
    }
  }
  return result;
}

// Trae propiedades puntuales para una lista de ids de un objeto (meetings, deals, etc).
async function batchReadObjects(
  objectType: string,
  ids: string[],
  properties: string[],
  token: string
): Promise<Map<string, Record<string, any>>> {
  const result = new Map<string, Record<string, any>>();
  if (ids.length === 0) return result;

  for (const batch of chunk(ids, 100)) {
    const res = await fetch(`${HUBSPOT_BASE}/crm/v3/objects/${objectType}/batch/read`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ properties, inputs: batch.map((id) => ({ id })) }),
    });
    if (!res.ok) {
      throw new Error(`HubSpot batch read ${objectType} error: ${res.status} ${await res.text()}`);
    }
    const data = await res.json();
    for (const r of data.results ?? []) {
      result.set(String(r.id), r.properties ?? {});
    }
  }
  return result;
}

export async function fetchHubspotLeads(daysBack = 30): Promise<HubspotLeadRow[]> {
  const token = process.env.HUBSPOT_PRIVATE_APP_TOKEN!;
  const adIdProp = process.env.HUBSPOT_AD_ID_PROPERTY || "utm_term";
  const qualifiedProp = process.env.HUBSPOT_QUALIFIED_PROPERTY || "calificado_postdemo";
  const qualifiedValue = process.env.HUBSPOT_QUALIFIED_VALUE || "Si";
  // ID interno del dealstage "NO SHOW" en tu pipeline (ya identificado en tu cuenta)
  const noShowStageId = process.env.HUBSPOT_NO_SHOW_DEAL_STAGE || "1393162821";

  const since = new Date();
  since.setDate(since.getDate() - daysBack);

  // 1. Contactos con ad de origen, creados en el rango de fechas
  const base: { contactId: string; adId: string; createdAt: string }[] = [];
  let after: string | undefined = undefined;

  do {
    const res: Response = await fetch(`${HUBSPOT_BASE}/crm/v3/objects/contacts/search`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({
        filterGroups: [
          {
            filters: [
              { propertyName: "createdate", operator: "GTE", value: since.getTime() },
              { propertyName: adIdProp, operator: "HAS_PROPERTY" },
            ],
          },
        ],
        properties: ["createdate", adIdProp],
        limit: 100,
        after,
      }),
    });

    if (!res.ok) {
      throw new Error(`HubSpot API error: ${res.status} ${await res.text()}`);
    }

    const data = await res.json();
    for (const c of data.results ?? []) {
      const p = c.properties ?? {};
      base.push({
        contactId: c.id,
        adId: p[adIdProp] ?? "(sin adId)",
        createdAt: p.createdate,
      });
    }
    after = data.paging?.next?.after;
  } while (after);

  const contactIds = base.map((b) => b.contactId);

  // 2. Meetings y deals asociados a esos contactos
  const [meetingAssoc, dealAssoc] = await Promise.all([
    batchReadAssociations("contacts", "meetings", contactIds, token),
    batchReadAssociations("contacts", "deals", contactIds, token),
  ]);

  const allMeetingIds = Array.from(new Set(Array.from(meetingAssoc.values()).flat()));
  const allDealIds = Array.from(new Set(Array.from(dealAssoc.values()).flat()));

  const [meetingProps, dealProps] = await Promise.all([
    batchReadObjects("meetings", allMeetingIds, ["hs_meeting_outcome"], token),
    batchReadObjects("deals", allDealIds, ["dealstage", qualifiedProp], token),
  ]);

  // 3. Combinar todo por contacto
  return base.map((b) => {
    const meetingIds = meetingAssoc.get(b.contactId) ?? [];
    const outcomes = meetingIds.map((id) => meetingProps.get(id)?.hs_meeting_outcome);

    const dealIds = dealAssoc.get(b.contactId) ?? [];
    const dealStages = dealIds.map((id) => dealProps.get(id)?.dealstage);
    const dealQualifiedValues = dealIds.map((id) => dealProps.get(id)?.[qualifiedProp]);

    const meetingBooked = meetingIds.length > 0;
    const noShow = outcomes.includes("NO_SHOW") || dealStages.includes(noShowStageId);
    const qualified = dealQualifiedValues.some((v) => v === qualifiedValue);

    return {
      contactId: b.contactId,
      adId: b.adId,
      createdAt: b.createdAt,
      meetingBooked,
      noShow,
      qualified,
    };
  });
}
