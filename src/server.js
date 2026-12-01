'use strict';
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { pool, migrate } = require('./db');
const { initPush, getPublicKey, sendToUser } = require('./push');

const PORT = Number(process.env.PORT || 3000);
const COOKIE_NAME = 'ohnik_sid';
const COOKIE_SECURE = (process.env.COOKIE_SECURE || 'true') !== 'false';
const INVITE_CODE = (process.env.INVITE_CODE || '').trim();
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const SESSION_DAYS = 365;

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback'); // za nginx na tom istom stroji

// ---------- pomocné ----------

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function normUsername(u) {
  return String(u || '').trim().replace(/^@/, '').toLowerCase();
}

const USERNAME_RE = /^[a-z0-9._]{3,20}$/;

function cleanDisplayName(n) {
  const s = String(n || '').replace(/\s+/g, ' ').trim();
  if (s.length < 1 || s.length > 40) throw new HttpError(400, 'Meno musí mať 1 až 40 znakov.');
  return s;
}

function publicUser(u) {
  return { id: Number(u.id), username: u.username, displayName: u.display_name };
}

// Jednoduchý limit pokusov na prihlásenie/registráciu podľa IP.
const attempts = new Map();
function rateLimit(req) {
  const key = req.ip;
  const now = Date.now();
  let a = attempts.get(key);
  if (!a || a.reset < now) {
    a = { count: 0, reset: now + 15 * 60 * 1000 };
    attempts.set(key, a);
  }
  a.count++;
  if (a.count > 30) throw new HttpError(429, 'Príliš veľa pokusov. Skús to o chvíľu.');
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of attempts) if (v.reset < now) attempts.delete(k);
}, 60 * 1000).unref();

async function createSession(res, userId, req) {
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query('INSERT INTO sessions (token_hash, user_id, user_agent) VALUES ($1, $2, $3)', [
    sha256(token),
    userId,
    String(req.get('user-agent') || '').slice(0, 300),
  ]);
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: 'lax',
    maxAge: SESSION_DAYS * 24 * 3600 * 1000,
    path: '/',
  });
}

// ---------- middleware ----------

app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'same-origin');
  res.set('X-Frame-Options', 'DENY');
  next();
});

// Ochrana pred CSRF: zápisové požiadavky musia prísť z tej istej domény.
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const origin = req.get('origin');
  if (origin) {
    let host;
    try {
      host = new URL(origin).host;
    } catch {
      host = '';
    }
    if (host !== req.get('host')) return res.status(403).json({ error: 'Nepovolený pôvod požiadavky.' });
  }
  next();
});

app.use('/api', express.json({ limit: '64kb' }));

app.use(
  '/api',
  wrap(async (req, res, next) => {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    req.user = null;
    if (token) {
      const { rows } = await pool.query(
        `UPDATE sessions SET last_seen = now() WHERE token_hash = $1
         RETURNING user_id`,
        [sha256(token)]
      );
      if (rows[0]) {
        const u = await pool.query('SELECT id, username, display_name FROM users WHERE id = $1', [rows[0].user_id]);
        req.user = u.rows[0] || null;
        req.sessionHash = sha256(token);
      }
    }
    next();
  })
);

function auth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Nie si prihlásený.' });
  next();
}

async function isFriend(userId, friendId) {
  const { rowCount } = await pool.query('SELECT 1 FROM friendships WHERE user_id = $1 AND friend_id = $2', [
    userId,
    friendId,
  ]);
  return rowCount > 0;
}

// ---------- verejné ----------

app.get('/api/config', (req, res) => {
  res.json({ vapidPublicKey: getPublicKey(), inviteRequired: Boolean(INVITE_CODE) });
});

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.post(
  '/api/register',
  wrap(async (req, res) => {
    rateLimit(req);
    const username = normUsername(req.body.username);
    const displayName = cleanDisplayName(req.body.displayName);
    const password = String(req.body.password || '');
    if (!USERNAME_RE.test(username))
      throw new HttpError(400, 'Username: 3 až 20 znakov, len malé písmená, čísla, bodka a podčiarkovník.');
    if (password.length < 6) throw new HttpError(400, 'Heslo musí mať aspoň 6 znakov.');
    if (password.length > 200) throw new HttpError(400, 'Heslo je príliš dlhé.');
    if (INVITE_CODE && String(req.body.inviteCode || '').trim() !== INVITE_CODE)
      throw new HttpError(403, 'Nesprávny pozývací kód.');
    const hash = await bcrypt.hash(password, 11);
    let user;
    try {
      const { rows } = await pool.query(
        'INSERT INTO users (username, display_name, password_hash) VALUES ($1, $2, $3) RETURNING id, username, display_name',
        [username, displayName, hash]
      );
      user = rows[0];
    } catch (err) {
      if (err.code === '23505') throw new HttpError(409, 'Toto username už niekto má.');
      throw err;
    }
    await createSession(res, user.id, req);
    res.status(201).json({ user: publicUser(user) });
  })
);

app.post(
  '/api/login',
  wrap(async (req, res) => {
    rateLimit(req);
    const username = normUsername(req.body.username);
    const password = String(req.body.password || '');
    const { rows } = await pool.query('SELECT * FROM users WHERE username = $1', [username]);
    const user = rows[0];
    const ok = user ? await bcrypt.compare(password, user.password_hash) : false;
    if (!ok) throw new HttpError(401, 'Nesprávne username alebo heslo.');
    await createSession(res, user.id, req);
    res.json({ user: publicUser(user) });
  })
);

app.post(
  '/api/logout',
  wrap(async (req, res) => {
    if (req.sessionHash) await pool.query('DELETE FROM sessions WHERE token_hash = $1', [req.sessionHash]);
    if (req.body && req.body.endpoint)
      await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [String(req.body.endpoint)]);
    res.clearCookie(COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  })
);

// ---------- profil a nastavenia ----------

app.get('/api/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

app.patch(
  '/api/me',
  auth,
  wrap(async (req, res) => {
    const displayName = cleanDisplayName(req.body.displayName);
    const { rows } = await pool.query(
      'UPDATE users SET display_name = $1 WHERE id = $2 RETURNING id, username, display_name',
      [displayName, req.user.id]
    );
    res.json({ user: publicUser(rows[0]) });
  })
);

app.post(
  '/api/me/password',
  auth,
  wrap(async (req, res) => {
    rateLimit(req);
    const current = String(req.body.current || '');
    const next = String(req.body.next || '');
    if (next.length < 6) throw new HttpError(400, 'Nové heslo musí mať aspoň 6 znakov.');
    if (next.length > 200) throw new HttpError(400, 'Heslo je príliš dlhé.');
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    if (!(await bcrypt.compare(current, rows[0].password_hash))) throw new HttpError(400, 'Súčasné heslo nesedí.');
    const hash = await bcrypt.hash(next, 11);
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, req.user.id]);
    // Odhlás ostatné zariadenia.
    await pool.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [req.user.id, req.sessionHash]);
    res.json({ ok: true });
  })
);

// ---------- priatelia ----------

app.get(
  '/api/users/:username',
  auth,
  wrap(async (req, res) => {
    const username = normUsername(req.params.username);
    const { rows } = await pool.query('SELECT id, username, display_name FROM users WHERE username = $1', [username]);
    if (!rows[0]) throw new HttpError(404, 'Takého človeka tu nemáme.');
    const u = rows[0];
    res.json({
      user: publicUser(u),
      isMe: Number(u.id) === Number(req.user.id),
      isFriend: await isFriend(req.user.id, u.id),
    });
  })
);

app.get(
  '/api/friends',
  auth,
  wrap(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT u.id, u.username, u.display_name
         FROM friendships f JOIN users u ON u.id = f.friend_id
        WHERE f.user_id = $1
        ORDER BY lower(u.display_name)`,
      [req.user.id]
    );
    res.json({ friends: rows.map(publicUser) });
  })
);

app.post(
  '/api/friends',
  auth,
  wrap(async (req, res) => {
    const username = normUsername(req.body.username);
    const { rows } = await pool.query('SELECT id, username, display_name FROM users WHERE username = $1', [username]);
    const friend = rows[0];
    if (!friend) throw new HttpError(404, 'Takého človeka tu nemáme.');
    if (Number(friend.id) === Number(req.user.id)) throw new HttpError(400, 'Seba si pridať nemôžeš 🙂');
    const r = await pool.query(
      `INSERT INTO friendships (user_id, friend_id) VALUES ($1, $2), ($2, $1)
       ON CONFLICT DO NOTHING`,
      [req.user.id, friend.id]
    );
    if (r.rowCount > 0) {
      sendToUser(friend.id, {
        title: 'ohnik',
        body: `${req.user.display_name} (@${req.user.username}) ťa pridáva medzi priateľov`,
        url: `/#/chat/${req.user.id}`,
        tag: `friend-${req.user.id}`,
      }).catch(() => {});
    }
    res.status(201).json({ friend: publicUser(friend) });
  })
);

app.delete(
  '/api/friends/:id',
  auth,
  wrap(async (req, res) => {
    const id = Number(req.params.id);
    await pool.query(
      'DELETE FROM friendships WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)',
      [req.user.id, id]
    );
    res.json({ ok: true });
  })
);

// ---------- konverzácie ----------

function snapMeta(s, meId) {
  const mine = Number(s.sender_id) === Number(meId);
  return {
    id: Number(s.id),
    direction: mine ? 'out' : 'in',
    createdAt: s.created_at,
    openedAt: s.opened_at,
    isReply: s.reply_to_id != null,
  };
}

app.get(
  '/api/inbox',
  auth,
  wrap(async (req, res) => {
    const me = req.user.id;
    const { rows } = await pool.query(
      `SELECT u.id, u.username, u.display_name, f.created_at AS friends_since,
              last.id AS s_id, last.sender_id AS s_sender, last.created_at AS s_created,
              last.opened_at AS s_opened, last.reply_to_id AS s_reply,
              (SELECT count(*) FROM snaps x
                WHERE x.sender_id = u.id AND x.recipient_id = $1 AND x.opened_at IS NULL)::int AS unread
         FROM friendships f
         JOIN users u ON u.id = f.friend_id
         LEFT JOIN LATERAL (
           SELECT s.* FROM snaps s
            WHERE (s.sender_id = $1 AND s.recipient_id = u.id)
               OR (s.sender_id = u.id AND s.recipient_id = $1)
            ORDER BY s.created_at DESC LIMIT 1
         ) last ON true
        WHERE f.user_id = $1
        ORDER BY COALESCE(last.created_at, f.created_at) DESC`,
      [me]
    );
    const conversations = rows.map((r) => ({
      friend: publicUser(r),
      unread: r.unread,
      activityAt: r.s_created || r.friends_since,
      last: r.s_id
        ? snapMeta(
            { id: r.s_id, sender_id: r.s_sender, created_at: r.s_created, opened_at: r.s_opened, reply_to_id: r.s_reply },
            me
          )
        : null,
    }));
    const unreadTotal = conversations.reduce((a, c) => a + c.unread, 0);
    res.json({ conversations, unreadTotal });
  })
);

app.get(
  '/api/conversations/:friendId',
  auth,
  wrap(async (req, res) => {
    const me = req.user.id;
    const fid = Number(req.params.friendId);
    const u = await pool.query('SELECT id, username, display_name FROM users WHERE id = $1', [fid]);
    if (!u.rows[0]) throw new HttpError(404, 'Používateľ neexistuje.');
    const { rows } = await pool.query(
      `SELECT * FROM (
         SELECT id, sender_id, recipient_id, created_at, opened_at, reply_to_id FROM snaps
          WHERE (sender_id = $1 AND recipient_id = $2) OR (sender_id = $2 AND recipient_id = $1)
          ORDER BY created_at DESC LIMIT 200
       ) t ORDER BY created_at ASC`,
      [me, fid]
    );
    res.json({
      friend: publicUser(u.rows[0]),
      isFriend: await isFriend(me, fid),
      snaps: rows.map((s) => snapMeta(s, me)),
    });
  })
);

// ---------- fotky ----------

// Telo požiadavky je priamo JPEG. Parametre sú v query stringu.
app.post(
  '/api/snaps',
  auth,
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_PHOTO_BYTES }),
  wrap(async (req, res) => {
    const me = req.user;
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length < 100) throw new HttpError(400, 'Chýba fotka.');
    const mime = req.get('content-type').split(';')[0];
    const to = String(req.query.to || '')
      .split(',')
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0);
    const recipients = [...new Set(to)];
    if (!recipients.length) throw new HttpError(400, 'Vyber, komu fotku pošleš.');
    if (recipients.length > 50) throw new HttpError(400, 'Príliš veľa príjemcov.');
    const caption = String(req.query.caption || '').slice(0, 200) || null;
    let replyTo = req.query.replyTo ? Number(req.query.replyTo) : null;

    const fr = await pool.query('SELECT friend_id FROM friendships WHERE user_id = $1 AND friend_id = ANY($2::bigint[])', [
      me.id,
      recipients,
    ]);
    if (fr.rowCount !== recipients.length) throw new HttpError(403, 'Fotky môžeš posielať len priateľom.');

    if (replyTo) {
      const o = await pool.query('SELECT sender_id, recipient_id FROM snaps WHERE id = $1', [replyTo]);
      if (!o.rows[0] || Number(o.rows[0].recipient_id) !== Number(me.id)) replyTo = null;
    }

    const client = await pool.connect();
    let created = [];
    try {
      await client.query('BEGIN');
      const p = await client.query('INSERT INTO photos (owner_id, mime, data, bytes) VALUES ($1, $2, $3, $4) RETURNING id', [
        me.id,
        mime,
        buf,
        buf.length,
      ]);
      for (const rid of recipients) {
        const s = await client.query(
          `INSERT INTO snaps (photo_id, sender_id, recipient_id, caption, reply_to_id)
           VALUES ($1, $2, $3, $4, $5) RETURNING id, recipient_id`,
          [p.rows[0].id, me.id, rid, caption, replyTo]
        );
        created.push(s.rows[0]);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    for (const s of created) {
      sendToUser(s.recipient_id, {
        title: me.display_name,
        body: replyTo ? '🔥 Odpovedá ti fotkou' : '🔥 Posiela ti fotku',
        url: `/#/chat/${me.id}`,
        tag: `snap-${me.id}`,
      }).catch(() => {});
    }
    res.status(201).json({ ok: true, ids: created.map((s) => Number(s.id)) });
  })
);

// Otvorenie fotky: vráti obrázok práve raz a označí ho ako otvorený.
// Dáta v databáze ostávajú, len sa už nedajú znova stiahnuť.
app.post(
  '/api/snaps/:id/open',
  auth,
  wrap(async (req, res) => {
    const id = Number(req.params.id);
    const { rows } = await pool.query(
      `UPDATE snaps s SET opened_at = now()
         FROM photos p
        WHERE s.id = $1 AND s.recipient_id = $2 AND s.opened_at IS NULL AND p.id = s.photo_id
        RETURNING p.mime, p.data, s.sender_id, s.created_at, s.reply_to_id`,
      [id, req.user.id]
    );
    if (!rows[0]) {
      const ex = await pool.query('SELECT recipient_id, opened_at FROM snaps WHERE id = $1', [id]);
      if (!ex.rows[0] || Number(ex.rows[0].recipient_id) !== Number(req.user.id))
        throw new HttpError(404, 'Fotka neexistuje.');
      throw new HttpError(410, 'Táto fotka už bola otvorená.');
    }
    const r = rows[0];
    res.set('Content-Type', r.mime);
    res.set('Cache-Control', 'no-store');
    res.set('X-Snap-Sender', String(r.sender_id));
    res.set('X-Snap-Created', new Date(r.created_at).toISOString());
    res.send(r.data);
  })
);

// ---------- push ----------

app.post(
  '/api/push/subscribe',
  auth,
  wrap(async (req, res) => {
    const sub = req.body.subscription || {};
    const endpoint = String(sub.endpoint || '');
    const p256dh = sub.keys && String(sub.keys.p256dh || '');
    const authKey = sub.keys && String(sub.keys.auth || '');
    if (!/^https:\/\//.test(endpoint) || !p256dh || !authKey) throw new HttpError(400, 'Neplatný odber.');
    await pool.query(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
      [req.user.id, endpoint, p256dh, authKey]
    );
    res.json({ ok: true });
  })
);

app.post(
  '/api/push/unsubscribe',
  auth,
  wrap(async (req, res) => {
    await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2', [
      String(req.body.endpoint || ''),
      req.user.id,
    ]);
    res.json({ ok: true });
  })
);

app.post(
  '/api/push/test',
  auth,
  wrap(async (req, res) => {
    await sendToUser(req.user.id, { title: 'ohnik', body: 'Upozornenia fungujú 🔥', url: '/#/', tag: 'test' });
    res.json({ ok: true });
  })
);

app.use('/api', (req, res) => res.status(404).json({ error: 'Neznáma adresa.' }));

// ---------- statické súbory ----------

const pub = path.join(__dirname, '..', 'public');
app.get(['/sw.js', '/manifest.webmanifest'], (req, res, next) => {
  res.set('Cache-Control', 'no-cache');
  next();
});
app.use(
  express.static(pub, {
    setHeaders(res, file) {
      if (/\.(html|js|css|webmanifest)$/.test(file)) res.set('Cache-Control', 'no-cache');
      else res.set('Cache-Control', 'public, max-age=604800');
    },
  })
);
app.get('*', (req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(pub, 'index.html'));
});

// ---------- chyby ----------

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Fotka je príliš veľká.' });
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Niečo sa pokazilo na serveri.' });
});

(async () => {
  await migrate();
  await initPush();
  app.listen(PORT, () => console.log(`ohnik beží na porte ${PORT}`));
})().catch((err) => {
  console.error('Štart zlyhal:', err);
  process.exit(1);
});
