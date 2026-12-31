// node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectGame } from './protag-games.js';

const image = (titleId) => ({
  largeImage: `mp:external/abc/https/3ds-presence.top/imgs/${titleId}/icon.png`,
});
const azahar = (state) => ({ name: 'Azahar Emulator', applicationId: '1345366770436800533', state });

test('3DS Presence', () => {
  const activity = { name: 'MARIO KART 7', details: 'In Menu', state: 'Total playtime: 65h 27m' };
  assert.deepEqual(detectGame({ ...activity, assets: image('0004000000030700') }), {
    platform: '3DS', path: '3ds', game: 'MARIO KART 7', params: { gameName: 'MARIO KART 7' },
  });
  assert.equal(detectGame({ name: 'Home Menu', assets: image('0004003000009802') }), null);
  assert.equal(detectGame(activity), null);
});

test('Azahar', () => {
  assert.equal(detectGame(azahar('Playing: MARIO KART 7')).params.gameName, 'MARIO KART 7');
  assert.equal(detectGame(azahar('Playing: The Legend of Zelda\nOcarina of Time 3D')).game, 'The Legend of Zelda Ocarina of Time 3D');
  assert.equal(detectGame(azahar('MARIO KART 7')).path, '3ds');
  for (const state of [null, '', 'Playing: ']) assert.equal(detectGame(azahar(state)), null);
});

test('others as before', () => {
  assert.equal(detectGame({ name: 'Foo (3DS)' }).game, 'Foo');
  assert.equal(detectGame({ name: 'Nintendo 3DS', details: 'Bar' }).game, 'Bar');
  assert.equal(detectGame({ name: 'citra', state: 'Baz' }).game, 'Baz');
  assert.equal(detectGame({ name: 'Nintendo Switch', details: 'Playing Zelda' }).path, 'switch');
});
