/* ohnik – klient (bez frameworku) */
(function () {
  'use strict';

  // ---------- pomocné ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const app = $('#app');
  const camInput = $('#camInput');
  const galInput = $('#galInput');

  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  const store = {
    get(k) { try { return localStorage.getItem('ohnik.' + k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem('ohnik.' + k, v); } catch { /* nič */ } },
  };

  const ICONS = {
    camera: '<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.4-2h5l1.4 2h1.6A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z"/><circle cx="12" cy="12.5" r="3.6"/>',
    gallery: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="m4 17 5-4.5 4 3.5 3-2.5 4.5 3.5"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    addUser: '<circle cx="9" cy="8" r="4"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M19 8v6M16 11h6"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    send: '<path d="M5 12h13M13 6l6 6-6 6"/>',
    text: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>',
    reply: '<path d="M9 7 4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 6 6v1"/>',
  };
  const icon = (name, cls = 'i') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

  const AVATAR_COLORS = [
    ['#ff9a3c', '#f2542d'], ['#f2542d', '#b8264a'], ['#ffb13c', '#e0702a'], ['#d9476a', '#7b2a6b'],
    ['#e86a3a', '#8c2f39'], ['#c9873a', '#7a4a1f'], ['#ef5b5b', '#a3243f'], ['#f08b4f', '#c23c5c'],
  ];
  function avatar(user, cls = '') {
    let h = 0;
    for (const ch of user.username) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const [a, b] = AVATAR_COLORS[h % AVATAR_COLORS.length];
    const initials = user.displayName.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
    return `<div class="avatar ${cls}" style="background:linear-gradient(135deg,${a},${b})">${esc(initials)}</div>`;
  }

  function ago(ts) {
    const d = new Date(ts);
    const s = Math.max(0, (Date.now() - d.getTime()) / 1000);
    if (s < 60) return 'teraz';
    if (s < 3600) return `${Math.floor(s / 60)} min`;
    if (s < 86400) return `${Math.floor(s / 3600)} h`;
    if (s < 7 * 86400) return `${Math.floor(s / 86400)} d`;
    return d.toLocaleDateString('sk-SK', { day: 'numeric', month: 'numeric' });
  }
  function dayLabel(ts) {
    const d = new Date(ts);
    const today = new Date();
    const y = new Date(); y.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return 'Dnes';
    if (d.toDateString() === y.toDateString()) return 'Včera';
    return d.toLocaleDateString('sk-SK', { weekday: 'long', day: 'numeric', month: 'long' });
  }
  const clock = (ts) => new Date(ts).toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' });

  let toastTimer;
  function toast(msg, ms = 2400) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  async function api(path, { method = 'GET', body, raw, headers = {} } = {}) {
    const opts = { method, headers: { ...headers }, credentials: 'same-origin' };
    if (raw) opts.body = raw;
    else if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch('/api' + path, opts);
    if (res.status === 401 && path !== '/login' && path !== '/me') {
      state.me = null;
      render();
    }
    if (!res.ok) {
      let msg = 'Chyba ' + res.status;
      try { msg = (await res.json()).error || msg; } catch { /* nič */ }
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return res;
  }
  const getJSON = async (p) => (await api(p)).json();
  const sendJSON = async (p, method, body) => (await api(p, { method, body })).json();

  // ---------- stav ----------
  const state = { me: null, config: null, inbox: null, convo: null };
  let pollTimer = null;

  // ---------- router ----------
  function route() {
    const h = location.hash.replace(/^#\/?/, '');
    const [name, arg] = h.split('/');
    return { name: name || 'inbox', arg };
  }
  function go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }
  window.addEventListener('hashchange', render);

  function render() {
    clearInterval(pollTimer);
    if (!state.me) return renderAuth();
    const r = route();
    if (r.name === 'chat' && r.arg) return renderChat(Number(r.arg));
    if (r.name === 'add') return renderAdd();
    if (r.name === 'settings') return renderSettings();
    return renderInbox();
  }

  // ---------- prihlásenie / registrácia ----------
  let authMode = 'login';
  function renderAuth() {
    const reg = authMode === 'register';
    app.innerHTML = `
      <div class="screen auth">
        <img class="logo" src="/icons/icon-192.png" alt="">
        <h1>ohnik</h1>
        <p class="tag">Fotky, ktoré zhoria po jednom pozretí.</p>
        <div class="seg">
          <button type="button" data-mode="login" class="${reg ? '' : 'on'}">Prihlásiť sa</button>
          <button type="button" data-mode="register" class="${reg ? 'on' : ''}">Nový účet</button>
        </div>
        <form id="authForm" autocomplete="on">
          <label class="field"><span>Username</span>
            <input class="input" name="username" autocapitalize="none" autocorrect="off" spellcheck="false"
              autocomplete="username" required minlength="3" maxlength="20" placeholder="napr. pato">
            ${reg ? '<div class="hint">Malé písmená, čísla, bodka alebo _ (3 až 20 znakov). Podľa neho ťa nájdu kamoši.</div>' : ''}
          </label>
          ${reg ? `<label class="field"><span>Meno</span>
            <input class="input" name="displayName" autocomplete="nickname" required maxlength="40" placeholder="Ako ťa uvidia ostatní"></label>` : ''}
          <label class="field"><span>Heslo</span>
            <input class="input" name="password" type="password" required minlength="${reg ? 6 : 1}"
              autocomplete="${reg ? 'new-password' : 'current-password'}"></label>
          ${reg && state.config && state.config.inviteRequired ? `<label class="field"><span>Pozývací kód</span>
            <input class="input" name="inviteCode" autocapitalize="none" autocorrect="off" required></label>` : ''}
          <div class="err" id="authErr"></div>
          <button class="btn primary block" type="submit">${reg ? 'Vytvoriť účet' : 'Prihlásiť sa'}</button>
        </form>
      </div>`;
    app.querySelectorAll('[data-mode]').forEach((b) =>
      b.addEventListener('click', () => { authMode = b.dataset.mode; renderAuth(); })
    );
    $('#authForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const btn = e.target.querySelector('button[type=submit]');
      btn.disabled = true;
      $('#authErr').textContent = '';
      try {
        const data = await sendJSON(reg ? '/register' : '/login', 'POST', Object.fromEntries(f));
        state.me = data.user;
        afterLogin();
        go('#/');
      } catch (err) {
        $('#authErr').textContent = err.message;
      } finally {
        btn.disabled = false;
      }
    });
  }

  function afterLogin() {
    if (pushSupported() && Notification.permission === 'granted') ensurePushSubscription().catch(() => {});
  }

  // ---------- inbox ----------
  function snapStatus(last) {
    if (!last) return { cls: '', text: 'Ťukni a pošli prvú fotku' };
    if (last.direction === 'in') {
      if (!last.openedAt) return { cls: 'new', text: last.isReply ? 'Nová odpoveď' : 'Nová fotka' };
      return { cls: 'seen', text: 'Pozreté' };
    }
    if (last.openedAt) return { cls: 'sent opened', text: 'Otvorené' };
    return { cls: 'sent', text: 'Odoslané' };
  }

  function bannersHTML() {
    if (isIOS && !isStandalone() && store.get('dismiss.a2hs') !== '1') {
      return `<div class="card banner" id="a2hs"><div class="txt"><b>Pridaj si ohnik na plochu</b>
        <span>V Safari ťukni na Zdieľať a potom na „Pridať na plochu“. Až potom fungujú upozornenia.</span></div>
        <button class="icon-btn ghost" data-dismiss="a2hs" aria-label="Zavrieť">${icon('close')}</button></div>`;
    }
    if (pushSupported() && Notification.permission === 'default' && store.get('dismiss.push') !== '1') {
      return `<div class="card banner" id="pushBanner"><div class="txt"><b>Zapnúť upozornenia?</b>
        <span>Dáme vedieť, keď ti niekto pošle fotku. Pýtame sa len raz.</span></div>
        <button class="btn primary small" data-action="enable-push">Zapnúť</button>
        <button class="icon-btn ghost" data-dismiss="push" aria-label="Zavrieť">${icon('close')}</button></div>`;
    }
    return '';
  }

  function renderInbox() {
    app.innerHTML = `
      <div class="screen">
        <header class="topbar">
          <div class="brand"><img src="/icons/icon-192.png" alt=""><span>ohnik</span></div>
          <button class="icon-btn" data-go="#/add" aria-label="Pridať priateľa">${icon('addUser')}</button>
          <button class="icon-btn" data-go="#/settings" aria-label="Nastavenia">${icon('settings')}</button>
        </header>
        <main class="content">
          <div id="banners">${bannersHTML()}</div>
          <div id="inboxList">${state.inbox ? '' : '<div class="empty"><div class="spinner" style="margin:auto"></div></div>'}</div>
        </main>
        <nav class="dock">
          <button class="icon-btn" data-action="gallery" aria-label="Vybrať z galérie">${icon('gallery')}</button>
          <button class="shutter" data-action="camera" aria-label="Odfotiť">${icon('camera')}</button>
          <button class="icon-btn" data-go="#/add" aria-label="Pridať priateľa">${icon('addUser')}</button>
        </nav>
      </div>`;
    bindCommon();
    if (state.inbox) drawInbox();
    loadInbox();
    pollTimer = setInterval(loadInbox, 15000);
  }

  async function loadInbox() {
    try {
      state.inbox = await getJSON('/inbox');
      setBadge(state.inbox.unreadTotal);
      if (route().name === 'inbox' && $('#inboxList')) drawInbox();
    } catch (err) {
      if (err.status !== 401) console.warn(err);
    }
  }

  function drawInbox() {
    const list = $('#inboxList');
    const convs = state.inbox.conversations;
    if (!convs.length) {
      list.innerHTML = `<div class="empty"><div class="big">🔥</div><b>Zatiaľ tu nikto nie je</b>
        Pridaj kamošov podľa username a pošli im prvú fotku.<br><br>
        <button class="btn primary" data-go="#/add">Pridať priateľa</button></div>`;
    } else {
      list.innerHTML = `<div class="list">${convs
        .map((c) => {
          const st = snapStatus(c.last);
          const unread = c.unread > 0;
          return `<div class="row ${unread ? 'unread' : ''}" role="button" tabindex="0" data-go="#/chat/${c.friend.id}">
            ${avatar(c.friend, unread ? 'ring' : '')}
            <div class="main"><div class="name">${esc(c.friend.displayName)}</div>
              <div class="meta">${st.cls ? `<i class="status-ic ${st.cls}"></i>` : ''}<span>${esc(st.text)}${
                c.unread > 1 ? ` (${c.unread})` : ''
              }${c.last ? ' · ' + ago(c.last.createdAt) : ''}</span></div></div>
            <div class="end">${unread ? '<span class="dot"></span>' : ''}
              <button class="icon-btn ghost" data-action="camera" data-to="${c.friend.id}" aria-label="Odfotiť pre ${esc(c.friend.displayName)}">${icon('camera')}</button></div>
          </div>`;
        })
        .join('')}</div>`;
    }
    bindCommon(list);
  }

  // ---------- konverzácia ----------
  function renderChat(friendId) {
    const cached = state.convo && state.convo.friend.id === friendId ? state.convo : null;
    const conv = state.inbox && state.inbox.conversations.find((c) => c.friend.id === friendId);
    const friend = (cached && cached.friend) || (conv && conv.friend);
    app.innerHTML = `
      <div class="screen">
        <header class="topbar">
          <button class="icon-btn ghost" data-go="#/" aria-label="Späť">${icon('back')}</button>
          <div id="chatHead" style="display:flex;align-items:center;gap:10px;flex:1;min-width:0">${friend ? chatHead(friend) : ''}</div>
          <button class="icon-btn" data-action="camera" data-to="${friendId}" aria-label="Odfotiť">${icon('camera')}</button>
        </header>
        <main class="content" id="thread"><div class="empty"><div class="spinner" style="margin:auto"></div></div></main>
        <nav class="dock">
          <button class="icon-btn" data-action="gallery" data-to="${friendId}" aria-label="Vybrať z galérie">${icon('gallery')}</button>
          <button class="shutter" data-action="camera" data-to="${friendId}" aria-label="Odfotiť">${icon('camera')}</button>
          <span style="width:40px"></span>
        </nav>
      </div>`;
    bindCommon();
    if (cached) drawChat();
    loadChat(friendId);
    pollTimer = setInterval(() => loadChat(friendId), 10000);
  }

  function chatHead(f) {
    return `${avatar(f, 'sm')}<h1>${esc(f.displayName)}<div class="sub">@${esc(f.username)}</div></h1>`;
  }

  async function loadChat(friendId) {
    try {
      const data = await getJSON('/conversations/' + friendId);
      if (route().name !== 'chat' || Number(route().arg) !== friendId) return;
      state.convo = data;
      $('#chatHead').innerHTML = chatHead(data.friend);
      drawChat();
    } catch (err) {
      if (err.status !== 401) toast(err.message);
    }
  }

  function drawChat() {
    const { snaps, friend, isFriend } = state.convo;
    const el = $('#thread');
    const nearBottom = window.innerHeight + window.scrollY >= document.body.scrollHeight - 80;
    if (!snaps.length) {
      el.innerHTML = `<div class="empty"><div class="big">📸</div><b>Zatiaľ žiadne fotky</b>Pošli ${esc(friend.displayName)} prvú fotku.</div>`;
    } else {
      let lastDay = '';
      el.innerHTML =
        '<div class="thread">' +
        snaps
          .map((s) => {
            const day = dayLabel(s.createdAt);
            const dayHtml = day !== lastDay ? `<div class="day">${esc(day)}</div>` : '';
            lastDay = day;
            const what = s.isReply ? 'Odpoveď' : 'Fotka';
            if (s.direction === 'in' && !s.openedAt) {
              return `${dayHtml}<button class="bubble in new" data-open="${s.id}">
                <span class="flame">🔥</span><span>${what} · ťukni a pozri<small>${clock(s.createdAt)} · dá sa pozrieť len raz</small></span></button>`;
            }
            if (s.direction === 'in') {
              return `${dayHtml}<div class="bubble in"><i class="status-ic seen"></i><span>${what} pozretá<small>${clock(s.createdAt)}</small></span></div>`;
            }
            return `${dayHtml}<div class="bubble out"><i class="status-ic sent ${s.openedAt ? 'opened' : ''}"></i><span>${what} ${
              s.openedAt ? 'otvorená' : 'odoslaná'
            }<small>${clock(s.createdAt)}${s.openedAt ? ' · otvorené ' + clock(s.openedAt) : ''}</small></span></div>`;
          })
          .join('') +
        '</div>' +
        (isFriend ? '' : '<p class="empty">Už nie ste priatelia.</p>');
    }
    el.querySelectorAll('[data-open]').forEach((b) =>
      b.addEventListener('click', () => openSnap(Number(b.dataset.open), friend))
    );
    if (nearBottom) window.scrollTo(0, document.body.scrollHeight);
  }

  // ---------- pridanie priateľa ----------
  function renderAdd() {
    app.innerHTML = `
      <div class="screen">
        <header class="topbar">
          <button class="icon-btn ghost" data-go="#/" aria-label="Späť">${icon('back')}</button>
          <h1>Pridať priateľa</h1>
        </header>
        <main class="content narrow">
          <form id="findForm" class="card">
            <label class="field" style="margin-bottom:10px"><span>Username kamoša</span>
              <input class="input" name="u" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="@username" required></label>
            <button class="btn primary block" type="submit">Hľadať</button>
            <div class="err" id="findErr" style="margin-bottom:0"></div>
          </form>
          <div id="found"></div>
          <div class="card">
            <h2>Tvoje username</h2>
            <p>Pošli ho kamošom, nech si ťa pridajú.</p>
            <div class="kv"><span class="mono" style="font-size:20px">@${esc(state.me.username)}</span>
              <button class="btn small" id="shareMe">Zdieľať</button></div>
          </div>
        </main>
      </div>`;
    bindCommon();
    $('#shareMe').addEventListener('click', async () => {
      const text = `Pridaj si ma na ohniku: @${state.me.username}`;
      const url = location.origin + '/';
      try {
        if (navigator.share) await navigator.share({ title: 'ohnik', text, url });
        else { await navigator.clipboard.writeText(`${text} ${url}`); toast('Skopírované'); }
      } catch { /* zrušené */ }
    });
    $('#findForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const u = new FormData(e.target).get('u');
      $('#findErr').textContent = '';
      $('#found').innerHTML = '';
      try {
        const r = await getJSON('/users/' + encodeURIComponent(String(u).trim().replace(/^@/, '').toLowerCase()));
        $('#found').innerHTML = `<div class="card"><div class="row" style="padding:0">${avatar(r.user)}
          <div class="main"><div class="name">${esc(r.user.displayName)}</div><div class="meta">@${esc(r.user.username)}</div></div>
          ${r.isMe ? '<span class="hint">To si ty</span>' : r.isFriend ? '<span class="hint">Už priatelia ✓</span>'
            : `<button class="btn primary small" id="addBtn">Pridať</button>`}</div></div>`;
        const addBtn = $('#addBtn');
        if (addBtn)
          addBtn.addEventListener('click', async () => {
            addBtn.disabled = true;
            try {
              await sendJSON('/friends', 'POST', { username: r.user.username });
              toast(`${r.user.displayName} je medzi priateľmi 🔥`);
              state.inbox = null;
              go('#/chat/' + r.user.id);
            } catch (err) {
              toast(err.message);
              addBtn.disabled = false;
            }
          });
      } catch (err) {
        $('#findErr').textContent = err.message;
      }
    });
  }

  // ---------- nastavenia ----------
  async function renderSettings() {
    const me = state.me;
    app.innerHTML = `
      <div class="screen">
        <header class="topbar">
          <button class="icon-btn ghost" data-go="#/" aria-label="Späť">${icon('back')}</button>
          <h1>Nastavenia</h1>
        </header>
        <main class="content narrow">
          <form class="card" id="profileForm">
            <h2>Profil</h2>
            <p>Username: <span class="mono">@${esc(me.username)}</span></p>
            <label class="field"><span>Meno</span>
              <input class="input" name="displayName" value="${esc(me.displayName)}" maxlength="40" required></label>
            <button class="btn primary small" type="submit">Uložiť meno</button>
          </form>

          <div class="card" id="pushCard"><h2>Upozornenia</h2><p id="pushState">…</p><div id="pushActions"></div></div>

          <div class="card">
            <h2>Priatelia</h2>
            <div id="friendList"><div class="spinner"></div></div>
            <button class="btn small" data-go="#/add" style="margin-top:10px">+ Pridať priateľa</button>
          </div>

          <form class="card" id="pwForm">
            <h2>Zmena hesla</h2>
            <label class="field"><span>Súčasné heslo</span><input class="input" type="password" name="current" autocomplete="current-password" required></label>
            <label class="field"><span>Nové heslo</span><input class="input" type="password" name="next" autocomplete="new-password" minlength="6" required></label>
            <div class="err" id="pwErr"></div>
            <button class="btn small" type="submit">Zmeniť heslo</button>
          </form>

          ${!isStandalone() ? `<div class="card"><h2>Na plochu</h2><p>${
            isIOS ? 'V Safari ťukni na Zdieľať → „Pridať na plochu“. Upozornenia na iPhone fungujú len takto (iOS 16.4+).'
              : 'V menu prehliadača zvoľ „Inštalovať aplikáciu“ alebo „Pridať na plochu“.'}</p></div>` : ''}

          <button class="btn block danger" id="logoutBtn">Odhlásiť sa</button>
          <p class="hint" style="text-align:center;margin-top:18px">ohnik · fotky sa dajú pozrieť len raz</p>
        </main>
      </div>`;
    bindCommon();

    $('#profileForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await sendJSON('/me', 'PATCH', { displayName: new FormData(e.target).get('displayName') });
        state.me = r.user;
        toast('Uložené');
      } catch (err) { toast(err.message); }
    });
    $('#pwForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('#pwErr').textContent = '';
      try {
        await sendJSON('/me/password', 'POST', Object.fromEntries(new FormData(e.target)));
        e.target.reset();
        toast('Heslo zmenené. Ostatné zariadenia sú odhlásené.');
      } catch (err) { $('#pwErr').textContent = err.message; }
    });
    $('#logoutBtn').addEventListener('click', async () => {
      let endpoint;
      try {
        if (pushSupported()) {
          const reg = await navigator.serviceWorker.getRegistration();
          const sub = reg && (await reg.pushManager.getSubscription());
          if (sub) { endpoint = sub.endpoint; await sub.unsubscribe(); }
        }
      } catch { /* nič */ }
      await api('/logout', { method: 'POST', body: { endpoint } }).catch(() => {});
      state.me = null;
      state.inbox = null;
      state.convo = null;
      setBadge(0);
      go('#/');
    });

    drawPushCard();
    try {
      const { friends } = await getJSON('/friends');
      const fl = $('#friendList');
      if (!fl) return;
      fl.innerHTML = friends.length
        ? `<div class="list">${friends.map((f) => `<div class="row">${avatar(f, 'sm')}
            <div class="main"><div class="name">${esc(f.displayName)}</div><div class="meta">@${esc(f.username)}</div></div>
            <button class="btn small danger" data-remove="${f.id}" data-name="${esc(f.displayName)}">Odobrať</button></div>`).join('')}</div>`
        : '<p>Zatiaľ nikto.</p>';
      fl.querySelectorAll('[data-remove]').forEach((b) =>
        b.addEventListener('click', async () => {
          if (b.dataset.confirm !== '1') {
            b.dataset.confirm = '1';
            b.textContent = 'Naozaj?';
            return;
          }
          await api('/friends/' + b.dataset.remove, { method: 'DELETE' });
          b.closest('.row').remove();
          state.inbox = null;
          toast(`${b.dataset.name} odobratý`);
        })
      );
    } catch (err) { toast(err.message); }
  }

  async function drawPushCard() {
    const st = $('#pushState');
    const act = $('#pushActions');
    if (!st) return;
    if (!pushSupported()) {
      st.textContent = isIOS && !isStandalone()
        ? 'Na iPhone najprv pridaj ohnik na plochu a otvor ho odtiaľ.'
        : 'Tento prehliadač upozornenia nepodporuje.';
      act.innerHTML = '';
      return;
    }
    const perm = Notification.permission;
    if (perm === 'granted') {
      st.textContent = 'Zapnuté na tomto zariadení ✓';
      act.innerHTML = '<button class="btn small" id="testPush">Poslať skúšobné</button>';
      $('#testPush').addEventListener('click', async () => {
        try { await ensurePushSubscription(); await api('/push/test', { method: 'POST', body: {} }); toast('Odoslané, malo by to pípnuť'); }
        catch (err) { toast(err.message); }
      });
    } else if (perm === 'denied') {
      st.textContent = 'Upozornenia sú zablokované. Povoľ ich v nastaveniach telefónu pre ohnik.';
      act.innerHTML = '';
    } else {
      st.textContent = 'Vypnuté. Zapni ich, nech vieš o nových fotkách.';
      act.innerHTML = '<button class="btn primary small" data-action="enable-push">Zapnúť upozornenia</button>';
      bindCommon(act);
    }
  }

  // ---------- spoločné akcie ----------
  function bindCommon(root = app) {
    root.querySelectorAll('[data-go]').forEach((el) => {
      el.onclick = (e) => {
        if (e.target.closest('[data-action]') && e.target.closest('[data-action]') !== el) return;
        go(el.dataset.go);
      };
    });
    root.querySelectorAll('[data-action]').forEach((el) => {
      el.onclick = (e) => {
        e.stopPropagation();
        const a = el.dataset.action;
        const to = el.dataset.to ? [Number(el.dataset.to)] : [];
        if (a === 'camera') pickPhoto(camInput, { to });
        else if (a === 'gallery') pickPhoto(galInput, { to });
        else if (a === 'enable-push') enablePush();
      };
    });
    root.querySelectorAll('[data-dismiss]').forEach((el) => {
      el.onclick = (e) => {
        e.stopPropagation();
        store.set('dismiss.' + el.dataset.dismiss, '1');
        el.closest('.card').remove();
      };
    });
  }

  // ---------- push ----------
  function urlB64ToUint8Array(b64) {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  }

  async function ensurePushSubscription() {
    if (!pushSupported() || !state.config || !state.config.vapidPublicKey) return;
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlB64ToUint8Array(state.config.vapidPublicKey),
      });
    }
    await api('/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
  }

  async function enablePush() {
    try {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        await ensurePushSubscription();
        toast('Upozornenia zapnuté 🔥');
      } else {
        toast('Upozornenia ostali vypnuté');
      }
    } catch (err) {
      toast('Nepodarilo sa zapnúť upozornenia');
      console.warn(err);
    }
    store.set('dismiss.push', '1');
    const b = $('#pushBanner');
    if (b) b.remove();
    drawPushCard();
  }

  function setBadge(n) {
    try {
      if (n > 0 && navigator.setAppBadge) navigator.setAppBadge(n);
      else if (navigator.clearAppBadge) navigator.clearAppBadge();
    } catch { /* nič */ }
  }

  // ---------- fotoaparát a editor ----------
  let pendingCtx = null;

  function pickPhoto(input, ctx) {
    pendingCtx = ctx;
    input.value = '';
    input.click();
  }

  function onFilePicked(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const ctx = pendingCtx || {};
    pendingCtx = null;
    loadPhoto(file)
      .then((canvas) => openEditor(canvas, ctx))
      .catch((err) => { console.warn(err); toast('Túto fotku sa nepodarilo načítať'); });
  }
  camInput.addEventListener('change', onFilePicked);
  galInput.addEventListener('change', onFilePicked);

  const MAX_SIDE = 2560;
  function loadPhoto(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * s);
        c.height = Math.round(img.naturalHeight * s);
        const g = c.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }

  const CAP_FONT_RATIO = 0.056; // veľkosť písma voči šírke fotky
  const CAP_FONT = (px) => `600 ${px}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;

  function fitRect(iw, ih, W, H) {
    const s = Math.min(W / iw, H / ih);
    const w = iw * s, h = ih * s;
    return { left: (W - w) / 2, top: (H - h) / 2, width: w, height: h };
  }

  function openEditor(photo, ctx) {
    const ov = document.createElement('div');
    ov.className = 'full';
    ov.innerHTML = `
      <div class="stage"></div>
      <div class="caption" hidden><div class="cap-text"></div><input maxlength="90" enterkeyhint="done" hidden></div>
      <div class="tip">Ťukni na fotku a napíš text</div>
      <div class="bar top"><button class="icon-btn" data-x aria-label="Zahodiť">${icon('close')}</button><span></span></div>
      <div class="bar bottom">
        <button class="icon-btn" data-t aria-label="Text">${icon('text')}</button>
        <button class="send-btn" data-send>${ctx.replyTo ? 'Odpovedať' : 'Ďalej'} ${icon('send', 'i')}</button>
      </div>`;
    document.body.appendChild(ov);
    document.body.style.overflow = 'hidden';
    const stage = ov.querySelector('.stage');
    photo.className = 'photo';
    stage.appendChild(photo);
    const cap = ov.querySelector('.caption');
    const capText = cap.querySelector('.cap-text');
    const capInput = cap.querySelector('input');
    const tip = ov.querySelector('.tip');

    let thumbEl = null;
    if (ctx.replyTo && ctx.replyTo.thumb) {
      thumbEl = ctx.replyTo.thumb;
      thumbEl.className = 'reply-thumb';
      ov.appendChild(thumbEl);
    }

    let capY = 0.5; // stred pásu ako podiel výšky fotky
    let text = '';
    let editing = false;
    let rect;

    function layout() {
      rect = fitRect(photo.width, photo.height, window.innerWidth, window.innerHeight);
      Object.assign(photo.style, { left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px' });
      cap.style.left = rect.left + 'px';
      cap.style.width = rect.width + 'px';
      cap.style.fontSize = rect.width * CAP_FONT_RATIO + 'px';
      tip.style.top = rect.top + rect.height * 0.5 - 10 + 'px';
      if (thumbEl) {
        const tw = rect.width * 0.28;
        const ratio = thumbEl.height / thumbEl.width || 1.33;
        const th = Math.min(tw * ratio, rect.height * 0.4);
        const m = rect.width * 0.04;
        const topMin = (parseFloat(getComputedStyle(ov.querySelector('.bar.top')).paddingTop) || 12) + 52;
        Object.assign(thumbEl.style, {
          width: tw + 'px', height: th + 'px',
          left: rect.left + rect.width - m - tw + 'px',
          top: Math.max(rect.top + m, topMin) + 'px',
        });
      }
      placeCaption();
    }

    function placeCaption() {
      const h = cap.offsetHeight;
      if (editing && window.visualViewport) {
        const vv = window.visualViewport;
        cap.style.top = vv.offsetTop + vv.height * 0.42 - h / 2 + 'px';
        return;
      }
      const min = h / 2 / rect.height, max = 1 - min;
      capY = Math.min(max, Math.max(min, capY));
      cap.style.top = rect.top + capY * rect.height - h / 2 + 'px';
    }

    function startEdit() {
      editing = true;
      tip.hidden = true;
      cap.hidden = false;
      capText.hidden = true;
      capInput.hidden = false;
      capInput.value = text;
      capInput.focus();
      placeCaption();
    }
    function endEdit() {
      if (!editing) return;
      editing = false;
      text = capInput.value.trim();
      capInput.hidden = true;
      capText.hidden = false;
      capText.textContent = text;
      cap.hidden = !text;
      placeCaption();
    }

    capInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); capInput.blur(); } });
    capInput.addEventListener('blur', endEdit);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', placeCaption);
    window.addEventListener('resize', layout);

    // Ťuk na fotku = písanie textu.
    stage.addEventListener('click', () => { if (editing) capInput.blur(); else startEdit(); });
    ov.querySelector('[data-t]').addEventListener('click', () => (editing ? capInput.blur() : startEdit()));

    // Ťahanie pásu hore/dole.
    let drag = null;
    cap.addEventListener('pointerdown', (e) => {
      if (editing) return;
      drag = { y: e.clientY, startY: capY, moved: false };
      cap.setPointerCapture(e.pointerId);
    });
    cap.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dy = e.clientY - drag.y;
      if (Math.abs(dy) > 5) drag.moved = true;
      if (drag.moved) { capY = drag.startY + dy / rect.height; placeCaption(); }
    });
    cap.addEventListener('pointerup', () => {
      const wasTap = drag && !drag.moved;
      drag = null;
      if (wasTap) startEdit();
    });
    cap.addEventListener('pointercancel', () => { drag = null; });

    function close() {
      window.removeEventListener('resize', layout);
      if (window.visualViewport) window.visualViewport.removeEventListener('resize', placeCaption);
      ov.remove();
      document.body.style.overflow = '';
    }
    ov.querySelector('[data-x]').addEventListener('click', close);

    ov.querySelector('[data-send]').addEventListener('click', async (e) => {
      e.stopPropagation();
      if (editing) { capInput.blur(); endEdit(); }
      const blob = await composeImage(photo, text, capY, thumbEl);
      if (ctx.replyTo) {
        close();
        sendSnap(blob, [ctx.replyTo.friendId], text, ctx.replyTo.snapId);
      } else {
        openPicker(ctx.to || [], (ids) => { close(); sendSnap(blob, ids, text, null); });
      }
    });

    layout();
  }

  function wrapLines(g, text, maxW) {
    const words = text.split(/\s+/);
    const lines = [];
    let line = '';
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (g.measureText(t).width <= maxW || !line) line = t;
      else { lines.push(line); line = w; }
    }
    if (line) lines.push(line);
    // Veľmi dlhé slovo rozdeľ po znakoch.
    return lines.flatMap((l) => {
      if (g.measureText(l).width <= maxW) return [l];
      const out = [];
      let cur = '';
      for (const ch of l) {
        if (g.measureText(cur + ch).width > maxW && cur) { out.push(cur); cur = ch; } else cur += ch;
      }
      if (cur) out.push(cur);
      return out;
    });
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function composeImage(photo, text, capY, thumb) {
    const W = photo.width, H = photo.height;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    g.drawImage(photo, 0, 0);

    if (thumb) {
      const tw = W * 0.28;
      const th = Math.min(tw * (thumb.height / thumb.width), H * 0.4);
      const m = W * 0.04;
      const x = W - m - tw, y = m, r = W * 0.03, bw = Math.max(3, W * 0.008);
      g.save();
      g.shadowColor = 'rgba(0,0,0,.45)';
      g.shadowBlur = W * 0.02;
      roundRect(g, x - bw, y - bw, tw + bw * 2, th + bw * 2, r + bw);
      g.fillStyle = '#fff';
      g.fill();
      g.restore();
      g.save();
      roundRect(g, x, y, tw, th, r);
      g.clip();
      // object-fit: cover
      const s = Math.max(tw / thumb.width, th / thumb.height);
      const dw = thumb.width * s, dh = thumb.height * s;
      g.drawImage(thumb, x + (tw - dw) / 2, y + (th - dh) / 2, dw, dh);
      g.restore();
    }

    if (text) {
      const fs = W * CAP_FONT_RATIO;
      g.font = CAP_FONT(fs);
      const lines = wrapLines(g, text, W - fs);
      const lh = fs * 1.25;
      const padY = fs * 0.32;
      const bandH = lines.length * lh + padY * 2;
      let cy = capY * H;
      cy = Math.min(H - bandH / 2, Math.max(bandH / 2, cy));
      g.fillStyle = 'rgba(0,0,0,.55)';
      g.fillRect(0, cy - bandH / 2, W, bandH);
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      lines.forEach((l, i) => g.fillText(l, W / 2, cy - bandH / 2 + padY + lh * i + lh / 2));
    }
    return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.88));
  }

  // ---------- výber príjemcov ----------
  async function openPicker(preselected, onSend) {
    const sh = document.createElement('div');
    sh.className = 'sheet';
    sh.innerHTML = `
      <header class="topbar"><button class="icon-btn ghost" data-back aria-label="Späť">${icon('back')}</button><h1>Poslať komu?</h1></header>
      <div class="scroll"><div class="list" id="pickList"><div class="empty"><div class="spinner" style="margin:auto"></div></div></div></div>
      <div class="foot"><button class="send-btn" style="width:100%;justify-content:center" data-go-send disabled>Poslať ${icon('send')}</button></div>`;
    document.body.appendChild(sh);
    const sel = new Set(preselected);
    const btn = sh.querySelector('[data-go-send]');
    const upd = () => {
      btn.disabled = sel.size === 0;
      btn.style.opacity = sel.size ? 1 : 0.5;
      btn.innerHTML = `Poslať${sel.size > 1 ? ` (${sel.size})` : ''} ${icon('send')}`;
    };
    sh.querySelector('[data-back]').addEventListener('click', () => sh.remove());
    btn.addEventListener('click', () => { if (sel.size) { sh.remove(); onSend([...sel]); } });
    upd();
    try {
      // Zoradené podľa poslednej aktivity (z inboxu), inak abecedne.
      const data = await getJSON('/inbox');
      const friends = data.conversations.map((c) => c.friend);
      const list = sh.querySelector('#pickList');
      if (!friends.length) {
        list.innerHTML = '<div class="empty"><b>Nemáš žiadnych priateľov</b>Najprv si niekoho pridaj.</div>';
        return;
      }
      list.innerHTML = friends
        .map((f) => `<button class="row ${sel.has(f.id) ? 'sel' : ''}" data-id="${f.id}">${avatar(f, 'sm')}
          <div class="main"><div class="name">${esc(f.displayName)}</div><div class="meta">@${esc(f.username)}</div></div>
          <span class="check"></span></button>`)
        .join('');
      list.querySelectorAll('[data-id]').forEach((r) =>
        r.addEventListener('click', () => {
          const id = Number(r.dataset.id);
          if (sel.has(id)) sel.delete(id); else sel.add(id);
          r.classList.toggle('sel', sel.has(id));
          upd();
        })
      );
    } catch (err) { toast(err.message); }
  }

  async function sendSnap(blob, ids, caption, replyTo) {
    toast('Posielam…', 30000);
    const qs = new URLSearchParams({ to: ids.join(',') });
    if (caption) qs.set('caption', caption);
    if (replyTo) qs.set('replyTo', String(replyTo));
    try {
      await api('/snaps?' + qs, { method: 'POST', raw: blob, headers: { 'Content-Type': 'image/jpeg' } });
      toast('Odoslané 🔥');
      state.convo = null;
      if (ids.length === 1) go('#/chat/' + ids[0]);
      else go('#/');
    } catch (err) {
      toast('Neodoslalo sa: ' + err.message, 4000);
    }
  }

  // ---------- prezeranie fotky (len raz) ----------
  async function openSnap(id, friend) {
    const ov = document.createElement('div');
    ov.className = 'full';
    ov.innerHTML = `<div class="center"><div class="spinner"></div></div>`;
    document.body.appendChild(ov);
    document.body.style.overflow = 'hidden';
    let url;
    const close = () => {
      ov.remove();
      document.body.style.overflow = '';
      if (url) URL.revokeObjectURL(url);
      if (route().name === 'chat') loadChat(friend.id);
      loadInbox();
    };
    try {
      const res = await api(`/snaps/${id}/open`, { method: 'POST' });
      const blob = await res.blob();
      const created = res.headers.get('X-Snap-Created');
      url = URL.createObjectURL(blob);
      const img = new Image();
      img.className = 'photo';
      img.draggable = false;
      img.src = url;
      await img.decode().catch(() => new Promise((r) => (img.onload = r)));
      ov.innerHTML = `
        <div class="stage"></div>
        <div class="bar top"><div class="who"><b>${esc(friend.displayName)}</b><span>${created ? ago(created) : ''} · len raz</span></div>
          <button class="icon-btn" data-x aria-label="Zavrieť">${icon('close')}</button></div>
        <div class="bar bottom"><span class="hint" style="color:#fff;opacity:.75">Ťukni pre zatvorenie</span>
          <button class="send-btn" data-reply>${icon('reply')} Odpovedať</button></div>`;
      ov.querySelector('.stage').appendChild(img);
      const layout = () => {
        const r = fitRect(img.naturalWidth, img.naturalHeight, window.innerWidth, window.innerHeight);
        Object.assign(img.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      };
      layout();
      window.addEventListener('resize', layout);
      const done = () => { window.removeEventListener('resize', layout); close(); };
      ov.addEventListener('click', (e) => { if (!e.target.closest('[data-reply]')) done(); });
      ov.querySelector('[data-reply]').addEventListener('click', (e) => {
        e.stopPropagation();
        // Malá kópia pôvodnej fotky pre roh odpovede (ostáva len v pamäti).
        const t = document.createElement('canvas');
        const s = Math.min(1, 640 / img.naturalWidth);
        t.width = Math.round(img.naturalWidth * s);
        t.height = Math.round(img.naturalHeight * s);
        t.getContext('2d').drawImage(img, 0, 0, t.width, t.height);
        // Fotoaparát sa musí otvoriť priamo v reakcii na ťuk.
        pickPhoto(camInput, { replyTo: { snapId: id, friendId: friend.id, thumb: t } });
        done();
      });
    } catch (err) {
      toast(err.status === 410 ? 'Táto fotka už bola otvorená' : err.message);
      close();
    }
  }

  // ---------- service worker ----------
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('SW', e));
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'push') {
        if (route().name === 'chat' && state.me) loadChat(Number(route().arg));
        loadInbox();
      }
      if (e.data && e.data.type === 'navigate' && e.data.url) {
        const u = new URL(e.data.url, location.origin);
        if (u.hash) go(u.hash);
      }
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.me) {
      loadInbox();
      if (route().name === 'chat') loadChat(Number(route().arg));
    }
  });

  // ---------- štart ----------
  (async () => {
    try { state.config = await getJSON('/config'); } catch { state.config = {}; }
    try {
      const r = await api('/me');
      state.me = (await r.json()).user;
      afterLogin();
    } catch { state.me = null; }
    render();
  })();
})();
