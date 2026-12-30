# Protag

The website and service behind [tag.protarium.online](https://tag.protarium.online): a gamertag image that shows the covers of the games you really play on Wii, Wii U, 3DS, Switch and emulators.

- Sign in with Discord, then pick the background, overlay, font, coin, flag and Mii.
- Consoles and USB loaders add games with a personal key.
- Game leaderboard, data export and account deletion.

The Wii U plugin is in [protag-u](https://github.com/Protarium-Network/protag-u).

## Run it

You need Docker and a Discord application with the redirect `<BASE_URL>/api/auth/login/discord`.

1. Copy `.env.example` to `.env` and fill it in. Use long random values for `IRON_SECRET`, `DB_PASSWORD` and `BOT_SECRET`.
2. Run `docker compose up -d --build`. The site listens on `127.0.0.1:3000` (change it with `PORT`).
3. Sign in, then make yourself admin in the database: `UPDATE user SET role='admin' WHERE username='<your Discord ID>';`
4. In Administration, update GameTDB to load the game names, and fill in the About, Terms and Privacy pages.

`BASE_URL` is built into the pages, so rebuild after changing it.

Put a reverse proxy with HTTPS in front. Wii and Wii U software sends games over plain HTTP, so do not redirect `/wii`, `/wiiu`, `/3ds` and `/switch` to HTTPS. Turn off access logs for them: the address contains the player's key.

The Wii channel download also needs [Sharpii](https://github.com/TheShadowEevee/Sharpii-NetCore) in the `PATH`. The Docker image does not include it.

## Adding games

| Address | Parameters |
| --- | --- |
| `/wii` | `key`, `game` (ID, such as `RMCP01`) |
| `/wiiu` | `key`, `game` (title ID), or `origin=Cemu` and `gameTID` (name) |
| `/3ds`, `/switch` | `key`, `gameName` |

A Discord bot can add games without knowing the players' keys. It sends `bot.<Discord ID>.<signature>` as the key, where the signature is the hex HMAC-SHA256 of the Discord ID with `BOT_SECRET`.

## Credits and licence

Protag is a modified version of [RiiTag-Next by t0g3pii](https://github.com/t0g3pii/RiiTag-Next), a fork of [RiiTag-Next by RiiConnect24](https://github.com/RiiConnect24/RiiTag-Next). Protarium changed it in December 2026: new design and name, Docker setup, bot access, and security and privacy fixes. The people who made RiiTag are on the site's Credits page.

Covers come from [GameTDB](https://www.gametdb.com/). This is a fan project, not affiliated with Nintendo.

AGPL-3.0, see `LICENSE`.
