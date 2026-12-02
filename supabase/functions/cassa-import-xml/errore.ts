// Motivo di scarto: testi fissi, mai pezzi del file (finiscono nel registro).
export class ErroreFile extends Error {
  codice: string;
  constructor(codice: string, motivo: string) {
    super(motivo);
    this.codice = codice;
  }
}
