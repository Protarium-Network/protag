import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import prisma from '@/lib/db';
import { DATA } from '@/lib/constants/filePaths';
import { exists } from '@/lib/utils/fileUtils';
import {
  getSwitch2Game,
  getSwitchGameIds,
  getSwitchGameRegions,
} from '@/lib/utils/switchTdb';

const removePunctuation = (key) =>
  key.replace(/[^\s\w]/g, '').replace(/™/g, ''); // Remove punctuation from key

function findSimilarKeys(targetKey, keys) {
  const targetKeyWithoutPunctuation = removePunctuation(
    targetKey.toLowerCase()
  );

  return keys.filter((key) => {
    const keyWithoutPunctuation = removePunctuation(key.toLowerCase());
    return keyWithoutPunctuation === targetKeyWithoutPunctuation;
  });
}

export async function getGameNameFromTitlesTxt(txtname, gameId) {
  const filepath = path.resolve(DATA.GAMETDB, txtname);

  if (!(await exists(filepath))) {
    return null;
  }

  gameId = gameId.toUpperCase();
  const fileStream = fs.createReadStream(filepath, 'utf8');

  const linereader = readline.createInterface({
    input: fileStream,
    crlfDelay: Number.POSITIVE_INFINITY,
  });

  for await (const line of linereader) {
    if (line.startsWith(gameId)) {
      fileStream.close();
      return line.split(' = ')[1];
    }
  }

  fileStream.close();
  return null;
}

export async function getWiiGameName(gameId) {
  return getGameNameFromTitlesTxt('wiitdb.txt', gameId);
}

// The full ID for the first four characters of a disc. WiiWare stays the same.
async function getWiiDiscId(id4) {
  const discIds = JSON.parse(
    await fs.promises.readFile(path.resolve(DATA.IDS, 'wiiVC.json'), 'utf8')
  );
  const hex = Buffer.from(id4).toString('hex').toUpperCase();
  return discIds[`00050002${hex}`];
}

// Discs have six characters (RMCP01), WiiWare and Virtual Console four (WRUE).
// Consoles don't always send it like that: Wii U injects only know the first four of a
// disc, and the Wii Menu may add two to a channel. Covers need the right one.
export async function resolveWiiGameId(gameId) {
  gameId = gameId.toUpperCase();
  const id4 = gameId.slice(0, 4);

  if (gameId.length === 6) {
    if (await getWiiGameName(gameId)) {
      return gameId;
    }
    const knownId = (await getWiiDiscId(id4)) ?? id4;
    const isChannel =
      knownId === id4 && Boolean(await getWiiGameName(`${id4} `));
    // An unknown disc, such as a mod, keeps its own ID
    return isChannel ? id4 : gameId;
  }

  // A few channels share their ID with a disc, such as the Mario Kart Channel (RMCP).
  // The disc is the one people play.
  return (await getWiiDiscId(id4)) ?? gameId;
}

export async function getSwitchGameName(gameId) {
  const switch2Game = await getSwitch2Game(gameId);
  return (
    switch2Game?.name ?? getGameNameFromTitlesTxt('switchtdb.txt', gameId)
  );
}

export async function get3DSGameName(gameId) {
  return getGameNameFromTitlesTxt('3dstdb.txt', gameId);
}

export async function getWiiUGameName(gameId) {
  return getGameNameFromTitlesTxt('wiiutdb.txt', gameId);
}

export function getSimilarKeys(ids, gameName, keys) {
  const similarKeys = findSimilarKeys(gameName, keys);

  for (const key of similarKeys) {
    const foundIds = ids[key];
    if (foundIds) {
      return foundIds;
    }
  }

  return null;
}

// Regions of the Switch database that fit to the cover region of the user
const SWITCH_REGIONS = Object.freeze({
  EN: ['EUR', 'USA'],
  US: ['USA'],
  CA: ['USA'],
  MX: ['USA'],
  FR: ['FRA', 'EUR'],
  DE: ['DEU', 'EUR'],
  ES: ['ESP', 'EUR'],
  AU: ['AUS', 'EUR'],
  JP: ['JPN'],
  KO: ['KOR'],
  TW: ['TWN'],
});

export async function getSwitchGameIdByNameAndRegion(gameName, region) {
  const foundIds = await getSwitchGameIds(gameName);

  if (!foundIds) {
    return null;
  }

  const candidates = await Promise.all(
    foundIds.map(async (gameId) => ({
      gameId,
      regions: (await getSwitchGameRegions(gameId)) ?? [],
    }))
  );
  const findByRegions = (wanted) =>
    candidates.find(({ regions }) =>
      regions.some((entry) => entry === 'ALL' || wanted.includes(entry))
    );

  // The user's own release, then an European or American one, then any
  const match =
    findByRegions(SWITCH_REGIONS[region] ?? ['EUR']) ??
    findByRegions(['EUR', 'USA']) ??
    candidates[0];

  return match.gameId;
}

export async function get3DSGameIdByNameAndRegion(gameName, region) {
  const threeds_ids = JSON.parse(
    await fs.promises.readFile(path.resolve(DATA.IDS, 'citra.json'), 'utf8')
  );

  let foundIds = threeds_ids[gameName];

  if (!foundIds) {
    foundIds = getSimilarKeys(threeds_ids, gameName, Object.keys(threeds_ids));

    if (!foundIds) {
      const threeds_ids1 = JSON.parse(
        await fs.promises.readFile(
          path.resolve(DATA.IDS, '3dstdb.json'),
          'utf8'
        )
      );

      foundIds = getSimilarKeys(
        threeds_ids1,
        gameName,
        Object.keys(threeds_ids1)
      );

      if (!foundIds) {
        return null;
      }
    }
  }

  if (foundIds.length === 1) {
    return foundIds[0];
  }
  // Region-free, don't care
  if (foundIds[0].slice(-1) === 'A') {
    return foundIds[0];
  }

  /*  Regions and Fallbacks
        Europe: Own country, then P with V, X, Y or Z fallback, then E, then J.
        America/English: E with X, Y, or Z fallback, then P
        Japan: J with E fallback
        Everything else: P Fallback

        This should hopefully create a safety net where there's always some region avalible.
        If not just use the first entry for the game.
    */
  const europeanFallback = ['P', 'V', 'X', 'Y', 'Z', 'E', 'J'];
  const americanFallback = ['E', 'X', 'Y', 'Z', 'P', 'V', 'J'];
  const regionPriorities = {
    FR: ['F', ...europeanFallback],
    DE: ['D', ...europeanFallback],
    ES: ['S', ...europeanFallback],
    IT: ['I', ...europeanFallback],
    NL: ['H', ...europeanFallback],
    KO: ['K', ...europeanFallback],
    TW: ['W', ...europeanFallback],
    JP: ['J', ...americanFallback],
    EN: americanFallback,
    US: americanFallback,
    CA: americanFallback,
    MX: americanFallback,
  };

  // Last letter of the ID is the region
  for (const gameRegion of regionPriorities[region] ?? europeanFallback) {
    const gameId = foundIds.find((id) => id.slice(-1) === gameRegion);
    if (gameId) {
      return gameId;
    }
  }

  // In case nothing was found, return the first ID.
  return foundIds[0];
}

export async function getWiiUGameIdByNameAndRegion(gameName, region) {
  const ids = JSON.parse(
    await fs.promises.readFile(path.resolve(DATA.IDS, 'cemu.json'), 'utf8')
  );

  const gameRegionsArray = ids[gameName];
  if (!gameRegionsArray) {
    return null;
  }

  // Flatten the array and include only games, not DLCs, etc.
  const gameRegions = {};
  gameRegionsArray.forEach((value) => {
    const key = Object.keys(value)[0];
    if (value[key].startsWith('00050000')) {
      gameRegions[key] = value[key];
    }
  });

  if (Object.keys(gameRegions).length === 0) {
    return null;
  }

  const europe = ['FR', 'DE', 'ES', 'IT', 'NL', 'KO', 'TW'];

  // Europe
  if (europe.includes(region) && gameRegions.EUR) {
    return gameRegions.EUR;
  }

  // Japan
  if (region === 'JP' && gameRegions.JPN) {
    return gameRegions.JPN;
  }

  // USA and Fallback
  return gameRegions.USA ?? null;
}

// A Wii tells which game it ran after the fact, and how many seconds ago it started.
// A USB loader may have added the same game already, right before it started.
const LOADER_START_TIME = 120; // seconds

export async function isAlreadyAdded(user, gameId, gameConsole, startedAgo) {
  const entry = await prisma.playlog.findFirst({
    where: {
      user_id: user.id,
      played_on: {
        gte: new Date(Date.now() - (startedAgo + LOADER_START_TIME) * 1000),
      },
      game: {
        game_id: gameId,
        console: gameConsole,
      },
    },
    select: { playlog_id: true },
  });
  return entry !== null;
}

export async function updateRiiTag(user, gameId, gameName, gameConsole) {
  gameId = gameId.toUpperCase();

  const [, updatedUser] = await prisma.$transaction([
    prisma.game.upsert({
      where: {
        game_id_console: {
          game_id: gameId,
          console: gameConsole,
        },
      },
      create: {
        game_id: gameId,
        console: gameConsole,
        name: gameName,
        playlog: {
          create: {
            user_id: user.id,
          },
        },
      },
      update: {
        name: gameName,
        playcount: {
          increment: 1,
        },
        playlog: {
          create: {
            user_id: user.id,
          },
        },
      },
    }),
    prisma.user.update({
      where: {
        id: user.id,
      },
      data: {
        coins: {
          increment: 1,
        },
      },
    }),
  ]);
  return updatedUser;
}
