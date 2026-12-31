// Sends the games people show on Discord to their Protag.
import { createHmac } from 'node:crypto';
import { detectGame } from './protag-games.js';

export const PROTAG_URL = process.env.PROTAG_URL || 'https://tag.protarium.online';

const MINUTE = 60_000;
const COOLDOWN = 2 * MINUTE; // same player and game
const RETRY = MINUTE; // rate limit, server error
const UNKNOWN_GAME = 60 * MINUTE;
const NO_ACCOUNT = 10 * MINUTE;

// names that differ in the game database
const aliases = { 'Rhythm Paradise Groove': 'Rhythm Heaven Groove' };

// Proves to the site that the request comes from the bot, without knowing the player's key.
export const botKey = (id, secret) => `bot.${id}.${createHmac('sha256', secret).update(id).digest('hex')}`;

export function createPresenceHandler({ secret, baseUrl = PROTAG_URL, now = Date.now }) {
  const next = new Map(); // player, or player + game -> time of the next allowed request
  setInterval(() => next.forEach((t, k) => t <= now() && next.delete(k)), 10 * MINUTE).unref();

  async function send(userId, activity) {
    const game = detectGame(activity, { aliases });
    if (!game || next.get(userId) > now()) return;
    const cacheKey = `${userId}:${game.path}:${game.game.toLowerCase()}`;
    if (next.get(cacheKey) > now()) return;
    next.set(cacheKey, now() + COOLDOWN); // before the first await: Discord repeats events

    const url = new URL(`/${game.path}`, baseUrl);
    url.search = new URLSearchParams({ key: botKey(userId, secret), ...game.params });
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (res.ok) return;
      if (res.status === 401) {
        // no Protag account: do not keep what this person plays
        next.delete(cacheKey);
        next.set(userId, now() + NO_ACCOUNT);
        return;
      }
      const { error } = await res.json().catch(() => ({}));
      const unknown = error === 'Game not found.';
      next.set(cacheKey, now() + (unknown ? UNKNOWN_GAME : RETRY));
      console.error(`[protag] ${game.platform}: ${game.game}: HTTP ${res.status} ${error ?? ''}`);
    } catch (e) {
      next.set(cacheKey, now() + RETRY);
      console.error('[protag]', e.message); // never the URL: it holds the signature
    }
  }

  return (presence) => {
    if (!presence?.userId || presence.user?.bot) return Promise.resolve();
    return Promise.all(presence.activities.map((a) => send(presence.userId, a)));
  };
}
