// ── SCHEDA CLIENTE ────────────────────────────────────────────
async function openClienteDetail(id) {
    scrollPrimaSchedaCliente = window.scrollY || 0;

  const paginaAttuale = document
  .querySelector('.page.on')
  ?.id
  ?.replace('pg-', '');

if (paginaAttuale && paginaAttuale !== 'cliente-detail') {
  paginaPrecedenteCliente = paginaAttuale;
}

  const schedaSolaLettura = ['commerciale', 'ingegnere'].includes(ROLE);
  const puoModificare = puoModificareClienti();

  const btnNuovoPresidio = ge('cli-det-add-presidio');
  const btnCaricaFile = ge('btn-carica-file');
  const btnLinkCliente = ge('cli-det-link');
  const btnNuovoProgetto = ge('btn-nuovo-progetto');

  if (btnNuovoPresidio) {
    btnNuovoPresidio.style.display =
      schedaSolaLettura
        ? 'none'
        : (
            ROLE === 'titolare' ||
            ROLE === 'capo_tecnico' ||
            ROLE === 'segreteria'
          )
          ? ''
          : 'none';
  }

  if (btnCaricaFile) {
    btnCaricaFile.style.display =
      schedaSolaLettura
        ? 'none'
        : (
            ROLE === 'titolare' ||
            ROLE === 'segreteria'
          )
          ? ''
          : 'none';
  }

  if (btnLinkCliente) {
    btnLinkCliente.style.display =
      schedaSolaLettura
        ? 'none'
        : (
            ROLE === 'titolare' ||
            ROLE === 'segreteria'
          )
          ? ''
          : 'none';
  }

  const btnLinkNuovo = ge('cli-det-link-nuovo');
  if (btnLinkNuovo && btnLinkCliente) {
    btnLinkNuovo.style.display = btnLinkCliente.style.display;
  }

  if (btnNuovoProgetto) {
    btnNuovoProgetto.style.display =
      schedaSolaLettura ? 'none' : '';
  }

  currentCliId = id;

/* Invalida qualsiasi caricamento progetti del cliente precedente. */
richiestaProgettiCliente += 1;
progettiClienteDati = [];

const listaProgettiCliente = ge('cd-progetti-lista');

if (listaProgettiCliente) {
  listaProgettiCliente.innerHTML =
    '<div class="load">Caricamento progetti...</div>';
}

let cli = CLIS.find(function(c) {
  return c.id === id;
});

// Ricarica il cliente dal database: necessario dopo conversione di una lead.
const { data: clienteAggiornato, error: erroreClienteAggiornato } = await db
  .from('clienti')
  .select('*')
  .eq('id', id)
  .single();

if (!erroreClienteAggiornato && clienteAggiornato) {
  cli = clienteAggiornato;

  const indice = CLIS.findIndex(function(cliente) {
    return cliente.id === id;
  });

  if (indice >= 0) {
    CLIS[indice] = clienteAggiornato;
  } else {
    CLIS.push(clienteAggiornato);
  }
}

  ge('cd-nome').textContent =
    cli?.ragione_sociale || 'Cliente';

  ge('mpcl').value = id;

  gotoPage('cliente-detail');
  loadProgettiCliente(id);
  // F5.3: tab Commesse per chi legge le commesse (js/26).
  impostaTabCommesseCliente(id);
  // F24.8: tab Preventivi, Fatture e incassi, Richieste e reclami, Fascicolo
  impostaTabSchedaCliente(id);

  document.querySelectorAll('.nb').forEach(function(nav) {
    nav.classList.remove('on');
  });

  // F14.16: intestazione, Collegati (sedi, progetti, preventivi, commesse,
  // fatture, richieste dal portale) e Storico (js/63).
  if (ge('cd-scheda-oggetto')) ge('cd-scheda-oggetto').innerHTML = '';
  if (cli && typeof caricaSchedaOggetto === 'function') {
    caricaSchedaOggetto('cliente', cli, 'cd-scheda-oggetto').catch(function(e) { console.warn('Scheda cliente:', e); });
  }

  const sediHtml = await loadSediDetail(id);

  ge('cd-info-content').innerHTML = `
    <div class="g2" style="margin-bottom:16px">
      ${ir('Ragione sociale', cli?.ragione_sociale)}
      ${ir('P.IVA', cli?.piva)}
      ${ir('Cod. fiscale', cli?.codice_fiscale)}
      ${ir('Referente', cli?.referente_nome)}
      ${ir('Telefono', cli?.referente_telefono)}
      ${ir('Email', cli?.referente_email)}
      ${ir('Città', cli?.citta)}
      ${ir('Tipo attività', cli?.tipo_attivita)}
      ${ir('Stato', cli?.stato)}
    </div>

    ${
      cli?.note_commerciali
        ? `<div style="padding:12px;background:var(--bg);border-radius:var(--rs);font-size:13px;margin-bottom:16px">
             ${esc(cli.note_commerciali)}
           </div>`
        : ''
    }

    <div style="font-size:13px;font-weight:600;margin-bottom:10px">
      Sedi
    </div>

    ${sediHtml}

    <div style="font-size:13px;font-weight:600;margin:16px 0 10px">
      Dati fatturazione
    </div>

    <div class="g2">
      ${ir('Rag. soc. fattura', cli?.ragione_sociale_fattura || cli?.ragione_sociale)}
      ${ir('Indirizzo fattura', cli?.indirizzo_fattura)}
      ${ir('CAP / Città', cli?.cap_fattura ? cli.cap_fattura + ' ' + cli.citta_fattura : cli?.citta_fattura)}
      ${ir('Codice SDI', cli?.codice_sdi)}
      ${ir('PEC', cli?.pec)}
      ${ir('Modalità pagamento', cli?.modalita_pagamento)}
      ${ir('Giorni pagamento', (cli?.giorni_pagamento || 30) + 'gg')}
      ${ir('IBAN', cli?.iban)}
    </div>

    ${
      cli?.note_fatturazione
        ? `<div style="padding:12px;background:var(--bg);border-radius:var(--rs);font-size:13px;margin-top:10px">
             ${esc(cli.note_fatturazione)}
           </div>`
        : ''
    }

    ${typeof htmlAttribuzioneClienteBox === 'function' ? htmlAttribuzioneClienteBox() : ''}

    ${
      puoModificare
        ? `<div style="margin-top:14px;display:flex;gap:8px">
             <button class="btn p sm" onclick="editCliById('${id}')">
               Modifica cliente
             </button>
           </div>`
        : ''
    }
  `;
  // F16.42 (js/143, sql/120): venditore del cliente, periodi e 24 mesi
  if (typeof caricaAttribuzioneCliente === 'function') caricaAttribuzioneCliente(id).catch(function(e) { console.warn('Venditore del cliente:', e); });
  // 20/11: email e richieste dal sito del cliente (js/112)
  caricaRichiesteSitoCliente(id, 'cd-richieste-sito').catch(function(e) { console.warn('Richieste del cliente:', e); });
  // F19.12 (sql/169, js/121): DUVRI di ogni sede
  if (typeof caricaDuvriSediCliente === 'function') caricaDuvriSediCliente(id).catch(function(e) { console.warn('DUVRI delle sedi:', e); });
  // F22.2 (sql/358, js/05): «⚠️ Reclamo» sul cliente e su ogni sede, reclami aperti
  if (typeof caricaReclamiCliente === 'function') caricaReclamiCliente(id).catch(function(e) { console.warn('Reclami del cliente:', e); });
  // F16.46 (sql/124, js/147): km, percorso e scheda accesso di ogni sede
  if (typeof caricaDatiSediCliente === 'function') caricaDatiSediCliente(id).catch(function(e) { console.warn('Dati delle sedi:', e); });

  const { data: presidi } = await db
    .from('impianti')
    .select('*, sedi_cliente(id,tipo,via,civico,citta)')
    .eq('cliente_id', id)
    .is('eliminato_il', null) // eliminati e sostituiti (sql/53) fuori dal registro
    .order('tipo')
    .order('matricola');

  ge('cd-presidi-content').innerHTML = !presidi?.length
    ? `
      <div class="empty">
        Nessun presidio censito.
        ${
          schedaSolaLettura
            ? ''
            : `<br>
               <button
                 class="btn p sm"
                 style="margin-top:10px"
                 onclick="openM('m-presidio')"
               >
                 + Aggiungi presidio
               </button>`
        }
      </div>
    `
    : `
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px">
        ${presidi.map(function(p) {
          return `
            <div class="pc">
              <div style="position:absolute;top:12px;right:12px">
                ${si2(p.stato)}
              </div>

              <div style="font-size:10px;font-weight:700;text-transform:uppercase;color:var(--m);margin-bottom:4px">
                ${tpl(p.tipo)}
              </div>

              <div style="font-size:14px;font-weight:600;margin-bottom:2px">
                ${esc(p.matricola || '—')}
              </div>

              ${
                p.sedi_cliente
                  ? `<div style="font-size:11px;color:var(--b);margin-bottom:4px">
                       📍 ${p.sedi_cliente.tipo || ''} ${esc([p.sedi_cliente.via, p.sedi_cliente.civico].filter(Boolean).join(' '))}
                     </div>`
                  : ''
              }

              <div style="font-size:12px;display:flex;flex-direction:column;gap:4px">
                <div style="display:flex;justify-content:space-between">
                  <span style="color:var(--m)">Ubicazione</span>
                  <span>${esc(p.ubicazione || '—')}</span>
                </div>

                <div style="display:flex;justify-content:space-between">
                  <span style="color:var(--m)">Ultima verifica</span>
                  <span>${fd(p.data_ultimo_controllo)}</span>
                </div>

                <div style="display:flex;justify-content:space-between">
                  <span style="color:var(--m)">Prossima</span>
                  <span class="${sc(p.data_prossimo_controllo)}">
                    ${fd(p.data_prossimo_controllo)}
                  </span>
                </div>
              </div>

              ${
                schedaSolaLettura
                  ? ''
                  : `<div style="display:flex;gap:6px;margin-top:10px">
                       ${
                         ROLE === 'titolare' ||
                         ROLE === 'capo_tecnico' ||
                         ROLE === 'segreteria'
                           ? `<button class="btn sm" onclick="editP('${p.id}')">✏️</button>`
                           : ''
                       }

                       ${typeof bottoneSostituisciPresidio === 'function' ? bottoneSostituisciPresidio(p.id) : ''}

                       ${
                         ROLE === 'titolare' || ROLE === 'capo_tecnico'
                           ? `<button class="btn sm" style="color:var(--r)" onclick="eliminaPresidio('${p.id}')">🗑️</button>`
                           : ''
                       }
                     </div>`
              }
            </div>
          `;
        }).join('')}
      </div>
    `;

  const { data: interventi } = await db
    .from('ordini_lavoro')
    .select('*, utenti!ordini_lavoro_tecnico_id_fkey(nome,cognome)')
    .eq('cliente_id', id)
    .order('data_pianificata', { ascending: false })
    .limit(20);

  ge('cd-interventi-content').innerHTML = !interventi?.length
    ? '<div class="empty">Nessun intervento</div>'
    : `
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th>N°</th>
              <th>Tipo</th>
              <th>Tecnico</th>
              <th>Data</th>
              <th>Stato</th>
            </tr>
          </thead>

          <tbody>
            ${interventi.map(function(o) {
              return `
                <tr>
                  <td>#${o.numero || '—'}</td>
                  <td>${tl(o.tipo)}</td>
                  <td>${esc(o.utenti ? o.utenti.nome + ' ' + o.utenti.cognome : '—')}</td>
                  <td>${fd(o.data_pianificata)}</td>
                  <td>${bs(o.stato)}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;

  // F2.2 — le schede non completate (impossibilitato) non arrivano a
  // segreteria, contabilità e commerciale (vedeSchedeNonCompletate, js/11)
  let qSchedeCli = db
    .from('schede_lavoro')
    .select('*, utenti!schede_lavoro_tecnico_id_fkey(nome,cognome)')
    .eq('cliente_id', id);
  if (!vedeSchedeNonCompletate()) qSchedeCli = qSchedeCli.not('impossibilitato', 'is', true);
  const { data: schede } = await qSchedeCli
    .order('creato_il', { ascending: false })
    .limit(20);

  ge('cd-documenti-content').innerHTML = !schede?.length
    ? '<div class="empty">Nessun documento</div>'
    : `
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th>N°</th>
              <th>Tecnico</th>
              <th>Data</th>
              <th>Esito</th>
              <th>Stato</th>
              <th></th>
            </tr>
          </thead>

          <tbody>
            ${schede.map(function(s) {
              return `
                <tr>
                  <td>#${s.numero || '—'}</td>
                  <td>${esc(s.utenti ? s.utenti.nome + ' ' + s.utenti.cognome : '—')}</td>
                  <td>${fd(s.data_intervento)}</td>
                  <td>${s.esito ? be(s.esito) : '—'}</td>
                  <td>${s.impossibilitato ? '<span class="bx berr">Non completata</span>' : bs(s.stato)}</td>
                  <td>
                    <button class="btn sm" onclick="openScheda('${s.id}')">
                      Vedi
                    </button>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;

  loadPeriodicitaCliente(id);
}

async function editCliById(id, contestoLead = null) {
  if (!puoModificareClienti()) {
    toast('I clienti sono in sola lettura per il tuo ruolo', 'err');
    return;
  }

  contestoCompletamentoLead = contestoLead;

  const { data: cliente, error } = await db
    .from('clienti')
    .select('*')
    .eq('id', id)
    .single();

  if (error || !cliente) {
    toast('Cliente non trovato: ' + (error?.message || ''), 'err');
    return;
  }

  await editCli(cliente);
}

// ── CLIENTI ───────────────────────────────────────────────────

function puoModificareClienti() {
  return ['titolare', 'rappresentante', 'segreteria'].includes(ROLE);
}

async function loadCli() {
  const btnNuovoCliente = ge('btn-nuovo-cliente');

if (btnNuovoCliente) {
  btnNuovoCliente.style.display = puoModificareClienti() ? '' : 'none';
}
  let query = db
    .from('clienti')
    .select('*')
    .is('eliminato_il', null)
    .order('ragione_sociale');

  // Ogni rappresentante vede solo i clienti assegnati a lui; il capo dei
  // rappresentanti (sql/161, js/115) anche quelli dei seguiti, se sceglie "Tutti".
  if (ROLE === 'rappresentante') {
    if (typeof preparaCapoRappresentanti === 'function') await preparaCapoRappresentanti();
    query = typeof filtroListaCapo === 'function' ? filtroListaCapo(query, 'rappresentante_id') : query.eq('rappresentante_id', ME.id);
    if (typeof mostraSceltaVistaCapo === 'function') mostraSceltaVistaCapo('cli-vista-capo', 'loadCli');
  }

  const { data, error } = await query;

  if (error) {
    ge('ctbody').innerHTML =
      `<tr><td colspan="5"><div class="al2 e">Errore: ${error.message}</div></td></tr>`;
    return;
  }

  CLIS = data || [];
  ge('cli-count').textContent = `(${CLIS.length} totali)`;
  renderC(CLIS);
}

// Vista a cartelle dei presidi (riordino del 18/11, passo 4): prima js/23, js/25
// e js/86 ritoccavano renderPC a catena; ora i passi sono scritti qui:
//  - disegnaCartelleConStorico (js/25): legge lo storico, mette ogni presidio
//    nei periodi delle sue schede e chiama disegnaCartelleEElimina =
//    disegnaCartellePresidi (qui sotto) + aggiungiEliminaTuttoCartelle (js/23);
//  - rileggiPeriodoCartelle (js/86): legge la periodicità di porte, naspi e
//    manichette e, se la trova, ridisegna con disegnaCartelleConStorico.
function renderPC(data) {
  const esito = disegnaCartelleConStorico(data);
  rileggiPeriodoCartelle(data);
  return esito;
}

function disegnaCartelleEElimina(data) {
  disegnaCartellePresidi(data);
  aggiungiEliminaTuttoCartelle(data);
}

function disegnaCartellePresidi(data) {

  const w = ge('pcards');

  if (!data.length) {
    w.innerHTML = `
      <div style="grid-column:1/-1">
        <div class="empty">
          Nessun presidio.<br>
          ${ROLE === 'tecnico' ? '' : `<button
            class="btn p sm"
            style="margin-top:12px"
            onclick="resetPF();openM('m-presidio')"
          >
            + Aggiungi
          </button>`}
        </div>
      </div>
    `;
    return;
  }

  const filtroAttivo = data.length < PA.length;

  const etichettaPeriodo = function(anno, ciclo) {
  const cicloLabel = nomePeriodoPresidi(ciclo); // mappa unica di js/01

    return anno ? `${cicloLabel} ${anno}` : cicloLabel;
  };

 const scheda = function(p) {
  const nota = String(p.note || '');
  // Porte, uscite, idranti, manichette...: gli stessi riquadri colorati della
  // scheda grande (js/07 campiSchedaPresidio, con il periodo di js/86); gli
  // estintori restano con i loro riquadri qui sotto.
  const evidenza = p.tipo !== 'estintore' && typeof campiSchedaPresidio === 'function' && typeof riquadroEvidenzaPresidio === 'function'
    ? campiSchedaPresidio(p).evidenza.filter(function(e) { return ['Controlli', 'Ultima verifica', 'Prossima verifica'].includes(e[1]); }) : null;
  // (richiesta di Erika del 16/11: nell'anteprima solo controlli, ultima e
  // prossima verifica; classe, scadenze e il resto nella scheda completa)

  const datoNota = function(etichetta) {
    return (
      nota.match(
        new RegExp(
          '(?:^|[·;]\\s*|\\.\\s*)' + etichetta + ':\\s*([^·;\\n]+)',
          'i'
        )
      ) || []
    )[1]?.trim() || '';
  };

  return `
      <div class="pc">
        <div style="position:absolute;top:12px;right:12px">
          ${si2(p.stato)}
        </div>

        <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--m);margin-bottom:4px">
          ${tpl(p.tipo)}
        </div>

        <div style="font-size:14px;font-weight:600;margin-bottom:2px">
          ${esc(p.matricola || '—')}
        </div>

        <div style="font-size:11px;color:var(--m);margin-bottom:4px">
          Numero progressivo:
          <b style="color:var(--t)">
            ${esc(p.numero_progressivo || '—')}
          </b>
        </div>

        <div style="font-size:12px;color:var(--m);margin-bottom:10px">
          ${esc(p.clienti?.ragione_sociale || '—')}
        </div>

        <div style="font-size:12px;display:flex;flex-direction:column;gap:4px">
          <div style="display:flex;justify-content:space-between">
            <span style="color:var(--m);white-space:nowrap;margin-right:8px">Ubicazione</span>
            <span>
              ${esc(p.ubicazione || '—')}
              ${esc(p.piano ? ' (' + p.piano + ')' : '')}
            </span>
          </div>

          ${p.tipo === 'estintore' ? `
            <div style="display:flex;justify-content:space-between">
              <span style="color:var(--m)">Agente</span>
              <span>${al2(p.modello) || '—'} ${p.marca || ''}</span>
            </div>
          ` : ''}
          ${p.tipo === 'estintore' ? `
<div style="
  display:flex;
  justify-content:space-between;
  align-items:center;
  gap:8px;
  padding:6px 8px;
  margin:3px 0;
  background:#fff4d6;
  border:1px solid #e7b651;
  border-radius:6px;
">
  <span style="font-weight:700;color:#8a4b00">
    📅 Mese manutenzione
  </span>

  <strong style="color:#8a4b00">
    ${esc(
      datoNota('Mese manutenzione indicato') ||
      datoNota('Manutenzione mese') ||
      '—'
    )}
  </strong>
</div>

 <div style="
  display:flex;
  justify-content:space-between;
  align-items:center;
  gap:8px;
  padding:6px 8px;
  margin:3px 0;
  background:#e8f3ff;
  border:1px solid #72aee6;
  border-radius:6px;
">
  <span style="font-weight:700;color:#145a9b">
    🔄 Prossima revisione
  </span>

  <strong style="color:#145a9b">
    ${esc(datoNota('Prossima revisione') || datoNota('PROSS. RIC.') || '—')}
  </strong>
</div>

<div style="
  display:flex;
  justify-content:space-between;
  align-items:center;
  gap:8px;
  padding:6px 8px;
  margin:3px 0;
  background:#fff0f0;
  border:1px solid #e48a8a;
  border-radius:6px;
">
  <span style="font-weight:700;color:#a32020">
    ⏳ Scadenza collaudo
  </span>

  <strong style="color:#a32020">
    ${p.data_scadenza_collaudo
      ? fd(p.data_scadenza_collaudo)
      : esc(String(
          p.anno_scadenza ||
          datoNota('Scadenza collaudo') ||
          datoNota('SCAD. COLL.') ||
          '—'
        ))}
  </strong>
</div>
` : ''}

          ${p.tipo === 'porta_rei' && !evidenza ? `
            <div style="display:flex;justify-content:space-between">
              <span style="color:var(--m)">Classe</span>
              <span>${esc(p.modello || '—')}</span>
            </div>
          ` : ''}

          ${p.tipo === 'manichetta' ? `
  <div style="
    display:flex;
    justify-content:space-between;
    gap:10px;
    padding:8px;
    margin:5px 0;
    background:var(--bg);
    border-radius:6px;
  ">
    <span>Stato</span>
    <strong>
      ${esc({
        ok: '✅ OK',
        anomalia: '⚠️ Anomalia',
        scaduto: '❌ Scaduta',
        fuori_servizio: '🔴 Fuori servizio',
        non_trovato: '❓ Non trovato', // F22.9
        inaccessibile: '🚫 Inaccessibile'
      }[p.stato] || 'Da verificare')}
    </strong>
  </div>
` : ''}

          ${evidenza ? evidenza.map(function(e) { return riquadroEvidenzaPresidio(e[0], e[1], e[2], e[3]); }).join('') : `
          <div style="display:flex;justify-content:space-between">
            <span style="color:var(--m)">Ultima verifica</span>
            <span>${fd(p.data_ultimo_controllo)}</span>
          </div>`}
${p.tipo === 'manichetta' && !evidenza ? `
  <div style="
    display:flex;
    justify-content:space-between;
    gap:10px;
    padding:8px;
    margin:5px 0;
    background:var(--bg);
    border-radius:6px;
  ">
    <span>📅 Scadenza</span>
    <strong>
      ${p.data_scadenza_collaudo
        ? fd(p.data_scadenza_collaudo)
        : p.anno_scadenza
          ? esc(String(p.anno_scadenza))
          : 'Da inserire'}
    </strong>
  </div>
` : ''}
          ${evidenza ? '' : `<div style="display:flex;justify-content:space-between">
            <span style="color:var(--m)">Prossima verifica</span>
            <span class="${sc(p.data_prossimo_controllo)}">
              ${fd(p.data_prossimo_controllo)}
              (${dd2(p.data_prossimo_controllo)})
            </span>
          </div>`}
        </div>

        <div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap">
          <button class="btn sm" onclick="apriSchedaPresidio('${p.id}')">
            Visualizza scheda
          </button>

          ${ROLE === 'tecnico' ? '' : `<button class="btn sm" onclick="editP('${p.id}')">
            Modifica
          </button>`}

          ${typeof bottoneSostituisciPresidio === 'function' ? bottoneSostituisciPresidio(p.id) : ''}

          ${ROLE === 'titolare' || ROLE === 'capo_tecnico' ? `
            <button
              class="btn sm"
              style="color:var(--r)"
              onclick="eliminaPresidio('${p.id}')"
            >
              🗑️ Elimina
            </button>
          ` : ''}
        </div>
      </div>
    `;
  };

  const renderGriglia = function(presidi) {

  const ordinati = [...presidi].sort(function(a, b) {
  if (a.tipo === 'porta_rei' && b.tipo === 'porta_rei') {
    const progressivoA = Number(
      String(a.numero_progressivo || '').replace(',', '.')
    );

    const progressivoB = Number(
      String(b.numero_progressivo || '').replace(',', '.')
    );

    const valoreA = Number.isFinite(progressivoA)
      ? progressivoA
      : Number.MAX_SAFE_INTEGER;

    const valoreB = Number.isFinite(progressivoB)
      ? progressivoB
      : Number.MAX_SAFE_INTEGER;

    if (valoreA !== valoreB) {
      return valoreA - valoreB;
    }
  }

  return String(a.matricola || '').localeCompare(
    String(b.matricola || ''),
    'it',
    { numeric: true }
  );
});

    return `
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(255px,1fr));gap:12px;padding:6px 0 12px">
        ${ordinati.map(scheda).join('')}
      </div>
    `;
  };

  const renderTipologie = function(presidi, chiavePeriodo, cliente) {
  const tipi = {};

  presidi.forEach(function(p) {
    if (!tipi[p.tipo]) tipi[p.tipo] = [];
    tipi[p.tipo].push(p);
  });

  return Object.keys(tipi).sort(function(a, b) {
    return tpl(a).localeCompare(tpl(b), 'it');
  }).map(function(tipo) {
    const elementi = tipi[tipo];
    const sedi = {};

    elementi.forEach(function(p) {
      const sede = String(p.sede_label || '').trim() ||
        'Sede principale / non specificata';

      if (!sedi[sede]) sedi[sede] = [];
      sedi[sede].push(p);
    });

    const daGestire = elementi.filter(function(p) {
      return p.stato !== 'ok';
    }).length;

    return `
      <details
        data-cartella="tipo|${encodeURIComponent(chiavePeriodo)}|${encodeURIComponent(cliente)}|${encodeURIComponent(tipo)}"
        style="margin-top:8px;background:var(--bg);border-radius:7px;padding:0 10px"
        ${filtroAttivo ? 'open' : ''}
      >
        <summary
          style="cursor:pointer;padding:10px 0;display:flex;justify-content:space-between;gap:10px;font-size:12px;font-weight:700"
        >
          <span>${tpl(tipo)}</span>

          <span style="color:var(--m)">
            ${elementi.length} ·
            ${daGestire ? `${daGestire} attenzione` : 'OK'}
          </span>
        </summary>

<div style="padding:0 0 10px">
  ${Object.keys(sedi).length === 1
    ? renderGriglia(elementi)
    : Object.keys(sedi).sort(function(a, b) {
            return a.localeCompare(b, 'it');
          }).map(function(sede) {
            const elementiSede = sedi[sede];
            const anomalieSede = elementiSede.filter(function(p) {
              return p.stato !== 'ok';
            }).length;

            return `
              <details
                data-cartella="sede|${encodeURIComponent(chiavePeriodo)}|${encodeURIComponent(cliente)}|${encodeURIComponent(tipo)}|${encodeURIComponent(sede)}"
                style="margin-top:8px;border:1px solid var(--bl);border-radius:7px;padding:0 10px;background:#fff"
                ${filtroAttivo ? 'open' : ''}
              >
                <summary
                  style="cursor:pointer;padding:9px 0;display:flex;justify-content:space-between;gap:10px;font-size:12px;font-weight:700"
                >
                  <span>📍 ${esc(sede)}</span>

                  <span style="color:var(--m);font-weight:400">
                    ${elementiSede.length} ·
                    ${anomalieSede ? `${anomalieSede} attenzione` : 'OK'}
                  </span>
                </summary>

                ${renderGriglia(elementiSede)}
              </details>
            `;
         }).join('')
}
</div>
      </details>
    `;
  }).join('');
};
  // Primo livello: anno + semestre.
  // Con sql/354 (Erika, 22/12) sopra ci sono i due semestri dell'anno (gennaio–giugno,
  // luglio–dicembre) e dentro ogni semestre le cartelle dei periodi, senza l'anno.
  const perSemestre = seiPeriodiPresidi();
  const periodi = {};

  data.forEach(function(p) {
    const anno = p.anno_manutenzione || '';
    const ciclo = p.ciclo_manutenzione || '';
    const semestre = perSemestre && anno ? (p.semestre_manutenzione || '') : '';
    const chiavePeriodo = perSemestre ? `${anno}|${semestre}|${ciclo}` : `${anno}|${ciclo}`;

    if (!periodi[chiavePeriodo]) {
      periodi[chiavePeriodo] = {
        anno: anno,
        semestre: semestre,
        ciclo: ciclo,
        presidi: []
      };
    }

    periodi[chiavePeriodo].presidi.push(p);
  });

  const chiaviPeriodi = Object.keys(periodi).sort(function(a, b) {
    const A = periodi[a];
    const B = periodi[b];

    return (
      Number(B.anno || 0) - Number(A.anno || 0) ||
      Number(B.semestre || 0) - Number(A.semestre || 0) ||
      ordinePeriodoPresidi(A.ciclo) - ordinePeriodoPresidi(B.ciclo) // per mese, non assegnato in fondo
    );
  });

  const cartellaPeriodo = function(chiavePeriodo, dentroSemestre, unico) {
    const periodo = periodi[chiavePeriodo];
    const presidiPeriodo = periodo.presidi;

    const clienti = {};
    // Con sql/354 (Erika, 18/12) una sottosezione per «Cliente · Sede» con il numero dei
    // presidi, per vedere il giro da fare; senza sql/354 una per cliente come prima.
    const perSede = seiPeriodiPresidi();
    const nomiGiro = {};

    presidiPeriodo.forEach(function(p) {
      const nomeCliente = p.clienti?.ragione_sociale || 'Cliente non assegnato';
      const nomeSede = String(p.sede_label || '').trim() || 'Sede principale / non specificata';
      const cliente = perSede ? nomeCliente + ' · ' + nomeSede : nomeCliente;
      nomiGiro[cliente] = [nomeCliente, nomeSede];

      if (!clienti[cliente]) clienti[cliente] = [];
      clienti[cliente].push(p);
    });

    const anomaliePeriodo = presidiPeriodo.filter(function(p) {
      return p.stato !== 'ok';
    }).length;

    return `
      <details
        data-cartella="periodo|${encodeURIComponent(chiavePeriodo)}"
        ${dentroSemestre ? '' : 'class="card"'}
        style="${dentroSemestre ? 'margin-top:10px;border:1px solid var(--bl);border-radius:8px;padding:0;overflow:hidden' : 'grid-column:1/-1;padding:0;overflow:hidden'}"
        ${unico || filtroAttivo ? 'open' : ''}
      >
        <summary
          style="cursor:pointer;padding:${dentroSemestre ? '12px' : '16px'};display:flex;justify-content:space-between;align-items:center;gap:12px"
        >
          <div>
            <div style="font-size:${dentroSemestre ? '14px' : '16px'};font-weight:700">
              📅 ${esc(dentroSemestre ? nomePeriodoPresidi(periodo.ciclo) : etichettaPeriodo(periodo.anno, periodo.ciclo))}
            </div>
            <div style="font-size:12px;color:var(--m);margin-top:3px">
              ${presidiPeriodo.length} presìdi
            </div>
          </div>

          ${anomaliePeriodo
            ? `<span class="bx berr">${anomaliePeriodo} da verificare</span>`
            : '<span class="bx bok">Tutto OK</span>'
          }
        </summary>

        <div style="padding:0 16px 16px">
          ${Object.keys(clienti).sort(function(a, b) {
            if (perSede) return nomiGiro[a][0].localeCompare(nomiGiro[b][0], 'it') || nomiGiro[a][1].localeCompare(nomiGiro[b][1], 'it');
            return a.localeCompare(b, 'it');
          }).map(function(cliente) {
            const presidiCliente = clienti[cliente];

            const anomalieCliente = presidiCliente.filter(function(p) {
              return p.stato !== 'ok';
            }).length;

            return `
              <details
                data-cartella="cliente|${encodeURIComponent(chiavePeriodo)}|${encodeURIComponent(cliente)}"
                style="margin-top:10px;border:1px solid var(--bl);border-radius:8px;padding:0 12px"
                ${Object.keys(clienti).length === 1 && filtroAttivo ? 'open' : ''}
              >
                <summary
                  style="cursor:pointer;padding:11px 0;display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:13px;font-weight:700"
                >
                  <span>🗂️ ${perSede ? esc(nomiGiro[cliente][0]) + ' · 📍 ' + esc(nomiGiro[cliente][1]) + ' (' + presidiCliente.length + ')' : esc(cliente)}</span>

                  <span style="color:var(--m);font-size:12px">
                    ${presidiCliente.length} ·
                    ${anomalieCliente ? `${anomalieCliente} attenzione` : 'OK'}
                  </span>
                </summary>

                <div style="padding:0 0 12px">
   ${renderTipologie(
  presidiCliente,
  chiavePeriodo,
  cliente
)}
                </div>
              </details>
            `;
          }).join('')}
        </div>
      </details>
    `;
  };

  if (!perSemestre) {
    w.innerHTML = chiaviPeriodi.map(function(chiave) {
      return cartellaPeriodo(chiave, false, chiaviPeriodi.length === 1);
    }).join('');
    return;
  }

  // Cartelle dei semestri (in ordine, il più recente sopra); presidi senza
  // schede nello storico in fondo, nelle cartelle dei periodi come prima.
  const semestri = [];
  chiaviPeriodi.forEach(function(chiave) {
    const periodo = periodi[chiave];
    const chiaveSemestre = periodo.anno && periodo.semestre ? periodo.anno + '|' + periodo.semestre : '';
    let gruppo = semestri.find(function(g) { return g.chiave === chiaveSemestre; });
    if (!gruppo) { gruppo = { chiave: chiaveSemestre, anno: periodo.anno, semestre: periodo.semestre, periodi: [] }; semestri.push(gruppo); }
    gruppo.periodi.push(chiave);
  });
  semestri.sort(function(a, b) { return (a.chiave ? 0 : 1) - (b.chiave ? 0 : 1); });

  w.innerHTML = semestri.map(function(g) {
    if (!g.chiave) return g.periodi.map(function(chiave) { return cartellaPeriodo(chiave, false, false); }).join('');
    const presidiSemestre = g.periodi.reduce(function(tot, chiave) { return tot.concat(periodi[chiave].presidi); }, []);
    const anomalie = presidiSemestre.filter(function(p) { return p.stato !== 'ok'; }).length;
    const nomeSemestre = (Number(g.semestre) === 1 ? 'Gennaio–Giugno ' : 'Luglio–Dicembre ') + g.anno;
    return `
      <details
        data-cartella="semestre|${encodeURIComponent(g.chiave)}"
        class="card"
        style="grid-column:1/-1;padding:0;overflow:hidden"
        ${semestri.length === 1 || filtroAttivo ? 'open' : ''}
      >
        <summary
          style="cursor:pointer;padding:16px;display:flex;justify-content:space-between;align-items:center;gap:12px"
        >
          <div>
            <div style="font-size:16px;font-weight:700">🗓️ ${esc(nomeSemestre)}</div>
            <div style="font-size:12px;color:var(--m);margin-top:3px">
              ${Number(g.semestre)}° semestre · ${presidiSemestre.length} schede
            </div>
          </div>
          ${anomalie
            ? `<span class="bx berr">${anomalie} da verificare</span>`
            : '<span class="bx bok">Tutto OK</span>'
          }
        </summary>
        <div style="padding:0 16px 16px">
          ${g.periodi.map(function(chiave) { return cartellaPeriodo(chiave, true, g.periodi.length === 1); }).join('')}
        </div>
      </details>
    `;
  }).join('');
}

function renderC(clienti) {
  const corpo = ge('ctbody');
  if (!corpo) return;

  if (!clienti?.length) {
    corpo.innerHTML = `
      <tr>
        <td colspan="5">
          <div class="empty">Nessun cliente trovato.</div>
        </td>
      </tr>
    `;
    return;
  }

  const puoModificare = puoModificareClienti();
  const puoEliminare = ['titolare', 'rappresentante'].includes(ROLE);

  corpo.innerHTML = clienti.map(function(cliente) {
    const nome = cliente.ragione_sociale || 'Cliente senza nome';
    const telefono = cliente.referente_telefono || '—';
    const email = cliente.referente_email || '—';
    const citta = [
      cliente.indirizzo,
      cliente.citta
    ].filter(Boolean).join(', ') || '—';

    const stato = cliente.stato === 'prospect'
      ? '<span class="bx bgray">Prospect</span>'
      : '<span class="bx bok">Attivo</span>';

    return `
      <tr>
        <td>
          <strong>${esc(nome)}</strong>${typeof etichettaRappCapo === 'function' ? etichettaRappCapo(cliente.rappresentante_id) : ''}
          ${cliente.piva ? `
            <br>
            <span style="font-size:11px;color:var(--m)">
              P.IVA: ${esc(cliente.piva)}
            </span>
          ` : ''}
        </td>

        <td>
          <div>${esc(email)}</div>
          <div style="font-size:12px;color:var(--m);margin-top:3px">
            ${esc(telefono)}
          </div>
        </td>

        <td>${esc(citta)}</td>

        <td>${stato}</td>

        <td style="white-space:nowrap">
          <button
            class="btn sm"
            onclick="openClienteDetail('${cliente.id}')"
          >
            Apri
          </button>
          ${typeof htmlAssegnaClienteCapo === 'function' ? htmlAssegnaClienteCapo(cliente) : ''}

          ${puoModificare ? `
            <button
              class="btn sm"
              onclick="editCliById('${cliente.id}')"
            >
              Modifica
            </button>
          ` : ''}

          ${puoEliminare ? `
            <button
              class="btn sm"
              style="color:var(--r)"
              onclick="eliminaCliente('${cliente.id}')"
            >
              🗑️
            </button>
          ` : ''}
        </td>
      </tr>
    `;
  }).join('');
}

function filterC() {
  const posizionePagina = window.scrollY;
  const paginaClienti = ge('pg-clienti');
  const posizioneSezione = paginaClienti ? paginaClienti.scrollTop : 0;

  const q = v('csearch').toLowerCase().trim();
  const s = v('cfilt');

  const risultati = CLIS.filter(function(c) {
    const nome = (c.ragione_sociale || '').toLowerCase();
    const email = (c.referente_email || '').toLowerCase();
    const piva = (c.piva || '').toLowerCase();
    const citta = (c.citta || '').toLowerCase();

    return (
      (
        !q ||
       nome.startsWith(q) ||
email.startsWith(q) ||
piva.startsWith(q) ||
citta.startsWith(q)
      ) &&
      (!s || c.stato === s)
    );
  });

  // Prima il nome che inizia con la ricerca, poi gli altri risultati.
  if (q) {
    risultati.sort(function(a, b) {
      const nomeA = (a.ragione_sociale || '').toLowerCase();
      const nomeB = (b.ragione_sociale || '').toLowerCase();

      const priorita = function(nome) {
        if (nome === q) return 0;
        if (nome.startsWith(q)) return 1;

        const parolaCheInizia = nome
          .split(/[\s.,/-]+/)
          .some(function(parola) {
            return parola.startsWith(q);
          });

        return parolaCheInizia ? 2 : 3;
      };

      const confronto = priorita(nomeA) - priorita(nomeB);

      return confronto || nomeA.localeCompare(nomeB, 'it');
    });
  }

  renderC(risultati);

  requestAnimationFrame(function() {
    window.scrollTo(0, posizionePagina);

    if (paginaClienti) {
      paginaClienti.scrollTop = posizioneSezione;
    }
  });
}

// Lavori in più sull'interfaccia (10/12, Erika): per il rappresentante la
// scheda del cliente chiede sempre ragione sociale, referente, telefono e una
// sede con via e città; l'email (contatto) resta facoltativa.
const CAMPI_OBBLIGATORI_RAPPRESENTANTE = ['mc4', 'mc5'];

function segnaObbligatoriClienteRappresentante() {
  const obbligo = typeof ROLE !== 'undefined' && ROLE === 'rappresentante';
  CAMPI_OBBLIGATORI_RAPPRESENTANTE.concat(['ns-via']).forEach(function(id) {
    const el = ge(id);
    const lab = el && el.closest('.f') ? el.closest('.f').querySelector('label') : null;
    if (!lab) return;
    if (lab.dataset.testoBase === undefined) lab.dataset.testoBase = lab.textContent.replace(/\s*\*$/, '');
    lab.textContent = lab.dataset.testoBase + (obbligo ? ' *' : '');
  });
  const tabSedi = document.querySelector('#m-cli .tab[onclick*="mct-sedi"]');
  if (tabSedi && tabSedi.firstChild && tabSedi.firstChild.nodeType === 3) {
    tabSedi.firstChild.nodeValue = obbligo ? 'Sedi * ' : 'Sedi ';
  }
}

// Campi della sede nuova vuoti e tab Anagrafica a ogni apertura della scheda:
// una sede scritta in una finestra chiusa con Annulla non deve finire in un altro cliente
function preparaFinestraCliente() {
  ['ns-nome', 'ns-via', 'ns-civ', 'ns-cap', 'ns-cit', 'ns-prov', 'ns-zona'].forEach(function(id) {
    const el = ge(id);
    if (el) el.value = '';
  });
  apriTabCliente('mct-ana');
  segnaObbligatoriClienteRappresentante();
}

function apriTabCliente(idTab) {
  const btn = document.querySelector('#m-cli .tab[onclick*="' + idTab + '"]');
  if (btn && typeof stab === 'function') stab(btn, idTab);
}

// Torna false (con il messaggio) se al rappresentante manca un dato obbligatorio
function controllaObbligatoriClienteRappresentante() {
  if (typeof ROLE === 'undefined' || ROLE !== 'rappresentante') return true;
  // Sede scritta ma non ancora aggiunta con il bottone: la aggiunge da sé
  if (v('ns-cit').trim() && typeof addSede === 'function') {
    const prima = pendingSedi.length;
    addSede();
    if (pendingSedi.length === prima) { apriTabCliente('mct-sedi'); return false; }
  }
  const mancanti = [];
  let tab = null;
  if (!v('mc4').trim()) { mancanti.push('il referente'); tab = tab || 'mct-ana'; }
  if (!v('mc5').trim()) { mancanti.push('il telefono'); tab = tab || 'mct-ana'; }
  const sedeCompleta = pendingSedi.some(function(sede) {
    return String(sede.via || '').trim() && String(sede.citta || '').trim();
  });
  if (!sedeCompleta) { mancanti.push('una sede con via e città (tab Sedi)'); tab = tab || 'mct-sedi'; }
  if (!mancanti.length) return true;
  if (tab) apriTabCliente(tab);
  toast('Per salvare il cliente inserisci ' + mancanti.join(', '), 'err');
  const primo = tab === 'mct-sedi' ? ge('ns-via') : (!v('mc4').trim() ? ge('mc4') : ge('mc5'));
  if (primo) primo.focus();
  return false;
}

// Lavori in più sull'interfaccia (10/12, Erika): finché l'anagrafica del
// cliente non è completa (ragione sociale, referente, telefono, una sede con
// via e città) il rappresentante non crea né invia progetti tecnici.
// Torna true se si può andare avanti; altrimenti avvisa e apre la scheda.
async function anagraficaClientePerProgettoCompleta(cliId) {
  if (typeof ROLE === 'undefined' || ROLE !== 'rappresentante' || !cliId) return true;
  const [rc, rs] = await Promise.all([
    db.from('clienti').select('*').eq('id', cliId).maybeSingle(),
    db.from('sedi_cliente').select('via,citta').eq('cliente_id', cliId)
  ]);
  if (rc.error || rs.error || !rc.data) return true; // lettura non riuscita: come prima
  const c = rc.data;
  const mancanti = [];
  if (!String(c.ragione_sociale || '').trim()) mancanti.push('ragione sociale');
  if (!String(c.referente_nome || '').trim()) mancanti.push('referente');
  if (!String(c.referente_telefono || '').trim()) mancanti.push('telefono');
  const sedeCompleta = (rs.data || []).some(function(sede) {
    return String(sede.via || '').trim() && String(sede.citta || '').trim();
  });
  if (!sedeCompleta) mancanti.push('una sede con via e città');
  if (!mancanti.length) return true;
  toast('Prima completa l’anagrafica del cliente: manca ' + mancanti.join(', '), 'err');
  if (confirm('Il progetto tecnico parte solo con l’anagrafica del cliente completa.\nManca: ' +
      mancanti.join(', ') + '.\n\nAprire ora la scheda del cliente per completarla?')) {
    editCli(c);
  }
  return false;
}

function openNewCli(){

  if (!puoModificareClienti()) {
  toast('I clienti sono in sola lettura per il tuo ruolo', 'err');
  return;
}

  ge('mcli-title').textContent='Nuovo cliente';
  ge('mc-edit-id').value='';
  ['mc1','mc2','mc2b','mc3','mc4','mc5','mc6','mc9','mf1','mf2','mf3','mf4','mf5','mf6','mf7','mf9','mf10','mf11'].forEach(
    id=>{
    const el=ge(id);if(el)el.value='';
  });
  ge('mc7').value='ufficio';
  ge('mc8').value='attivo';
  if(ge('mf9'))ge('mf9').value='30';
  pendingSedi=[];
  existingSediIds=[];
  renderSediList()
  ;preparaFinestraCliente();
  openM('m-cli');
}


async function editCli(c){
  if(typeof c==='string'){
    try{c=JSON.parse(atob(c));}catch(e){try{c=JSON.parse(c);}catch(e2){}}
  }
  if(!c||typeof c!=='object'){toast('Errore caricamento cliente','err');return;}
  ge('mcli-title').textContent='Modifica cliente';ge('mc-edit-id').value=c.id;
  ge('mc1').value=esc(c.ragione_sociale)||'';ge('mc2').value=esc(c.piva)||'';ge('mc2b').value=esc(c.codice_fiscale)||'';
  ge('mc3').value=esc(c.citta)||'';ge('mc4').value=esc(c.referente_nome)||'';ge('mc5').value=esc(c.referente_telefono)||'';
  ge('mc6').value=esc(c.referente_email)||'';ge('mc7').value=esc(c.tipo_attivita)||'ufficio';ge('mc8').value=c.stato||'attivo';ge('mc9').value=esc(c.note_commerciali)||'';
  // Fatturazione
  if(ge('mf1'))ge('mf1').value=esc(c.ragione_sociale_fattura)||'';
  if(ge('mf2'))ge('mf2').value=esc(c.indirizzo_fattura)||'';
  if(ge('mf3'))ge('mf3').value=c.cap_fattura||'';
  if(ge('mf4'))ge('mf4').value=esc(c.citta_fattura)||'';
  if(ge('mf5'))ge('mf5').value=c.provincia_fattura||'';
  if(ge('mf6'))ge('mf6').value=esc(c.codice_sdi)||'';
  if(ge('mf7'))ge('mf7').value=esc(c.pec)||'';
  if(ge('mf8'))ge('mf8').value=c.modalita_pagamento||'';
  if(ge('mf9'))ge('mf9').value=c.giorni_pagamento||30;
  if(ge('mf10'))ge('mf10').value=esc(c.iban)||'';
  if(ge('mf11'))ge('mf11').value=esc(c.note_fatturazione)||'';
  // Carica sedi
  await loadSediForCliente(c.id);
  preparaFinestraCliente();
  openM('m-cli');
}

// ── SEDI ────────────────────────────────────────────────────
let pendingSedi = [];
let existingSediIds = [];

function chiaveSedeNormalizzata(sede) {
  return [
    sede.tipo,
    sede.nome,
    sede.via,
    sede.civico,
    sede.cap,
    sede.citta,
    sede.provincia,
    sede.zona
  ].map(function(valore) {
    return String(valore || '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, ' ');
  }).join('|');
}

function rimuoviSediDuplicate() {
  const viste = new Set();
  let rimosse = 0;

  pendingSedi = pendingSedi.filter(function(sede) {
    const chiave = chiaveSedeNormalizzata(sede);

    if (viste.has(chiave)) {
      rimosse++;
      return false;
    }

    viste.add(chiave);
    return true;
  });

  renderSediList();

  toast(
    rimosse
      ? rimosse + ' sedi duplicate rimosse. Premi Salva cliente per confermare.'
      : 'Non ci sono sedi duplicate identiche.',
    rimosse ? 'ok' : 'err'
  );
}

function renderSediList() {
  const el = ge('sedi-list');
  const cnt = ge('sedi-count');

  const numeroSediUniche = new Set(
    pendingSedi.map(chiaveSedeNormalizzata)
  ).size;

  const duplicati = pendingSedi.length - numeroSediUniche;

  if (cnt) {
    cnt.textContent = pendingSedi.length
      ? numeroSediUniche + (duplicati ? ' · ' + duplicati + ' duplicati' : '')
      : '';
  }

  if (!pendingSedi.length) {
    if (el) {
      el.innerHTML =
        '<div style="font-size:13px;color:var(--m);padding:8px">Nessuna sede aggiunta</div>';
    }
    return;
  }

  const pulsanteDuplicati = duplicati
    ? `
      <button
        type="button"
        class="btn sm"
        style="color:var(--r);margin-bottom:10px"
        onclick="rimuoviSediDuplicate()"
      >
        🗑 Elimina ${duplicati} duplicati
      </button>
    `
    : '';

  if (el) {
    el.innerHTML = pulsanteDuplicati + pendingSedi.map(function(s, i) {
      return `
        <div class="sede-card">
          <div style="flex:1">
            <div class="sede-tipo ${s.tipo}">
              ${s.tipo.toUpperCase()}${s.nome ? ' — ' + esc(s.nome) : ''}
            </div>

            <div style="font-size:13px;font-weight:500">
              ${[esc(s.via), esc(s.civico)].filter(Boolean).join(' ')}
              ${s.via || s.civico ? ' — ' : ''}
              ${esc(s.citta || '')}${s.cap ? ' ' + esc(s.cap) : ''}
            </div>

            ${s.zona
              ? `<div style="font-size:12px;color:var(--m)">${esc(s.zona)}</div>`
              : ''}
          </div>

          <button
            type="button"
            class="btn sm"
            onclick="removeSede(${i})"
            style="color:var(--r);flex-shrink:0"
          >
            ✕
          </button>
        </div>
      `;
    }).join('');
  }
}

function addSede() {
  const citta = v('ns-cit').trim();
  const via = v('ns-via').trim();

  if (!citta) {
    toast('Inserisci almeno la città', 'err');
    return;
  }

  if (!contestoCompletamentoLead && !via && typeof ROLE !== 'undefined' && ROLE === 'rappresentante') {
    toast('Inserisci anche la via della sede', 'err');
    return;
  }

  if (contestoCompletamentoLead && !via) {
    toast('Per confermare il contatto inserisci anche la via della sede', 'err');
    return;
  }

  pendingSedi.push({
    tipo: v('ns-tipo'),
    nome: v('ns-nome') || null,
    via: via || null,
    civico: v('ns-civ') || null,
    cap: v('ns-cap') || null,
    citta: citta,
    provincia: v('ns-prov') || null,
    zona: v('ns-zona') || null
  });

  [
    'ns-nome',
    'ns-via',
    'ns-civ',
    'ns-cap',
    'ns-cit',
    'ns-prov',
    'ns-zona'
  ].forEach(function(id) {
    const campo = ge(id);
    if (campo) campo.value = '';
  });

  renderSediList();
  toast('Sede aggiunta', 'ok');
}

function removeSede(i){pendingSedi.splice(i,1);renderSediList();}

// Sedi per le tendine degli interventi. Il tecnico, con le policy per ruolo
// (sql/08), legge da sedi_cliente solo i clienti dei suoi interventi: per un
// intervento nuovo usa la RPC con solo tipo, nome e indirizzo.
// Se la RPC non esiste ancora resta la lettura diretta.
async function leggiSediTendina(cid){
  if(ROLE==='tecnico'){
    const r=await db.rpc('elenco_sedi_cliente',{p_cliente_id:cid});
    if(!r.error) return r;
  }
  return await db.from('sedi_cliente').select('id,tipo,nome,via,civico,citta').eq('cliente_id',cid).order('tipo');
}

async function loadSediForOdl(){
  const cid=v('mo1');const sel=ge('mo-sede');
  if(!cid){sel.innerHTML='<option value="">Sede principale / da definire</option>';return;}
  const {data}=await leggiSediTendina(cid);
  sel.innerHTML='<option value="">Sede principale (indirizzo cliente)</option>'+(data||[]).map(s=>`<option value="${s.id}">${(s.tipo||'sede').toUpperCase()}${s.nome?' — '+esc(s.nome):''}: ${esc(s.via||'')} ${esc(s.civico||'')} ${s.citta?'('+esc(s.citta)+')':''}</option>`).join('');
}

async function loadSediTec(){
  const cid=v('tc1');const sel=ge('tc1-sede');
  if(!cid){sel.innerHTML='<option value="">Sede principale / da definire</option>';return;}
  const {data}=await leggiSediTendina(cid);
  sel.innerHTML='<option value="">Sede principale (indirizzo cliente)</option>'+(data||[]).map(s=>`<option value="${s.id}">${(s.tipo||'sede').toUpperCase()}${s.nome?' — '+esc(s.nome):''}: ${esc(s.via||'')} ${esc(s.civico||'')} ${s.citta?'('+esc(s.citta)+')':''}</option>`).join('');
}

async function loadSediForCliente(cliId){
  const {data}=await db.from('sedi_cliente').select('*').eq('cliente_id',cliId).order('tipo');
  pendingSedi=(data||[]).map(s=>({...s,_existing:true}));
  existingSediIds=(data||[]).map(s=>s.id);
  renderSediList();
}



async function saveCliSedi(cliId) {
  if (!puoModificareClienti()) {
    toast('I clienti sono in sola lettura per il tuo ruolo', 'err');
    return false;
  }

  // Elimina soltanto le sedi che hai tolto dalla lista.
  const sediMantenute = pendingSedi.filter(function(sede) {
    return sede._existing && sede.id;
  });

  const idsDaEliminare = existingSediIds.filter(function(id) {
    return !sediMantenute.some(function(sede) {
      return sede.id === id;
    });
  });

 if (idsDaEliminare.length) {
  let eliminate = 0;
  const errori = [];

  for (const id of idsDaEliminare) {
    const { data, error } = await db
      .from('sedi_cliente')
      .delete()
      .eq('cliente_id', cliId)
      .eq('id', id)
      .select('id');

    if (error) {
      errori.push(error.message || 'Errore sconosciuto');
      continue;
    }

    if (!data || !data.length) {
      errori.push('Permesso mancante o sede collegata a un presidio');
      continue;
    }

    eliminate++;
  }

  if (errori.length) {
    toast(
      'Eliminate ' + eliminate + ' sedi. ' +
      errori.length + ' non eliminabili: ' + errori[0],
      'err'
    );
    return false;
  }
}

  // Inserisce soltanto le sedi appena aggiunte.
  const nuoveSedi = pendingSedi
    .filter(function(sede) {
      return !sede._existing;
    })
    .map(function(sede) {
      const { _existing, id, ...datiSede } = sede;
      return {
        ...datiSede,
        cliente_id: cliId
      };
    });

  if (nuoveSedi.length) {
    const { error: erroreInserimento } = await db
      .from('sedi_cliente')
      .insert(nuoveSedi);

    if (erroreInserimento) {
      toast('Errore salvataggio nuove sedi: ' + erroreInserimento.message, 'err');
      return false;
    }
  }

  existingSediIds = sediMantenute.map(function(sede) {
    return sede.id;
  });

  return true;
}

// F16.46 (js/147): righe delle sedi della scheda aperta (con sql/124 anche km e scheda accesso)
let sediSchedaCliente = [];
async function loadSediDetail(cliId){
  const {data}=await db.from('sedi_cliente').select('*').eq('cliente_id',cliId).order('tipo');
  sediSchedaCliente=data||[];
  if(!data?.length)return'<div class="empty">Nessuna sede. Modifica il cliente per aggiungerne.</div>';
  return data.map(s=>`<div class="sede-card" style="margin-bottom:8px">
    <div style="flex:1">
      <div class="sede-tipo ${s.tipo}">${s.tipo.toUpperCase()}${s.nome?' — '+esc(s.nome):''}</div>
      <div style="font-size:13px;font-weight:500">${[esc(s.via),esc(s.civico)].filter(Boolean).join(' ')}${(s.via||s.civico)?` — ${esc(s.citta||'')}`:esc(s.citta||'')}</div>
      ${s.cap||s.provincia?`<div style="font-size:12px;color:var(--m)">${esc(s.cap||'')} ${s.provincia||''}</div>`:''}
      ${s.zona?`<div style="font-size:12px;color:var(--m)">${s.zona}</div>`:''}
      ${s.referente_nome?`<div style="font-size:12px;margin-top:2px" data-referente-sede="${s.id}">👤 Referente: <b>${esc(s.referente_nome)}</b>${s.referente_ruolo?' · '+esc(s.referente_ruolo):''}${s.referente_telefono?' · '+esc(s.referente_telefono):''}</div>`:''}
      <div data-duvri-sede="${s.id}"></div>
      <div data-dati-sede="${s.id}"></div>
      ${canAccessPage('sede-detail')?`<button type="button" class="btn sm" style="margin-top:6px" data-apri-sede="${s.id}" onclick="apriSchedaSede(this.dataset.apriSede)">🏢 Apri la scheda della sede</button>`:''}
    </div>
  </div>`).join('');
}


async function saveCli(){
  const rag=v('mc1').trim();if(!rag){toast('Inserisci la ragione sociale','err');return;}
  if (!controllaObbligatoriClienteRappresentante()) return;
  const eid=v('mc-edit-id');
    const completamentoLead = contestoCompletamentoLead;
  const payload={
    ragione_sociale:rag,piva:v('mc2')||null,codice_fiscale:v('mc2b')||null,
    citta:v('mc3')||null,referente_nome:v('mc4')||null,referente_telefono:v('mc5')||null,
    referente_email:v('mc6')||null,tipo_attivita:v('mc7'),stato:v('mc8'),note_commerciali:v('mc9')||null,
    ragione_sociale_fattura:v('mf1')||null,indirizzo_fattura:v('mf2')||null,
    cap_fattura:v('mf3')||null,citta_fattura:v('mf4')||null,provincia_fattura:v('mf5')||null,
    codice_sdi:v('mf6')||null,pec:v('mf7')||null,modalita_pagamento:v('mf8')||null,
    giorni_pagamento:parseInt(v('mf9'))||30,iban:v('mf10')||null,note_fatturazione:v('mf11')||null,
  };
  // F11.3: banca d'appoggio per le RIBA (js/45; vuoto senza sql/47 o per gli altri ruoli)
  if (typeof datiBancaRibaCliente === 'function') {
    const banca = datiBancaRibaCliente();
    if (banca === null) return;
    Object.assign(payload, banca);
  }

  if (completamentoLead) {
  const mancanti = [];

  if (!payload.piva) {
    mancanti.push('P.IVA');
  }

  const esisteSedeCompleta = pendingSedi.some(function(sede) {
    return (
      String(sede.via || '').trim() &&
      String(sede.citta || '').trim()
    );
  });

  if (!esisteSedeCompleta) {
    mancanti.push('una sede con via e città');
  }

  if (mancanti.length) {
    toast(
      'Per confermare il contatto completa: ' + mancanti.join(', '),
      'err'
    );
    return;
  }
}
  // Il cliente creato dal rappresentante viene assegnato a lui.
if (!eid && ROLE === 'rappresentante') {
  payload.rappresentante_id = ME.id;
}
  let cliId=eid;
  let error;
  // F24.8 (js/195, sql/382): referente e dati di fatturazione di prima, per l'avviso
  const clientePrimaDelCambio = eid && typeof leggiClientePrimaDelCambio === 'function' ? await leggiClientePrimaDelCambio(eid) : null;
  if(eid){({error}=await db.from('clienti').update(payload).eq('id',eid));}
  else{
    const {data:nd,error:ne}=await db.from('clienti').insert(payload).select().single();
    error=ne;if(nd)cliId=nd.id;
  }
  if(error){toast('Errore: '+error.message,'err');
    return;

  }


if (cliId) {
  const sediSalvate = await saveCliSedi(cliId);
  if (!sediSalvate) return;
}
  // F24.8: referente o fatturazione cambiati → «aggiorna nelle pratiche aperte» e avviso
  if (clientePrimaDelCambio && typeof avvisaCambioDatiCliente === 'function') {
    await avvisaCambioDatiCliente(eid, clientePrimaDelCambio, payload).catch(function(e) { console.warn('Avviso del cambio del cliente:', e); });
  }
    if (completamentoLead) {
    const { error: erroreFase } = await db
      .from('pipeline_crm')
      .update({
        fase: 'qualificato',
        aggiornato_il: new Date().toISOString()
      })
      .eq('id', completamentoLead.pipelineId)
      .eq('rappresentante_id', ME.id);

    if (erroreFase) {
      toast(
        'Anagrafica salvata, ma errore aggiornamento lead: ' +
        erroreFase.message,
        'err'
      );
      return;
    }

    contestoCompletamentoLead = null;
  }
closeM('m-cli');

toast(
  completamentoLead
    ? 'Contatto confermato e anagrafica completata ✓'
    : (eid ? 'Cliente aggiornato ✓' : 'Cliente creato ✓'),
  'ok'
);
  if(ROLE==='segreteria') { await loadCS(); await loadDashSegreteria(); }
  pendingSedi=[];existingSediIds=[];
  await loadCS();loadCli();loadDash();

    if (completamentoLead) {
    await loadTrattative();
  }
}


// ── F24.8 — TAB DELLA SCHEDA CLIENTE: PREVENTIVI, FATTURE E INCASSI,
// RICHIESTE E RECLAMI, FASCICOLO ──────────────────────────────────────
// Ogni tab si carica quando si tocca (nessuna richiesta in più all'apertura
// del cliente) e solo per i ruoli che il database fa leggere (RLS):
// - 🧾 Preventivi: titolare, segreteria, Acquisti, contabile, rappresentante
//   (i suoi); «Apri ›» = indirizzo #/preventivo/<id> (js/47: il
//   rappresentante va su «I miei preventivi» col numero cercato);
// - 💶 Fatture e incassi: titolare, segreteria, Acquisti, contabile,
//   rappresentante (i suoi clienti): fatturato, da incassare, scaduto, rate
//   aperte e fatture; «Apri ›» per chi ha la pagina Fatture;
// - 📨 Richieste e reclami: titolare, capo tecnico, segreteria, Acquisti
//   (chi legge le richieste dei clienti); «Gestisci» = finestra di js/05;
// - 📚 Fascicolo: documenti del cliente divisi per sede (con «🏢 Apri la
//   sede», js/195) e quelli senza sede.
// Prezzi d'acquisto: mai (solo importi di vendita, che il ruolo già legge).
const TAB_SCHEDA_CLIENTE = {
  preventivi: { tab: 'cd-tab-preventivi', box: 'cd-preventivi', ruoli: ['titolare', 'segreteria', 'commerciale', 'contabile', 'rappresentante'], carica: 'caricaPreventiviCliente' },
  fatture: { tab: 'cd-tab-fatture', box: 'cd-fatture', ruoli: ['titolare', 'segreteria', 'commerciale', 'contabile', 'rappresentante'], carica: 'caricaFattureIncassiCliente' },
  richieste: { tab: 'cd-tab-richieste', box: 'cd-richieste', ruoli: ['titolare', 'capo_tecnico', 'segreteria', 'commerciale'], carica: 'caricaRichiesteReclamiCliente' },
  fascicolo: { tab: 'cd-tab-fascicolo', box: 'cd-fascicolo', ruoli: null, carica: 'caricaFascicoloCliente' }
};

function impostaTabSchedaCliente(clienteId) {
  Object.keys(TAB_SCHEDA_CLIENTE).forEach(function(k) {
    const t = TAB_SCHEDA_CLIENTE[k];
    const tab = ge(t.tab);
    const box = ge(t.box);
    const visibile = !t.ruoli || t.ruoli.includes(ROLE);
    if (tab) tab.style.display = visibile ? '' : 'none';
    if (box) box.innerHTML = '<div class="load">Caricamento...</div>';
    // tab già aperta (cliente cambiato): si ricarica subito; tab nascosta = si torna ad Anagrafica
    if (tab && tab.classList.contains('on')) {
      if (visibile) window[t.carica](clienteId);
      else { const prima = document.querySelector('#pg-cliente-detail .tabs .tab'); if (prima) prima.click(); }
    }
  });
}

function rigaTabCliente(testo, sotto, bottone, extra) {
  return '<div class="cd-riga-tab" style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-bottom:0.5px solid var(--bo)' + (extra || '') + '">' +
    '<div style="flex:1;min-width:0;overflow-wrap:anywhere"><div style="font-size:13px;font-weight:600">' + testo + '</div>' +
    (sotto ? '<div style="font-size:12px;color:var(--m);margin-top:2px">' + sotto + '</div>' : '') + '</div>' +
    (bottone || '') + '</div>';
}

function bottoneApriCollegatoCliente(oggetto, id, etichetta) {
  if (!id || typeof collegatoApribile !== 'function' || !collegatoApribile(oggetto)) return '';
  return '<button type="button" class="btn sm p" data-apri="' + esc(oggetto) + '" data-id="' + esc(String(id)) + '" onclick="apriCollegatoScheda(this.dataset.apri,this.dataset.id)">' + (etichetta || 'Apri ›') + '</button>';
}

function cdTabAncoraAperta(clienteId) {
  return currentCliId === clienteId && ge('pg-cliente-detail') && ge('pg-cliente-detail').classList.contains('on');
}

async function caricaPreventiviCliente(clienteId) {
  const box = ge('cd-preventivi');
  if (!box || !clienteId) return;
  box.innerHTML = '<div class="load">Caricamento...</div>';
  const { data, error } = await db.from('preventivi')
    .select('id,numero,oggetto,stato,data_emissione,data_scadenza,totale_imponibile')
    .eq('cliente_id', clienteId).order('numero', { ascending: false }).limit(200);
  if (!cdTabAncoraAperta(clienteId)) return;
  if (error) { box.innerHTML = '<div class="empty">I preventivi di questo cliente non sono visibili con il tuo ruolo.</div>'; return; }
  if (!data || !data.length) { box.innerHTML = '<div class="empty">Nessun preventivo per questo cliente.</div>'; return; }
  const righe = data.map(function(p) {
    const stato = typeof nomeStatoScheda === 'function' ? nomeStatoScheda('preventivo', p.stato) : (p.stato || '');
    return rigaTabCliente(
      'Preventivo n. ' + esc(p.numero != null ? String(p.numero) : '—') + (p.oggetto ? ' · ' + esc(p.oggetto) : ''),
      [esc(stato), p.data_emissione ? 'del ' + esc(fd(p.data_emissione)) : '',
        p.totale_imponibile != null && typeof euroPreventivo === 'function' ? esc(euroPreventivo(p.totale_imponibile)) + ' + IVA' : ''].filter(Boolean).join(' · '),
      bottoneApriCollegatoCliente('preventivo', p.id));
  });
  box.innerHTML = '<div style="font-size:12px;color:var(--m);margin-bottom:4px">' + data.length + (data.length === 1 ? ' preventivo' : ' preventivi') + ', dal più recente</div>' +
    (typeof listaCorta === 'function' ? listaCorta(righe, 10) : righe.join(''));
}

async function caricaFattureIncassiCliente(clienteId) {
  const box = ge('cd-fatture');
  if (!box || !clienteId) return;
  box.innerHTML = '<div class="load">Caricamento...</div>';
  const oggi = dataLocaleISO();
  const [rf, rs] = await Promise.all([
    db.from('fatture').select('id,numero,stato,stato_pagamento,tipo_documento,origine,data_emissione,totale')
      .eq('cliente_id', clienteId).is('eliminato_il', null).order('creato_il', { ascending: false }).limit(200),
    db.from('fatture_scadenze').select('id,numero_rata,data_scadenza,importo,importo_pagato,stato,fatture!inner(id,numero,stato,tipo_documento,cliente_id,eliminato_il)')
      .eq('fatture.cliente_id', clienteId).eq('fatture.stato', 'emessa').eq('fatture.tipo_documento', 'fattura').is('fatture.eliminato_il', null)
      .in('stato', ['aperta', 'insoluta', 'sollecitata', 'parzialmente_pagata']).order('data_scadenza', { ascending: true }).limit(500)
  ]);
  if (!cdTabAncoraAperta(clienteId)) return;
  if (rf.error) { box.innerHTML = '<div class="empty">Le fatture di questo cliente non sono visibili con il tuo ruolo.</div>'; return; }
  const fatture = rf.data || [];
  const rateVisibili = !rs.error;
  const rate = (rs.error ? [] : (rs.data || [])).filter(function(s) { return typeof residuoRata === 'function' ? residuoRata(s) > 0 : true; });
  const residuo = function(s) { return typeof residuoRata === 'function' ? residuoRata(s) : (Number(s.importo) || 0) - (Number(s.importo_pagato) || 0); };
  const annoCorrente = oggi.slice(0, 4);
  const fatturatoAnno = fatture.filter(function(f) { return f.stato === 'emessa' && String(f.data_emissione || '').slice(0, 4) === annoCorrente; })
    .reduce(function(t, f) { return t + (f.tipo_documento === 'nota_credito' ? -1 : 1) * (Number(f.totale) || 0); }, 0);
  const daIncassare = rate.reduce(function(t, s) { return t + residuo(s); }, 0);
  const scadute = rate.filter(function(s) { return s.data_scadenza < oggi || s.stato === 'insoluta'; });
  const scaduto = scadute.reduce(function(t, s) { return t + residuo(s); }, 0);
  const pagina = canAccessPage('fatture');
  const testa = '<div class="g2" style="margin-bottom:12px">' +
    ir('Fatturato ' + annoCorrente + ' (IVA compresa)', euro(fatturatoAnno)) +
    ir('Da incassare', rateVisibili ? euro(daIncassare) : 'non visibile con il tuo ruolo') +
    ir('Scaduto o insoluto', !rateVisibili ? 'non visibile con il tuo ruolo' : (scaduto > 0 ? euro(scaduto) + ' (' + scadute.length + (scadute.length === 1 ? ' rata)' : ' rate)') : 'niente')) +
    ir('Fatture', String(fatture.length)) +
  '</div>';
  const righeRate = rate.map(function(s) {
    const f = s.fatture || {};
    const late = s.data_scadenza < oggi;
    return rigaTabCliente('Fattura n. ' + esc(f.numero || '—') + ' · rata ' + esc(String(s.numero_rata || 1)) + ' ' + bsPag(s.stato),
      'scadenza ' + esc(fd(s.data_scadenza)) + (late ? ' <b style="color:var(--r)">(scaduta da ' + giorniTraISO(s.data_scadenza, oggi) + ' gg)</b>' : '') + ' · da incassare <b>' + esc(euro(residuo(s))) + '</b>',
      pagina ? bottoneApriCollegatoCliente('fattura', f.id) : '', late ? ';border-left:3px solid var(--r);padding-left:8px' : '');
  });
  const righeFatture = fatture.map(function(f) {
    const tipo = f.tipo_documento === 'nota_credito' ? 'Nota di credito' : ({ anticipo: 'Fattura d\'anticipo', finale: 'Fattura finale' }[f.origine] || 'Fattura');
    return rigaTabCliente(esc(tipo) + (f.numero ? ' n. ' + esc(f.numero) : ' (bozza)') + ' ' + (f.stato === 'emessa' ? bsPag(f.stato_pagamento) : bs(f.stato)),
      [f.data_emissione ? 'del ' + esc(fd(f.data_emissione)) : '', f.totale != null ? esc(euro(f.totale)) : ''].filter(Boolean).join(' · '),
      pagina ? bottoneApriCollegatoCliente('fattura', f.id) : '');
  });
  box.innerHTML = testa +
    '<div style="font-size:13px;font-weight:600;margin:6px 0">📅 Rate da incassare' + (rate.length ? ' (' + rate.length + ')' : '') + '</div>' +
    (rate.length ? listaCorta(righeRate, 5) : '<div class="empty" style="padding:8px">Nessuna rata da incassare.</div>') +
    '<div style="font-size:13px;font-weight:600;margin:14px 0 6px">💶 Fatture</div>' +
    (fatture.length ? listaCorta(righeFatture, 5) : '<div class="empty" style="padding:8px">Nessuna fattura.</div>') +
    (!pagina ? '<div style="font-size:12px;color:var(--m);margin-top:8px">Le fatture si aprono dalla pagina Fatture (segreteria e titolare).</div>' : '');
}

async function caricaRichiesteReclamiCliente(clienteId) {
  const box = ge('cd-richieste');
  if (!box || !clienteId) return;
  box.innerHTML = '<div class="load">Caricamento...</div>';
  const { data, error } = await db.from('ticket_clienti').select('*')
    .eq('cliente_id', clienteId).is('eliminato_il', null).order('creato_il', { ascending: false }).limit(200);
  if (!cdTabAncoraAperta(clienteId)) return;
  if (error) { box.innerHTML = '<div class="empty">Le richieste di questo cliente non sono visibili con il tuo ruolo.</div>'; return; }
  const nomi = { segnalazione: '🚨 Segnalazione', intervento: '🔧 Richiesta intervento', preventivo: '💼 Richiesta preventivo', reclamo: '⚠️ Reclamo' };
  const lista = data || [];
  const reclamiAperti = lista.filter(function(t) { return t.tipo === 'reclamo' && t.stato !== 'chiuso'; }).length;
  const aperte = lista.filter(function(t) { return t.stato !== 'chiuso'; }).length;
  let bottoneReclamo = '';
  if (typeof puoAprireReclamo === 'function' && puoAprireReclamo() && typeof verificaReclamiDisponibili === 'function' && (await verificaReclamiDisponibili())) {
    bottoneReclamo = htmlBottoneReclamo({ cliente: clienteId });
  }
  const righe = lista.map(function(t) {
    const reclamo = t.tipo === 'reclamo';
    return rigaTabCliente((nomi[t.tipo] ? esc(nomi[t.tipo]) + ': ' : '') + esc(t.titolo || 'Richiesta'),
      [esc(String(t.stato || '').replace(/_/g, ' ')), 'del ' + esc(fd(String(t.creato_il || '').slice(0, 10))),
        reclamo && typeof htmlRigaPrimaRispostaReclamo === 'function' ? htmlRigaPrimaRispostaReclamo(t) : ''].filter(Boolean).join(' · '),
      typeof apriTicket === 'function' ? '<button type="button" class="btn sm p" data-id="' + esc(t.id) + '" onclick="apriTicket(this.dataset.id)">Gestisci</button>' : '',
      reclamo && t.stato !== 'chiuso' ? ';border-left:3px solid var(--r);padding-left:8px' : '');
  });
  box.innerHTML = '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">' + bottoneReclamo +
      '<span style="font-size:12px;color:var(--m)">' + aperte + (aperte === 1 ? ' aperta' : ' aperte') + ' su ' + lista.length +
      (reclamiAperti ? ' · <b style="color:var(--r)">' + reclamiAperti + (reclamiAperti === 1 ? ' reclamo aperto' : ' reclami aperti') + '</b>' : '') + '</span></div>' +
    (righe.length ? listaCorta(righe, 10) : '<div class="empty">Nessuna richiesta di questo cliente.</div>');
}

async function caricaFascicoloCliente(clienteId) {
  const box = ge('cd-fascicolo');
  if (!box || !clienteId) return;
  box.innerHTML = '<div class="load">Caricamento...</div>';
  const [rd, rs] = await Promise.all([
    db.from('documenti_cliente').select('*').eq('cliente_id', clienteId).order('caricato_il', { ascending: false }).limit(500),
    db.from('sedi_cliente').select('id,tipo,nome,via,civico,citta').eq('cliente_id', clienteId).order('tipo')
  ]);
  if (!cdTabAncoraAperta(clienteId)) return;
  if (rd.error) { box.innerHTML = '<div class="empty">Il fascicolo di questo cliente non è visibile con il tuo ruolo.</div>'; return; }
  box.innerHTML = htmlFascicoloDocumenti(rd.data || [], rs.data || [], true);
}

// Documenti divisi per sede (usato anche dalla scheda della sede, js/195)
function htmlFascicoloDocumenti(docs, sedi, conSedi) {
  const perSede = {};
  docs.forEach(function(d) { const k = ('sede_id' in d && d.sede_id) ? d.sede_id : ''; (perSede[k] = perSede[k] || []).push(d); });
  const riga = function(d) {
    const inviato = !!d.pubblicato_il;
    return rigaTabCliente('📎 ' + esc(d.nome_file || 'Documento'),
      [esc(d.tipo_documento || ''), d.note ? esc(d.note) : '', d.caricato_il ? esc(fd(String(d.caricato_il).slice(0, 10))) : '',
        inviato ? '<span style="color:var(--g)">🔒 inviato al cliente</span>' : (d.visibile_cliente === false ? 'interno' : '')].filter(Boolean).join(' · '),
      d.storage_path ? '<button type="button" class="btn sm" data-id="' + esc(d.id) + '" data-path="' + esc(d.storage_path) + '" data-nome="' + esc(d.nome_file || '') + '" onclick="scaricaDocumento(this.dataset.id,this.dataset.path,this.dataset.nome)">⬇️ Scarica</button>' : '');
  };
  const gruppi = [];
  if (conSedi) {
    sedi.forEach(function(s) {
      const elenco = perSede[s.id] || [];
      const titolo = '📍 ' + esc((s.tipo || 'sede').toUpperCase() + (s.nome ? ' — ' + s.nome : '')) +
        '<span style="font-weight:400;color:var(--m)"> · ' + esc([[s.via, s.civico].filter(Boolean).join(' '), s.citta].filter(Boolean).join(', ')) + '</span>';
      gruppi.push('<div class="card" style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
        '<div style="font-size:13px;font-weight:600">' + titolo + ' <span class="so-col-n">' + elenco.length + '</span></div>' +
        (canAccessPage('sede-detail') ? '<button type="button" class="btn sm" data-apri-sede="' + esc(s.id) + '" onclick="apriSchedaSede(this.dataset.apriSede)">🏢 Apri la sede</button>' : '') + '</div>' +
        (elenco.length ? listaCorta(elenco.map(riga), 5) : '<div style="font-size:12px;color:var(--m);padding:6px 0">Nessun documento di questa sede.</div>') + '</div>');
    });
    const senza = perSede[''] || [];
    if (senza.length) gruppi.push('<div class="card" style="margin-bottom:10px"><div style="font-size:13px;font-weight:600">📁 Documenti del cliente (senza sede) <span class="so-col-n">' + senza.length + '</span></div>' + listaCorta(senza.map(riga), 5) + '</div>');
  } else {
    gruppi.push(docs.length ? listaCorta(docs.map(riga), 10) : '<div class="empty">Nessun documento per questa sede.</div>');
  }
  return '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Documenti caricati e documenti finali pubblicati dalle commesse (dichiarazioni, certificati, verbali).' +
    (conSedi ? ' I rapportini degli interventi sono nella tab Documenti.' : '') + '</div>' + gruppi.join('');
}
