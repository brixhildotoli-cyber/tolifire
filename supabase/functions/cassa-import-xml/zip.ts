// Lettore ZIP minimo: solo memoria, niente file scritti, limiti su numero e dimensione vera
// dei dati espansi (non quella dichiarata), nessun percorso strano, CRC controllato.
import { ErroreFile } from "./errore.ts";

export const MAX_VOCI = 200;
const FETTA = 8 * 1024;                // dati compressi dati al decompressore un pezzo alla volta
export type Voce = { nome: string; salta: boolean; errore: ErroreFile | null; metodo: number; crc: number; compressi: number; espansi: number; inizio: number };

const rotto = () => new ErroreFile("zip_rotto", "Archivio ZIP non leggibile");
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function sembraZip(b: Uint8Array): boolean {
  return b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && ((b[2] === 3 && b[3] === 4) || (b[2] === 5 && b[3] === 6));
}

export function indiceZip(b: Uint8Array): Voce[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let e = -1;
  for (let p = b.length - 22; p >= 0 && p >= b.length - 22 - 65535; p--) {
    if (v.getUint32(p, true) === 0x06054b50 && p + 22 + v.getUint16(p + 20, true) === b.length) { e = p; break; }
  }
  if (e < 0) throw rotto();
  const numero = v.getUint16(e + 10, true);
  const dim = v.getUint32(e + 12, true);
  const centrale = v.getUint32(e + 16, true);
  if (v.getUint16(e + 4, true) !== 0 || v.getUint16(e + 6, true) !== 0 || v.getUint16(e + 8, true) !== numero || centrale + dim !== e) throw rotto();
  if (numero > MAX_VOCI) throw new ErroreFile("troppi_file", "Archivio ZIP con troppi file");
  const voci: Voce[] = [];
  const usati: [number, number][] = [];
  let p = centrale;
  for (let n = 0; n < numero; n++) {
    if (p + 46 > e || v.getUint32(p, true) !== 0x02014b50) throw rotto();
    const flag = v.getUint16(p + 8, true), metodo = v.getUint16(p + 10, true);
    const compressi = v.getUint32(p + 20, true), espansi = v.getUint32(p + 24, true);
    const ln = v.getUint16(p + 28, true), lx = v.getUint16(p + 30, true), lc = v.getUint16(p + 32, true);
    const attributi = v.getUint32(p + 38, true), locale = v.getUint32(p + 42, true);
    if (p + 46 + ln + lx + lc > e || locale + 30 > centrale || v.getUint32(locale, true) !== 0x04034b50) throw rotto();
    const nome = new TextDecoder("utf-8").decode(b.subarray(p + 46, p + 46 + ln));
    const inizio = locale + 30 + v.getUint16(locale + 26, true) + v.getUint16(locale + 28, true);
    if (inizio + compressi > centrale) throw rotto();
    usati.push([locale, inizio + compressi]);
    let errore: ErroreFile | null = null;
    // deno-lint-ignore no-control-regex
    if (/[\u0000-\u001f\\:]/.test(nome) || nome.startsWith("/") || nome.split("/").includes("..")) errore = new ErroreFile("percorso", "Nome del file nell'archivio non ammesso");
    else if (((attributi >>> 16) & 0xf000) === 0xa000) errore = new ErroreFile("collegamento", "Collegamento dentro l'archivio: non ammesso");
    else if (flag & 1) errore = new ErroreFile("protetto", "File protetto da password");
    else if (metodo !== 0 && metodo !== 8) errore = new ErroreFile("compressione", "Compressione non gestita");
    voci.push({ nome, salta: (nome.endsWith("/") && espansi === 0) || /(^|\/)(__MACOSX\/|\._[^/]*$)/.test(nome), errore, metodo, crc: v.getUint32(p + 16, true), compressi, espansi, inizio });
    p += 46 + ln + lx + lc;
  }
  if (p !== e) throw rotto();
  usati.sort((x, y) => x[0] - y[0]);
  for (let n = 1; n < usati.length; n++) if (usati[n][0] < usati[n - 1][1]) throw rotto();      // pezzi sovrapposti
  return voci;
}

export async function estraiVoce(b: Uint8Array, voce: Voce, max: number, conta: (byteEspansi: number) => void = () => {}): Promise<Uint8Array> {
  // conta riceve i byte davvero usciti dal decompressore, anche quelli di una bomba poi scartata
  const grande = () => new ErroreFile("troppo_grande", "File troppo grande nell'archivio");
  if (voce.espansi > max) throw grande();
  const dati = b.subarray(voce.inizio, voce.inizio + voce.compressi);
  let esito: Uint8Array;
  if (voce.metodo === 0) {
    esito = dati;
    conta(dati.length);
  } else {
    const pezzi: Uint8Array[] = [];
    let totale = 0;
    // Deno espande tutto il pezzo che riceve prima di rispondere: gli si danno fette piccole, e la
    // fetta dopo parte solo quando quella prima è stata letta e contata (al massimo circa 8 MB a fetta).
    const d = new DecompressionStream("deflate-raw");
    const scrittore = d.writable.getWriter(), lettore = d.readable.getReader();
    let ferma = false;
    const scrivi = (async () => {
      for (let o = 0; o < dati.length && !ferma; o += FETTA) {
        await scrittore.ready;
        if (ferma) return;
        await scrittore.write(dati.slice(o, o + FETTA));
      }
      if (!ferma) await scrittore.close();
    })();
    scrivi.catch(() => {});                // l'errore arriva anche al lettore, o si vede dopo
    try {
      for (;;) {
        const { done, value } = await lettore.read();
        if (done) break;
        totale += value.length;
        conta(value.length);
        if (totale > voce.espansi) throw rotto();      // più di quanto dichiarato: bomba
        pezzi.push(value);
      }
      await scrivi;
    } catch (x) {
      ferma = true;
      await lettore.cancel().catch(() => {});
      throw x instanceof ErroreFile ? x : rotto();
    }
    esito = new Uint8Array(totale);
    let o = 0;
    for (const q of pezzi) { esito.set(q, o); o += q.length; }
  }
  if (esito.length !== voce.espansi) throw rotto();
  let c = 0xffffffff;
  for (let n = 0; n < esito.length; n++) c = CRC[(c ^ esito[n]) & 0xff] ^ (c >>> 8);
  if (((c ^ 0xffffffff) >>> 0) !== voce.crc) throw rotto();
  return esito;
}
