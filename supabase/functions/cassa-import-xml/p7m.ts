// CA.8 — Contenuto di un .p7m (CMS SignedData, RFC 5652): DER, BER (lunghezze indefinite, contenuto a
// pezzi), base64 e PEM, anche una busta dentro l'altra. Lettore ASN.1 minimo, senza dipendenze.
// LA FIRMA NON SI VERIFICA: né firma, né certificati, né chi ha firmato. Si controlla solo che la
// busta sia intera e che il contenuto corrisponda all'impronta scritta nella busta, se c'è.
// Il contenuto estratto non è mai più lungo della busta: i limiti sui byte restano quelli del file.
import { ErroreFile } from "./errore.ts";
import { MAX_XML } from "./xml.ts";

const MAX_BUSTE = 3;
// Letture di elementi ASN.1 ammesse: poche, e in proporzione ai byte. Così il costo resta piccolo anche
// con tanti file ostili nella stessa richiesta (il contenuto a pezzi da 50 byte in su ci sta).
// Gli elementi a lunghezza indefinita già misurati si ricordano: ogni elemento si legge al massimo due volte.
const maxLetture = (byte: number) => 1000 + byte / 20;
const MAX_LIVELLI = 30;

const rotto = () => new ErroreFile("p7m_rotto", "File .p7m danneggiato o incompleto");
const oid = (esa: string) => new Uint8Array(esa.match(/../g)!.map((x) => parseInt(x, 16)));
const FIRMATO = oid("2a864886f70d010702"), CIFRATO = oid("2a864886f70d010703"), DATI = oid("2a864886f70d010701"), IMPRONTA = oid("2a864886f70d010904");
const ALGORITMI: [Uint8Array, string][] = [[oid("2b0e03021a"), "SHA-1"], [oid("608648016503040201"), "SHA-256"], [oid("608648016503040202"), "SHA-384"], [oid("608648016503040203"), "SHA-512"]];

const uguali = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, n) => x === b[n]);

// Elemento ASN.1: il contenuto va da "inizio" a "fine", il successivo comincia a "dopo"
type Elemento = { tag: number; inizio: number; fine: number; dopo: number };

class Lettore {
  b: Uint8Array;
  letti = 0;
  misurati = new Map<number, Elemento>();       // elementi a lunghezza indefinita, per posizione
  constructor(b: Uint8Array) { this.b = b; }

  leggi(p: number, limite: number, livello = 0): Elemento {
    if (++this.letti > maxLetture(this.b.length) || livello > MAX_LIVELLI) throw new ErroreFile("limiti", "File .p7m oltre i limiti");
    if (p + 2 > limite) throw rotto();
    const tag = this.b[p], corto = this.b[p + 1];
    if (tag === 0 || (tag & 0x1f) === 0x1f) throw rotto();
    let inizio = p + 2;
    if (corto === 0x80) {               // lunghezza indefinita: finisce con due byte a zero
      if (!(tag & 0x20)) throw rotto();
      const gia = this.misurati.get(p);
      if (gia) { if (gia.dopo > limite) throw rotto(); return gia; }
      let q = inizio;
      for (;;) {
        if (q + 2 > limite) throw rotto();
        if (this.b[q] === 0 && this.b[q + 1] === 0) {
          const e = { tag, inizio, fine: q, dopo: q + 2 };
          this.misurati.set(p, e);
          return e;
        }
        q = this.leggi(q, limite, livello + 1).dopo;
      }
    }
    let lunghezza = corto;
    if (corto > 0x80) {
      const quanti = corto & 0x7f;
      if (quanti > 4 || inizio + quanti > limite) throw rotto();
      lunghezza = 0;
      for (let n = 0; n < quanti; n++) lunghezza = lunghezza * 256 + this.b[inizio++];
    }
    if (lunghezza > limite - inizio) throw rotto();
    return { tag, inizio, fine: inizio + lunghezza, dopo: inizio + lunghezza };
  }

  figli(e: Elemento): Elemento[] {
    const v: Elemento[] = [];
    for (let p = e.inizio; p < e.fine;) { const f = this.leggi(p, e.fine); v.push(f); p = f.dopo; }
    return v;
  }

  byte(e: Elemento): Uint8Array { return this.b.subarray(e.inizio, e.fine); }

  // OCTET STRING intera, o a pezzi (anche pezzi di pezzi)
  ottetti(e: Elemento, pezzi: Uint8Array[] = [], livello = 0): Uint8Array[] {
    if (livello > MAX_LIVELLI) throw new ErroreFile("limiti", "File .p7m oltre i limiti");
    if (e.tag === 0x04) pezzi.push(this.byte(e));
    else if (e.tag === 0x24) for (const f of this.figli(e)) this.ottetti(f, pezzi, livello + 1);
    else throw rotto();
    return pezzi;
  }
}

function unisci(pezzi: Uint8Array[]): Uint8Array {
  if (pezzi.length === 1) return pezzi[0];
  const r = new Uint8Array(pezzi.reduce((s, x) => s + x.length, 0));
  let o = 0;
  for (const x of pezzi) { r.set(x, o); o += x.length; }
  return r;
}

// DER/BER (30 8x) oppure testo: PEM o base64 (sempre "MI", è lo stesso 30 8x)
function forma(b: Uint8Array): "binario" | "testo" | null {
  if (b[0] === 0x30 && b[1] >= 0x80) return "binario";
  const t = new TextDecoder("latin1").decode(b.subarray(0, 200)).replace(/^ï»¿/, "").trimStart();
  return /^(-----BEGIN |MI[A-T][A-Za-z0-9+/]{5})/.test(t) ? "testo" : null;
}

function daTesto(b: Uint8Array): Uint8Array {
  let t = new TextDecoder("latin1").decode(b).replace(/^ï»¿/, "").trim();
  if (t.startsWith("-----")) {
    const m = /^-----BEGIN (PKCS7|CMS)-----/.exec(t);
    const coda = m && "-----END " + m[1] + "-----";
    if (!m || !t.endsWith(coda!)) throw rotto();
    t = t.slice(m[0].length, -coda!.length);
  }
  let s: string;
  try { s = atob(t); } catch { throw rotto(); }
  const r = new Uint8Array(s.length);
  for (let n = 0; n < s.length; n++) r[n] = s.charCodeAt(n);
  return r;
}

async function apri(b: Uint8Array): Promise<Uint8Array> {
  const l = new Lettore(b);
  const solo = (e: Elemento): Elemento => {
    const v = l.figli(e);
    if (v.length !== 1) throw rotto();
    return v[0];
  };
  const busta = l.leggi(0, b.length);
  if (busta.tag !== 0x30) throw rotto();
  // dopo la busta solo a capo e byte a zero (succede con i file passati dalla posta); altro = danneggiato
  for (let p = busta.dopo; p < b.length; p++) if (b[p] !== 0x00 && b[p] !== 0x0a && b[p] !== 0x0d) throw rotto();
  const [tipo, involucro, ...altro] = l.figli(busta);
  if (tipo?.tag !== 0x06) throw rotto();
  if (uguali(l.byte(tipo), CIFRATO)) throw new ErroreFile("p7m_cifrato", "File .p7m cifrato: non si può leggere");
  if (!uguali(l.byte(tipo), FIRMATO)) throw new ErroreFile("p7m_tipo", "File .p7m che non è un documento firmato");
  if (involucro?.tag !== 0xa0 || altro.length) throw rotto();
  const dati = solo(involucro);
  if (dati.tag !== 0x30) throw rotto();

  const [versione, algoritmi, dentro, ...resto] = l.figli(dati);
  if (versione?.tag !== 0x02 || versione.fine - versione.inizio !== 1 || algoritmi?.tag !== 0x31 || dentro?.tag !== 0x30) throw rotto();
  if (resto[0]?.tag === 0xa0) resto.shift();       // certificati
  if (resto[0]?.tag === 0xa1) resto.shift();       // revoche
  if (resto.length !== 1 || resto[0].tag !== 0x31) throw rotto();
  const firmatari = l.figli(resto[0]);
  if (!firmatari.length) throw new ErroreFile("p7m_tipo", "File .p7m che non è un documento firmato");

  const [tipoDentro, contenuto, ...extra] = l.figli(dentro);
  if (tipoDentro?.tag !== 0x06 || extra.length) throw rotto();
  if (!contenuto) throw new ErroreFile("p7m_esterno", "File .p7m senza il documento dentro: è solo la firma di un altro file");
  if (contenuto.tag !== 0xa0) throw rotto();
  if (!uguali(l.byte(tipoDentro), DATI)) throw new ErroreFile("p7m_tipo", "File .p7m con un contenuto che non è un documento");
  const documento = unisci(l.ottetti(solo(contenuto)));

  const impronte = new Map<string, Uint8Array>();      // una volta per algoritmo, anche con mille firmatari
  for (const f of firmatari) {
    const [ver, chi, alg, attributi] = f.tag === 0x30 ? l.figli(f) : [];
    if (ver?.tag !== 0x02 || !chi || alg?.tag !== 0x30) throw rotto();
    if (attributi?.tag !== 0xa0) continue;          // senza attributi non c'è un'impronta da confrontare
    const nomeAlg = l.figli(alg)[0];
    for (const a of l.figli(attributi)) {
      const [chiave, valori] = l.figli(a);
      if (chiave?.tag !== 0x06 || !uguali(l.byte(chiave), IMPRONTA)) continue;
      if (valori?.tag !== 0x31) throw rotto();
      const attesa = unisci(l.ottetti(solo(valori)));
      const nome = ALGORITMI.find(([o]) => nomeAlg?.tag === 0x06 && uguali(o, l.byte(nomeAlg)))?.[1];
      // un algoritmo non in elenco (SHA-224, SHA3, l'OID di una firma al posto di quello dell'impronta...) non
      // si indovina: anche openssl rifiuta sha256WithRSAEncryption come algoritmo dell'impronta
      if (!nome) throw new ErroreFile("p7m_algoritmo", "File .p7m con un algoritmo dell'impronta non gestito: va controllato a mano");
      if (!impronte.has(nome)) impronte.set(nome, new Uint8Array(await crypto.subtle.digest(nome, documento.slice())));
      if (!uguali(impronte.get(nome)!, attesa)) {
        throw new ErroreFile("p7m_impronta", "File .p7m danneggiato: il contenuto non corrisponde all'impronta scritta nella busta");
      }
    }
  }
  return documento;
}

export async function estraiP7m(file: Uint8Array): Promise<Uint8Array> {
  if (file.length === 0) throw new ErroreFile("vuoto", "File vuoto");
  if (file.length > MAX_XML) throw new ErroreFile("troppo_grande", "File più grande di 5 MB");
  let b = file;
  try {
    for (let n = 0; ; n++) {
      const f = forma(b);
      if (f === null) {
        if (n === 0) throw new ErroreFile("non_p7m", "Il file .p7m non è una busta firmata");
        return b;
      }
      if (n === MAX_BUSTE) throw new ErroreFile("limiti", "Troppe buste .p7m una dentro l'altra");
      b = await apri(f === "testo" ? daTesto(b) : b);
    }
  } catch (x) {
    throw x instanceof ErroreFile ? x : rotto();
  }
}
