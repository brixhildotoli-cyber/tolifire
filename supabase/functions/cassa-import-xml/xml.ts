// Lettore XML minimo e severo, senza dipendenze. Niente DTD, niente entità (oltre alle 5
// predefinite e ai caratteri numerici), solo UTF-8, limiti su dimensione, nodi e profondità.
// Il nome di un elemento con namespace è "{uri}nome", senza namespace è "nome".
import { ErroreFile } from "./errore.ts";

export const MAX_XML = 5 * 1024 * 1024;      // il Sistema di Interscambio non accetta file più grandi
const MAX_NODI = 400_000;
const MAX_LIVELLI = 30;
const MAX_ATTRIBUTI = 30;

export type Nodo = { nome: string; attributi: Map<string, string>; figli: Nodo[]; testo: string };

const malformato = (perche: string) => new ErroreFile("xml_malformato", "XML malformato: " + perche);
const NOME = /[A-Za-z_][A-Za-z0-9_.-]*(?::[A-Za-z_][A-Za-z0-9_.-]*)?/y;
const PREDEFINITE: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const XML_NS = "http://www.w3.org/XML/1998/namespace";

export function decodifica(b: Uint8Array): string {
  if (b.length === 0) throw new ErroreFile("vuoto", "File vuoto");
  if (b.length > MAX_XML) throw new ErroreFile("troppo_grande", "File più grande di 5 MB");
  if (b[0] === 0x30 && (b[1] & 0x80)) throw new ErroreFile("firmato_p7m", "File firmato con un nome che non finisce in .p7m");
  if ((b[0] === 0xfe && b[1] === 0xff) || (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0 && b[1] === 0x3c) || (b[0] === 0x3c && b[1] === 0)) {
    throw new ErroreFile("codifica", "Codifica dei caratteri non ammessa: serve UTF-8");
  }
  let t: string;
  try {
    t = new TextDecoder("utf-8", { fatal: true }).decode(b);      // toglie il BOM
  } catch {
    throw new ErroreFile("codifica", "Codifica dei caratteri non valida: serve UTF-8");
  }
  // deno-lint-ignore no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/.test(t)) throw malformato("caratteri non ammessi");
  return t;
}

function testoDecodificato(s: string): string {
  let p = s.indexOf("&");
  if (p < 0) return s;
  let esito = "", da = 0;
  for (; p >= 0; p = s.indexOf("&", da)) {
    const fine = s.slice(p, p + 14).indexOf(";");
    if (fine < 0) throw malformato("entità non chiusa");
    esito += s.slice(da, p) + entita(s.slice(p + 1, p + fine));
    da = p + fine + 1;
  }
  return esito + s.slice(da);
}

function entita(e: string): string {
  if (e[0] === "#") {
    const m = /^#(?:x([0-9a-fA-F]{1,6})|([0-9]{1,7}))$/.exec(e);
    const n = m ? (m[1] ? parseInt(m[1], 16) : parseInt(m[2], 10)) : -1;
    const ok = n === 9 || n === 10 || n === 13 || (n >= 0x20 && n <= 0xd7ff) || (n >= 0xe000 && n <= 0xfffd) || (n >= 0x10000 && n <= 0x10ffff);
    if (!ok) throw malformato("carattere numerico non ammesso");
    return String.fromCodePoint(n);
  }
  if (!Object.hasOwn(PREDEFINITE, e)) throw new ErroreFile("entita", "XML con entità non ammesse");
  return PREDEFINITE[e];
}

export function leggiXml(t: string): Nodo {
  let i = 0;
  if (t.startsWith("<?xml")) {
    const m = /^<\?xml\s+version\s*=\s*(?:"1\.[01]"|'1\.[01]')(?:\s+encoding\s*=\s*(?:"([A-Za-z0-9._-]+)"|'([A-Za-z0-9._-]+)'))?(?:\s+standalone\s*=\s*(?:"(?:yes|no)"|'(?:yes|no)'))?\s*\?>/.exec(t.slice(0, 300));
    if (!m) throw malformato("intestazione");
    const codifica = (m[1] || m[2] || "utf-8").toLowerCase();
    if (codifica !== "utf-8" && codifica !== "utf8") throw new ErroreFile("codifica", "Codifica dei caratteri non ammessa: serve UTF-8");
    i = m[0].length;
  }
  const pila: { nodo: Nodo; nomeScritto: string; spazi: Map<string, string> }[] = [];
  let radice: Nodo | null = null;
  let nodi = 0;
  const iniziali = new Map<string, string>([["xml", XML_NS], ["", ""]]);
  while (i < t.length) {
    const apre = t.indexOf("<", i);
    const pezzo = t.slice(i, apre < 0 ? t.length : apre);
    if (pezzo) {
      if (pila.length === 0) {
        if (/[^ \t\r\n]/.test(pezzo)) throw malformato("testo fuori dall'elemento principale");
      } else {
        if (pezzo.includes("]]>")) throw malformato("testo non ammesso");
        pila[pila.length - 1].nodo.testo += testoDecodificato(pezzo);
      }
    }
    if (apre < 0) break;
    i = apre;
    if (t.startsWith("<!--", i)) {
      const fine = t.indexOf("--", i + 4);
      if (fine < 0 || t[fine + 2] !== ">") throw malformato("commento");
      i = fine + 3;
      continue;
    }
    if (t.startsWith("<![CDATA[", i)) {
      const fine = t.indexOf("]]>", i + 9);
      if (fine < 0 || pila.length === 0) throw malformato("CDATA");
      pila[pila.length - 1].nodo.testo += t.slice(i + 9, fine);
      i = fine + 3;
      continue;
    }
    if (t.startsWith("<!", i)) throw new ErroreFile("dtd", "XML con DOCTYPE o dichiarazioni: non ammesso");
    if (t.startsWith("<?", i)) {
      const fine = t.indexOf("?>", i + 2);
      if (fine < 0 || /^<\?xml\s/i.test(t.slice(i, i + 6))) throw malformato("istruzione");
      i = fine + 2;
      continue;
    }
    if (t[i + 1] === "/") {
      NOME.lastIndex = i + 2;
      const m = NOME.exec(t);
      const cima = pila.pop();
      if (!m || !cima || m[0] !== cima.nomeScritto) throw malformato("chiusura non corrispondente");
      i = NOME.lastIndex;
      while (" \t\r\n".includes(t[i] || "x")) i++;
      if (t[i] !== ">") throw malformato("chiusura");
      i++;
      continue;
    }
    // apertura
    if (radice && pila.length === 0) throw malformato("più elementi principali");
    NOME.lastIndex = i + 1;
    const m = NOME.exec(t);
    if (!m) throw malformato("nome di elemento");
    i = NOME.lastIndex;
    const nomeScritto = m[0];
    const grezzi = new Map<string, string>();
    let chiuso = false;
    for (;;) {
      const prima = i;
      while (" \t\r\n".includes(t[i] || "x")) i++;
      if (t[i] === ">") { i++; break; }
      if (t[i] === "/" && t[i + 1] === ">") { i += 2; chiuso = true; break; }
      if (i === prima) throw malformato("attributo");
      NOME.lastIndex = i;
      const a = NOME.exec(t);
      if (!a) throw malformato("attributo");
      i = NOME.lastIndex;
      while (" \t\r\n".includes(t[i] || "x")) i++;
      if (t[i] !== "=") throw malformato("attributo");
      i++;
      while (" \t\r\n".includes(t[i] || "x")) i++;
      const q = t[i];
      const fine = q === '"' || q === "'" ? t.indexOf(q, i + 1) : -1;
      if (fine < 0) throw malformato("attributo");
      const val = t.slice(i + 1, fine);
      if (val.includes("<") || grezzi.has(a[0])) throw malformato("attributo");
      grezzi.set(a[0], testoDecodificato(val));
      if (grezzi.size > MAX_ATTRIBUTI) throw new ErroreFile("limiti", "XML oltre i limiti");
      i = fine + 1;
    }
    let spazi = pila.length ? pila[pila.length - 1].spazi : iniziali;
    const nuovi = [...grezzi].filter(([k]) => k === "xmlns" || k.startsWith("xmlns:"));
    if (nuovi.length) {
      spazi = new Map(spazi);
      if (spazi.size > 100) throw new ErroreFile("limiti", "XML oltre i limiti");
      for (const [k, v] of nuovi) spazi.set(k === "xmlns" ? "" : k.slice(6), v);
    }
    const due = nomeScritto.indexOf(":");
    const uri = spazi.get(due < 0 ? "" : nomeScritto.slice(0, due));
    if (uri === undefined) throw malformato("prefisso non dichiarato");
    const nodo: Nodo = { nome: (uri ? "{" + uri + "}" : "") + (due < 0 ? nomeScritto : nomeScritto.slice(due + 1)), attributi: grezzi, figli: [], testo: "" };
    if (++nodi > MAX_NODI || pila.length >= MAX_LIVELLI) throw new ErroreFile("limiti", "XML oltre i limiti");
    if (pila.length) pila[pila.length - 1].nodo.figli.push(nodo);
    else radice = nodo;
    if (!chiuso) pila.push({ nodo, nomeScritto, spazi });
  }
  if (!radice || pila.length) throw malformato("elemento non chiuso");
  return radice;
}
