// Importa i file ricevuti: ogni file è una chiamata al database (una transazione), quindi un
// file scartato non ferma gli altri. Nessun dato delle fatture nella risposta né nei log.
import { ErroreFile } from "./errore.ts";
import { leggiFattura } from "./fattura.ts";
import { estraiVoce, indiceZip, sembraZip } from "./zip.ts";

export const MAX_FILE = 200;
export const MAX_ESPANSI = 40 * 1024 * 1024;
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

  async function unFile(nomeVero: string, bytes: Uint8Array) {
    const nome = nomePulito(nomeVero);
    const sha = await impronta(bytes);
    try {
      if (/\.p7m$/i.test(nome)) throw new ErroreFile("firmato_p7m", "File firmato .p7m: non ancora letto");
      if (/\.zip$/i.test(nome) || sembraZip(bytes)) throw new ErroreFile("zip_annidato", "Archivio dentro un archivio: non ammesso");
      if (!/\.xml$/i.test(nome)) throw new ErroreFile("non_xml", "Non è un file XML");
      const f = leggiFattura(bytes);
      const r = await rpc("importa_fattura_fornitore", {
        sha256: sha, nome_file: nome, dimensione: bytes.length, canale,
        ricezione: Object.hasOwn(ricezioni, nomeVero) ? ricezioni[nomeVero] : null, ...f,
      });
      esiti.push({ nome, esito: String(r.esito), motivo: (r.motivo as string) ?? null, nuove: Number(r.nuove) || 0 });
    } catch (x) {
      if (x instanceof ErroreFile) await scarta(nome, sha, bytes.length, x);
      else if (x instanceof ErroreDb && CONTENUTO.test(x.codice)) await scarta(nome, sha, bytes.length, new ErroreFile("rifiutato", "Dati non accettati dal database (codice " + x.codice + ")"));
      else esiti.push({ nome, esito: "errore", motivo: x instanceof ErroreDb && x.codice === "P0002" ? x.message : "Il database non ha risposto: riprova", nuove: 0 });
    }
  }

  for (const f of file) {
    if (!sembraZip(f.bytes)) { await unFile(f.nome, f.bytes); continue; }
    const shaZip = await impronta(f.bytes);
    const nomeZip = nomePulito(f.nome);
    let voci;
    try {
      voci = indiceZip(f.bytes);
      if (!voci.some((v) => !v.salta)) throw new ErroreFile("zip_vuoto", "Archivio ZIP vuoto");
    } catch (x) {
      await scarta(nomeZip, shaZip, f.bytes.length, x instanceof ErroreFile ? x : new ErroreFile("zip_rotto", "Archivio ZIP non leggibile"));
      continue;
    }
    for (let n = 0; n < voci.length; n++) {
      const v = voci[n];
      if (v.salta) continue;
      try {
        if (v.errore) throw v.errore;
        if (v.espansi > MAX_SINGOLO) throw new ErroreFile("troppo_grande", "File più grande di 5 MB");
        if ((espansi += v.espansi) > MAX_ESPANSI) throw new ErroreFile("troppo_grande", "Archivio troppo grande una volta espanso");
        await unFile(v.nome, await estraiVoce(f.bytes, v, MAX_SINGOLO));
      } catch (x) {
        // il contenuto non si può leggere: l'impronta è quella dell'archivio e della posizione
        const sha = await impronta(new TextEncoder().encode(shaZip + "#" + n));
        await scarta(nomePulito(v.nome), sha, 0, x instanceof ErroreFile ? x : new ErroreFile("zip_rotto", "Archivio ZIP non leggibile"));
      }
    }
  }
  return esiti;
}
