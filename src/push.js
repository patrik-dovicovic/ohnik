'use strict';
const webpush = require('web-push');
const { pool, getConfig, setConfig } = require('./db');

let publicKey = null;
let enabled = false;

// VAPID kľúče: buď z .env, alebo sa raz vygenerujú a uložia do databázy,
// aby sa pri reštarte nezmenili (inak by prestali fungovať existujúce odbery).
async function initPush() {
  let pub = process.env.VAPID_PUBLIC_KEY;
  let priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) {
    pub = await getConfig('vapid_public');
    priv = await getConfig('vapid_private');
    if (!pub || !priv) {
      const keys = webpush.generateVAPIDKeys();
      pub = keys.publicKey;
      priv = keys.privateKey;
      await setConfig('vapid_public', pub);
      await setConfig('vapid_private', priv);
      console.log('Vygenerované nové VAPID kľúče (uložené v databáze).');
    }
  }
  const subject = process.env.VAPID_SUBJECT || process.env.PUBLIC_URL || 'mailto:ohnik@example.com';
  webpush.setVapidDetails(subject, pub, priv);
  publicKey = pub;
  enabled = true;
}

function getPublicKey() {
  return publicKey;
}

async function sendToUser(userId, payload) {
  if (!enabled) return;
  const { rows } = await pool.query(
    'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1',
    [userId]
  );
  const body = JSON.stringify(payload);
  await Promise.all(
    rows.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          body,
          { TTL: 60 * 60 * 24, urgency: 'high' }
        );
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) {
          await pool.query('DELETE FROM push_subscriptions WHERE id = $1', [s.id]);
        } else {
          console.warn('Push zlyhal:', err.statusCode || '', err.body || err.message);
        }
      }
    })
  );
}

module.exports = { initPush, getPublicKey, sendToUser };
