import { createHmac, timingSafeEqual } from 'node:crypto';
import prisma from '@/lib/db';

export async function getRandKeyByUsername(username) {
  return prisma.user.findUnique({
    where: {
      username,
    },
    select: {
      randkey: true,
    },
  });
}

export async function getUserByUsername(username) {
  return prisma.user.findUnique({
    where: {
      username,
    },
  });
}

// The Discord bot never sees player keys. It sends "bot.<Discord ID>.<HMAC of the ID>",
// signed with BOT_SECRET, wherever a console would send the player's key.
function getBotDiscordId(key) {
  const secret = process.env.BOT_SECRET;
  const [, id, signature] = /^bot\.(\d{1,20})\.([\da-f]{64})$/.exec(key) ?? [];
  if (!secret || !id) {
    return null;
  }
  const expected = createHmac('sha256', secret).update(id).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex')) ? id : null;
}

export async function getUserByRandKey(randkey) {
  if (typeof randkey === 'string' && randkey.startsWith('bot.')) {
    const discordId = getBotDiscordId(randkey);
    return (
      discordId &&
      prisma.user.findFirst({
        where: {
          accounts: {
            some: { provider_id: 'discord', provider_account_id: discordId },
          },
        },
      })
    );
  }

  return prisma.user.findUnique({
    where: {
      randkey,
    },
  });
}

export async function userIsAdmin(username) {
  const user = await prisma.user.findFirst({
    where: {
      username,
    },
    select: {
      role: true,
    },
  });

  return user.role === 'admin';
}
