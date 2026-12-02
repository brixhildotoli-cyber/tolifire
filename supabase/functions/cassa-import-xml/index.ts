// ── CA.7, CA.8 — Edge Function "cassa-import-xml" (sql/306) ───────────────────────────
// Riceve file XML, .p7m (o ZIP) di fatture elettroniche dei fornitori, li legge e li passa al
// database, che è l'unico a scrivere. La chiamano solo i collegamenti del server, con
// l'header x-toli-segreto. DUE chiavi diverse: il canale dipende dalla chiave, non da quello
// che c'è scritto nella richiesta.
//   chiave del flusso  → canale "aruba": può creare fatture
//   chiave delle copie → canale "email", "pec" o "pec_sdi": collega e basta, mai fatture nuove
//
//   POST {"file":[{"nome":"x.xml","base64":"..."}],
//         "ricezioni":{"x.xml":{"data":"2027-02-25","fonte":"..."}},   (facoltativo; per i file
//                      di uno ZIP la chiave è "nome.zip/percorso dentro l'archivio")
//         "canale":"email"}                                            (solo con la chiave copie)
//   200 {"esiti":[{"nome","esito","motivo","nuove"}],"nuove":N}; 502 se un file va ritentato.
//
// NESSUNA CHIAVE IN QUESTO FILE: CASSA_IMPORT_SEGRETO_FLUSSO e CASSA_IMPORT_SEGRETO_COPIE (almeno
// 32 caratteri, diverse) dai segreti della funzione; senza, risponde 503 e non fa niente.
// Nei log non si scrive niente. Pubblicazione: vedi LEGGIMI.md.
import { ErroreDb, type FileRicevuto, impronta, importaFile, MAX_FILE, type Ricezione, type Rpc } from "./importa.ts";

const MAX_RICHIESTA = 8 * 1024 * 1024;
const env = (k: string) => (Deno.env.get(k) || "").trim();

function risposta(stato: number, dati: unknown): Response {
  return new Response(JSON.stringify(dati), { status: stato, headers: { "Content-Type": "application/json" } });
}
const impr = (s: string) => impronta(new TextEncoder().encode(s));

const rpc: Rpc = async (funzione, p) => {
  const chiave = env("SUPABASE_SERVICE_ROLE_KEY");
  const r = await fetch(env("SUPABASE_URL") + "/rest/v1/rpc/" + funzione, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: chiave, Authorization: "Bearer " + chiave },
    body: JSON.stringify({ p }),
    signal: AbortSignal.timeout(20000),
  });
  const dati = await r.json().catch(() => ({}));
  if (!r.ok) throw new ErroreDb(String(dati?.code ?? "rete"), dati?.code === "P0002" ? String(dati?.message ?? "") : "");
  return dati;
};

async function corpoLimitato(req: Request): Promise<string | null> {
  if (Number(req.headers.get("content-length") || 0) > MAX_RICHIESTA || !req.body) return null;
  const pezzi: Uint8Array[] = [];
  let n = 0;
  const lettore = req.body.getReader();
  for (;;) {
    const { done, value } = await lettore.read();
    if (done) break;
    if ((n += value.length) > MAX_RICHIESTA) { await lettore.cancel(); return null; }
    pezzi.push(value);
  }
  return await new Blob(pezzi as BlobPart[]).text();
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return risposta(405, { errore: "Solo POST" });
  const flusso = env("CASSA_IMPORT_SEGRETO_FLUSSO"), copie = env("CASSA_IMPORT_SEGRETO_COPIE");
  if (flusso.length < 32 || copie.length < 32 || flusso === copie) return risposta(503, { errore: "Funzione non configurata" });
  // confronto sulle impronte: il tempo non dipende dalla chiave
  const data = await impr(req.headers.get("x-toli-segreto") || "");
  const daFlusso = data === (await impr(flusso)), daCopie = data === (await impr(copie));
  if (!daFlusso && !daCopie) return risposta(401, { errore: "Chiave non valida" });

  const testo = await corpoLimitato(req).catch(() => null);
  if (testo === null) return risposta(413, { errore: "Richiesta vuota o troppo grande" });
  let canale: string;
  const file: FileRicevuto[] = [];
  const ricezioni: Record<string, Ricezione> = Object.create(null);
  try {
    const c = JSON.parse(testo);
    canale = daFlusso ? "aruba" : String(c.canale);
    if (daFlusso ? c.canale !== undefined && c.canale !== "aruba" : !["email", "pec", "pec_sdi"].includes(canale)) return risposta(403, { errore: "Canale non ammesso con questa chiave" });
    if (!Array.isArray(c.file) || c.file.length === 0 || c.file.length > MAX_FILE) return risposta(400, { errore: "Da 1 a " + MAX_FILE + " file per volta" });
    if (new Set(c.file.map((f: { nome: unknown }) => f?.nome)).size !== c.file.length) return risposta(400, { errore: "Due file con lo stesso nome nella stessa richiesta" });
    for (const f of c.file) {
      if (typeof f?.nome !== "string" || typeof f?.base64 !== "string") throw new Error();
      const b = atob(f.base64);
      const bytes = new Uint8Array(b.length);
      for (let n = 0; n < b.length; n++) bytes[n] = b.charCodeAt(n);
      file.push({ nome: f.nome, bytes });
    }
    for (const [nome, r] of Object.entries((c.ricezioni ?? {}) as Record<string, Ricezione>)) {
      if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(r?.data)) || typeof r?.fonte !== "string" || !r.fonte.trim()) throw new Error();
      ricezioni[nome] = { data: r.data, fonte: r.fonte.trim().slice(0, 200) };
    }
  } catch {
    return risposta(400, { errore: "Richiesta non valida" });
  }
  const esiti = await importaFile(file, canale, ricezioni, rpc);
  return risposta(esiti.some((e) => e.esito === "errore") ? 502 : 200, { esiti, nuove: esiti.reduce((s, e) => s + e.nuove, 0) });
});
