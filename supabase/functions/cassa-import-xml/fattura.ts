// Fattura elettronica FPR12/FPA12 (schemi ufficiali 1.2.2, 1.2.3 e 1.2.4, stesso namespace) → dati per il database.
// Qui si legge e si controlla la forma; conti, chiave unica e segnalazioni li fa il database.
// Un campo facoltativo assente resta null: mai zero, mai un valore supposto.
import { ErroreFile } from "./errore.ts";
import { decodifica, leggiXml, type Nodo } from "./xml.ts";

const NS = "http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2";
const NS_SEMPLIFICATA = "http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.0";

const FORME = {
  importo: /^-?[0-9]{1,11}\.[0-9]{2}$/,
  prezzo: /^-?[0-9]{1,11}\.[0-9]{2,8}$/,
  quantita: /^[0-9]{1,12}\.[0-9]{2,8}$/,
  aliquota: /^(?:100\.00|0?[0-9]{1,2}\.[0-9]{2})$/,
  intero: /^[0-9]{1,4}$/,
  paese: /^[A-Z]{2}$/,
  codice: /^[A-Za-z0-9]{1,28}$/,
  cf: /^[A-Z0-9]{11,16}$/,
  tipo: /^TD[0-9]{2}$/,
  ritenuta: /^RT0[1-6]$/,
  natura: /^N[1-7](?:\.[1-9])?$/,
  esigibilita: /^[IDS]$/,
  modalita: /^MP[0-9]{2}$/,
  condizioni: /^TP0[1-3]$/,
  divisa: /^[A-Z]{3}$/,
  iban: /^[A-Za-z]{2}[0-9]{2}[A-Za-z0-9]{11,30}$/,
  si: /^SI$/,
  cessione: /^(?:SC|PR|AB|AC)$/,
  causale: /^[A-Z][A-Z0-9]{0,1}$/,
  regime: /^RF[0-9]{2}$/,
} as const;
type Forma = keyof typeof FORME | "data" | number;      // numero = testo con quella lunghezza massima

function tutti(n: Nodo | null, nome: string): Nodo[] {
  return n ? n.figli.filter((f) => f.nome === nome) : [];
}
function uno(n: Nodo | null, nome: string): Nodo | null {
  const v = tutti(n, nome);
  if (v.length > 1) throw new ErroreFile("campo_doppio", "Fattura non valida: campo ripetuto (" + nome + ")");
  return v[0] ?? null;
}
function obbligatorio(n: Nodo | null, nome: string): Nodo {
  const v = uno(n, nome);
  if (!v) throw new ErroreFile("campo_mancante", "Fattura non valida: manca " + nome);
  return v;
}
function dataValida(s: string): string | null {
  const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})(?:Z|[+-][0-9]{2}:[0-9]{2})?$/.exec(s);
  if (!m || m[1] < "1970") return null;
  const d = new Date(m[0].slice(0, 10) + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === m[0].slice(0, 10) ? m[0].slice(0, 10) : null;
}
function campo(n: Nodo | null, nome: string, forma: Forma, soloSpazi = false): string | null {
  const c = uno(n, nome);
  if (!c) return null;
  const v = c.testo.replace(/[ \t\r\n]+/g, " ").trim();
  let ok: string | null = null;
  if (c.figli.length === 0 && (v !== "" || (soloSpazi && c.testo !== ""))) {
    if (forma === "data") ok = dataValida(v);
    else if (typeof forma === "number") ok = v.length <= forma ? v : null;
    else ok = FORME[forma].test(v) ? v : null;
  }
  if (ok === null) throw new ErroreFile("campo_non_valido", "Fattura non valida: " + nome);
  return ok;
}
function campoObbligatorio(n: Nodo | null, nome: string, forma: Forma): string {
  obbligatorio(n, nome);
  return campo(n, nome, forma) as string;
}

export function partitaIvaValida(p: string): boolean {
  if (!/^[0-9]{11}$/.test(p) || p === "00000000000") return false;
  let s = 0;
  for (let i = 0; i < 11; i++) {
    let c = +p[i];
    if (i % 2 === 1) { c *= 2; if (c > 9) c -= 9; }
    s += c;
  }
  return s % 10 === 0;
}

function soggetto(n: Nodo, ivaObbligatoria: boolean) {
  const a = obbligatorio(n, "DatiAnagrafici");
  const id = ivaObbligatoria ? obbligatorio(a, "IdFiscaleIVA") : uno(a, "IdFiscaleIVA");
  const paese = id ? campoObbligatorio(id, "IdPaese", "paese") : null;
  const codice = id ? campoObbligatorio(id, "IdCodice", "codice").toUpperCase() : null;
  const nomi = uno(a, "Anagrafica");
  const denominazione = campo(nomi, "Denominazione", 80) ?? ([campo(nomi, "Nome", 60), campo(nomi, "Cognome", 60)].filter(Boolean).join(" ") || null);
  return { paese, piva: codice, cf: campo(a, "CodiceFiscale", "cf"), denominazione, regime: campo(a, "RegimeFiscale", "regime") };
}

function documenti(gen: Nodo, nome: string, num: string, data: string) {
  return tutti(gen, nome).map((d) => ({ numero: campoObbligatorio(d, num, 20), data: campo(d, data, "data") }));
}

function corpo(b: Nodo) {
  const gen = obbligatorio(b, "DatiGenerali");
  const doc = obbligatorio(gen, "DatiGeneraliDocumento");
  const beni = obbligatorio(b, "DatiBeniServizi");
  const righe = tutti(beni, "DettaglioLinee");
  const riepilogo = tutti(beni, "DatiRiepilogo");
  if (!righe.length) throw new ErroreFile("campo_mancante", "Fattura non valida: manca DettaglioLinee");
  if (!riepilogo.length) throw new ErroreFile("campo_mancante", "Fattura non valida: manca DatiRiepilogo");
  if (righe.length > 9999) throw new ErroreFile("limiti", "Fattura con troppe righe");
  if (campoObbligatorio(doc, "Divisa", "divisa") !== "EUR") throw new ErroreFile("divisa", "Fattura in una divisa diversa dall'euro");
  return {
    tipo: campoObbligatorio(doc, "TipoDocumento", "tipo"),
    data: campoObbligatorio(doc, "Data", "data"),
    numero: campoObbligatorio(doc, "Numero", 20),
    totale: campo(doc, "ImportoTotaleDocumento", "importo"),
    arrotondamento: campo(doc, "Arrotondamento", "importo"),
    ritenute: tutti(doc, "DatiRitenuta").map((r) => ({
      tipo: campoObbligatorio(r, "TipoRitenuta", "ritenuta"),
      importo: campoObbligatorio(r, "ImportoRitenuta", "importo"),
      aliquota: campoObbligatorio(r, "AliquotaRitenuta", "aliquota"),
      causale: campo(r, "CausalePagamento", "causale"),
    })),
    riepilogo: riepilogo.map((r) => ({
      aliquota: campoObbligatorio(r, "AliquotaIVA", "aliquota"),
      natura: campo(r, "Natura", "natura"),
      imponibile: campoObbligatorio(r, "ImponibileImporto", "importo"),
      imposta: campoObbligatorio(r, "Imposta", "importo"),
      esigibilita: campo(r, "EsigibilitaIVA", "esigibilita"),
      riferimento: campo(r, "RiferimentoNormativo", 100),
    })),
    righe: righe.map((r) => ({
      numero: campoObbligatorio(r, "NumeroLinea", "intero"),
      cessione: campo(r, "TipoCessionePrestazione", "cessione"),
      codici: tutti(r, "CodiceArticolo").map((c) => ({ tipo: campoObbligatorio(c, "CodiceTipo", 35), valore: campoObbligatorio(c, "CodiceValore", 35) })),
      descrizione: (obbligatorio(r, "Descrizione"), campo(r, "Descrizione", 1000, true) as string),      // anche di soli spazi: lo schema lo ammette
      quantita: campo(r, "Quantita", "quantita"),
      um: campo(r, "UnitaMisura", 10),
      prezzo_unitario: campoObbligatorio(r, "PrezzoUnitario", "prezzo"),
      sconti: tutti(r, "ScontoMaggiorazione").map((s) => ({ tipo: campoObbligatorio(s, "Tipo", 2), percentuale: campo(s, "Percentuale", "aliquota"), importo: campo(s, "Importo", "prezzo") })),
      prezzo_totale: campoObbligatorio(r, "PrezzoTotale", "prezzo"),
      aliquota: campoObbligatorio(r, "AliquotaIVA", "aliquota"),
      natura: campo(r, "Natura", "natura"),
      ritenuta: campo(r, "Ritenuta", "si") === "SI",
    })),
    pagamenti: tutti(b, "DatiPagamento").flatMap((p) => {
      const condizioni = campoObbligatorio(p, "CondizioniPagamento", "condizioni");
      const dettagli = tutti(p, "DettaglioPagamento");
      if (!dettagli.length) throw new ErroreFile("campo_mancante", "Fattura non valida: manca DettaglioPagamento");
      return dettagli.map((d) => ({
        condizioni,
        modalita: campoObbligatorio(d, "ModalitaPagamento", "modalita"),
        scadenza: campo(d, "DataScadenzaPagamento", "data"),
        riferimento: campo(d, "DataRiferimentoTerminiPagamento", "data"),
        giorni: campo(d, "GiorniTerminiPagamento", "intero"),
        importo: campoObbligatorio(d, "ImportoPagamento", "importo"),
        beneficiario: campo(d, "Beneficiario", 200),
        iban: campo(d, "IBAN", "iban")?.toUpperCase() ?? null,
      }));
    }),
    collegate: documenti(gen, "DatiFattureCollegate", "IdDocumento", "Data"),
    ordini: documenti(gen, "DatiOrdineAcquisto", "IdDocumento", "Data"),
    ddt: documenti(gen, "DatiDDT", "NumeroDDT", "DataDDT"),
  };
}

export function leggiFattura(bytes: Uint8Array) {
  const radice = leggiXml(decodifica(bytes));
  const locale = radice.nome.replace(/^\{[^}]*\}/, "");
  if (locale === "FileMetadati" || locale === "MetadatiInvioFile") throw new ErroreFile("metadati_sdi", "File di metadati del Sistema di Interscambio: non è una fattura");
  if (radice.nome === "{" + NS_SEMPLIFICATA + "}FatturaElettronicaSemplificata" || radice.attributi.get("versione") === "FSM10") {
    throw new ErroreFile("semplificata", "Fattura semplificata FSM10: formato non gestito");
  }
  if (radice.nome !== "{" + NS + "}FatturaElettronica") throw new ErroreFile("non_fattura", "Il file XML non è una fattura elettronica");
  const testata = obbligatorio(radice, "FatturaElettronicaHeader");
  const formato = campoObbligatorio(obbligatorio(testata, "DatiTrasmissione"), "FormatoTrasmissione", 5);
  if ((formato !== "FPR12" && formato !== "FPA12") || radice.attributi.get("versione") !== formato) {
    throw new ErroreFile("formato", "Formato di trasmissione non gestito: serve FPR12 o FPA12");
  }
  const cedente = soggetto(obbligatorio(testata, "CedentePrestatore"), true);
  if (cedente.paese === "IT" && !partitaIvaValida(cedente.piva as string)) throw new ErroreFile("piva", "Partita IVA del fornitore non valida");
  const c = soggetto(obbligatorio(testata, "CessionarioCommittente"), false);
  const corpi = tutti(radice, "FatturaElettronicaBody");
  if (!corpi.length) throw new ErroreFile("campo_mancante", "Fattura non valida: manca FatturaElettronicaBody");
  if (corpi.length > 100) throw new ErroreFile("limiti", "Lotto con troppe fatture");
  return { formato, cedente, cessionario: { paese: c.paese, piva: c.piva, cf: c.cf }, fatture: corpi.map(corpo) };
}
