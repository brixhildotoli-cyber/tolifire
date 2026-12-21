// Filtro comune degli errori di rete delle prove (Chrome headless).
// Le funzioni «…_attivo / _attiva / _attivi / _attive» dicono al sito se un SQL è già eseguito: quando il
// SQL manca nel database di prova PostgREST risponde 404 (PGRST202, «Could not find the function») e il sito
// nasconde la parte nuova. È il comportamento voluto, non un errore: le prove non lo contano.
// `tranne`: espressione delle funzioni che la prova stessa richiede (lì il 404 resta un errore).
'use strict';
const RPC_ATTIVA = /\/rpc\/[a-z0-9_]+_attiv[oaie]$/i;
function rpcAttivaMancante(r, tranne) {
  if (!r || Number(r.status) !== 404) return false;
  const dove = String(r.dove || '').split('?')[0];
  if (!RPC_ATTIVA.test(dove)) return false;
  return !(tranne && tranne.test(dove));
}
module.exports = { rpcAttivaMancante, RPC_ATTIVA };
