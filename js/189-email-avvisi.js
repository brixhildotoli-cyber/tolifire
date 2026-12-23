// ── F24.1 EMAIL DEGLI AVVISI (sql/376) ───────────────────────────────
// Alle 8:00 dei giorni lavorativi un workflow n8n manda a ognuno l'email
// con i SUOI avvisi scaduti o da fare oggi (stesse regole della campanella,
// js/58); chi non ne ha non riceve niente. Alle 17:00 la sintesi solo a
// capo tecnico e titolare (commesse da prendere in carico, domande,
// materiali in ritardo, spese con esito). Le email le prepara il database
// (avvisi_da_notificare, chiave dedicata di n8n), le manda n8n: il sito
// non manda niente.
// Qui, nella finestra 🔔 Avvisi, il riquadro "✉️ Email degli avvisi":
// ognuno accende o spegne le sue (imposta_mia_email_avvisi) e vede
// l'anteprima della sua email di oggi (anteprima_email_avvisi, senza
// mandarla); il titolare vede anche chi le ha spente, chi non ha l'email
// in anagrafica e le ultime preparazioni. Con "Entra come" le scelte si
// vedono ma non si cambiano.
// Senza sql/376 (email_avvisi_attiva assente): nessun riquadro, nessun
// errore. Nessun bottone o flusso di oggi cambia.

const EMAIL_AVVISI = { attiva: null, dati: null };

async function verificaEmailAvvisiDisponibile() {
  if (EMAIL_AVVISI.attiva !== null) return EMAIL_AVVISI.attiva;
  try {
    const { data, error } = await db.rpc('email_avvisi_attiva');
    EMAIL_AVVISI.attiva = !error && data === true;
  } catch (e) { EMAIL_AVVISI.attiva = false; }
  return EMAIL_AVVISI.attiva;
}

// Indirizzo del sito per i link dell'anteprima (senza #...)
function indirizzoSitoEmailAvvisi() {
  return location.origin + location.pathname;
}

function nascondiBoxEmailAvvisi() {
  const box = ge('avv-email');
  if (box) box.style.display = 'none';
}

async function disegnaBoxEmailAvvisi() {
  const lista = ge('avv-elenco');
  if (!lista) return;
  if (!(await verificaEmailAvvisiDisponibile())) { nascondiBoxEmailAvvisi(); return; }
  const { data, error } = await db.rpc('mia_email_avvisi');
  if (error || !data) {
    if (error) console.warn('Email degli avvisi:', error.message);
    nascondiBoxEmailAvvisi();
    return;
  }
  EMAIL_AVVISI.dati = data;
  let box = ge('avv-email');
  if (!box) {
    box = document.createElement('div');
    box.id = 'avv-email';
    box.className = 'avv-push';
    const filtri = ge('avv-filtri');
    (filtri || lista).parentNode.insertBefore(box, filtri || lista);
  }
  box.style.display = '';
  box.innerHTML = htmlBoxEmailAvvisi(data);
}

function htmlBoxEmailAvvisi(d) {
  const bloccato = d.come ? ' disabled' : '';
  const spunta = function(id, val, testo) {
    return '<label style="display:flex;gap:6px;align-items:flex-start;font-weight:400"><input type="checkbox" id="' + id + '"' +
      (val ? ' checked' : '') + bloccato + ' onchange="salvaMiaEmailAvvisi()" style="margin-top:2px"><span>' + testo + '</span></label>';
  };
  let h = '<div><b>✉️ Email degli avvisi</b></div>' +
    '<div style="display:flex;flex-direction:column;gap:4px;margin:6px 0">' +
      spunta('avem-mattina', d.mattina, 'alle 8:00 i miei avvisi <b>scaduti o da fare oggi</b> (se non ne ho, niente email)') +
      (d.sera_prevista ? spunta('avem-sera', d.sera, 'alle 17:00 la <b>sintesi</b> (commesse da prendere in carico, domande, materiali in ritardo, spese con esito)') : '') +
    '</div>';
  if (!d.ha_email) h += '<div class="al2 w" style="margin:6px 0">Nella tua anagrafica non c\'è l\'email: le email non possono arrivarti. ' + (ROLE === 'titolare' ? 'Va aggiunta nell\'anagrafica della persona.' : 'Chiedi al titolare di aggiungerla.') + '</div>';
  if (d.come) h += '<div style="font-size:12px;color:var(--m)">Con «Entra come» qui vedi le TUE scelte e la TUA anteprima, non quelle di questa persona, e non le cambi: le email sono una scelta di ognuno.</div>';
  h += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
    '<button type="button" class="btn sm" onclick="anteprimaMiaEmailAvvisi(\'mattina\')">👁️ La mia email delle 8:00</button>' +
    (d.sera_prevista ? '<button type="button" class="btn sm" onclick="anteprimaMiaEmailAvvisi(\'sera\')">👁️ La mia sintesi delle 17:00</button>' : '') +
    '</div><div id="avem-anteprima"></div>';
  if (ROLE === 'titolare' && Array.isArray(d.spente)) h += htmlTitolareEmailAvvisi(d);
  return h;
}

function htmlTitolareEmailAvvisi(d) {
  const nomeRuolo = function(r) { return etichettaRuolo(r); };
  const spente = (d.spente || []).map(function(p) {
    const cosa = [p.mattina === false ? 'delle 8:00' : '', p.sera === false && ['titolare', 'informatico', 'capo_tecnico'].includes(p.ruolo) ? 'delle 17:00' : '']
      .filter(Boolean).join(' e ');
    return '<li>' + esc(p.nome || '—') + ' (' + esc(nomeRuolo(p.ruolo)) + '): spenta l\'email ' + esc(cosa) +
      (p.il ? ' il ' + esc(new Date(p.il).toLocaleDateString('it-IT')) : '') + '</li>';
  });
  const senza = (d.senza_email || []).map(function(n) { return '<li>' + esc(n || '—') + '</li>'; });
  const ultimi = (d.ultimi || []).map(function(u) {
    return '<li>' + esc(new Date(u.il).toLocaleString('it-IT')) + ' · ' + (u.momento === 'sera' ? 'sintesi delle 17:00' : 'email delle 8:00') +
      ': ' + Number(u.persone || 0) + ' persone, ' + Number(u.voci || 0) + ' voci' + (u.prova ? ' (prova)' : '') +
      (u.ripetizioni ? ' · ripetuta ' + Number(u.ripetizioni) + ' volte' : '') + '</li>';
  });
  return '<details class="avv-push-imp"><summary>👥 Chi le ha spente (' + spente.length + ') e invii (titolare)</summary>' +
    (d.chiave_impostata
      ? ''
      : '<div class="al2 w" style="margin:6px 0">L\'invio automatico non è ancora acceso: manca il collegamento con n8n (lo prepara Erika). Intanto l\'anteprima mostra cosa arriverebbe.</div>') +
    '<div style="font-size:13px;margin-top:6px"><b>Hanno spento le email:</b>' +
      (spente.length ? '<ul style="margin:4px 0 0 18px">' + spente.join('') + '</ul>' : ' nessuno') + '</div>' +
    '<div style="font-size:13px;margin-top:6px"><b>Senza email in anagrafica (non ricevono niente):</b>' +
      (senza.length ? '<ul style="margin:4px 0 0 18px">' + senza.join('') + '</ul>' : ' nessuno') + '</div>' +
    '<div style="font-size:13px;margin-top:6px"><b>Ultime preparazioni:</b>' +
      (ultimi.length ? '<ul style="margin:4px 0 0 18px">' + ultimi.join('') + '</ul>' : ' ancora nessuna') + '</div>' +
    '</details>';
}

async function salvaMiaEmailAvvisi() {
  const d = EMAIL_AVVISI.dati || {};
  const m = ge('avem-mattina');
  const s = ge('avem-sera');
  const mattina = m ? m.checked : d.mattina !== false;
  const sera = s ? s.checked : d.sera !== false;
  const { data, error } = await db.rpc('imposta_mia_email_avvisi', { p_mattina: mattina, p_sera: sera });
  if (error) {
    toast('Errore: ' + error.message, 'err');
    disegnaBoxEmailAvvisi().catch(function() {});
    return;
  }
  toast((mattina || (d.sera_prevista && sera)) ? '✉️ Scelta salvata' : '✉️ Email degli avvisi spente: li vedi solo nella campanella', 'ok');
  EMAIL_AVVISI.dati = data;
  disegnaBoxEmailAvvisi().catch(function() {});
}

async function anteprimaMiaEmailAvvisi(momento) {
  const box = ge('avem-anteprima');
  if (!box) return;
  box.innerHTML = '<div style="font-size:12px;color:var(--m);margin-top:6px">⏳ Preparo l\'anteprima…</div>';
  const { data, error } = await db.rpc('anteprima_email_avvisi', { p_momento: momento, p_sito_url: indirizzoSitoEmailAvvisi() });
  if (error) { box.innerHTML = ''; toast('Errore: ' + error.message, 'err'); return; }
  if (!data || !data.email) {
    box.innerHTML = '<div style="font-size:13px;margin-top:6px">' + esc((data && data.motivo) || 'Niente da mandare oggi') + '</div>';
    return;
  }
  box.innerHTML = '<div style="margin-top:8px;font-size:12px;color:var(--m)">Anteprima (non viene mandata):</div>' +
    '<div style="font-size:13px;margin:4px 0"><b>' + esc(data.email.oggetto) + '</b></div>' +
    '<pre style="white-space:pre-wrap;font-family:inherit;font-size:12px;background:#fff;border:1px solid #ddd;border-radius:8px;padding:8px;max-height:260px;overflow:auto;margin:0">' +
    esc(data.email.testo) + '</pre>';
}

// La finestra Avvisi (js/58) mostra il riquadro in cima (come js/59).
(function() {
  if (typeof apriAvvisi !== 'function') return;
  const apriAvvisiPrimaEmail = apriAvvisi;
  apriAvvisi = async function() {
    const r = await apriAvvisiPrimaEmail.apply(this, arguments);
    disegnaBoxEmailAvvisi().catch(function() {});
    return r;
  };
})();
