import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import logger from '@/lib/logger';

export const exists = async (filename) =>
  !!(await fs.promises.stat(filename).catch(() => null));

export async function saveFile(filepath, file) {
  logger.info(`Saving file to ${filepath}`);
  if (!(await exists(filepath))) {
    await fs.promises.mkdir(path.dirname(filepath), { recursive: true });
  }

  // Written next to it and then renamed, so nobody reads half a file
  const temporary = `${filepath}.${randomUUID()}.tmp`;
  try {
    await fs.promises.writeFile(temporary, file);
    await fs.promises.rename(temporary, filepath);
    logger.info('File saved successfully');
  } catch (error) {
    await fs.promises.rm(temporary, { force: true });
    logger.error(error, 'Error saving the file');
  }
}
