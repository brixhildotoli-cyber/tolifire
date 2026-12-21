// Storage finto delle prove (Chrome headless): i file caricati dal sito non si salvano, ma sulla COPIA della
// produzione (es. f2110_base) storage.objects c'è (con le regole vere dei file) e alcune funzioni del database
// controllano che il file esista (es. registra_pdf_preventivo_cliente di sql/258, imposta_pdf_esterno_preventivo).
// Qui: quando storage.objects c'è, ogni caricamento del sito diventa una riga di storage.objects (scritta come
// supabase_admin, con owner = chi carica) e alla fine della prova le righe scritte si tolgono.
// Senza storage.objects (database locale dal backup) non fa nulla: le funzioni saltano il controllo come prima.
'use strict';
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

function creaStorageProva(conf) {
  const container = conf.SMOKE_DB_CONTAINER || 'toli-smoke-db';
  const db = conf.SMOKE_DB_NAME || 'postgres';
  const q = s => "'" + String(s).replace(/'/g, "''") + "'";
  function psqlAdmin(sql) {
    const r = spawnSync(process.env.DOCKER || 'docker', ['exec', container, 'psql', '-U', 'supabase_admin', '-d', db, '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
      { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
    if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
    return r.stdout.trim();
  }
  const scritti = new Set(); // "bucket\nnome"
  // ogni volta (alcune prove creano e tolgono una storage.objects finta durante il giro)
  const c_e = () => psqlAdmin("select to_regclass('storage.objects') is not null") === 't';
  // percorso = "bucket/cartella/file" come nell'indirizzo /storage/v1/object/<percorso>
  function registra(percorso, proprietario, metadata) {
    if (!c_e()) return false;
    const i = String(percorso).indexOf('/');
    if (i < 1) return false;
    const bucket = percorso.slice(0, i), nome = decodeURIComponent(percorso.slice(i + 1));
    psqlAdmin("insert into storage.objects (bucket_id, name, owner_id, metadata) select " + q(bucket) + ", " + q(nome) + ", " + (proprietario ? q(proprietario) : 'null') + ", " +
      q(JSON.stringify(metadata || { mimetype: 'application/octet-stream', size: 1234 })) + " where not exists (select 1 from storage.objects where bucket_id = " + q(bucket) + " and name = " + q(nome) + ")");
    scritti.add(bucket + '\n' + nome);
    return true;
  }
  // DELETE /storage/v1/object/<bucket> con corpo {"prefixes": [...]}
  function togli(bucket, nomi) {
    if (!c_e() || !nomi || !nomi.length) return;
    psqlAdmin("delete from storage.objects where bucket_id = " + q(bucket) + " and name in (" + nomi.map(q).join(', ') + ")");
  }
  function pulisci() {
    if (!c_e() || !scritti.size) return;
    const coppie = Array.from(scritti).map(x => x.split('\n'));
    psqlAdmin("delete from storage.objects where (bucket_id, name) in (" + coppie.map(c => '(' + q(c[0]) + ', ' + q(c[1]) + ')').join(', ') + ")");
    scritti.clear();
  }
  return { c_e, registra, togli, pulisci, psqlAdmin };
}
module.exports = { creaStorageProva };
