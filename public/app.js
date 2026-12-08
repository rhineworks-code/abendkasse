/* Abendkasse – Frontend (Vanilla JS, keine Abhängigkeiten) */
(() => {
  const $app = document.getElementById('app');
  const $who = document.getElementById('who');
  const $toast = document.getElementById('toast');
  const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  const KEYS = ['A', 'B', 'C', 'D', 'E', 'F'];

  let token = localStorage.getItem('ak_token') || '';
  let me = null;
  let refreshTimer = null;

  // ---------- Darstellung (Hell/Dunkel, Schriftgröße) ----------
  function applyLook() {
    const t = localStorage.getItem('ak_theme') || 'auto';
    const dark = t === 'dark' || (t === 'auto' && !window.matchMedia('(prefers-color-scheme: light)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.font = localStorage.getItem('ak_font') || 'normal';
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#14122b' : '#f6f4fb');
  }
  applyLook();
  window.matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', applyLook);

  // ---------- Helfer ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = (d) => { const t = new Date(d + 'T12:00:00Z'); return `${WD[t.getUTCDay()]}, ${t.getUTCDate()}.${t.getUTCMonth() + 1}.`; };
  const sign = (n) => (n > 0 ? `+${n}` : `${n}`);
  const DIFF = {
    leicht: { label: 'Leicht', hint: 'Nur leichte Fragen – entspannt für jeden Tag.' },
    mittel: { label: 'Mittel', hint: 'Leichte und mittlere Fragen, keine richtig schweren.' },
    schwer: { label: 'Schwer', hint: 'Vor allem schwere Fragen, dazu mittlere.' },
    gemischt: { label: 'Gemischt', hint: 'Alle Stufen – jeder Tag geht von leicht nach schwer.' },
  };
  const LEVEL = { 1: 'leicht', 2: 'mittel', 3: 'schwer' };
  const levelBadge = (l) => `<span class="lvl l${l}" title="${LEVEL[l]}">${'●'.repeat(l)}${'○'.repeat(3 - l)}</span>`;
  function diffSeg(id, current) {
    return `<div class="seg" id="${id}">${Object.entries(DIFF).map(([k, v]) =>
      `<button type="button" data-d="${k}" class="${k === current ? 'on' : ''}">${v.label}</button>`).join('')}</div>
      <p class="small muted" id="${id}-hint" style="margin:6px 0 0">${DIFF[current].hint}</p>`;
  }
  function bindDiffSeg(id, onPick) {
    document.querySelectorAll(`#${id} button`).forEach((b) => (b.onclick = () => {
      document.querySelectorAll(`#${id} button`).forEach((x) => x.classList.toggle('on', x === b));
      document.getElementById(`${id}-hint`).textContent = DIFF[b.dataset.d].hint;
      onPick(b.dataset.d);
    }));
  }
  const HUES = [210, 330, 30, 150, 270, 0, 190, 90];
  function avatar(p, size = 36) {
    const st = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px`;
    if (p && p.avatar) return `<img class="av" style="${st}" src="/avatars/${encodeURIComponent(p.avatar)}" alt="">`;
    const name = (p && p.name) || '?';
    const hue = HUES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];
    const ini = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
    return `<span class="av ini" style="${st};background:hsl(${hue} 55% 45%)">${esc(ini)}</span>`;
  }
  function setWho() { $who.innerHTML = me ? `<a href="#/profil" class="whoa">${avatar(me, 30)}<span>${esc(me.name)}</span></a>` : ''; }

  function toast(msg, err = false) {
    $toast.textContent = msg;
    $toast.className = 'toast' + (err ? ' err' : '');
    $toast.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => ($toast.hidden = true), 3200);
  }

  async function api(path, opts = {}) {
    let res;
    try {
      res = await fetch('/api' + path, {
        method: opts.method || 'GET',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined,
      });
    } catch (e) {
      throw new Error(e.name === 'TimeoutError' ? 'Der Server antwortet nicht.' : 'Keine Verbindung zum Server.');
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && token) { logout(false); throw new Error('Bitte neu anmelden.'); }
    if (!res.ok) throw new Error(data.error || 'Fehler ' + res.status);
    return data;
  }

  function logout(go = true) {
    token = ''; me = null;
    localStorage.removeItem('ak_token');
    $who.textContent = '';
    if (go) location.hash = '#/';
  }

  // Countdown-Elemente: <span data-until="timestamp">
  setInterval(() => {
    document.querySelectorAll('[data-until]').forEach((el) => {
      const ms = +el.dataset.until - Date.now();
      if (ms <= 0) {
        el.textContent = '00:00:00';
        if (!el.dataset.fired) { el.dataset.fired = 1; setTimeout(route, 4000); }
        return;
      }
      const s = Math.floor(ms / 1000);
      el.textContent = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((x) => String(x).padStart(2, '0')).join(':');
    });
  }, 1000);

  // ---------- Push ----------
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = ['standalone', 'fullscreen', 'minimal-ui'].some((m) => window.matchMedia(`(display-mode: ${m})`).matches)
    || navigator.standalone === true
    || (isIOS && /AppleWebKit/.test(navigator.userAgent) && !/Safari\//.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent));
  if (standalone) { try { localStorage.setItem('ak_installed', '1'); } catch (e) { /* egal */ } }
  const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});

  function b64ToBytes(b64) {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
  }
  async function currentSub() {
    if (!pushSupported()) return null;
    const reg = await navigator.serviceWorker.getRegistration();
    return reg ? reg.pushManager.getSubscription() : null;
  }
  async function enablePush() {
    if (!pushSupported()) throw new Error(isIOS && !standalone ? 'Auf dem iPhone zuerst „Zum Home-Bildschirm“ hinzufügen und von dort öffnen.' : 'Dieser Browser unterstützt hier keine Push-Nachrichten (HTTPS nötig).');
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Benachrichtigungen wurden nicht erlaubt – das lässt sich in den Browser-Einstellungen ändern.');
    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const { key } = await api('/push/key');
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
    await api('/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
  }
  async function disablePush() {
    const sub = await currentSub();
    if (sub) { await api('/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {}); await sub.unsubscribe(); }
  }
  // Bestehendes Abo dieses Geräts dem angemeldeten Spieler zuordnen (z. B. nach Neuanmeldung)
  let pushSynced = false;
  async function syncPush() {
    if (pushSynced || !token) return; pushSynced = true;
    try { const sub = await currentSub(); if (sub && Notification.permission === 'granted') await api('/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } }); } catch (e) { /* egal */ }
  }

  // Stoppuhr für aufgedeckte Fragen: <span class="timer" data-start="ms" data-tempo="5">
  setInterval(() => {
    document.querySelectorAll('.timer[data-start]').forEach((el) => {
      const s = (Date.now() - +el.dataset.start) / 1000;
      const fast = s <= +el.dataset.tempo;
      el.textContent = `${fast ? '⚡ ' : '⏱ '}${s.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
      el.classList.toggle('fast', fast);
    });
    // Bilderrätsel: Bild wird in data-sec Sekunden scharf, Bonus zählt herunter
    document.querySelectorAll('.qimg.rev[data-start]').forEach((el) => {
      const f = Math.min(1, (Date.now() - +el.dataset.start) / 1000 / +el.dataset.sec);
      el.style.filter = f >= 1 ? 'none' : `blur(${(24 * Math.pow(1 - f, 1.6)).toFixed(1)}px) saturate(${(0.3 + 0.7 * f).toFixed(2)})`;
    });
    document.querySelectorAll('.revpts[data-start]').forEach((el) => {
      const s = (Date.now() - +el.dataset.start) / 1000;
      const left = Math.max(0, Math.ceil(+el.dataset.sec - s));
      el.textContent = left > 0 ? `🖼️ +${left * (+el.dataset.per)} P` : '🖼️ normale Punkte';
      el.classList.toggle('fast', left > 0);
    });
  }, 100);

  // ---------- App installieren (PWA) ----------
  let deferredInstall = null;
  const isSafariLike = isIOS; // auf iOS nutzen alle Browser WebKit und „Zum Home-Bildschirm“
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    if (token) setTimeout(maybeInstallPopup, 800);
    const pb = document.getElementById('installbox'); if (pb) renderInstallBox();
  });
  window.addEventListener('appinstalled', () => {
    localStorage.setItem('ak_installed', '1');
    deferredInstall = null;
    document.querySelector('.modal.install')?.remove();
    toast('Abendkasse ist jetzt als App installiert 🎉');
  });
  const canInstall = () => !standalone && (!!deferredInstall || isSafariLike);
  function installSnoozed() {
    const v = localStorage.getItem('ak_install_later');
    return v === 'never' || (v && Date.now() - +v < 7 * 864e5);
  }
  function maybeInstallPopup() {
    if (!token || standalone || localStorage.getItem('ak_installed') || installSnoozed()) return;
    if (document.querySelector('.modal')) return; // nicht über andere Dialoge legen
    if (deferredInstall || isSafariLike) openInstall();
  }
  const iosSteps = `
    <ol class="steps">
      <li>Unten (iPad: oben rechts) auf <b>Teilen</b> tippen <span class="shareico">⬆︎</span></li>
      <li>Nach unten scrollen und <b>„Zum Home-Bildschirm“</b> wählen</li>
      <li>Oben rechts auf <b>„Hinzufügen“</b> tippen</li>
      <li>Abendkasse ab jetzt <b>über das Symbol auf dem Home-Bildschirm</b> öffnen</li>
    </ol>`;
  async function doInstall() {
    if (!deferredInstall) return false;
    deferredInstall.prompt();
    const { outcome } = await deferredInstall.userChoice.catch(() => ({ outcome: 'dismissed' }));
    deferredInstall = null;
    if (outcome !== 'accepted') localStorage.setItem('ak_install_later', String(Date.now()));
    return outcome === 'accepted';
  }
  function openInstall() {
    const native = !!deferredInstall;
    const wrap = document.createElement('div');
    wrap.className = 'modal install';
    wrap.innerHTML = `
      <div class="sheet" role="dialog" aria-label="App installieren">
        <div class="spread"><h2 style="margin:0">📲 Als App installieren</h2><button class="x" aria-label="Schließen">✕</button></div>
        <div class="row" style="margin:14px 0 6px; gap:14px; flex-wrap:nowrap">
          <img src="/icon-192.png" alt="" width="56" height="56" style="border-radius:14px; flex:none">
          <p class="small" style="margin:0">Abendkasse startet dann wie eine richtige App vom Home-Bildschirm bzw. Startmenü – ohne Browserleiste und mit Push-Nachrichten${isIOS ? ' (die gibt es auf dem iPhone nur so)' : ''}.</p>
        </div>
        ${native ? '' : iosSteps}
        <div class="row" style="margin-top:14px">
          ${native ? '<button class="btn" id="instyes">Installieren</button>' : '<button class="btn" id="instok">Verstanden</button>'}
          <button class="btn ghost" id="instlater">Später</button>
        </div>
        <p class="small" style="margin:12px 0 0"><a href="#" id="instnever" class="muted">Nicht mehr fragen</a></p>
      </div>`;
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    const later = () => { localStorage.setItem('ak_install_later', String(Date.now())); close(); };
    wrap.onclick = (ev) => { if (ev.target === wrap) later(); };
    wrap.querySelector('.x').onclick = later;
    wrap.querySelector('#instlater').onclick = later;
    wrap.querySelector('#instnever').onclick = (ev) => { ev.preventDefault(); localStorage.setItem('ak_install_later', 'never'); close(); toast('Okay – findest du jederzeit unter Profil.'); };
    const ok = wrap.querySelector('#instok'); if (ok) ok.onclick = later;
    const yes = wrap.querySelector('#instyes'); if (yes) yes.onclick = async () => { close(); await doInstall(); };
  }
  // Bereich im Profil
  function renderInstallBox() {
    const box = document.getElementById('installbox');
    if (!box) return;
    if (standalone || localStorage.getItem('ak_installed')) { box.innerHTML = '<p style="margin:0">✅ Abendkasse läuft als App auf diesem Gerät.</p>'; return; }
    if (deferredInstall) {
      box.innerHTML = '<p class="small muted" style="margin:0 0 10px">Installiere Abendkasse auf diesem Gerät – startet wie eine App, ohne Browserleiste.</p><button class="btn small" id="instnow">App installieren</button>';
      document.getElementById('instnow').onclick = doInstall;
    } else if (isSafariLike) {
      box.innerHTML = `<p class="small muted" style="margin:0">So geht's auf dem iPhone/iPad:</p>${iosSteps}`;
    } else {
      box.innerHTML = '<p class="small muted" style="margin:0">Im Browsermenü (⋮) gibt es „App installieren“ bzw. „Zum Startbildschirm hinzufügen“. Falls nicht: Die Installation braucht HTTPS und Chrome, Edge oder Samsung Internet.</p>';
    }
  }

  // ---------- Router ----------
  window.addEventListener('hashchange', route);

  // Fehler nicht verschlucken: anzeigen und ins Server-Log schreiben (docker logs abendkasse)
  let errSent = 0;
  function reportError(e) {
    const msg = String((e && (e.stack || e.message)) || e).slice(0, 1500);
    console.error(e);
    if (errSent++ < 5) fetch('/api/client-error', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ msg, url: location.hash, ua: navigator.userAgent }) }).catch(() => {});
  }
  window.addEventListener('error', (ev) => reportError(ev.error || ev.message));
  window.addEventListener('unhandledrejection', (ev) => reportError(ev.reason));

  async function route() {
    try { await dispatch(); }
    catch (e) {
      reportError(e);
      $app.innerHTML = `<div class="card"><b>Hoppla, da ist etwas schiefgelaufen.</b><p class="muted">${esc(e.message)}</p>
        <div class="row"><button class="btn" onclick="location.reload()">Neu laden</button><a class="btn ghost" href="#/">Zur Übersicht</a></div></div>`;
    }
  }

  async function dispatch() {
    clearInterval(refreshTimer);
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    {
      if (parts[0] === 'restore') return await viewRestore();
      if (!token) return await viewWelcome(parts[0] === 'join' ? parts[1] : null);
      if (!me) { me = await api('/me'); setWho(); syncPush(); setTimeout(maybeInstallPopup, 1500); }
      if (parts[0] === 'join' && parts[1]) {
        const r = await api('/games/join', { method: 'POST', body: { code: parts[1] } });
        me = null;
        location.hash = `#/g/${r.code}`;
        return;
      }
      if (parts[0] === 'g' && parts[1]) return await viewGame(parts[1].toUpperCase(), parts[2] || 'heute', parts[3]);
      if (parts[0] === 'profil') return await viewProfile();
      if (parts[0] === 'training') return await (parts[1] ? viewTrainRound(+parts[1]) : viewTraining());
      return await viewLobby();
    }
  }

  // ---------- Willkommen ----------
  function viewWelcome(joinCode) {
    $app.innerHTML = `
      <div class="card hero">
        <h1>Das Wochen-Quiz für euch zwei</h1>
        <p class="sub">Jeden Tag neue Fragen. Um 20:00 Uhr wird ausgezahlt: Jede richtige Antwort landet als Punkte auf deinem Konto. Nach 7 Tagen gibt's den Wochensieger.</p>
        ${joinCode ? `<p>Du wurdest zum Spiel <b class="pill">${esc(joinCode)}</b> eingeladen.</p>` : ''}
        <label class="lbl">Wie heißt du?</label>
        <form id="f" class="row">
          <input class="grow" type="text" name="name" maxlength="24" placeholder="Dein Name" autocomplete="nickname" required>
          <button class="btn">Los geht's</button>
        </form>
        <p class="small muted" style="margin-top:16px">Schon ein Konto auf einem anderen Gerät? <a href="#/restore">Mit Wiederherstellungs-Code anmelden</a></p>
      </div>`;
    document.getElementById('f').onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        const p = await api('/players', { method: 'POST', body: { name: ev.target.name.value } });
        token = p.token; localStorage.setItem('ak_token', token);
        me = null;
        route(); // Hash bleibt gleich (#/join/CODE) -> Router direkt aufrufen
      } catch (e) { toast(e.message, true); }
    };
  }

  function viewRestore() {
    $app.innerHTML = `
      <div class="card">
        <h1>Konto wiederherstellen</h1>
        <p class="sub">Den Code findest du auf deinem anderen Gerät unter „Profil“.</p>
        <form id="f" class="row">
          <input class="grow" type="text" name="t" placeholder="Wiederherstellungs-Code" required>
          <button class="btn">Anmelden</button>
        </form>
      </div>`;
    document.getElementById('f').onsubmit = async (ev) => {
      ev.preventDefault();
      token = ev.target.t.value.trim(); me = null;
      try { me = await api('/me'); localStorage.setItem('ak_token', token); location.hash = '#/'; }
      catch (e) { token = ''; toast('Code ungültig.', true); }
    };
  }

  async function viewProfile() {
    me = await api('/me'); setWho();
    $app.innerHTML = `
      <div class="card">
        <h1>Profil</h1>
        <div class="row" style="gap:18px; margin:14px 0">
          <div id="avbig">${avatar(me, 96)}</div>
          <div class="grow">
            <div class="row"><label class="btn ghost">Bild hochladen<input type="file" id="file" accept="image/*" hidden></label>
            ${me.avatar ? '<button class="btn ghost" id="rm">Entfernen</button>' : ''}</div>
            <p class="small muted" style="margin:8px 0 0">Das Bild wird quadratisch zugeschnitten und verkleinert.</p>
          </div>
        </div>
        <label class="lbl">Name</label>
        <form id="nf" class="row">
          <input class="grow" type="text" name="name" maxlength="24" value="${esc(me.name)}" required>
          <button class="btn">Speichern</button>
        </form>
      </div>
      <div class="card">
        <h2 style="margin-top:0">📲 App</h2>
        <div id="installbox"></div>
      </div>
      <div class="card">
        <h2 style="margin-top:0">🎨 Darstellung</h2>
        <label class="lbl" style="margin-top:0">Design</label>
        <div class="seg" id="thseg">${[['auto', 'Automatisch'], ['dark', 'Dunkel'], ['light', 'Hell']].map(([k, v]) => `<button type="button" data-t="${k}" class="${(localStorage.getItem('ak_theme') || 'auto') === k ? 'on' : ''}">${v}</button>`).join('')}</div>
        <label class="lbl">Schriftgröße</label>
        <div class="seg" id="ftseg">${[['normal', 'Normal'], ['large', 'Groß'], ['xlarge', 'Sehr groß']].map(([k, v]) => `<button type="button" data-f="${k}" class="${(localStorage.getItem('ak_font') || 'normal') === k ? 'on' : ''}">${v}</button>`).join('')}</div>
      </div>
      <div class="card" id="pushcard">
        <h2 style="margin-top:0">🔔 Benachrichtigungen</h2>
        <div id="pushbox" class="muted small">Prüfe …</div>
      </div>
      <div class="card">
        <label class="lbl" style="margin-top:0">Wiederherstellungs-Code (geheim halten!)</label>
        <div class="row"><input class="grow" type="text" readonly value="${esc(token)}"><button class="btn ghost" id="cp">Kopieren</button></div>
        <p class="small muted">Mit diesem Code meldest du dich auf einem anderen Gerät an.</p>
        <div class="row" style="margin-top:14px"><a class="btn ghost" href="#/">Zurück</a><button class="btn ghost" id="lo">Abmelden</button></div>
      </div>`;
    renderPushBox();
    renderInstallBox();
    document.querySelectorAll('#thseg button').forEach((b) => (b.onclick = () => { localStorage.setItem('ak_theme', b.dataset.t); applyLook(); viewProfile(); }));
    document.querySelectorAll('#ftseg button').forEach((b) => (b.onclick = () => { localStorage.setItem('ak_font', b.dataset.f); applyLook(); viewProfile(); }));
    document.getElementById('cp').onclick = () => { navigator.clipboard?.writeText(token); toast('Kopiert'); };
    document.getElementById('lo').onclick = () => { if (confirm('Wirklich abmelden? Ohne Code kommst du nicht mehr an dein Konto.')) logout(); };
    document.getElementById('nf').onsubmit = async (ev) => {
      ev.preventDefault();
      try { await api('/me', { method: 'PUT', body: { name: ev.target.name.value } }); toast('Name gespeichert'); viewProfile(); }
      catch (e) { toast(e.message, true); }
    };
    const rm = document.getElementById('rm');
    if (rm) rm.onclick = async () => { await api('/me/avatar', { method: 'DELETE' }); toast('Bild entfernt'); viewProfile(); };
    document.getElementById('file').onchange = async (ev) => {
      const f = ev.target.files[0];
      if (!f) return;
      try {
        const image = await squareImage(f, 256);
        await api('/me/avatar', { method: 'POST', body: { image } });
        toast('Profilbild gespeichert'); viewProfile();
      } catch (e) { toast(e.message || 'Bild konnte nicht gelesen werden.', true); }
    };
  }

  async function renderPushBox() {
    const box = document.getElementById('pushbox');
    if (!box) return;
    const what = '<p class="small muted" style="margin:0 0 12px">Du bekommst eine Nachricht, wenn dein Partner gespielt hat, morgens gegen 6 Uhr bei einer neuen Tagesrunde, bei der Auszahlung um 20 Uhr und wenn eine Extrarunde ansteht.</p>';
    if (!window.isSecureContext) { box.innerHTML = what + 'Push-Nachrichten funktionieren nur über <b>HTTPS</b> – also über deine externe Adresse (Reverse Proxy), nicht über http://…:8020.'; return; }
    if (isIOS && !standalone) { box.innerHTML = what + 'Auf dem iPhone/iPad: in Safari auf <b>Teilen → Zum Home-Bildschirm</b> tippen und Abendkasse dann <b>vom Home-Bildschirm</b> öffnen. Danach kannst du hier Push aktivieren (ab iOS 16.4).'; return; }
    if (!pushSupported()) { box.innerHTML = what + 'Dieser Browser unterstützt keine Push-Nachrichten.'; return; }
    const sub = await currentSub();
    const on = !!sub && Notification.permission === 'granted';
    box.innerHTML = what + (on
      ? '<p style="margin:0 0 12px">✅ Auf diesem Gerät aktiv.</p><div class="row"><button class="btn small" id="ptest">Test senden</button><button class="btn ghost small" id="poff">Deaktivieren</button></div>'
      : `${Notification.permission === 'denied' ? '<p style="margin:0 0 12px">Benachrichtigungen sind im Browser blockiert. Erlaube sie in den Website-Einstellungen und versuch es dann erneut.</p>' : ''}<button class="btn" id="pon">Auf diesem Gerät aktivieren</button>`);
    const on_ = document.getElementById('pon'), off = document.getElementById('poff'), test = document.getElementById('ptest');
    if (on_) on_.onclick = async () => { try { await enablePush(); toast('Benachrichtigungen aktiviert 🔔'); renderPushBox(); } catch (e) { toast(e.message, true); } };
    if (off) off.onclick = async () => { await disablePush(); toast('Deaktiviert'); renderPushBox(); };
    if (test) test.onclick = async () => { try { const r = await api('/push/test', { method: 'POST' }); toast(r.sent ? 'Test gesendet' : 'Kein aktives Gerät gefunden', !r.sent); } catch (e) { toast(e.message, true); } };
  }

  // Bild im Browser mittig quadratisch zuschneiden und als JPEG verkleinern
  function squareImage(file, size) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const s = Math.min(img.width, img.height);
        const c = document.createElement('canvas');
        c.width = c.height = size;
        c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Bild konnte nicht gelesen werden.')); };
      img.src = url;
    });
  }

  // ---------- Lobby ----------
  async function viewLobby() {
    me = await api('/me');
    const genres = await api('/genres');
    const sel = new Set(genres.map((g) => g.name));
    let mode = 'mix';
    let difficulty = 'mittel';
    const lv = genres.reduce((a, g) => { [1, 2, 3].forEach((l) => (a[l] += g.levels?.[l] || 0)); return a; }, { 1: 0, 2: 0, 3: 0 });

    const hasGames = me.games.length > 0;
    let playMode = 'sofort';
    $app.innerHTML = `
      <h1>Hallo ${esc(me.name)}!</h1>
      ${hasGames ? `<div class="gamelist">${me.games.map((g) => `
          <a class="card gcard st-${g.status ? g.status.key : 'none'}" href="#/g/${g.code}">
            <div class="spread"><b>${esc(g.name)}</b><span class="pts">${g.balance} P</span></div>
            <div class="spread" style="margin-top:8px">
              <span class="small muted">${g.play_mode === 'sofort' ? '⚡ Sofort' : '🌙 Abendkasse'} · Woche ${g.week_no}${g.players < 2 ? ' · wartet auf Mitspieler' : ''}</span>
              ${g.status ? `<span class="stpill">${STATUS_ICON[g.status.key] || ''} ${esc(g.status.text)}</span>` : ''}
            </div>
          </a>`).join('')}</div>`
        : '<div class="card center hero"><div class="big">🧠</div><h2 style="margin:6px 0">Willkommen bei Abendkasse</h2><p class="muted" style="margin:0">Leg ein Spiel an und lade jemanden ein – oder tritt mit einem Code bei.</p></div>'}

      <div class="row" style="margin:14px 0 4px">
        <button class="btn grow" id="shownew">＋ Neues Spiel</button>
        <button class="btn ghost grow" id="showjoin">Mit Code beitreten</button>
      </div>

      <form id="join" class="card row" hidden>
        <input class="grow code" type="text" name="code" maxlength="6" placeholder="CODE" required>
        <button class="btn">Beitreten</button>
      </form>

      <form id="new" class="card" hidden>
        <h2 style="margin-top:0">Neues Spiel</h2>
        <label class="lbl" style="margin-top:0">Name</label>
        <input type="text" name="name" maxlength="40" placeholder="z. B. Quiz-Duell mit Max">
        <label class="lbl">Spielmodus</label>
        <div class="modes" id="pmode">
          <button type="button" class="modecard on" data-pm="sofort"><b>⚡ Sofort</b><span>Runde spielen, sobald ihr beide fertig seid, wird aufgedeckt. Jederzeit neue Runde.</span></button>
          <button type="button" class="modecard" data-pm="abend"><b>🌙 Abendkasse</b><span>Eine Runde pro Tag, aufgedeckt wird um ${me.payoutHour || 20} Uhr.</span></button>
        </div>
        <details class="more"><summary>Weitere Einstellungen</summary>
          <label class="lbl">Genres</label>
          <div class="chips" id="genres">
            ${genres.map((g) => `<span class="chip on" data-g="${esc(g.name)}">${esc(g.name)} <span class="muted small">${g.count}</span></span>`).join('')}
          </div>
          <label class="lbl">Fragen-Mix</label>
          <div class="seg" id="mode">
            <button type="button" data-m="mix" class="on">Bunt gemischt</button>
            <button type="button" data-m="daily">Ein Genre pro Runde</button>
          </div>
          <label class="lbl">Schwierigkeit <span class="muted">(${lv[1]} leicht · ${lv[2]} mittel · ${lv[3]} schwer)</span></label>
          ${diffSeg('diff', difficulty)}
          <label class="lbl">Fragen pro Runde</label>
          <select name="perDay">${[5, 10, 15, 20].map((n) => `<option ${n === 10 ? 'selected' : ''}>${n}</option>`).join('')}</select>
        </details>
        <button class="btn block" style="margin-top:16px">Spiel erstellen</button>
      </form>

      <a class="card traincard" href="#/training" style="margin-top:18px"><div class="spread"><div><b>🎓 Training</b><div class="small muted">Alleine üben – keine Punkte, sofortige Auflösung.</div></div><span class="pill" style="white-space:nowrap;flex:none">Los ›</span></div></a>`;

    const showForm = (id) => ['new', 'join'].forEach((x) => { const f = document.getElementById(x); f.hidden = x !== id ? true : !f.hidden; });
    document.getElementById('shownew').onclick = () => { showForm('new'); document.getElementById('new').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    document.getElementById('showjoin').onclick = () => { showForm('join'); document.querySelector('#join input').focus(); };
    if (!hasGames) document.getElementById('new').hidden = false;
    document.querySelectorAll('#pmode .modecard').forEach((b) => (b.onclick = () => {
      playMode = b.dataset.pm;
      document.querySelectorAll('#pmode .modecard').forEach((x) => x.classList.toggle('on', x === b));
    }));
    document.querySelectorAll('#genres .chip').forEach((c) => (c.onclick = () => {
      const g = c.dataset.g;
      if (sel.has(g)) { if (sel.size === 1) return toast('Mindestens ein Genre.'); sel.delete(g); } else sel.add(g);
      c.classList.toggle('on', sel.has(g));
    }));
    document.querySelectorAll('#mode button').forEach((b) => (b.onclick = () => {
      mode = b.dataset.m;
      document.querySelectorAll('#mode button').forEach((x) => x.classList.toggle('on', x === b));
    }));
    bindDiffSeg('diff', (d) => (difficulty = d));
    document.getElementById('join').onsubmit = async (ev) => {
      ev.preventDefault();
      try { const r = await api('/games/join', { method: 'POST', body: { code: ev.target.code.value } }); location.hash = `#/g/${r.code}`; }
      catch (e) { toast(e.message, true); }
    };
    document.getElementById('new').onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        const r = await api('/games', { method: 'POST', body: { name: ev.target.name.value, genres: [...sel], mode, difficulty, perDay: +ev.target.perDay.value, playMode } });
        sessionStorage.setItem('ak_new', r.code);
        location.hash = `#/g/${r.code}`;
      } catch (e) { toast(e.message, true); }
    };
  }

  const STATUS_ICON = { play: '▶', wait: '⏳', start: '＋', ready: '🔒', paid: '💰', closed: '🌙', upcoming: '🌙', invite: '📨' };

  // ---------- Spiel ----------
  async function viewGame(code, tab, arg) {
    const g = await api(`/games/${code}`);
    const sofort = g.playMode === 'sofort';
    const until = Date.now() + g.msUntilPayout;
    const leader = Math.max(...g.players.map((p) => p.week));
    const alone = g.players.length < g.maxPlayers;
    const onPlay = tab === 'heute' || tab === 'extra' || tab === 'runde' || tab === 'tag';

    $app.innerHTML = `
      <div class="card gamehead">
        <div class="spread" style="align-items:flex-start">
          <div style="min-width:0">
            <h1 style="margin:0">${esc(g.name)}</h1>
            <div class="muted small">${sofort ? '⚡ Sofort' : '🌙 Abendkasse'} · Woche ${g.week.no}${!sofort && !g.afterPayout ? ` · Auflösung in <span class="countdown sm" data-until="${until}">--:--</span>` : ''}</div>
          </div>
          <div class="row" style="flex:none;gap:6px">
            <button class="iconbtn" data-invite title="Einladen">📨</button>
            <a class="iconbtn" href="#/g/${g.code}/optionen" title="Spieloptionen">⚙️</a>
          </div>
        </div>
        <div class="scores">
          ${g.players.map((p) => `
            <div class="sc ${p.me ? 'me' : ''}">
              ${avatar(p, 30)}
              <div><div class="small"><b>${esc(p.name)}</b> ${p.week > 0 && p.week === leader ? '<span class="crown">♛</span>' : ''}</div>
              <div class="pts">${p.balance} P</div><div class="small muted">diese Woche ${p.week} P</div></div>
            </div>`).join('')}
          ${alone ? `<button class="sc invite" data-invite>${'＋'}<div class="small"><b>Mitspieler einladen</b><div class="muted">Code ${g.code}</div></div></button>` : ''}
        </div>
      </div>

      ${todo(g)}
      ${!onPlay && g.status.key === 'play' ? `<a class="notice go" href="#/g/${g.code}"><span>▶ <b>Du bist dran</b> – weiter zur Runde</span><span>›</span></a>` : ''}

      <nav class="tabs">
        <a href="#/g/${code}" class="${onPlay ? 'on' : ''}">${sofort ? 'Spielen' : 'Heute'}</a>
        <a href="#/g/${code}/woche" class="${tab === 'woche' ? 'on' : ''}">Woche</a>
        <a href="#/g/${code}/statistik" class="${tab === 'statistik' ? 'on' : ''}">Statistik</a>
        <a href="#/g/${code}/konto" class="${tab === 'konto' ? 'on' : ''}">Konto</a>
      </nav>
      <section id="tab"><div class="loading">Lädt …</div></section>`;

    document.querySelectorAll('[data-invite]').forEach((b) => (b.onclick = () => openInvite(g)));
    bindNotices(g);
    // Direkt nach dem Erstellen: Einladen anbieten
    if (sessionStorage.getItem('ak_new') === g.code) { sessionStorage.removeItem('ak_new'); openInvite(g); }

    const $tab = document.getElementById('tab');
    try {
      if (tab === 'woche') return await tabWeek($tab, g);
      if (tab === 'konto') return await tabLedger($tab, g);
      if (tab === 'tag' && arg) return await tabDay($tab, g, arg);
      if (tab === 'extra' && arg) return await tabExtra($tab, g, arg);
      if (tab === 'runde' && arg) return await tabRound($tab, g, arg);
      if (tab === 'statistik') return await tabStats($tab, g);
      if (tab === 'optionen') return await tabOptions($tab, g);
      return await tabToday($tab, g);
    } catch (e) {
      reportError(e);
      $tab.innerHTML = `<div class="card"><b>Dieser Bereich konnte nicht geladen werden.</b><p class="muted small">${esc(e.message)}</p><button class="btn small" onclick="location.reload()">Neu laden</button></div>`;
    }
  }

  // ----- Tag wiederholen / streichen -----
  const hhOf = (g) => String(g.rules.payoutHour).padStart(2, '0') + ':00';
  const dueText = (g, due) => `bis ${due === g.today ? 'heute' : fmtDate(due)} ${hhOf(g)} Uhr`;

  // Alles, was eine Entscheidung braucht, gesammelt unter dem Spielkopf
  function todo(g) {
    const out = [];
    for (const v of g.votes || []) {
      if (v.needMe) {
        out.push(`<div class="notice vote">
          <div>🗳️ <b>${esc(v.byName)}</b> möchte ${esc(v.text)}.
          <div class="small muted">${v.type === 'reveal' ? 'Alles, was ihr beide schon fertig gespielt habt, wird sofort ausgezahlt.' : v.data.to === 'sofort' ? 'Dann wird aufgedeckt, sobald ihr beide fertig seid – ohne auf 20 Uhr zu warten, und ihr könnt jederzeit neue Runden starten.' : `Dann gibt es wieder eine Tagesrunde mit Auszahlung um ${hhOf(g)} Uhr.`}</div></div>
          <div class="row"><button class="btn small" data-vote="${v.type}" data-ok="1">Zustimmen</button><button class="btn ghost small" data-vote="${v.type}" data-ok="0">Ablehnen</button></div>
        </div>`);
      } else {
        out.push(`<div class="notice muted-n"><div>🗳️ Du möchtest ${esc(v.text)}. <span class="small muted">Wartet auf ${v.waitingFor.map(esc).join(', ')}.</span></div>
          <button class="btn ghost small" data-vote="${v.type}" data-ok="0">Zurückziehen</button></div>`);
      }
    }
    return out.join('') + notices(g);
  }

  function notices(g) {
    const out = [];
    for (const r of g.requests) {
      const what = r.type === 'void' ? 'streichen' : 'wiederholen';
      if (r.needMe) {
        out.push(`<div class="notice">
          <div><b>${esc(r.byName)}</b> möchte den Tag <b>${fmtDate(r.date)}</b> ${what}.
          <div class="small muted">${r.type === 'void' ? 'Die Punkte des Tages werden für alle zurückgebucht, der Tag zählt nicht.' : `Die Punkte des Tages werden zurückgebucht und ihr spielt eine Nachholrunde mit neuen Fragen.`}</div></div>
          <div class="row"><button class="btn small" data-req="${r.date}" data-ok="1">Zustimmen</button><button class="btn ghost small" data-req="${r.date}" data-ok="0">Ablehnen</button></div>
        </div>`);
      } else {
        out.push(`<div class="notice muted-n">
          <div>Anfrage: Tag <b>${fmtDate(r.date)}</b> ${what}. <span class="small muted">Wartet auf ${r.waitingFor.map(esc).join(', ')}.</span></div>
          ${r.mine ? `<button class="btn ghost small" data-req="${r.date}" data-ok="0">Zurückziehen</button>` : ''}
        </div>`);
      }
    }
    if (g.theme && g.theme.mode && !g.theme.theme && g.theme.canChoose) {
      out.push(`<div class="notice extra"><div>🎯 <b>Themenwoche:</b> ${g.theme.chooser ? 'Du hast gewonnen – wähle' : 'Wählt'} das Thema dieser Woche.
        <div class="small muted">Ohne Wahl entscheidet bei der ersten Runde der Zufall.</div></div>
        <a class="btn small" href="#/g/${g.code}/woche">Thema wählen</a></div>`);
    }
    const x = g.extra;
    if (x) {
      const nq = g.rules.extraQuestions;
      if (x.status === 'offer' && !x.accepted) {
        out.push(`<div class="notice extra">
          <div>🎲 <b>Lust auf eine Extrarunde?</b>
          <div class="small muted">Ihr wart beide vor ${String(g.rules.extraBefore).padStart(2, '0')}:00 Uhr fertig. ${nq} Zusatzfragen bis ${hhOf(g)} Uhr – beide müssen zustimmen.</div></div>
          <div class="row"><button class="btn small" data-extra="1">Ja, los!</button><button class="btn ghost small" data-extra="0">Nein danke</button></div>
        </div>`);
      } else if (x.status === 'offer') {
        out.push(`<div class="notice muted-n"><div>🎲 Du bist bei der Extrarunde dabei. <span class="small muted">Wartet auf ${x.waitingFor.map(esc).join(', ')}.</span></div></div>`);
      } else if (x.status === 'open' && !x.finished) {
        out.push(`<div class="notice extra"><div>🎲 <b>Extrarunde läuft</b> <span class="small muted">– ${nq} Fragen bis ${hhOf(g)} Uhr</span></div>
          <a class="btn small" href="#/g/${g.code}/extra/${x.date}">Jetzt spielen</a></div>`);
      } else if (x.status === 'declined') {
        out.push(`<div class="notice muted-n"><div class="small">Keine Extrarunde heute – ${esc(x.declinedBy)} hat abgelehnt.</div></div>`);
      }
    }
    return out.join('');
  }

  function bindNotices(g) {
    document.querySelectorAll('[data-vote]').forEach((b) => (b.onclick = async () => {
      const accept = b.dataset.ok === '1';
      try {
        const r = await api(`/games/${g.code}/vote/answer`, { method: 'POST', body: { type: b.dataset.vote, accept } });
        toast(r.status === 'revealed' ? 'Aufgedeckt! 🎉' : r.status === 'applied' ? `Spielmodus: ${r.mode === 'sofort' ? 'Sofort ⚡' : 'Abendkasse 🌙'}` : r.status === 'rejected' ? (b.dataset.ok === '0' ? 'Erledigt' : 'Abgelehnt') : 'Zugestimmt');
        route();
      } catch (e) { toast(e.message, true); route(); }
    }));
    document.querySelectorAll('[data-extra]').forEach((b) => (b.onclick = async () => {
      try {
        const r = await api(`/games/${g.code}/extra`, { method: 'POST', body: { accept: b.dataset.extra === '1' } });
        toast(r.status === 'started' ? 'Extrarunde startet! 🎲' : r.status === 'declined' ? 'Okay, keine Extrarunde' : 'Zugestimmt – wartet auf deinen Partner');
        if (r.status === 'started') location.hash = `#/g/${g.code}/extra/${g.today}`; else route();
      } catch (e) { toast(e.message, true); route(); }
    }));
    const py = document.getElementById('pushyes'), pn = document.getElementById('pushno');
    if (py) py.onclick = async () => { try { await enablePush(); toast('Benachrichtigungen aktiviert 🔔'); route(); } catch (e) { toast(e.message, true); } };
    if (pn) pn.onclick = () => { localStorage.setItem('ak_push_later', '1'); document.getElementById('pushask')?.remove(); };
    document.querySelectorAll('[data-req]').forEach((b) => (b.onclick = async () => {
      const accept = b.dataset.ok === '1';
      try {
        const r = await api(`/games/${g.code}/days/${b.dataset.req}/answer`, { method: 'POST', body: { accept } });
        toast(r.status === 'replay' ? 'Nachholrunde ist offen!' : r.status === 'voided' ? 'Tag gestrichen' : r.status === 'rejected' ? 'Anfrage abgelehnt' : 'Zugestimmt');
        route();
      } catch (e) { toast(e.message, true); }
    }));
  }

  function openDayAction(g, date, d) {
    const others = g.players.filter((p) => !p.me).map((p) => p.name);
    const dueNote = g.afterPayout ? 'bis morgen ' + hhOf(g) + ' Uhr' : 'bis heute ' + hhOf(g) + ' Uhr';
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.innerHTML = `
      <div class="sheet" role="dialog" aria-label="Tag ändern">
        <div class="spread"><h2 style="margin:0">${fmtDate(date)}</h2><button class="x" aria-label="Schließen">✕</button></div>
        <p class="muted small">Zum Beispiel wenn der Server ausgefallen ist oder jemand nicht mitspielen konnte.
        ${others.length ? `${others.map(esc).join(', ')} muss zustimmen.` : ''}</p>
        <button class="choice" data-type="replay">
          <b>🔁 Tag wiederholen</b>
          <span>${d ? 'Die Punkte des Tages werden zurückgebucht. ' : ''}Ihr bekommt neue Fragen als Nachholrunde – spielbar ${dueNote}, zusätzlich zur normalen Tagesrunde.</span>
        </button>
        ${d && !d.voided ? `<button class="choice" data-type="void">
          <b>🚫 Tag streichen</b>
          <span>Die Punkte des Tages werden für alle zurückgebucht, der Tag zählt in dieser Woche nicht.</span>
        </button>` : ''}
      </div>`;
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.onclick = (ev) => { if (ev.target === wrap) close(); };
    wrap.querySelector('.x').onclick = close;
    wrap.querySelectorAll('.choice').forEach((b) => (b.onclick = async () => {
      try {
        const r = await api(`/games/${g.code}/days/${date}/request`, { method: 'POST', body: { type: b.dataset.type } });
        close();
        toast(r.status === 'pending' ? `Anfrage gesendet – ${others.join(', ') || 'Mitspieler'} muss zustimmen` : r.status === 'replay' ? 'Nachholrunde ist offen!' : 'Tag gestrichen');
        route();
      } catch (e) { toast(e.message, true); }
    }));
  }

  // ----- Einladung teilen -----
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* ohne HTTPS nicht verfügbar */ }
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* egal */ }
    ta.remove(); return ok;
  }

  function openInvite(g) {
    const url = `${(g.publicUrl || location.origin).replace(/\/$/, '')}/#/join/${g.code}`;
    const text = g.playMode === 'sofort'
      ? `Lust auf ein Quiz-Duell? 🧠 Runden mit ${g.perDay} Fragen, aufgedeckt wird, sobald wir beide fertig sind. Spiel mit mir „${g.name}“ – Code ${g.code}:`
      : `Lust auf ein Quiz-Duell? 🧠 Jeden Tag ${g.perDay} Fragen, um ${g.rules.payoutHour} Uhr wird abgerechnet. Spiel mit mir „${g.name}“ – Code ${g.code}:`;
    const full = `${text} ${url}`;
    const e = encodeURIComponent;
    const canShare = !!navigator.share;

    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.innerHTML = `
      <div class="sheet" role="dialog" aria-label="Einladung senden">
        <div class="spread"><h2 style="margin:0">Einladung senden</h2><button class="x" aria-label="Schließen">✕</button></div>
        <p class="muted small">Dein Partner öffnet den Link, gibt seinen Namen ein und ist sofort im Spiel.</p>
        ${canShare ? '<button class="btn block" id="native">📤 Teilen …</button>' : ''}
        <div class="share">
          <a class="sh wa" href="https://wa.me/?text=${e(full)}" target="_blank" rel="noopener"><b>WhatsApp</b></a>
          <a class="sh tg" href="https://t.me/share/url?url=${e(url)}&text=${e(text)}" target="_blank" rel="noopener"><b>Telegram</b></a>
          <a class="sh sms" href="sms:?&body=${e(full)}"><b>SMS</b></a>
          <a class="sh mail" href="mailto:?subject=${e('Einladung zum Wochen-Quiz')}&body=${e(text + '\n\n' + url)}"><b>E-Mail</b></a>
        </div>
        <label class="lbl">Link</label>
        <div class="row"><input class="grow" type="text" readonly value="${esc(url)}"><button class="btn ghost" id="cpy">Kopieren</button></div>
        <p class="small muted" style="margin-bottom:0">Oder einfach den Code <b class="pill">${g.code}</b> durchsagen – unter „Mit Code beitreten“ eingeben.</p>
      </div>`;
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.onclick = (ev) => { if (ev.target === wrap) close(); };
    wrap.querySelector('.x').onclick = close;
    wrap.querySelector('#cpy').onclick = async () => toast((await copyText(url)) ? 'Link kopiert' : 'Kopieren nicht möglich – bitte Link markieren', false);
    const nb = wrap.querySelector('#native');
    if (nb) nb.onclick = async () => {
      try { await navigator.share({ title: 'Abendkasse – Einladung', text, url }); close(); } catch (err) { /* abgebrochen */ }
    };
  }

  // ----- Tab: Heute / Spielen -----
  // Kleine Zusatzkarten unter der Hauptaktion: Nachholrunden, Push-Hinweis
  function extrasHtml(g) {
    const out = [];
    if (g.playMode !== 'sofort') for (const d of g.days.filter((x) => x.replayOpen)) {
      out.push(`<div class="notice replay"><div>🔁 <b>Nachholrunde</b> für ${fmtDate(d.date)} <span class="small muted">– ${dueText(g, d.due)}</span></div>
        <a class="btn small" href="#/g/${g.code}/tag/${d.date}">Spielen</a></div>`);
    }
    if (!g.push && pushSupported() && !localStorage.getItem('ak_push_later')) {
      out.push(`<div class="notice muted-n" id="pushask"><div>🔔 <b>Benachrichtigungen aktivieren?</b><div class="small muted">Dann weißt du sofort, wenn du dran bist.</div></div>
        <div class="row"><button class="btn small" id="pushyes">Aktivieren</button><button class="btn ghost small" id="pushno">Später</button></div></div>`);
    }
    return out.join('');
  }
  function bindExtras(g) {
    const py = document.getElementById('pushyes'), pn = document.getElementById('pushno');
    if (py) py.onclick = async () => { try { await enablePush(); toast('Benachrichtigungen aktiviert 🔔'); route(); } catch (e) { toast(e.message, true); } };
    if (pn) pn.onclick = () => { localStorage.setItem('ak_push_later', '1'); document.getElementById('pushask')?.remove(); };
  }
  async function startNewRound(g, btn) {
    if (btn) btn.disabled = true;
    try { await api(`/games/${g.code}/rounds`, { method: 'POST', body: {} }); route(); }
    catch (e) { toast(e.message, true); if (btn) btn.disabled = false; }
  }
  async function askVote(g, type, data) {
    try {
      const r = await api(`/games/${g.code}/vote`, { method: 'POST', body: { type, data } });
      const other = g.players.filter((p) => !p.me).map((p) => p.name).join(', ') || 'dein Mitspieler';
      toast(r.status === 'pending' ? `Gefragt – ${other} muss noch zustimmen` : r.status === 'revealed' ? 'Aufgedeckt! 🎉' : 'Erledigt');
      route();
    } catch (e) { toast(e.message, true); }
  }

  async function tabToday($tab, g) {
    const d = await api(`/games/${g.code}/today`);
    const after = () => { $tab.insertAdjacentHTML('beforeend', extrasHtml(g)); bindExtras(g); };
    const hh = String(g.rules.payoutHour).padStart(2, '0') + ':00';

    if (g.playMode === 'sofort') {
      if (d.idle) {
        const alone = g.players.length < 2;
        const startCard = `<div class="card center hero nextcard">
          <div class="big">🎯</div>
          <h2 style="margin:4px 0">${d.state === 'paid' ? 'Bereit für die nächste Runde?' : 'Los geht’s!'}</h2>
          <p class="muted" style="margin:0 0 14px">${g.perDay} Fragen${g.options.duel ? ' + Duell-Frage' : ''} · aufgedeckt wird, sobald ${alone ? 'du' : 'ihr beide'} fertig ${alone ? 'bist' : 'seid'}.</p>
          <button class="btn big-btn" id="newround">▶ Neue Runde starten</button>
          ${d.roundsThisWeek ? `<p class="small muted" style="margin:12px 0 0">${d.roundsThisWeek} ${d.roundsThisWeek === 1 ? 'Runde' : 'Runden'} diese Woche</p>` : ''}
        </div>`;
        if (d.state === 'paid') {
          renderReveal($tab, g, d, false, startCard + '<h2 class="sect">Letzte Auflösung</h2>');
        } else $tab.innerHTML = startCard;
        document.getElementById('newround').onclick = (ev) => startNewRound(g, ev.target);
        return after();
      }
      renderRound($tab, g, d, d.date, d.kind, d.round);
      return after();
    }

    if (d.state === 'upcoming') {
      const last = g.days.find((x) => x.paid && !x.voided);
      $tab.innerHTML = `<div class="card center hero"><div class="big">🌙</div><h2>Die neue Woche startet morgen</h2><p class="muted">Ab Mitternacht gibt's die ersten Fragen. Auflösung jeden Abend um ${hh} Uhr.</p>
        <div class="row" style="justify-content:center">${last ? `<a class="btn" href="#/g/${g.code}/runde/${last.id}">Letzte Auflösung ansehen</a>` : ''}
        ${g.weeks.length ? `<a class="btn ghost" href="#/g/${g.code}/woche">Alle Runden der letzten Woche</a>` : ''}</div></div>`;
      return after();
    }
    if (d.state === 'waiting') {
      $tab.innerHTML = `<div class="card center hero"><h2>Noch etwas Geduld</h2><p class="muted">Die heutigen Fragen sind noch nicht freigeschaltet.</p></div>`;
      return after();
    }
    if (d.state === 'closed') {
      const last = g.days.find((x) => x.paid);
      $tab.innerHTML = `<div class="card center hero"><div class="big">🌙</div><h2>Für heute ist Kassenschluss</h2>
        <p class="muted">Heute wurde keine Runde gespielt. Morgen ab Mitternacht geht's weiter.</p>
        ${last ? `<a class="btn ghost" href="#/g/${g.code}/runde/${last.id}">Letzte Auflösung ansehen</a>` : ''}</div>`;
      return after();
    }
    if (d.state === 'paid') { renderReveal($tab, g, d, true); return after(); }
    renderRound($tab, g, d, null);
    after();
  }

  async function tabRound($tab, g, id) {
    const d = await api(`/games/${g.code}/rounds/${id}`);
    if (d.state === 'open') return renderRound($tab, g, d, d.date, d.kind, d.round);
    renderReveal($tab, g, d, false);
  }

  // Offene Runde spielen. date = null für heute, sonst Datum der Nachholrunde/Extrarunde.
  const TYPE_LABEL = { mc: 'Multiple Choice', tf: 'Wahr oder falsch?', order: 'Reihenfolge', image: 'Bildfrage' };
  function renderRound($tab, g, d, date, kind = 'day', round = null) {
    const sofort = g.playMode === 'sofort';
    const isExtra = kind === 'extra';
    const total = d.questions.length;
    const reload = () => (round ? (location.hash.includes('/runde/') ? tabRound($tab, g, round) : tabToday($tab, g))
      : isExtra ? tabExtra($tab, g, date) : date ? tabDay($tab, g, date) : tabToday($tab, g));
    const until = Date.now() + d.msUntilPayout;
    const hh = String(d.payoutHour).padStart(2, '0') + ':00';
    const target = round ? { round } : { date, kind };
    const head = sofort ? '' : isExtra
      ? `<div class="notice extra"><div>🎲 <b>Extrarunde</b> <span class="small muted">– ${total} Zusatzfragen, Auflösung um ${hh} Uhr</span></div><a class="btn ghost small" href="#/g/${g.code}">Zur Tagesrunde</a></div>`
      : date ? `<div class="notice replay"><div>🔁 <b>Nachholrunde für ${fmtDate(date)}</b> <span class="small muted">– ${dueText(g, d.due)}, danach Auflösung</span></div><a class="btn ghost small" href="#/g/${g.code}">Zur heutigen Runde</a></div>` : '';
    const next = d.questions.findIndex((q) => !q.answered);
    const dots = `<div class="dots">${d.questions.map((x, i) => `<i class="${x.answered ? 'a' : i === next ? 'c' : ''}"></i>`).join('')}${d.duel ? `<i class="duel-dot ${d.duel.mine !== null ? 'a' : next === -1 ? 'c' : ''}" title="Duell-Frage"></i>` : ''}</div>`;
    const progressHtml = `
      <div class="card"><h2 style="margin-top:0">Fortschritt${sofort ? '' : isExtra ? ' Extrarunde' : date ? ' Nachholrunde' : ' heute'}</h2><div class="progress">
        ${d.progress.map((p) => `<div class="prog">${avatar(p, 26)}<span style="min-width:80px">${esc(p.name)}${p.me ? ' (du)' : ''}</span>
          <span class="bar"><b style="width:${(p.answered / p.total) * 100}%"></b></span><span class="small muted">${p.done ? '✅' : `${p.answered}/${p.total}`}</span></div>`).join('')}
      </div></div>`;

    // ---- 1) Nächste Frage: erst Einsatz wählen, dann aufdecken ----
    if (next !== -1) {
      const q = d.questions[next];
      const qhead = `<div class="qhead"><span>Frage ${next + 1} von ${total}</span><span>${esc(q.genre)} ${levelBadge(q.level)}</span></div>`;
      if (!q.opened && !d.stake.enabled) {
        // Ohne Einsätze: Frage direkt aufdecken (die Zeit startet mit dem Anzeigen)
        $tab.innerHTML = `${head}<div class="card">${dots}${qhead}<div class="loading">Frage wird aufgedeckt …</div></div>${progressHtml}`;
        api(`/games/${g.code}/open`, { method: 'POST', body: { ...target, idx: next, stake: 0 } }).then(reload).catch((e) => toast(e.message, true));
        return;
      }
      if (!q.opened) {
        const avail = d.stake.available;
        let stake = 0;
        $tab.innerHTML = `${head}
          <div class="card">
            ${dots}${qhead}
            <div class="typehint">${TYPE_LABEL[q.type] || 'Frage'}</div>
            <h2 style="margin:6px 0 4px">Dein Einsatz</h2>
            <p class="small muted" style="margin:0 0 12px">Richtig: Einsatz gewinnen · Falsch: Einsatz verlieren · Verfügbar: <b>${avail} P</b></p>
            <div class="stakes">${d.stake.steps.map((v) => `<button class="stk ${v === 0 ? 'on' : ''}" data-v="${v}" ${v > avail ? 'disabled' : ''}>${v === 0 ? 'Ohne' : v + ' P'}</button>`).join('')}</div>
            <button class="btn block" id="reveal" style="margin-top:14px">Frage aufdecken ⏱</button>
            ${d.tempo ? `<p class="small muted" style="margin:10px 0 0">Ab dem Aufdecken läuft die Zeit – richtig in unter ${d.tempo.seconds} Sekunden gibt +${d.tempo.bonus} P.</p>` : ''}
          </div>
          ${progressHtml}`;
        $tab.querySelectorAll('.stk').forEach((b) => (b.onclick = () => {
          stake = +b.dataset.v;
          $tab.querySelectorAll('.stk').forEach((x) => x.classList.toggle('on', x === b));
        }));
        document.getElementById('reveal').onclick = async (ev) => {
          ev.target.disabled = true;
          try { await api(`/games/${g.code}/open`, { method: 'POST', body: { ...target, idx: next, stake } }); reload(); }
          catch (e) { toast(e.message, true); ev.target.disabled = false; }
        };
        return;
      }

      const start = Date.now() - (q.elapsed || 0);
      const stakePill = q.stake ? `<span class="pill stake">Einsatz ${q.stake} P</span>` : '';
      const rev = !!(d.reveal && q.type === 'image');
      const canJoker = d.jokers.total > 0 && q.type !== 'order' && q.type !== 'tf' && q.options && q.options.length >= 4;
      const jokerHtml = !canJoker ? '' : q.removed.length ? '<span class="joker used">50:50 aktiv</span>'
        : d.jokers.left > 0 ? `<button class="joker" id="joker" title="Entfernt zwei falsche Antworten">50:50 <small>${d.jokers.left}×</small></button>`
        : '<span class="joker used">Joker verbraucht</span>';
      let answerHtml;
      if (q.type === 'order') {
        answerHtml = `<p class="small muted" style="margin:0 0 10px">Tippe die Einträge in der richtigen Reihenfolge an.</p>
          <div class="opts" id="orderopts">${q.items.map((it, i) => `<button class="opt ord" data-i="${i}"><span class="k">·</span><span>${esc(it)}</span></button>`).join('')}</div>
          <div class="row" style="margin-top:12px"><button class="btn ghost small" id="ordreset">Zurücksetzen</button><button class="btn small" id="ordsend" disabled>Antwort abgeben</button></div>`;
      } else {
        answerHtml = `<div class="opts ${q.type === 'tf' ? 'tf' : ''}">${q.options.map((o, i) => q.removed.includes(i)
          ? `<button class="opt gone" disabled><span class="k">${KEYS[i]}</span><span>${esc(o)}</span></button>`
          : `<button class="opt" data-i="${i}">${q.type === 'tf' ? '' : `<span class="k">${KEYS[i]}</span>`}<span>${esc(o)}</span></button>`).join('')}</div>`;
      }
      $tab.innerHTML = `${head}
        <div class="card">
          ${dots}${qhead}
          <div class="spread" style="margin-bottom:6px">${rev ? `<span class="timer revpts fast" data-start="${start}" data-sec="${d.reveal.seconds}" data-per="${Math.round(d.reveal.max / d.reveal.seconds)}">🖼️ +${d.reveal.max} P</span>`
            : d.tempo ? `<span class="timer" data-start="${start}" data-tempo="${d.tempo.seconds}">0,0 s</span>` : '<span></span>'}${stakePill}</div>
          ${q.image ? `<img class="qimg ${rev ? 'rev' : ''}" ${rev ? `data-start="${start}" data-sec="${d.reveal.seconds}" style="filter:blur(24px) saturate(.3)"` : ''} src="${esc(q.image)}" alt="Bild zur Frage">` : ''}
          ${rev && (q.elapsed || 0) < 1500 ? `<p class="small muted center" style="margin:-4px 0 8px">Das Bild wird in ${d.reveal.seconds} Sekunden scharf – je früher du richtig liegst, desto mehr Punkte.</p>` : ''}
          <div class="qtext">${esc(q.q)}</div>
          ${answerHtml}
          <div class="spread" style="margin-top:14px">
            <p class="small muted" style="margin:0">Jede Antwort ist endgültig. ${sofort ? 'Aufgelöst wird, sobald ihr beide fertig seid.' : `Aufgelöst wird um ${hh} Uhr.`}</p>
            ${jokerHtml}
          </div>
        </div>
        ${progressHtml}`;

      const send = async (body) => {
        try {
          const r = await api(`/games/${g.code}/answer`, { method: 'POST', body: { ...target, idx: next, ...body } });
          if (r.fast && d.tempo) toast(`⚡ Unter ${d.tempo.seconds} Sekunden!`);
          setTimeout(next === total - 1 && !d.duel ? route : reload, 350);
        } catch (e) { toast(e.message, true); setTimeout(route, 1200); }
      };
      const jb = document.getElementById('joker');
      if (jb) jb.onclick = async () => {
        if (!confirm(`50:50-Joker für diese Frage einsetzen? ${d.jokers.left > 1 ? `Du hast noch ${d.jokers.left} für diese Runde.` : 'Danach ist keiner mehr übrig.'}`)) return;
        try { await api(`/games/${g.code}/joker`, { method: 'POST', body: { ...target, idx: next } }); reload(); }
        catch (e) { toast(e.message, true); }
      };
      if (q.type === 'order') {
        let picked = [];
        const btns = [...$tab.querySelectorAll('.ord')];
        const paint = () => {
          btns.forEach((b) => { const pos = picked.indexOf(+b.dataset.i); b.classList.toggle('picked', pos >= 0); b.querySelector('.k').textContent = pos >= 0 ? pos + 1 : '·'; });
          document.getElementById('ordsend').disabled = picked.length !== btns.length;
        };
        btns.forEach((b) => (b.onclick = () => { const i = +b.dataset.i; if (!picked.includes(i)) picked.push(i); else picked = picked.filter((x) => x !== i); paint(); }));
        document.getElementById('ordreset').onclick = () => { picked = []; paint(); };
        document.getElementById('ordsend').onclick = (ev) => { ev.target.disabled = true; send({ order: picked }); };
      } else {
        $tab.querySelectorAll('.opt:not(.gone)').forEach((b) => (b.onclick = () => {
          $tab.querySelectorAll('.opt').forEach((x) => (x.disabled = true));
          b.classList.add('picked');
          send({ choice: +b.dataset.i });
        }));
      }
      return;
    }

    // ---- 2) Duell-Frage des Tages ----
    if (d.duel && d.duel.mine === null) {
      $tab.innerHTML = `${head}
        <div class="card duel">
          ${dots}
          <div class="qhead"><span>⚔️ Duell-Frage des Tages</span><span>+${d.duel.points} P für den Näheren</span></div>
          <div class="qtext">${esc(d.duel.q)}</div>
          <form id="duelf" class="row">
            <input class="grow" type="text" inputmode="decimal" name="v" placeholder="Deine Schätzung" autocomplete="off" required>
            ${d.duel.unit ? `<span class="unit">${esc(d.duel.unit)}</span>` : ''}
            <button class="btn">Schätzen</button>
          </form>
          <p class="small muted" style="margin:10px 0 0">Eine Schätzung, kein Zeitlimit. Wer näher an der richtigen Zahl liegt, gewinnt.</p>
        </div>
        ${progressHtml}`;
      document.getElementById('duelf').onsubmit = async (ev) => {
        ev.preventDefault();
        try { await api(`/games/${g.code}/duel`, { method: 'POST', body: { value: ev.target.v.value, date, ...target } }); route(); }
        catch (e) { toast(e.message, true); }
      };
      return;
    }

    // ---- 3) Alles erledigt ----
    const tip = (q) => (q.type === 'order' ? (q.mine || []).map((i) => esc(q.items[i])).join(' → ') : esc(q.options[q.mine]));
    const waitingFor = d.progress.filter((p) => !p.me && !p.done).map((p) => p.name);
    const bothDone = !waitingFor.length;
    const hero = sofort
      ? `<div class="card center hero nextcard"><div class="big">⏳</div>
          <h2>Du bist fertig!</h2>
          <p class="muted">Sobald ${waitingFor.map(esc).join(', ') || 'dein Mitspieler'} gespielt hat, gibt es sofort die Auflösung.</p>
          <button class="btn ghost" id="nudge">👋 Anstupsen</button></div>`
      : `<div class="card center hero">
        <div class="big">🔒</div>
        <h2>Alle Antworten sind abgegeben</h2>
        <p class="muted">${bothDone ? 'Ihr seid beide fertig. ' : `Jetzt ist ${waitingFor.map(esc).join(', ')} dran. `}Die Kasse öffnet ${!isExtra && date && d.due !== g.today ? 'am ' + fmtDate(d.due) + ' ' : ''}um ${hh} Uhr.</p>
        ${isExtra || !date || d.due === g.today ? `<div class="countdown" data-until="${until}">--:--:--</div>` : ''}
        <div class="row" style="justify-content:center;margin-top:14px">
          ${g.canReveal && !(g.votes || []).some((v) => v.type === 'reveal') ? '<button class="btn" id="revealnow">⚡ Jetzt aufdecken?</button>' : ''}
          ${!bothDone ? '<button class="btn ghost" id="nudge">👋 Anstupsen</button>' : ''}
        </div>
        ${g.canReveal ? '<p class="small muted" style="margin:10px 0 0">Beide müssen zustimmen – dann wird sofort ausgezahlt.</p>' : ''}
      </div>`;
    $tab.innerHTML = `${head}
      ${hero}
      ${progressHtml}
      <div class="card"><h2 style="margin-top:0">Deine Tipps</h2>
        ${d.questions.map((q, i) => `<div class="tiprow"><div class="small muted">${i + 1}. ${esc(q.genre)} ${q.stake ? `<span class="pill stake">${q.stake} P</span>` : ''} ${q.fast ? '⚡' : ''}</div><div>${esc(q.q)}</div><div class="pts">→ ${tip(q)}</div></div>`).join('')}
        ${d.duel ? `<div class="tiprow"><div class="small muted">⚔️ Duell-Frage</div><div>${esc(d.duel.q)}</div><div class="pts">→ ${fmtNum(d.duel.mine)} ${esc(d.duel.unit || '')}</div></div>` : ''}
      </div>`;
    const nb = document.getElementById('nudge');
    if (nb) nb.onclick = async () => { try { await api(`/games/${g.code}/nudge`, { method: 'POST', body: {} }); toast('Angestupst 👋'); nb.disabled = true; } catch (e) { toast(e.message, true); } };
    const rv = document.getElementById('revealnow');
    if (rv) rv.onclick = () => askVote(g, 'reveal');
    refreshTimer = setInterval(async () => {
      try {
        const x = await api(round ? `/games/${g.code}/rounds/${round}` : isExtra ? `/games/${g.code}/extra/${date}` : date ? `/games/${g.code}/days/${date}` : `/games/${g.code}/today`);
        if (x.state !== 'open' || JSON.stringify(x.progress) !== JSON.stringify(d.progress)) route();
      } catch (e) { /* still */ }
    }, sofort ? 10000 : 30000);
  }

  // ----- Auflösung -----
  function renderReveal($tab, g, d, isToday, top = '') {
    if (d.voided) {
      $tab.innerHTML = `<div class="card center hero"><div class="big">🚫</div><h2>${fmtDate(d.date)} wurde gestrichen</h2>
        <p class="muted">Ihr habt euch geeinigt, diesen Tag nicht zu werten. Die Punkte wurden zurückgebucht.</p></div>`;
      return;
    }
    const others = d.results.filter((r) => !r.me);
    const mine = d.results.find((r) => r.me);
    const best = Math.max(...d.results.map((r) => r.points));
    const kind = d.kind === 'extra' ? 'extra' : 'day';
    const chips = (x) => !x ? '' : [
      x.base ? `<span class="chip-s">${x.correct}× richtig +${x.base}</span>` : '',
      x.perfect ? `<span class="chip-s">Perfekt +${x.perfect}</span>` : '',
      x.tempo ? `<span class="chip-s">⚡ ${x.tempoCount}× +${x.tempo}</span>` : '',
      x.reveal ? `<span class="chip-s">🖼️ ${x.revealCount}× +${x.reveal}</span>` : '',
      x.stakeNet ? `<span class="chip-s ${x.stakeNet < 0 ? 'neg' : ''}">Einsätze ${sign(x.stakeNet)}</span>` : '',
      x.duel ? `<span class="chip-s">⚔️ +${x.duel}</span>` : '',
    ].join('');
    const marks = (i) => d.results.map((r) => [
      r.stakes[i] ? `<span class="mk ${r.me ? 'me' : 'fr'}">${r.me ? 'du' : esc(r.name)}: ${ansOk(d.questions[i], r.answers[i]) ? '+' : '−'}${r.stakes[i]} P</span>` : '',
      r.fast.includes(i) ? `<span class="mk ${r.me ? 'me' : 'fr'}">⚡ ${r.me ? 'du' : esc(r.name)}</span>` : '',
      r.revealPts && r.revealPts[i] ? `<span class="mk ${r.me ? 'me' : 'fr'}">🖼️ +${r.revealPts[i]} ${r.me ? 'du' : esc(r.name)}</span>` : '',
      r.jokers.includes(i) ? `<span class="mk ${r.me ? 'me' : 'fr'}">50:50 ${r.me ? 'du' : esc(r.name)}</span>` : '',
    ].join('')).join('');

    const duelHtml = !d.duel ? '' : `
      <div class="card duel">
        <div class="qhead"><span>⚔️ Duell-Frage des Tages</span><button class="rep" data-idx="duel">⚑ Melden</button></div>
        <div class="qtext">${esc(d.duel.q)}</div>
        <div class="duelans">Richtig: <b>${fmtNum(d.duel.answer)} ${esc(d.duel.unit || '')}</b></div>
        ${d.duel.guesses.map((x) => `<div class="prog">${avatar(x, 24)}<span style="min-width:80px">${esc(x.name)}${x.me ? ' (du)' : ''}</span>
          <span class="grow">${x.value === null ? '<span class="muted">nicht geschätzt</span>' : `${fmtNum(x.value)} <span class="small muted">(${devText(x.value, d.duel.answer)})</span>`}</span>
          ${x.won ? `<span class="pts">♛ +${Math.round(d.duel.guesses.filter((y) => y.won).length > 1 ? g.rules.duelPoints / d.duel.guesses.filter((y) => y.won).length : g.rules.duelPoints)}</span>` : ''}</div>`).join('')}
        ${d.duel.explain ? `<div class="explain">💡 ${esc(d.duel.explain)}</div>` : ''}
      </div>`;

    $tab.innerHTML = `${top}
      <div class="card center hero">
        <div class="small muted">${d.kind === 'round' ? `Runde vom ${fmtDate(d.date)}` : d.kind === 'extra' ? '🎲 Extrarunde vom ' + fmtDate(d.date) : isToday ? 'Heutige Auszahlung' : (d.replay ? 'Nachholrunde für ' : 'Auszahlung vom ') + fmtDate(d.date)}</div>
        <div class="row" style="justify-content:center; gap:24px; margin-top:10px; align-items:flex-start">
          ${d.results.map((r) => `
            <div style="max-width:220px">
              <div>${avatar(r, 56)}</div>
              <div class="small" style="color:${r.me ? 'var(--me)' : 'var(--friend)'}">${esc(r.name)} ${r.points === best && best > 0 ? '♛' : ''}</div>
              <div class="big">${r.correct}/${r.total}</div>
              <div class="pts">${sign(r.points)} P</div>
              <div class="chips-s">${chips(r.detail)}</div>
            </div>`).join('')}
        </div>
        ${isToday && g.extra && g.extra.status === 'paid' ? `<div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--line)"><a class="btn ghost small" href="#/g/${g.code}/extra/${d.date}">🎲 Extrarunde ansehen</a></div>` : ''}
        ${isToday ? `<p class="muted small" style="margin-top:12px">Morgen gibt es neue Fragen.</p>
          ${g.playMode !== 'sofort' && g.players.length > 1 && !(g.votes || []).some((v) => v.type === 'mode') ? '<button class="btn ghost small" id="gosofort">⚡ Lust auf mehr? Im Sofort-Modus weiterspielen</button>' : ''}` : ''}
      </div>
      ${d.questions.length ? '<h2 class="sect">Die Fragen im Detail</h2>' : ''}
      ${duelHtml}
      ${d.questions.map((q, i) => {
        const my = mine ? mine.answers[i] : undefined;
        let body;
        if (q.type === 'order') {
          const seq = (arr) => (arr || []).map((k) => esc(q.items[k])).join(' → ');
          body = `<div class="orderans"><div class="small muted">Richtig:</div><ol>${q.answer.map((k) => `<li>${esc(q.items[k])}</li>`).join('')}</ol></div>
            ${d.results.map((r) => `<div class="small" style="margin-top:6px"><b style="color:${r.me ? 'var(--me)' : 'var(--friend)'}">${r.me ? 'Du' : esc(r.name)}:</b> ${r.answers[i] ? `${seq(r.answers[i])} ${orderOk(q, r.answers[i]) ? '✅' : '❌'}` : '<span class="muted">nicht beantwortet</span>'}</div>`).join('')}`;
        } else {
          body = `<div class="opts ${q.type === 'tf' ? 'tf' : ''}">
            ${q.options.map((o, oi) => {
              const cls = oi === q.answer ? 'right' : oi === my ? 'wrong' : '';
              const mk = [my === oi ? '<span class="mk me">du</span>' : '', ...others.filter((r) => r.answers[i] === oi).map((r) => `<span class="mk fr">${esc(r.name)}</span>`)].join('');
              return `<button class="opt ${cls}" disabled>${q.type === 'tf' ? '' : `<span class="k">${KEYS[oi]}</span>`}<span>${esc(o)}</span><span class="marks">${mk}</span></button>`;
            }).join('')}
          </div>`;
        }
        return `
        <div class="card">
          <div class="qhead"><span>Frage ${i + 1} · ${esc(q.genre)} ${levelBadge(q.level)}</span><button class="rep" data-idx="${i}">⚑ Melden</button></div>
          <div class="marks-row">${marks(i)}</div>
          ${q.image ? `<img class="qimg" src="${esc(q.image)}" alt="">` : ''}
          <div class="qtext">${esc(q.q)}</div>
          ${body}
          ${my === undefined || my === null ? '<p class="small muted" style="margin:10px 0 0">Nicht beantwortet</p>' : ''}
          ${q.explain ? `<div class="explain">💡 ${esc(q.explain)}</div>` : ''}
        </div>`;
      }).join('')}`;
    $tab.querySelectorAll('.rep').forEach((b) => (b.onclick = () => openReport(g, d.date, kind, b.dataset.idx, d.kind === 'round' ? d.round : null)));
    const gs = document.getElementById('gosofort');
    if (gs) gs.onclick = () => askVote(g, 'mode', { to: 'sofort' });
  }

  const ansOk = (q, a) => (q.type === 'order' ? orderOk(q, a) : a !== undefined && a !== null && a === q.answer);
  const orderOk = (q, a) => Array.isArray(a) && Array.isArray(q.answer) && a.length === q.answer.length && a.every((v, i) => v === q.answer[i]);
  const fmtNum = (n) => (n === null || n === undefined ? '–' : Number(n).toLocaleString('de-DE', { maximumFractionDigits: 3 }));
  const devText = (v, a) => {
    const diff = v - a;
    if (diff === 0) return 'exakt!';
    const pct = a ? Math.abs(diff / a) * 100 : null;
    return `${diff > 0 ? '+' : '−'}${fmtNum(Math.abs(diff))}${pct !== null ? `, ${pct < 10 ? pct.toLocaleString('de-DE', { maximumFractionDigits: 1 }) : Math.round(pct)} %` : ''}`;
  };

  // Frage melden
  const REPORT_REASONS = { wrong: 'Antwort ist falsch', hard: 'Zu schwer', easy: 'Zu leicht', unclear: 'Unklar formuliert', other: 'Sonstiges' };
  function openReport(g, date, kind, idx, round = null) {
    let reason = null;
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.innerHTML = `
      <div class="sheet" role="dialog" aria-label="Frage melden">
        <div class="spread"><h2 style="margin:0">⚑ Frage melden</h2><button class="x" aria-label="Schließen">✕</button></div>
        <p class="muted small">Die Meldung landet in der Liste des Spielleiters. Er kann die Frage korrigieren, die Stufe ändern oder sie aussortieren.</p>
        <div class="chips">${Object.entries(REPORT_REASONS).map(([k, v]) => `<span class="chip" data-r="${k}">${v}</span>`).join('')}</div>
        <label class="lbl">Kommentar (optional)</label>
        <input type="text" id="rcomment" maxlength="300" placeholder="z. B. richtige Antwort wäre …">
        <button class="btn block" id="rsend" style="margin-top:14px" disabled>Meldung senden</button>
      </div>`;
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.onclick = (ev) => { if (ev.target === wrap) close(); };
    wrap.querySelector('.x').onclick = close;
    wrap.querySelectorAll('[data-r]').forEach((c) => (c.onclick = () => {
      reason = c.dataset.r;
      wrap.querySelectorAll('[data-r]').forEach((x) => x.classList.toggle('on', x === c));
      wrap.querySelector('#rsend').disabled = false;
    }));
    wrap.querySelector('#rsend').onclick = async () => {
      try {
        await api(`/games/${g.code}/report`, { method: 'POST', body: { date, kind, round, idx: idx === 'duel' ? 'duel' : +idx, reason, comment: wrap.querySelector('#rcomment').value } });
        close(); toast('Danke! Die Frage wurde gemeldet.');
      } catch (e) { toast(e.message, true); }
    };
  }

  async function tabExtra($tab, g, date) {
    try {
      const d = await api(`/games/${g.code}/extra/${date}`);
      if (d.state === 'open') return renderRound($tab, g, d, date, 'extra');
      renderReveal($tab, g, d, false);
    } catch (e) { $tab.innerHTML = `<div class="card muted">${esc(e.message)}</div>`; }
  }

  async function tabDay($tab, g, date) {
    try {
      const d = await api(`/games/${g.code}/days/${date}`);
      if (d.state === 'open') return renderRound($tab, g, d, date);
      renderReveal($tab, g, d, false);
    }
    catch (e) { $tab.innerHTML = `<div class="card muted">${esc(e.message)}</div>`; }
  }

  // ----- Tab: Woche -----
  function tabWeek($tab, g) {
    const byId = Object.fromEntries(g.players.map((p) => [p.id, p]));
    const days = [];
    for (let i = 0; i < g.week.length; i++) {
      const t = new Date(g.week.start + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + i);
      const date = t.toISOString().slice(0, 10);
      days.push({ date, n: i + 1, d: g.days.find((x) => x.date === date && x.kind !== 'extra'), x: g.days.find((x) => x.date === date && x.kind === 'extra') });
    }
    const sofort = g.playMode === 'sofort';
    const rounds = g.days.filter((x) => x.week === g.week.no).slice().reverse();
    // Runden einer Woche als antippbare Liste (für vergangene Wochen und den Sofort-Modus)
    const roundRows = (list) => { let k = 0; return list.map((d) => {
      if (d.kind === 'round') k++;
      const res = d.voided ? '<span class="muted small">gestrichen</span>' : d.paid
        ? d.results.map((r) => `<span class="small">${esc(byId[r.id]?.name || '?')} <b>${r.correct}/${r.total}</b></span>`).join(' · ') : '<span class="pill">offen</span>';
      const label = d.kind === 'round' ? `Runde ${k}` : d.kind === 'extra' ? '🎲 Extrarunde' : d.replay ? '🔁 Nachgeholt' : 'Tagesrunde';
      const inner = `<span>${label} · ${fmtDate(d.date)}${d.genre ? ` <span class="pill">${esc(d.genre)}</span>` : ''}</span><span>${res}</span>`;
      return `<div class="drow">${d.voided || !d.paid ? `<div class="d">${inner}</div>` : `<a class="d" href="#/g/${g.code}/runde/${d.id}">${inner}</a>`}</div>`;
    }).join(''); };
    const roundList = `
      <div class="card daylist">
        <h2 style="margin-top:0">Woche ${g.week.no} <span class="small muted">${fmtDate(g.week.start)} – ${fmtDate(g.week.end)}</span></h2>
        ${rounds.length ? roundRows(rounds) : '<p class="muted" style="margin:0">Diese Woche noch keine Runde – leg los!</p>'}
      </div>`;
    $tab.innerHTML = `
      ${sofort ? roundList : `<div class="card daylist">
        <h2 style="margin-top:0">Woche ${g.week.no}</h2>
        ${days.map(({ date, n, d, x }) => {
          const res = d && d.voided ? '<span class="muted small">gestrichen</span>' : d && d.paid ? d.results.map((r) => `<span class="small">${esc(byId[r.id]?.name || '?')} <b>${r.correct}/${r.total}</b></span>`).join(' · ') : '';
          const status = !d ? (n < g.week.day ? '<span class="muted small">nicht gespielt</span>' : n === g.week.day ? '<span class="pill">heute</span>' : '<span class="muted small">—</span>')
            : d.paid ? res : d.replayOpen ? '<span class="pill">🔁 Nachholrunde</span>' : '<span class="pill">läuft</span>';
          const tag = d && d.replay ? ' <span class="pill">nachgeholt</span>' : '';
          const inner = `<span>Tag ${n} · ${fmtDate(date)}${d && d.genre ? ` <span class="pill">${esc(d.genre)}</span>` : ''}${d && d.paid ? tag : ''}</span><span>${status}</span>`;
          const past = date < g.today || (date === g.today && d && d.paid);
          const pending = g.requests.some((r) => r.date === date);
          const canAct = past && (!d || d.paid) && !pending;
          const act = canAct ? `<button class="redo" data-act="${date}" title="Tag wiederholen oder streichen">↻</button>`
            : pending ? '<span class="pill">Anfrage offen</span>' : '';
          const link = d && (d.paid || d.replayOpen);
          const extraRow = x ? `<a class="drow extra-row" href="#/g/${g.code}/extra/${date}"><span class="d small"><span>🎲 Extrarunde</span><span>${x.paid
            ? x.results.map((r) => `${esc(byId[r.id]?.name || '?')} <b>${r.correct}/${r.total}</b>`).join(' · ') : '<span class="pill">läuft</span>'}</span></span></a>` : '';
          return `<div class="drow">${link ? `<a class="d" href="#/g/${g.code}/tag/${date}">${inner}</a>` : `<div class="d">${inner}</div>`}${act}</div>${extraRow}`;
        }).join('')}
      </div>`}

      <div class="card">
        <div class="spread"><h2 style="margin:0">🎯 Themenwoche</h2>
          <label class="switch"><input type="checkbox" id="thmode" ${g.theme.mode ? 'checked' : ''}><span></span></label></div>
        <p class="small muted" style="margin:6px 0 10px">Eine Woche lang nur ein Genre. Der Wochensieger wählt das Thema der nächsten Woche, sonst entscheidet der Zufall.</p>
        ${!g.theme.mode ? '' : g.theme.theme
          ? `<p style="margin:0">Thema dieser Woche: <b>${esc(g.theme.theme)}</b> ${g.theme.locked ? '<span class="small muted">(steht fest)</span>' : ''}</p>` : ''}
        ${g.theme.mode && g.theme.canChoose ? `<div class="chips" style="margin-top:10px">${g.genres.map((x) => `<span class="chip ${x === g.theme.theme ? 'on' : ''}" data-theme="${esc(x)}">${esc(x)}</span>`).join('')}</div>`
          : g.theme.mode && !g.theme.theme && g.theme.chooser ? `<p class="small muted" style="margin:0">${esc(g.theme.chooser)} wählt das Thema.</p>` : ''}
      </div>

      <details class="card rules"><summary><b>Regeln</b></summary><div class="small muted" style="margin-top:8px">
        ${sofort ? `<b style="color:var(--text)">⚡ Sofort-Modus:</b> Startet eine Runde, wann ihr wollt. Sobald ihr beide fertig seid, wird aufgedeckt und ausgezahlt – kein Zeitlimit.`
          : `<b style="color:var(--text)">🌙 Abendkasse:</b> Jeden Tag eine Runde, Auszahlung um ${g.rules.payoutHour}:00 Uhr. Seid ihr beide fertig, könnt ihr per Abstimmung schon vorher aufdecken.`}
        ${g.rules.perCorrect} P pro richtige Antwort · +${g.rules.perfectBonus} P für eine perfekte Runde ·
        +${g.rules.weekBonus} P für den Wochensieg · ${g.options.jokers ? `${g.options.jokers === 1 ? 'ein' : g.options.jokers} 50:50-Joker pro Runde` : 'keine Joker'}.
        ${sofort ? '' : 'Mit ↻ lässt sich ein vergangener Tag dieser Woche wiederholen oder streichen, wenn alle zustimmen.'}
        ${!sofort && g.options.extra ? `Seid ihr beide vor ${String(g.rules.extraBefore).padStart(2, '0')}:00 Uhr fertig, gibt es auf Wunsch eine Extrarunde mit ${g.rules.extraQuestions} Fragen.` : ''}
        ${g.options.stakes ? `Vor jeder Frage kannst du bis zu ${g.rules.maxStake} P setzen ·` : ''} ${g.options.tempo ? `richtig in unter ${g.rules.tempoSeconds} s: +${g.rules.tempoBonus} P ·` : ''}
        ${g.options.reveal ? `Bilderrätsel werden in ${g.rules.revealSeconds} s scharf – je früher richtig, desto mehr (bis +${g.rules.revealMax} P) ·` : ''}
        ${g.options.duel ? `Duell-Frage: +${g.rules.duelPoints} P für die beste Schätzung ·` : ''} ${sofort ? '' : `Erinnerung um ${g.rules.reminderHour} Uhr.`}
        Genres: ${g.genres.map(esc).join(', ')} (${g.mode === 'daily' ? 'ein Genre pro Runde' : 'gemischt'}, ${g.perDay} Fragen pro Runde).
      </div></details>

      <h2>Vergangene Wochen</h2>
      ${g.weeks.length ? g.weeks.map((w) => {
        const list = g.days.filter((x) => x.week === w.week).slice().reverse();
        return `<details class="card daylist pastweek">
          <summary><span><b>Woche ${w.week}</b> <span class="muted small">${fmtDate(w.start)} – ${fmtDate(w.end)}</span></span>
          <span>${w.winners.length ? '♛ ' + w.winners.map((id) => esc(byId[id]?.name || '?')).join(' & ') : '<span class="muted">kein Sieger</span>'}
          <span class="muted small">(${Object.entries(w.scores).map(([id, s]) => `${esc(byId[id]?.name || '?')} ${s}`).join(' : ')})</span></span></summary>
          <div style="margin-top:8px">${list.length ? roundRows(list) : '<p class="muted small" style="margin:0">Keine Runden gespeichert.</p>'}</div>
        </details>`;
      }).join('') : '<p class="muted">Noch keine abgeschlossene Woche.</p>'}`;

    const thm = document.getElementById('thmode');
    if (thm) thm.onchange = async () => {
      try { await api(`/games/${g.code}/settings`, { method: 'PUT', body: { themeMode: thm.checked } }); toast(thm.checked ? 'Themenwoche an' : 'Themenwoche aus'); route(); }
      catch (e) { toast(e.message, true); thm.checked = !thm.checked; }
    };
    $tab.querySelectorAll('[data-theme]').forEach((c) => (c.onclick = async () => {
      if (!confirm(`„${c.dataset.theme}“ als Thema dieser Woche festlegen?`)) return;
      try { await api(`/games/${g.code}/settings`, { method: 'PUT', body: { theme: c.dataset.theme } }); toast(`Thema: ${c.dataset.theme}`); route(); }
      catch (e) { toast(e.message, true); }
    }));
    $tab.querySelectorAll('[data-act]').forEach((b) => (b.onclick = () =>
      openDayAction(g, b.dataset.act, g.days.find((x) => x.date === b.dataset.act && x.kind !== 'extra'))));
  }

  // ----- Tab: Spieloptionen (auch während eines laufenden Spiels) -----
  async function tabOptions($tab, g) {
    const genres = await api('/genres');
    const st = { name: g.name, genres: new Set(g.genres), mode: g.mode, difficulty: g.difficulty, perDay: g.perDay, options: { ...g.options } };
    const sw = (k, title, hint) => `<div class="optrow"><div><b>${title}</b><div class="small muted">${hint}</div></div>
      <label class="switch"><input type="checkbox" data-opt="${k}" ${st.options[k] ? 'checked' : ''}><span></span></label></div>`;
    const seg = (id, list, cur, fmt = (v) => v) => `<div class="seg" id="${id}">${list.map((v) => `<button type="button" data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${fmt(v)}</button>`).join('')}</div>`;
    $tab.innerHTML = `
      <div class="notice muted-n"><div>⚙️ <b>Spieloptionen</b><div class="small muted">Änderungen gelten ab der nächsten neuen Runde – eine laufende Runde bleibt, wie sie ist. ${g.players.length > 1 ? 'Dein Mitspieler bekommt eine Nachricht.' : ''}</div></div></div>
      <div class="card">
        <h2 style="margin-top:0">Spielmodus</h2>
        <div class="modes">
          <button type="button" class="modecard ${g.playMode === 'sofort' ? 'on' : ''}" data-pm="sofort"><b>⚡ Sofort</b><span>Runden jederzeit starten, aufgedeckt wird, sobald ihr beide fertig seid. Kein Zeitlimit.</span></button>
          <button type="button" class="modecard ${g.playMode === 'abend' ? 'on' : ''}" data-pm="abend"><b>🌙 Abendkasse</b><span>Eine Runde pro Tag, Auflösung um ${g.rules.payoutHour} Uhr – oder früher per Abstimmung.</span></button>
        </div>
        ${(g.votes || []).some((v) => v.type === 'mode') ? '<p class="small muted" style="margin:10px 0 0">🗳️ Ein Wechsel ist angefragt – siehe oben.</p>'
          : `<p class="small muted" style="margin:10px 0 0">${g.players.length > 1 ? 'Zum Wechseln müssen alle zustimmen.' : 'Wechsel gilt sofort.'}</p>`}
      </div>
      <form id="optf">
        <div class="card">
          <h2 style="margin-top:0">Allgemein</h2>
          <label class="lbl" style="margin-top:0">Name</label>
          <input type="text" name="name" maxlength="40" value="${esc(g.name)}">
          <label class="lbl">Genres</label>
          <div class="chips" id="ogenres">${genres.map((x) => `<span class="chip ${st.genres.has(x.name) ? 'on' : ''}" data-g="${esc(x.name)}">${esc(x.name)} <span class="muted small">${x.count}</span></span>`).join('')}</div>
          <label class="lbl">Fragen-Mix</label>
          ${seg('omode', ['mix', 'daily'], st.mode, (v) => (v === 'mix' ? 'Bunt gemischt' : 'Ein Genre pro Runde'))}
          <label class="lbl">Schwierigkeit</label>
          ${diffSeg('odiff', st.difficulty)}
          <label class="lbl">Fragen pro Runde</label>
          ${seg('operday', [5, 10, 15, 20], st.perDay)}
        </div>
        <div class="card">
          <h2 style="margin-top:0">Spielregeln</h2>
          <div class="optrow"><div><b>50:50-Joker pro Runde</b><div class="small muted">Entfernt zwei falsche Antworten.</div></div>
            ${seg('ojokers', [0, 1, 2], st.options.jokers, (v) => (v ? v + '×' : 'Aus'))}</div>
          ${sw('stakes', 'Einsätze', `Vor jeder Frage bis zu ${g.rules.maxStake} P setzen – richtig gewinnt, falsch verliert.`)}
          ${sw('tempo', 'Tempo-Bonus', `Richtig in unter ${g.rules.tempoSeconds} Sekunden: +${g.rules.tempoBonus} P.`)}
          ${sw('reveal', 'Bilderrätsel aufdecken', `Bilder starten verschwommen und werden in ${g.rules.revealSeconds} Sekunden scharf. Pro übriger Sekunde +${Math.round(g.rules.revealMax / g.rules.revealSeconds)} P, danach die normale Punktzahl.`)}
          ${sw('duel', 'Duell-Frage', `Eine Schätzfrage pro Runde, die bessere Schätzung bekommt +${g.rules.duelPoints} P.`)}
          ${g.playMode === 'sofort' ? '' : sw('extra', 'Extrarunde', `Beide vor ${String(g.rules.extraBefore).padStart(2, '0')}:00 Uhr fertig? Dann gibt's auf Wunsch ${g.rules.extraQuestions} Zusatzfragen.`)}
          <p class="small muted" style="margin:12px 0 0">Die Themenwoche schaltest du im Tab <a href="#/g/${g.code}/woche">Woche</a> ein.</p>
        </div>
        <div class="row"><button class="btn grow">Speichern</button><a class="btn ghost" href="#/g/${g.code}">Abbrechen</a></div>
      </form>`;
    $tab.querySelectorAll('.modecard').forEach((b) => (b.onclick = () => {
      const to = b.dataset.pm;
      if (to === g.playMode) return;
      if (!confirm(to === 'sofort' ? 'In den Sofort-Modus wechseln? Fertig gespielte Runden werden dann sofort aufgedeckt.' : 'Zurück zur Abendkasse mit Auflösung um ' + g.rules.payoutHour + ' Uhr?')) return;
      askVote(g, 'mode', { to });
    }));
    $tab.querySelectorAll('#ogenres .chip').forEach((c) => (c.onclick = () => {
      const x = c.dataset.g;
      if (st.genres.has(x)) { if (st.genres.size === 1) return toast('Mindestens ein Genre.'); st.genres.delete(x); } else st.genres.add(x);
      c.classList.toggle('on', st.genres.has(x));
    }));
    const bindSeg = (id, fn) => $tab.querySelectorAll(`#${id} button`).forEach((b) => (b.onclick = () => {
      $tab.querySelectorAll(`#${id} button`).forEach((x) => x.classList.toggle('on', x === b)); fn(b.dataset.v);
    }));
    bindSeg('omode', (v) => (st.mode = v));
    bindSeg('operday', (v) => (st.perDay = +v));
    bindSeg('ojokers', (v) => (st.options.jokers = +v));
    bindDiffSeg('odiff', (v) => (st.difficulty = v));
    $tab.querySelectorAll('[data-opt]').forEach((c) => (c.onchange = () => (st.options[c.dataset.opt] = c.checked)));
    document.getElementById('optf').onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        const r = await api(`/games/${g.code}/settings`, { method: 'PUT', body: {
          name: ev.target.name.value, genres: [...st.genres], mode: st.mode, difficulty: st.difficulty, perDay: st.perDay, options: st.options } });
        toast(r.changes.length ? 'Gespeichert – gilt ab der nächsten Runde' : 'Keine Änderungen');
        location.hash = `#/g/${g.code}`;
      } catch (e) { toast(e.message, true); }
    };
  }

  // ---------- Training: alleine üben ----------
  const trainPrefs = () => { try { return JSON.parse(localStorage.getItem('ak_train') || '{}'); } catch (e) { return {}; } };
  async function startTraining(body) {
    try {
      const r = await api('/train', { method: 'POST', body });
      localStorage.setItem('ak_train', JSON.stringify({ genres: r.settings.genres, difficulty: r.settings.difficulty, count: r.settings.count, images: !!r.settings.images }));
      location.hash = `#/training/${r.id}`;
    } catch (e) { toast(e.message, true); }
  }

  async function viewTraining() {
    const [s, genres] = await Promise.all([api('/train'), api('/genres')]);
    const prefs = trainPrefs();
    const sel = new Set((prefs.genres || []).filter((x) => genres.some((y) => y.name === x)));
    if (!sel.size) genres.forEach((x) => sel.add(x.name));
    let difficulty = DIFF[prefs.difficulty] ? prefs.difficulty : 'gemischt';
    let count = [5, 10, 20].includes(prefs.count) ? prefs.count : 10;
    const pct = (c, n) => (n ? Math.round((c / n) * 100) : 0);
    $app.innerHTML = `
      <div class="spread"><h1>🎓 Training</h1><a href="#/" class="small">Zurück</a></div>
      <p class="muted" style="margin-top:0">Alleine üben: Jede Antwort wird sofort aufgelöst – mit Erklärung. Keine Punkte, keine Wartezeit, neue Runden so oft du willst.</p>
      ${s.unfinished ? `<a class="notice" href="#/training/${s.unfinished}" style="color:var(--text)"><span>▶️ <b>Angefangene Runde fortsetzen</b></span><span>›</span></a>` : ''}
      <div class="card"><div class="kpis">
        <div class="kpi"><b>${s.answered}</b><span class="small muted">Fragen geübt</span></div>
        <div class="kpi"><b>${pct(s.correct, s.answered)} %</b><span class="small muted">richtig</span></div>
        <div class="kpi"><b>${s.streak}</b><span class="small muted">Tage in Folge</span></div>
        <div class="kpi"><b>${s.seen}/${s.catalog}</b><span class="small muted">Fragen entdeckt</span></div>
      </div></div>
      <div class="card">
        <h2 style="margin-top:0">Neue Runde</h2>
        <label class="lbl" style="margin-top:0">Genres <a href="#" id="tall" class="small" style="margin-left:6px">alle</a></label>
        <div class="chips" id="tgenres">${genres.map((x) => `<span class="chip ${sel.has(x.name) ? 'on' : ''}" data-g="${esc(x.name)}">${esc(x.name)}</span>`).join('')}</div>
        <label class="lbl">Schwierigkeit</label>
        ${diffSeg('tdiff', difficulty)}
        <label class="row" style="margin-top:14px;gap:10px;cursor:pointer"><label class="switch"><input type="checkbox" id="timg" ${prefs.images ? 'checked' : ''}><span></span></label> 🖼️ Nur Bilderrätsel <span class="small muted">(Flaggen, Umrisse, Verkehrszeichen)</span></label>
        <label class="lbl">Anzahl Fragen</label>
        <div class="seg" id="tcount">${[5, 10, 20].map((n) => `<button type="button" data-n="${n}" class="${n === count ? 'on' : ''}">${n}</button>`).join('')}</div>
        <button class="btn block" id="tstart" style="margin-top:16px">Runde starten</button>
        <button class="btn ghost block" id="tmist" style="margin-top:8px" ${s.mistakes ? '' : 'disabled'}>🔁 Fehler wiederholen${s.mistakes ? ` (${s.mistakes})` : ''}</button>
        <p class="small muted" style="margin:10px 0 0">„Fehler wiederholen“ nimmt Fragen, die du zuletzt falsch hattest – aus dem Training und aus euren Spielrunden. Fragen aus dem Training kommen im Duell erst dran, wenn sonst keine mehr übrig sind.</p>
      </div>
      ${s.genres.length ? `<div class="card"><h2 style="margin-top:0">Deine Trefferquote</h2><div class="progress">
        ${s.genres.map((x) => `<div class="prog"><span style="min-width:110px">${esc(x.name)}</span><span class="bar"><b style="width:${pct(x.c, x.n)}%"></b></span><span class="small muted" style="min-width:70px;text-align:right">${pct(x.c, x.n)} % · ${x.n}</span></div>`).join('')}
      </div></div>` : ''}`;
    document.querySelectorAll('#tgenres .chip').forEach((c) => (c.onclick = () => {
      const x = c.dataset.g;
      if (sel.has(x)) { if (sel.size === 1) return toast('Mindestens ein Genre.'); sel.delete(x); } else sel.add(x);
      c.classList.toggle('on', sel.has(x));
    }));
    document.getElementById('tall').onclick = (ev) => { ev.preventDefault(); genres.forEach((x) => sel.add(x.name)); document.querySelectorAll('#tgenres .chip').forEach((c) => c.classList.add('on')); };
    bindDiffSeg('tdiff', (d) => (difficulty = d));
    document.querySelectorAll('#tcount button').forEach((b) => (b.onclick = () => {
      count = +b.dataset.n; document.querySelectorAll('#tcount button').forEach((x) => x.classList.toggle('on', x === b));
    }));
    const images = () => document.getElementById('timg').checked;
    document.getElementById('tstart').onclick = () => startTraining({ genres: [...sel], difficulty, count, mode: 'neu', images: images() });
    document.getElementById('tmist').onclick = () => startTraining({ genres: [...sel], difficulty, count, mode: 'fehler', images: images() });
  }

  async function viewTrainRound(id, showIdx = null) {
    const r = await api(`/train/${id}`);
    const total = r.questions.length;
    const next = r.questions.findIndex((q) => q.correct === undefined);
    const cur = showIdx !== null ? showIdx : next;
    const dots = `<div class="dots">${r.questions.map((q, i) => `<i class="${q.correct === true ? 'ok' : q.correct === false ? 'bad' : i === cur ? 'c' : ''}"></i>`).join('')}</div>`;
    const head = `<div class="spread"><h1>🎓 Training${r.mode === 'fehler' ? ' <span class="pill">Fehler</span>' : ''}</h1><a href="#/training" class="small">Beenden</a></div>`;
    const again = () => startTraining({ ...r.settings, mode: r.mode });

    // Rundenende
    if (cur === -1) {
      const ok = r.correct;
      const msg = ok === total ? 'Perfekt! 🏆' : ok / total >= 0.7 ? 'Stark! 💪' : ok / total >= 0.4 ? 'Gut dabei! 👍' : 'Übung macht den Meister 📚';
      $app.innerHTML = `${head}
        <div class="card center hero"><div class="big">${ok}/${total}</div><h2>${msg}</h2>
          <div class="row" style="justify-content:center;margin-top:12px"><button class="btn" id="again">Neue Runde</button><a class="btn ghost" href="#/training">Einstellungen</a></div></div>
        <div class="card">${r.questions.map((q, i) => `<div class="tiprow"><div class="small muted">${q.correct ? '✅' : '❌'} ${i + 1}. ${esc(q.genre)} ${levelBadge(q.level)}</div><div>${esc(q.q)}</div>
          <div class="pts">→ ${q.type === 'order' ? q.answer.map((k) => esc(q.items[k])).join(' → ') : esc(q.options[q.answer])}</div></div>`).join('')}</div>`;
      document.getElementById('again').onclick = again;
      return;
    }

    const q = r.questions[cur];
    const solved = q.correct !== undefined;
    const qhead = `<div class="qhead"><span>Frage ${cur + 1} von ${total}</span><span>${esc(q.genre)} ${levelBadge(q.level)}</span></div>`;
    let body;
    if (q.type === 'order') {
      body = solved
        ? `<div class="opts">${q.answer.map((k, pos) => `<div class="opt ${q.given[pos] === k ? 'right' : 'wrong'}"><span class="k">${pos + 1}</span><span>${esc(q.items[k])}</span></div>`).join('')}</div>
           ${q.correct ? '' : `<p class="small muted">Deine Reihenfolge: ${q.given.map((k) => esc(q.items[k])).join(' → ')}</p>`}`
        : `<p class="small muted" style="margin:0 0 10px">Tippe die Einträge in der richtigen Reihenfolge an.</p>
          <div class="opts">${q.items.map((it, i) => `<button class="opt ord" data-i="${i}"><span class="k">·</span><span>${esc(it)}</span></button>`).join('')}</div>
          <div class="row" style="margin-top:12px"><button class="btn ghost small" id="ordreset">Zurücksetzen</button><button class="btn small" id="ordsend" disabled>Antwort abgeben</button></div>`;
    } else {
      body = `<div class="opts ${q.type === 'tf' ? 'tf' : ''}">${q.options.map((o, i) => {
        const cls = !solved ? '' : i === q.answer ? 'right' : i === q.given ? 'wrong' : 'dim';
        return `<button class="opt ${cls}" data-i="${i}" ${solved ? 'disabled' : ''}>${q.type === 'tf' ? '' : `<span class="k">${KEYS[i]}</span>`}<span>${esc(o)}</span></button>`;
      }).join('')}</div>`;
    }
    const verdict = solved ? `<div class="tverdict ${q.correct ? 'ok' : 'bad'}">${q.correct ? '✅ Richtig!' : '❌ Leider falsch.'}</div>
      ${q.explain ? `<div class="explain">💡 <b>Wusstest du?</b> ${esc(q.explain)}</div>` : ''}
      <button class="btn block" id="tnext" style="margin-top:14px">${cur === total - 1 ? 'Ergebnis ansehen' : 'Nächste Frage ›'}</button>` : '';
    $app.innerHTML = `${head}
      <div class="card">${dots}${qhead}
        ${q.image ? `<img class="qimg" src="${esc(q.image)}" alt="Bild zur Frage">` : ''}
        <div class="qtext">${esc(q.q)}</div>
        ${body}${verdict}
      </div>
      <p class="small muted center">Training zählt nicht fürs Punktekonto. ${r.correct} richtig bisher.</p>`;

    const send = async (payload) => {
      try { await api(`/train/${id}/answer`, { method: 'POST', body: { idx: cur, ...payload } }); viewTrainRound(id, cur); }
      catch (e) { toast(e.message, true); viewTrainRound(id); }
    };
    if (solved) {
      document.getElementById('tnext').onclick = () => viewTrainRound(id);
      window.scrollTo({ top: 0 });
      return;
    }
    if (q.type === 'order') {
      let picked = [];
      const btns = [...$app.querySelectorAll('.ord')];
      const paint = () => {
        btns.forEach((b) => { const pos = picked.indexOf(+b.dataset.i); b.classList.toggle('picked', pos >= 0); b.querySelector('.k').textContent = pos >= 0 ? pos + 1 : '·'; });
        document.getElementById('ordsend').disabled = picked.length !== btns.length;
      };
      btns.forEach((b) => (b.onclick = () => { const i = +b.dataset.i; if (!picked.includes(i)) picked.push(i); else picked = picked.filter((x) => x !== i); paint(); }));
      document.getElementById('ordreset').onclick = () => { picked = []; paint(); };
      document.getElementById('ordsend').onclick = (ev) => { ev.target.disabled = true; send({ order: picked }); };
    } else {
      $app.querySelectorAll('.opt').forEach((b) => (b.onclick = () => {
        $app.querySelectorAll('.opt').forEach((x) => (x.disabled = true));
        b.classList.add('picked');
        send({ choice: +b.dataset.i });
      }));
    }
  }

  // ----- Tab: Statistik -----
  async function tabStats($tab, g) {
    const st = await api(`/games/${g.code}/stats`);
    const me_ = st.players.find((p) => p.me) || st.players[0];
    const others = st.players.filter((p) => p !== me_);
    const pct = (x) => (x && x.rate !== null && x.rate !== undefined ? `${x.rate} %` : '–');
    const bar = (x, cls) => `<span class="sbar ${cls}"><b style="width:${x && x.rate ? x.rate : 0}%"></b></span>`;
    const row = (label, get) => `<div class="srow"><span class="slabel">${label}</span>${st.players.map((p) => `<span class="sval ${p.me ? 'me' : 'fr'}">${get(p)}</span>`).join('')}</div>`;
    const LV = { 1: 'Leicht', 2: 'Mittel', 3: 'Schwer' };
    const TY = { mc: 'Multiple Choice', tf: 'Wahr/Falsch', order: 'Reihenfolge', image: 'Bildfragen' };

    // Wochenverlauf als kleine Balkengrafik
    const hist = st.history.slice(-10);
    const maxPts = Math.max(10, ...hist.flatMap((w) => st.players.map((p) => w.scores[p.id] || 0)));
    const chart = `<svg viewBox="0 0 ${hist.length * 46 + 10} 150" class="chart" role="img" aria-label="Punkte pro Woche">
      ${hist.map((w, wi) => st.players.map((p, pi) => {
        const v = Math.max(0, w.scores[p.id] || 0); const h = Math.round((v / maxPts) * 110);
        return `<rect x="${wi * 46 + 10 + pi * 16}" y="${120 - h}" width="14" height="${h}" rx="3" class="${p.me ? 'c-me' : 'c-fr'}" opacity="${w.done ? 1 : 0.55}"><title>${esc(p.name)}: ${w.scores[p.id] || 0} P</title></rect>`;
      }).join('') + `<text x="${wi * 46 + 10 + st.players.length * 8}" y="140" text-anchor="middle" class="c-lbl">W${w.week}</text>`).join('')}
    </svg>`;

    $tab.innerHTML = `
      ${st.insights.length ? `<div class="card"><h2 style="margin-top:0">Auf einen Blick</h2>${st.insights.map((i) => `<div class="insight ${i.good ? 'good' : ''}">${i.good ? '💪' : '📚'} ${esc(i.text)}</div>`).join('')}</div>` : ''}

      <div class="card">
        <div class="srow head"><span class="slabel"></span>${st.players.map((p) => `<span class="sval ${p.me ? 'me' : 'fr'}">${avatar(p, 28)}<br>${esc(p.name)}</span>`).join('')}</div>
        ${row('Trefferquote', (p) => `<b class="big2">${pct(p.total)}</b><div class="small muted">${p.total.c}/${p.total.n}</div>`)}
        ${row('Wochensiege', (p) => `<b>${p.weekWins}</b>`)}
        ${row('Tagessiege', (p) => `<b>${p.dayWins}</b>${p.draws ? ` <span class="small muted">(${p.draws} remis)</span>` : ''}`)}
        ${row('Serie aktuell / beste', (p) => `🔥 <b>${p.streak.current}</b> / ${p.streak.longest}`)}
        ${row('Gespielte Tage', (p) => `${p.daysPlayed}`)}
        ${row('Perfekte Runden', (p) => `${p.perfectDays}`)}
        ${row('Duelle gewonnen', (p) => `${p.duelsWon}/${p.duels}`)}
        ${row('Tempo-Boni', (p) => `⚡ ${p.tempo}`)}
        ${row('Einsätze', (p) => (p.stakeWon || p.stakeLost ? `<span class="pos">+${p.stakeWon}</span> / <span class="neg">−${p.stakeLost}</span>` : '–'))}
        ${row('Punkte gesamt', (p) => `<b class="pts">${p.points}</b>`)}
      </div>

      <div class="card"><h2 style="margin-top:0">Punkte pro Woche</h2>${chart}
        <div class="legend">${st.players.map((p) => `<span><i class="${p.me ? 'c-me' : 'c-fr'}"></i>${esc(p.name)}</span>`).join('')}</div></div>

      <div class="card"><h2 style="margin-top:0">Trefferquote nach Genre</h2>
        ${st.genres.map((gn) => `<div class="gstat"><div class="small">${esc(gn)}</div>${st.players.map((p) => `<div class="gline">${bar(p.genres[gn], p.me ? 'me' : 'fr')}<span class="small ${p.me ? '' : 'muted'}">${pct(p.genres[gn])}</span></div>`).join('')}</div>`).join('')}
      </div>

      <div class="card"><h2 style="margin-top:0">Nach Schwierigkeit & Fragetyp</h2>
        ${[1, 2, 3].map((l) => row(`${LV[l]} ${levelBadge(l)}`, (p) => pct(p.levels[l]))).join('')}
        ${Object.keys(TY).map((t) => row(TY[t], (p) => pct(p.types[t]))).join('')}
      </div>

      <div class="card"><h2 style="margin-top:0">Abzeichen</h2>
        <div class="badges">${me_.badges.map((b) => `<div class="badge ${b.earned ? 'on' : ''}" title="${esc(b.desc)}">
          <div class="bicon">${b.icon}</div><div class="btitle">${esc(b.title)}</div>
          <div class="small muted">${b.earned ? 'erreicht ' + new Date(b.earned.replace(' ', 'T') + 'Z').toLocaleDateString('de-DE') : `${b.progress}/${b.goal}`}</div>
          ${b.earned ? '' : `<span class="sbar"><b style="width:${(b.progress / b.goal) * 100}%"></b></span>`}</div>`).join('')}</div>
        ${others.map((o) => `<p class="small muted" style="margin:12px 0 0">${esc(o.name)} hat ${o.badges.filter((b) => b.earned).length} von ${o.badges.length} Abzeichen: ${o.badges.filter((b) => b.earned).map((b) => b.icon).join(' ') || '–'}</p>`).join('')}
      </div>`;
  }

  // ----- Meldungen (Spielleiter) -----
  // ----- Tab: Konto -----
  async function tabLedger($tab, g) {
    const rows = await api(`/games/${g.code}/ledger`);
    const meP = g.players.find((p) => p.me);
    $tab.innerHTML = `
      <div class="card center"><div class="small muted">Kontostand</div><div class="big pts">${meP.balance} P</div></div>
      <div class="card ledger">
        ${rows.length ? rows.map((r) => `
          <div class="l"><div><div>${esc(r.reason)}</div><div class="small muted">${r.ref && /^\d{4}/.test(r.ref) ? fmtDate(r.ref) : esc(r.ref || '')}</div></div><div class="pts">${sign(r.amount)}</div></div>`).join('')
          : '<p class="muted">Noch keine Buchungen – die erste Auszahlung kommt heute um 20:00 Uhr.</p>'}
      </div>`;
  }

  route();
})();
