import path from 'node:path';
import Canvas from 'canvas';
import CONSOLE from '@/lib/constants/console';
import COVER_TYPE from '@/lib/constants/coverType';
import { CACHE, PUBLIC } from '@/lib/constants/filePaths';
import { exists, saveFile } from '@/lib/utils/fileUtils';

// GameTDB has no Switch 2 covers. These are drawn in the same sizes as its Switch ones,
// from the box art or, for games without a box, from the eShop icon.

// Where the art goes in public/img/switch2/case.png and cart.png
const CASE_ART = { x: 2, y: 13, width: 283, height: 460 };
const CART_ART = { x: 15, y: 15, width: 210, height: 291 };
const COVER = { width: 160, height: 260 };
const HEADER_RATIO = 118 / 564;

// Fills the area without stretching the image
function drawFilled(context, image, x, y, width, height) {
  const scale = Math.max(width / image.width, height / image.height);
  const cutWidth = width / scale;
  const cutHeight = height / scale;
  context.drawImage(
    image,
    (image.width - cutWidth) / 2,
    (image.height - cutHeight) / 2,
    cutWidth,
    cutHeight,
    x,
    y,
    width,
    height
  );
}

async function loadAsset(name) {
  return Canvas.loadImage(path.resolve(PUBLIC.SWITCH2, name));
}

async function drawIconFront(context, icon, { x, y, width, height }) {
  const headerHeight = Math.round(width * HEADER_RATIO);
  const artHeight = height - headerHeight;

  // Blurred background: made tiny and enlarged again
  const tiny = Canvas.createCanvas(8, 8);
  tiny.getContext('2d').drawImage(icon, 0, 0, 8, 8);
  drawFilled(context, tiny, x, y + headerHeight, width, artHeight);

  const size = Math.min(width, artHeight);
  context.drawImage(
    icon,
    x + (width - size) / 2,
    y + headerHeight + (artHeight - size) / 2,
    size,
    size
  );
  context.drawImage(await loadAsset('header.png'), x, y, width, headerHeight);
}

async function drawFront(context, game, image, area) {
  if (game.box) {
    // From the top, where the console's name is. A cartridge is less tall than a box.
    const cutHeight = Math.min(
      image.height,
      (image.width * area.height) / area.width
    );
    context.drawImage(
      image,
      0,
      0,
      image.width,
      cutHeight,
      area.x,
      area.y,
      area.width,
      area.height
    );
  } else {
    await drawIconFront(context, image, area);
  }
}

async function downloadArt(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) {
    throw new Error(
      `Image download failed, got HTTP error ${response.status}: ${url}`
    );
  }
  return Canvas.loadImage(Buffer.from(await response.arrayBuffer()));
}

export async function getSwitch2Cover(coverType, gameId, game) {
  const isFlat = coverType === COVER_TYPE.COVER;
  const filepath = path.resolve(
    CACHE.COVER,
    CONSOLE.SWITCH,
    coverType,
    'switch2',
    `${gameId}.${isFlat ? 'jpg' : 'png'}`
  );
  if (await exists(filepath)) {
    return filepath;
  }

  const image = await downloadArt(game.box ?? game.icon);

  if (isFlat) {
    const canvas = Canvas.createCanvas(COVER.width, COVER.height);
    await drawFront(canvas.getContext('2d'), game, image, { x: 0, y: 0, ...COVER });
    await saveFile(filepath, canvas.toBuffer('image/jpeg', { quality: 0.9 }));
    return filepath;
  }

  const isCart = coverType === COVER_TYPE.CART;
  const shell = await loadAsset(isCart ? 'cart.png' : 'case.png');
  const canvas = Canvas.createCanvas(shell.width, shell.height);
  const context = canvas.getContext('2d');
  await drawFront(context, game, image, isCart ? CART_ART : CASE_ART);
  context.drawImage(shell, 0, 0);
  await saveFile(filepath, canvas.toBuffer('image/png'));
  return filepath;
}
