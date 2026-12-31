import { nc } from '@/lib/routing';
import rateLimit from '@/lib/rate-limit';
import ENV from '@/lib/constants/environmentVariables';
import HTTP_CODE from '@/lib/constants/httpStatusCodes';
import { isBlank } from '@/lib/utils/utils';
import {
  getWiiGameName,
  isAlreadyAdded,
  resolveWiiGameId,
  updateRiiTag,
} from '@/lib/utils/riitagUtils';
import CONSOLE from '@/lib/constants/console';
import logger from '@/lib/logger';
import { tellProtaRPC, tellProtaRPCAlive } from '@/lib/utils/protarpc';
import { makeBanner } from '@/lib/riitag/banner';
import { getUserByRandKey } from '@/lib/utils/databaseUtils';

const limiter = rateLimit({
  interval: ENV.IS_DEV ? 1 : 60_000, // 60 Seconds
  uniqueTokenPerInterval: 500, // Max 500 users per second
});

const aliveLimiter = rateLimit({
  interval: 60_000,
  uniqueTokenPerInterval: 500,
});

/* The Wii Menu only knows the channel it started. When that is a USB loader, such as UNEO of
 * USB Loader GX, it is not a game, and the loader has reported the game itself. What Nintendo
 * released starts with one of these letters. ProTag Wii 1.3 already skips the others.
 */
const isLoaderChannel = (game) => /^[^cefhjl-np-swx]...$/i.test(game);

/* Endpoint example:
 * /wii?key=dev&game=RSBP01
 * From a Wii, after playing (seconds since the start): /wii?key=dev&game=RSBP01&started=1800
 * From a Wii game on a Wii U with ProtaRPC, every 30 seconds: /wii?alive=<ID of ProtaRPC's plugin>
 * From homebrew or the Wii Menu there, with its folder or title ID: &app=usbloader_gx or &app=@00000002
 * From a game in Wii mode there, with the ID of a disc or channel: &id=RSBP01 or &id=NALP
 */
async function passOnAlive({ alive, app, id }, response) {
  if (
    !/^[\da-f]{32}$/.test(alive) ||
    (app !== undefined && !/^(?:\?|@?[\w.-]{1,40})$/.test(app)) ||
    (id !== undefined && !/^[\dA-Z]{4}(?:[\dA-Z]{2})?$/.test(id))
  ) {
    return response
      .status(HTTP_CODE.BAD_REQUEST)
      .json({ error: 'Invalid data' });
  }

  try {
    // Every half minute, and at once when another app starts
    await aliveLimiter.check(response, 12, alive);
  } catch {
    return response
      .status(HTTP_CODE.TOO_MANY_REQUESTS)
      .json({ error: 'Rate limit exceeded' });
  }

  tellProtaRPCAlive(alive, app, id);
  return response.status(HTTP_CODE.OK).send();
}

async function addWiiGame(request, response) {
  const { alive, key, started } = request.query;
  let { game } = request.query;

  if (alive !== undefined) {
    return passOnAlive(request.query, response);
  }

  if (
    isBlank(key) ||
    isBlank(game) ||
    !/^[\da-z]{4,6}$/i.test(game) ||
    (started !== undefined &&
      (!/^\d{1,9}$/.test(started) || isLoaderChannel(game)))
  ) {
    return response
      .status(HTTP_CODE.BAD_REQUEST)
      .json({ error: 'Invalid data' });
  }

  try {
    await limiter.check(response, 3, key);
  } catch {
    return response
      .status(HTTP_CODE.TOO_MANY_REQUESTS)
      .json({ error: 'Rate limit exceeded' });
  }

  const user = await getUserByRandKey(key);

  if (!user) {
    return response.status(HTTP_CODE.UNAUTHORIZED).send({
      error: 'Invalid key.',
    });
  }

  game = await resolveWiiGameId(game);
  const gameName = await getWiiGameName(game);
  logger.info({ game, gameName }, 'Wii update request');

  // With "started" the player has just finished. Don't let the Wii wait for this.
  tellProtaRPC(user, game, gameName, started === undefined);

  try {
    if (
      started !== undefined &&
      (await isAlreadyAdded(user, game, CONSOLE.WII, Number(started)))
    ) {
      return response.status(HTTP_CODE.OK).send();
    }

    const updatedUser = await updateRiiTag(user, game, gameName, CONSOLE.WII);
    makeBanner(updatedUser);
  } catch (error) {
    logger.error(error);
    return response
      .status(HTTP_CODE.INTERNAL_SERVER_ERROR)
      .json({ error: 'Error updating Protag' });
  }

  return response.status(HTTP_CODE.OK).send();
}

const handler = nc().get(addWiiGame);

export default handler;
