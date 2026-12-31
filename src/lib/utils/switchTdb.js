import fs from 'node:fs';
import path from 'node:path';
import { DATA } from '@/lib/constants/filePaths';

let cache = null;

/**
 * Makes names comparable: ignores case, punctuation, trademark signs and
 * spacing, but keeps letters of all languages (e.g. Japanese titles).
 */
export function normalizeGameName(name) {
  return name
    .replace(/[©®™]/g, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const decodeXml = (text) =>
  text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');

function addName(names, key, gameId) {
  if (!key) {
    return;
  }

  const ids = names.get(key);
  if (!ids) {
    names.set(key, [gameId]);
    return;
  }

  if (!ids.includes(gameId)) {
    ids.push(gameId);
  }
}

function parseDatabase(xml) {
  const regions = new Map();
  const exactNames = new Map();
  const names = new Map(); // normalized main names
  const titles = new Map(); // normalized translated names
  let gameName = null;
  let gameId = null;

  for (const [, name, id, region, title] of xml.matchAll(
    /<game name="([^"]*)"|<id>([^<]*)<\/id>|<region>([^<]*)<\/region>|<title>([^<]*)<\/title>/g
  )) {
    if (name !== undefined) {
      [gameName] = decodeXml(name).split(/ \(/);
      gameId = null;
    } else if (id !== undefined) {
      gameId = id;
      if (gameName !== null) {
        addName(exactNames, gameName, gameId);
        addName(names, normalizeGameName(gameName), gameId);
      }
    } else if (gameId !== null && title !== undefined) {
      addName(titles, normalizeGameName(decodeXml(title)), gameId);
    } else if (gameId !== null) {
      regions.set(
        gameId,
        region.split(',').map((entry) => entry.trim())
      );
    }
  }

  return { regions, exactNames, names, titles };
}

async function loadDatabase(filepath) {
  return parseDatabase(await fs.promises.readFile(filepath, 'utf8'));
}

/**
 * The database is more than 20 MB big and parsing it completely blocks the
 * whole server. That's why only the names and regions are read, and only once
 * until the file changes.
 */
async function getDatabase() {
  const filepath = path.resolve(DATA.IDS, 'switchtdb.xml');
  const { mtimeMs } = await fs.promises.stat(filepath);

  if (cache?.mtimeMs !== mtimeMs) {
    const loading = loadDatabase(filepath);
    cache = { mtimeMs, database: loading };
    loading.catch(() => {
      cache = null; // try again next time
    });
  }

  return cache.database;
}

// Switch 2 games, which GameTDB doesn't have. Made by scripts/build-switch2.py
let switch2Cache = null;

async function getSwitch2Database() {
  if (!switch2Cache) {
    switch2Cache = fs.promises
      .readFile(path.resolve(DATA.IDS, 'switch2.json'), 'utf8')
      .then((text) => {
        const games = JSON.parse(text);
        const names = new Map();
        for (const [gameId, game] of Object.entries(games)) {
          for (const name of game.names) {
            addName(names, normalizeGameName(name), gameId);
          }
        }
        return { games, names };
      });
    switch2Cache.catch(() => {
      switch2Cache = null; // try again next time
    });
  }

  return switch2Cache;
}

/**
 * Returns a Switch 2 game ({ name, box, icon }), or null for other IDs.
 */
export async function getSwitch2Game(gameId) {
  const { games } = await getSwitch2Database();
  return Object.hasOwn(games, gameId) ? games[gameId] : null;
}

/**
 * Returns the regions of a Switch game, e.g. ['USA', 'EUR'], or null.
 */
export async function getSwitchGameRegions(gameId) {
  const { regions } = await getDatabase();
  return regions.get(gameId) ?? null;
}

/**
 * Returns the IDs of all Switch games with this name, or null.
 */
export async function getSwitchGameIds(gameName) {
  const { exactNames, names, titles } = await getDatabase();

  if (exactNames.has(gameName)) {
    return exactNames.get(gameName);
  }

  const switch2 = await getSwitch2Database();
  const fullName = normalizeGameName(gameName);
  const switch2Ids = switch2.names.get(fullName);
  // A game with the same name on both consoles stays the Switch one
  if (switch2Ids && !names.has(fullName)) {
    return switch2Ids;
  }

  // Other "Nintendo Switch 2 Edition" games are the Switch game with an upgrade
  const variants = [
    gameName,
    gameName.replace(/\s*[:–—-]?\s*nintendo switch(™)? 2 edition\b.*$/i, ''),
    gameName.replace(/\s+(for|pour|für|para|per) nintendo switch(™)?( 2)?$/i, ''),
  ].map((variant) => normalizeGameName(variant));

  for (const variant of variants) {
    const ids = variant && (names.get(variant) ?? titles.get(variant));
    if (ids) {
      return ids;
    }
  }

  return null;
}
