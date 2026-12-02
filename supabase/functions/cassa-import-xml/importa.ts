// Importa i file ricevuti: ogni file è una chiamata al database (una transazione), quindi un
// file scartato non ferma gli altri. Nessun dato delle fatture nella risposta né nei log.
import { ErroreFile } from "./errore.ts";
import { leggiFattura } from "./fattura.ts";
import { estraiP7m } from "./p7m.ts";
import { estraiVoce, indiceZip, sembraZip, type Voce } from "./zip.ts";

// 2 secondi di CPU a richiesta: la lettura costa circa 100 ms per MB
export const MAX_FILE = 50;
export const MAX_ESPANSI = 10 * 1024 * 1024;
const MAX_SINGOLO = 5 * 1024 * 1024;

export type Ricezione = { data: string; fonte: string };
export type FileRicevuto = { nome: string; bytes: Uint8Array };
export type Rpc = (funzione: string, p: unknown) => Promise<Record<string, unknown>>;
export class ErroreDb extends Error {
  codice: string;                        // SQLSTATE
  constructor(codice: string, messaggio: string) { super(messaggio); this.codice = codice; }
}
export type Esito = { nome: string; esito: string; motivo: string | null; nuove: number };

export async function impronta(b: Uint8Array): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", b.slice()))].map((x) => x.toString(16).padStart(2, "0")).join("");
}
// deno-lint-ignore no-control-regex
const nomePulito = (n: string) => n.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, "").slice(-200) || "senza nome";
// errori del database che dipendono dal contenuto del file: si scarta il file; gli altri si ritentano
const CONTENUTO = /^(22|23)/;

export async function importaFile(file: FileRicevuto[], canale: string, ricezioni: Record<string, Ricezione>, rpc: Rpc): Promise<Esito[]> {
  const esiti: Esito[] = [];
  let espansi = 0;

  async function scarta(nome: string, sha: string, dimensione: number, e: ErroreFile) {
    try {
      const r = await rpc("fatture_xml_scarta", { sha256: sha, nome_file: nome, dimensione, canale, codice: e.codice, motivo: e.message });
      esiti.push({ nome, esito: String(r.esito), motivo: e.message, nuove: 0 });
    } catch {
      esiti.push({ nome, esito: "errore", motivo: "Il database non ha risposto: riprova", nuove: 0 });
    }
  }

  const daDividere = (nome: string) => esiti.push({ nome, esito: "errore", motivo: "Troppi dati in una richiesta: rimanda questo file da solo", nuove: 0 });

  async function unFile(nomeVero: string, bytes: Uint8Array, chiaveRicezione: string | null) {
    const nome = nomePulito(nomeVero);
    const sha = await impronta(bytes);
    try {
      // il .p7m si apre (la firma non si verifica); l'impronta nel registro è quella del file arrivato
      const p7m = /\.p7m$/i.test(nome);
      const contenuto = p7m ? await estraiP7m(bytes) : bytes;
      if (/\.zip$/i.test(nome) || sembraZip(contenuto)) throw new ErroreFile("zip_annidato", "Archivio dentro un archivio: non ammesso");
      if (!p7m && !/\.xml$/i.test(nome)) throw new ErroreFile("non_xml", "Non è un file XML");
      const f = leggiFattura(contenuto);
      const r = await rpc("importa_fattura_fornitore", {
        sha256: sha, nome_file: nome, dimensione: bytes.length, canale,
        ricezione: chiaveRicezione !== null && Object.hasOwn(ricezioni, chiaveRicezione) ? ricezioni[chiaveRicezione] : null, ...f,
      });
      esiti.push({ nome, esito: String(r.esito), motivo: (r.motivo as string) ?? null, nuove: Number(r.nuove) || 0 });
    } catch (x) {
      if (x instanceof ErroreFile) await scarta(nome, sha, bytes.length, x);
      else if (x instanceof ErroreDb && CONTENUTO.test(x.codice)) await scarta(nome, sha, bytes.length, new ErroreFile("rifiutato", "Dati non accettati dal database (codice " + x.codice + ")"));
      else esiti.push({ nome, esito: "errore", motivo: x instanceof ErroreDb && x.codice === "P0002" ? x.message : "Il database non ha risposto: riprova", nuove: 0 });
    }
  }

  for (const f of file) {
    if (!sembraZip(f.bytes)) {
      if (espansi > 0 && espansi + f.bytes.length > MAX_ESPANSI) { daDividere(nomePulito(f.nome)); continue; }
      espansi += f.bytes.length;
      await unFile(f.nome, f.bytes, f.nome);
      continue;
    }
    const shaZip = await impronta(f.bytes);
    const nomeZip = nomePulito(f.nome);
    let voci: Voce[];
    try {
      voci = indiceZip(f.bytes);
      voci = voci.filter((v) => !v.salta);
      if (!voci.length) throw new ErroreFile("zip_vuoto", "Archivio ZIP vuoto");
    } catch (x) {
      await scarta(nomeZip, shaZip, f.bytes.length, x instanceof ErroreFile ? x : new ErroreFile("zip_rotto", "Archivio ZIP non leggibile"));
      continue;
    }
    // i file oltre 5 MB si scartano senza espanderli: non contano
    const daEspandere = voci.reduce((s, v) => s + (v.errore || v.espansi > MAX_SINGOLO ? 0 : v.espansi), 0);
    if (daEspandere > MAX_ESPANSI) {
      await scarta(nomeZip, shaZip, f.bytes.length, new ErroreFile("lotto_grande", "Archivio con più di 10 MB di file: dividerlo in più invii"));
      continue;
    }
    if (espansi > 0 && espansi + daEspandere > MAX_ESPANSI) { daDividere(nomeZip); continue; }
    for (let n = 0; n < voci.length; n++) {
      const v = voci[n];
      if (espansi > MAX_ESPANSI) {      // succede solo con file che si espandono oltre il dichiarato
        await scarta(nomeZip, shaZip, f.bytes.length, new ErroreFile("bomba", "Archivio con file che si espandono oltre il dichiarato: il resto non è stato aperto"));
        break;
      }
      try {
        if (v.errore) throw v.errore;
        if (v.espansi > MAX_SINGOLO) throw new ErroreFile("troppo_grande", "File più grande di 5 MB");
        // due voci con lo stesso percorso: la data di ricezione sarebbe ambigua, resta vuota
        const unico = voci.filter((x) => x.nome === v.nome).length === 1;
        await unFile(v.nome, await estraiVoce(f.bytes, v, MAX_SINGOLO, (n) => { espansi += n; }), unico ? f.nome + "/" + v.nome : null);
      } catch (x) {
        // il contenuto non si può leggere: l'impronta è quella dell'archivio e della posizione
        const sha = await impronta(new TextEncoder().encode(shaZip + "#" + n));
        await scarta(nomePulito(v.nome), sha, 0, x instanceof ErroreFile ? x : new ErroreFile("zip_rotto", "Archivio ZIP non leggibile"));
      }
    }
  }
  return esiti;
}
