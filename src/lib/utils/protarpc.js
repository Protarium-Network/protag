import path from 'node:path';
import ENV from '@/lib/constants/environmentVariables';
import CONSOLE from '@/lib/constants/console';
import COVER_TYPE from '@/lib/constants/coverType';
import logger from '@/lib/logger';
import { getCover, getGameRegion } from '@/lib/riitag/cover';
import { getWiiGameName, resolveWiiGameId } from '@/lib/utils/riitagUtils';

// Discord shows a square, so the disc fits best
async function getPicture(gameId) {
  try {
    const region = await getGameRegion(CONSOLE.WII, gameId);
    const file = await getCover(CONSOLE.WII, COVER_TYPE.DISC, gameId, region);
    // .../wii/disc/EN/RMCP01.png, the same as at GameTDB
    return `https://art.gametdb.com/${file
      .split(path.sep)
      .slice(-4)
      .join('/')}`;
  } catch {
    return null;
  }
}

async function post(getBody) {
  if (!ENV.PROTARPC_URL || !ENV.PROTARPC_SECRET) {
    return;
  }

  try {
    const response = await fetch(new URL('/api/protag', ENV.PROTARPC_URL), {
      method: 'POST',
      headers: {
        'authorization': `Bearer ${ENV.PROTARPC_SECRET}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(await getBody()),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      logger.error({ status: response.status }, 'ProtaRPC refused a message');
    }
  } catch (error) {
    logger.error(error, 'ProtaRPC could not be reached');
  }
}

// ProtaRPC shows on Discord what a player is doing now. It skips players it doesn't know.
export function tellProtaRPC(user, game, name, playing) {
  return post(async () => ({
    discordId: user.username,
    game,
    name: name ?? game,
    image: playing ? await getPicture(game) : null,
    playing,
  }));
}

// A Wii game that ProtaRPC's plugin started on a Wii U is still running, or a homebrew app.
// Nothing else reports what the Wii Menu starts, so the console sends the ID of that game.
export function tellProtaRPCAlive(id, app, gameId) {
  return post(async () => {
    if (!gameId || app !== undefined) {
      return { alive: id, app };
    }

    const game = await resolveWiiGameId(gameId);
    const name = await getWiiGameName(game);
    return name
      ? {
          alive: id,
          game,
          name,
          // Channels have no disc
          image: game.length === 6 ? await getPicture(game) : null,
        }
      : { alive: id };
  });
}
