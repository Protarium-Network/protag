import HTTP_CODE from '@/lib/constants/httpStatusCodes';
import { ncWithSession } from '@/lib/routing';
import ENV from '@/lib/constants/environmentVariables';
import logger from '@/lib/logger';
import { getRandKeyByUsername } from '@/lib/utils/databaseUtils';
import { createWiiZip } from '@/lib/utils/wiiFiles';

async function wiiFiles(request, response) {
  const username = request.session?.username;

  if (!username) {
    return response.redirect(ENV.BASE_URL);
  }

  try {
    const user = await getRandKeyByUsername(username);

    response.setHeader('Content-Type', 'application/zip');
    response.setHeader(
      'Content-Disposition',
      'attachment; filename="protag-wii.zip"'
    );
    // The player's key is in it, so not setFileHeaders: that lets a CDN keep it
    response.setHeader('Cache-Control', 'private, no-store');
    return response.status(HTTP_CODE.OK).send(createWiiZip(user.randkey));
  } catch (error) {
    logger.error(error);
    return response.status(HTTP_CODE.INTERNAL_SERVER_ERROR).send();
  }
}

const handler = ncWithSession().get(wiiFiles);

export default handler;
