// ── F16.46 — Edge Function "percorso" (sql/124) ─────────────────────────────────────────
// Km e minuti del percorso stradale più veloce (solo andata) da una base alla sede del
// cliente. La chiama il sito con il login dell'utente (finestra «📍 Dati della sede», js/147);
// il sito salva poi con salva_dati_sede. Logica e richieste in percorso.ts.
//
// NESSUNA CHIAVE IN QUESTO FILE: tutto dai segreti della funzione (vedi LEGGIMI.md):
//   PERCORSO_SERVIZIO   openrouteservice (predefinito, gratuito) | google
//   ORS_API_KEY         chiave di OpenRouteService (con PERCORSO_SERVIZIO=openrouteservice)
//   GOOGLE_ROUTES_API_KEY  chiave di Google Routes (con PERCORSO_SERVIZIO=google)
//   PERCORSO_PARTENZA   facoltativo: indirizzo della sede centrale se Impostazioni è vuoto
//   SITO_ORIGINE        facoltativo: indirizzo del sito per il CORS (es. https://utente.github.io)
//   SUPABASE_URL e SUPABASE_ANON_KEY li mette Supabase da solo.
// Si pubblica con:  supabase functions deploy percorso
// (con il controllo del JWT acceso: senza login non arriva nemmeno qui).
import { gestisci } from "./percorso.ts";

const env = (k: string) => (Deno.env.get(k) || "").trim();

Deno.serve((req: Request) => gestisci(req, { fetch, env }));
