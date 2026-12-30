import AdmZip from 'adm-zip';
import path from 'node:path';
import ENV from '@/lib/constants/environmentVariables';
import { DATA } from '@/lib/constants/filePaths';

// Wii software has no HTTPS, or an old one
export const createTagXML = (key) =>
  `<?xml version="1.0" encoding="UTF-8"?><Tag URL="${ENV.BASE_URL.replace(
    'https:',
    'http:'
  )}/wii?game={ID6}&amp;key={KEY}" Key="${key}"/>`;

// The folders where ProTag Wii, RiftWii and USB Loader GX look for the key
const TAG_FOLDERS = ['apps/protag', 'riftwii', 'apps/usbloader_gx'];

// Everything a Wii needs, to extract to the SD card
export function createWiiZip(key) {
  const zip = new AdmZip();
  ['boot.dol', 'meta.xml', 'icon.png'].forEach((file) =>
    zip.addLocalFile(path.resolve(DATA.WII, file), 'apps/protag')
  );
  const xml = Buffer.from(createTagXML(key));
  TAG_FOLDERS.forEach((folder) => zip.addFile(`${folder}/Wiinnertag.xml`, xml));
  return zip.toBuffer();
}
