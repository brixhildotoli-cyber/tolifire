// ── F16.46 — Edge Function "percorso": logica (senza Deno, provabile con node) ──────────
// Km e minuti del percorso stradale PIÙ VELOCE (mai linea d'aria) da una base di partenza a
// una sede del cliente, SOLO ANDATA. La chiama il sito (finestra «📍 Dati della sede», js/147)
// con il login dell'utente; il sito poi salva km e minuti con salva_dati_sede (sql/124), così
// preventivi e buoni funzionano anche a servizio spento.
//
//   POST {"sede_id":"<uuid>","base_id":"<uuid>"|null}
//   200 {"km":152.4,"durata_min":118,"provvisoria":false,"servizio":"openrouteservice",
//        "partenza":"...","arrivo":"...","link":"https://www.google.com/maps/dir/?api=1&..."}
//   401 senza login, 403 ruolo non ammesso, 404 sede o base non trovata (o non visibile),
//   503 servizio non configurato (il sito passa al ripiego manuale), 502 servizio in errore.
//
// Ruoli ammessi: segreteria, commerciale, titolare, rappresentante (ruolo_corrente di sql/07,
// letto CON IL TOKEN DELL'UTENTE: l'informatico risulta titolare). Sede e base si leggono con
// il token dell'utente: valgono le policy (il rappresentante solo le sedi dei suoi clienti).
// NESSUNA CHIAVE QUI: ORS_API_KEY o GOOGLE_ROUTES_API_KEY dai segreti della funzione.
// Niente nei log (indirizzi dei clienti).

export type Dipendenze = {
  fetch: typeof fetch;
  env: (chiave: string) => string;
};

export const RUOLI_PERCORSO = ["segreteria", "commerciale", "titolare", "rappresentante"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Livelli del geocoder di OpenRouteService che vogliono dire "trovato solo il comune o la zona"
const LIVELLI_PROVVISORI = ["locality", "localadmin", "county", "macrocounty", "region", "macroregion",
  "country", "postalcode", "neighbourhood", "borough", "coarse"];
const ATTESA_MS = 10000;

function cors(d: Dipendenze): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": d.env("SITO_ORIGINE") || "*",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
}

function risposta(d: Dipendenze, stato: number, dati: unknown): Response {
  return new Response(JSON.stringify(dati), {
    status: stato,
    headers: Object.assign({ "Content-Type": "application/json" }, cors(d)),
  });
}

export function testoIndirizzo(r: Record<string, unknown> | null): string {
  if (!r) return "";
  const via = [r.via, r.civico].filter((x) => x && String(x).trim()).join(" ");
  const ind = String(r.indirizzo || via || "").trim();
  const citta = [r.cap, r.citta, r.provincia].filter((x) => x && String(x).trim()).join(" ");
  return [ind, citta].filter(Boolean).join(", ").replace(/\s+/g, " ").trim();
}

export function linkPercorso(partenza: string, arrivo: string): string {
  return "https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=" + encodeURIComponent(partenza) +
    "&destination=" + encodeURIComponent(arrivo);
}

async function rest(d: Dipendenze, token: string, percorso: string, corpo?: unknown): Promise<any> {
  const r = await d.fetch(d.env("SUPABASE_URL") + "/rest/v1/" + percorso, {
    method: corpo === undefined ? "GET" : "POST",
    headers: {
      apikey: d.env("SUPABASE_ANON_KEY"),
      Authorization: "Bearer " + token,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
    signal: AbortSignal.timeout(ATTESA_MS),
  });
  const testo = await r.text();
  if (!r.ok) {
    const e = new Error("rest " + r.status) as Error & { stato?: number };
    e.stato = r.status;
    throw e;
  }
  return testo ? JSON.parse(testo) : null;
}

type Punto = { lon: number; lat: number; livello: string };

async function geocodificaOrs(d: Dipendenze, chiave: string, testo: string): Promise<Punto | null> {
  const url = "https://api.openrouteservice.org/geocode/search?boundary.country=IT&size=1&text=" +
    encodeURIComponent(testo);
  const r = await d.fetch(url, { headers: { Authorization: chiave, Accept: "application/json" }, signal: AbortSignal.timeout(ATTESA_MS) });
  if (!r.ok) throw new Error("geocode " + r.status);
  const j = await r.json();
  const f = j && Array.isArray(j.features) ? j.features[0] : null;
  if (!f || !f.geometry || !Array.isArray(f.geometry.coordinates)) return null;
  const p = f.properties || {};
  const livello = String(p.layer || "");
  return { lon: Number(f.geometry.coordinates[0]), lat: Number(f.geometry.coordinates[1]), livello };
}

async function percorsoOrs(d: Dipendenze, chiave: string, partenza: string, arrivo: string, viaPresente: boolean) {
  const a = await geocodificaOrs(d, chiave, partenza);
  if (!a) return { errore: 404, testo: "Base di partenza non trovata sulle mappe: controlla il suo indirizzo" };
  const b = await geocodificaOrs(d, chiave, arrivo);
  if (!b) return { errore: 404, testo: "Sede non trovata sulle mappe: scrivi i km a mano" };
  const r = await d.fetch("https://api.openrouteservice.org/v2/directions/driving-car", {
    method: "POST",
    headers: { Authorization: chiave, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ coordinates: [[a.lon, a.lat], [b.lon, b.lat]], preference: "fastest", units: "km" }),
    signal: AbortSignal.timeout(ATTESA_MS),
  });
  if (!r.ok) throw new Error("directions " + r.status);
  const j = await r.json();
  const s = j && j.routes && j.routes[0] && j.routes[0].summary;
  if (!s || !isFinite(Number(s.distance))) return { errore: 404, testo: "Nessun percorso stradale trovato: scrivi i km a mano" };
  return {
    km: Math.round(Number(s.distance) * 10) / 10,
    durata_min: Math.ceil(Number(s.duration || 0) / 60),
    provvisoria: !viaPresente || LIVELLI_PROVVISORI.includes(b.livello),
  };
}

async function percorsoGoogle(d: Dipendenze, chiave: string, partenza: string, arrivo: string, viaPresente: boolean) {
  const r = await d.fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": chiave,
      "X-Goog-FieldMask": "routes.distanceMeters,routes.duration",
    },
    body: JSON.stringify({
      origin: { address: partenza },
      destination: { address: arrivo },
      travelMode: "DRIVE",
      routingPreference: "TRAFFIC_UNAWARE",
      languageCode: "it",
      regionCode: "IT",
    }),
    signal: AbortSignal.timeout(ATTESA_MS),
  });
  if (!r.ok) throw new Error("routes " + r.status);
  const j = await r.json();
  const p = j && j.routes && j.routes[0];
  if (!p || !isFinite(Number(p.distanceMeters))) return { errore: 404, testo: "Nessun percorso stradale trovato: scrivi i km a mano" };
  return {
    km: Math.round(Number(p.distanceMeters) / 100) / 10,
    durata_min: Math.ceil(Number(String(p.duration || "0s").replace(/s$/, "")) / 60),
    // Google non dice se ha trovato solo il comune: senza via la sede è provvisoria
    provvisoria: !viaPresente,
  };
}

export async function gestisci(req: Request, d: Dipendenze): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(d) });
  if (req.method !== "POST") return risposta(d, 405, { errore: "Solo POST" });
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token || !d.env("SUPABASE_URL") || !d.env("SUPABASE_ANON_KEY")) return risposta(d, 401, { errore: "Serve il login" });

  // 1. ruolo (con il token dell'utente)
  let ruolo: string | null = null;
  try {
    ruolo = await rest(d, token, "rpc/ruolo_corrente", {});
  } catch (e) {
    const stato = (e as { stato?: number }).stato;
    return risposta(d, stato === 401 ? 401 : 403, { errore: stato === 401 ? "Serve il login" : "Operazione non consentita per il tuo ruolo" });
  }
  if (!ruolo || !RUOLI_PERCORSO.includes(String(ruolo))) {
    return risposta(d, 403, { errore: "Operazione non consentita per il tuo ruolo" });
  }

  // 2. richiesta
  let sedeId = "", baseId = "";
  try {
    const c = await req.json();
    sedeId = String(c?.sede_id || "");
    baseId = c?.base_id ? String(c.base_id) : "";
  } catch {
    return risposta(d, 400, { errore: "Richiesta non valida" });
  }
  if (!UUID.test(sedeId) || (baseId && !UUID.test(baseId))) return risposta(d, 400, { errore: "Sede o base non valida" });

  // 3. servizio configurato?
  const servizio = (d.env("PERCORSO_SERVIZIO") || "openrouteservice").toLowerCase();
  const chiave = servizio === "google" ? d.env("GOOGLE_ROUTES_API_KEY") : d.env("ORS_API_KEY");
  if (!["openrouteservice", "google"].includes(servizio) || !chiave) {
    return risposta(d, 503, { errore: "Servizio di mappe non configurato: scrivi i km a mano", ripiego: true });
  }

  try {
    // 4. sede e partenza (con le policy dell'utente)
    const sedi = await rest(d, token, "sedi_cliente?select=id,via,civico,cap,citta,provincia&id=eq." + sedeId);
    const sede = Array.isArray(sedi) ? sedi[0] : null;
    if (!sede) return risposta(d, 404, { errore: "Sede non trovata" });
    const arrivo = testoIndirizzo(sede);
    if (!sede.citta) return risposta(d, 400, { errore: "La sede non ha la città: completala prima" });
    let partenza = "";
    if (baseId) {
      const basi = await rest(d, token, "basi_operative?select=id,nome,indirizzo,citta&id=eq." + baseId);
      const base = Array.isArray(basi) ? basi[0] : null;
      if (!base) return risposta(d, 404, { errore: "Base di partenza non trovata" });
      partenza = testoIndirizzo(base);
    } else {
      const imp = await rest(d, token, "impostazioni?select=indirizzo,cap,citta&id=eq.1").catch(() => null);
      partenza = testoIndirizzo(Array.isArray(imp) ? imp[0] : null) || d.env("PERCORSO_PARTENZA");
    }
    if (!partenza) return risposta(d, 503, { errore: "Indirizzo di partenza non configurato (Impostazioni dell'azienda)", ripiego: true });

    // 5. percorso
    const viaPresente = !!String(sede.via || "").trim();
    const esito = servizio === "google"
      ? await percorsoGoogle(d, chiave, partenza, arrivo, viaPresente)
      : await percorsoOrs(d, chiave, partenza, arrivo, viaPresente);
    if ("errore" in esito) return risposta(d, esito.errore as number, { errore: esito.testo, ripiego: true });
    return risposta(d, 200, Object.assign(esito, {
      servizio, partenza, arrivo, link: linkPercorso(partenza, arrivo),
    }));
  } catch {
    // niente dettagli: possono contenere l'indirizzo o la risposta del servizio
    return risposta(d, 502, { errore: "Servizio di mappe non raggiungibile: scrivi i km a mano", ripiego: true });
  }
}
