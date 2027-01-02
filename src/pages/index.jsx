import {
  Accordion,
  Button,
  Col,
  Container,
  Row,
  Tab,
  Tabs,
} from 'react-bootstrap';
import { useRouter } from 'next/router';
import { toast } from 'react-toastify';
import { useEffect } from 'react';
import PropTypes from 'prop-types';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faDiscord } from '@fortawesome/free-brands-svg-icons';
import { faPen } from '@fortawesome/free-solid-svg-icons';
import Link from 'next/link';
import { NextSeo } from 'next-seo';
import safeJsonStringify from 'safe-json-stringify';
import useInfo from '@/lib/swr-hooks/useInfo';
import prisma from '@/lib/db';
import ENV from '@/lib/constants/environmentVariables';
import RiiTagCarousel from '@/components/index/RiiTagCarousel';

export async function getServerSideProps() {
  const userCount = await prisma.user.count();
  const { _sum: sum } = await prisma.user.aggregate({ _sum: { coins: true } });
  const randomUsers = await prisma.$queryRaw`
      SELECT user.username, user.name_on_riitag, user.updated_at
      FROM user
      ORDER BY user.coins > 0 DESC, RAND()
      LIMIT 5
  `;

  return {
    props: {
      userCount,
      playCount: sum.coins ?? 0,
      randomUsers: JSON.parse(safeJsonStringify(randomUsers)),
    },
  };
}

function Hero({ user }) {
  if (user?.username) {
    return (
      <>
        <img
          className="hero-tag"
          src={`/${user.username}/tag.max.png`}
          alt="Your Protag"
          width={1200}
          height={450}
          style={{ height: 'auto' }}
        />
        <div>
          <h1>Your Protag</h1>
          <p className="lead mt-3">
            It updates by itself every time you start a game.
          </p>
          <Link href="/edit" className="btn btn-white btn-lg mt-2">
            <FontAwesomeIcon className="me-2" icon={faPen} />
            Edit Protag
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
      <img className="hero-logo" src="/logo.png" alt="Protarium Network" />
      <div>
        <h1>Protag</h1>
        <p className="lead mt-3">
          Your gamertag, with the games you really play. Wii, Wii U, 3DS, Switch
          and emulators.
        </p>
        <form method="POST" action="/api/auth/login/discord">
          <Button variant="white" size="lg" type="submit" className="mt-2">
            <FontAwesomeIcon className="me-2" icon={faDiscord} />
            Continue with Discord
          </Button>
        </form>
        <small className="d-block mt-3">
          By signing in you agree to our{' '}
          <Link href="/privacy-policy">Privacy Policy</Link> and{' '}
          <Link href="/tos">Terms of Service</Link>.
        </small>
      </div>
    </>
  );
}

Hero.propTypes = { user: PropTypes.object };
Hero.defaultProps = { user: null };

const KEY_LINK = <Link href="/account">account page</Link>;

function IndexPage({ userCount, playCount, randomUsers }) {
  const router = useRouter();
  const { user } = useInfo();

  useEffect(() => {
    if (router.query.error) {
      window.history.replaceState(null, null, '/');
      toast.error(
        'There was an error while logging you in. Please try again later.'
      );
    }
  }, [router.query.error]);

  return (
    <>
      <NextSeo />
      <div className="hero bg-brand">
        <Container className="d-flex flex-column flex-md-row align-items-center gap-5 py-5 text-center text-md-start">
          <Hero user={user} />
        </Container>
      </div>

      <Container className="py-5">
        <Row className="g-5">
          <Col md={6}>
            <h2 className="h3 mb-3">Set it up</h2>
            <Tabs variant="pills" defaultActiveKey="wiiu" className="mb-3">
              <Tab eventKey="wiiu" title="Wii U">
                <ol className="steps">
                  <li>
                    Put <strong>ProTagU.wps</strong> in{' '}
                    <code>wiiu/environments/aroma/plugins</code> on your SD card.
                  </li>
                  <li>Copy your key from your {KEY_LINK}.</li>
                  <li>
                    Paste it into a text file named <code>wiiu/protag.txt</code> on
                    the SD card.
                  </li>
                  <li>Play. Your tag changes when you close the game.</li>
                </ol>
              </Tab>
              <Tab eventKey="wii" title="Wii">
                <p>
                  Download your Wii files from your {KEY_LINK} and extract them
                  to the SD card. Then do the part for the way you play. On a
                  Wii U in Wii mode it works the same.
                </p>
                <p>
                  <strong>Discs and channels from the Wii Menu:</strong> you
                  need{' '}
                  <a href="https://wii.hacks.guide/priiloader">Priiloader</a>{' '}
                  0.10 or newer. It opens by itself after you install it, and
                  later when you hold Reset while the Wii starts. Open
                  Load/Install File, select ProTag Wii and press A. In Settings,
                  set Return to to Installed File and leave Autoboot on System
                  Menu. Your tag changes when you go back to the Wii Menu.
                </p>
                <p>
                  <strong>RiftWii:</strong> nothing to set, for discs, USB, SD
                  and channels. Leave Settings, Online, Downloads on.
                </p>
                <p>
                  <strong>USB Loader GX:</strong> turn on Wiinnertag in
                  Settings, Features.
                </p>
                <p>
                  <strong>WiiFlow:</strong> set these lines in{' '}
                  <code>apps/wiiflow/wiiflow_lite.ini</code>, with the key from
                  your {KEY_LINK}:
                </p>
                <p>
                  <code>
                    [GAMERCARD]
                    <br />
                    gamercards_enable=yes
                    <br />
                    gamercards=wiinnertag
                    <br />
                    wiinnertag_url={ENV.BASE_URL.replace('https:', 'http:')}
                    /wii?game={'{ID6}'}&amp;key=
                    {'{KEY}'}
                    <br />
                    wiinnertag_key=your key
                  </code>
                </p>
                <p>
                  Wii and GameCube games on the Wii U Menu use the Wii U plugin.
                </p>
              </Tab>
              <Tab eventKey="discord" title="3DS, Switch, emulators">
                <ol className="steps">
                  <li>Sign in here with Discord.</li>
                  <li>
                    Join the{' '}
                    <a href="https://discord.gg/jpqhx3hscS">
                      Protarium Discord server
                    </a>
                    .
                  </li>
                  <li>
                    Show your game on your Discord profile:
                    <ul>
                      <li>
                        <strong>3DS:</strong>{' '}
                        <a href="https://3ds-presence.top">3DS Presence</a> or
                        3DS-RPC.
                      </li>
                      <li>
                        <strong>Switch and Switch 2:</strong>{' '}
                        <a href="https://reefpresence.app">Reef</a> or{' '}
                        <a href="https://github.com/samuelthomas2774/nxapi">
                          nxapi
                        </a>
                        .
                      </li>
                      <li>
                        <strong>Modded Switch:</strong>{' '}
                        <a href="https://github.com/llsc12/SwitchRPC">
                          SwitchRPC
                        </a>
                        .
                      </li>
                      <li>
                        <strong>Emulators:</strong> Azahar, Citra, Dolphin, Cemu
                        and the Switch emulators have a setting for it.
                      </li>
                    </ul>
                  </li>
                  <li>
                    Our bot sees the game on your profile and updates your tag.
                  </li>
                </ol>
              </Tab>
            </Tabs>
          </Col>

          <Col md={6}>
            <h2 className="h3 mb-3">Questions</h2>
            <Accordion>
              <Accordion.Item eventKey="what">
                <Accordion.Header as="h3">What is Protag?</Accordion.Header>
                <Accordion.Body>
                  An image that shows the covers of the last games you played.
                  Put it in a forum signature, on a website or in Discord. The
                  link stays the same and the image changes by itself.
                </Accordion.Body>
              </Accordion.Item>
              <Accordion.Item eventKey="edit">
                <Accordion.Header as="h3">
                  Can I change how it looks?
                </Accordion.Header>
                <Accordion.Body>
                  Yes. Pick the background, overlay, font, coin and flag, or
                  upload your own background. You can add your Mii too.
                </Accordion.Body>
              </Accordion.Item>
              <Accordion.Item eventKey="key">
                <Accordion.Header as="h3">
                  Why must I keep my key secret?
                </Accordion.Header>
                <Accordion.Body>
                  Anyone with your key can add games to your tag. If someone got
                  it, reset it on your {KEY_LINK}.
                </Accordion.Body>
              </Accordion.Item>
              <Accordion.Item eventKey="covers">
                <Accordion.Header as="h3">
                  Where do the covers come from?
                </Accordion.Header>
                <Accordion.Body>
                  From <a href="https://www.gametdb.com/">GameTDB</a>. A few
                  games have no cover there, so they do not show on your tag.
                </Accordion.Body>
              </Accordion.Item>
            </Accordion>
          </Col>
        </Row>

        {randomUsers.length > 0 && (
          <section className="mt-5 text-center">
            <h2 className="h3">
              {userCount} {userCount === 1 ? 'player' : 'players'}, {playCount}{' '}
              {playCount === 1 ? 'game' : 'games'} started
            </h2>
            <RiiTagCarousel randomUsers={randomUsers} />
          </section>
        )}
      </Container>
    </>
  );
}

IndexPage.propTypes = {
  userCount: PropTypes.number.isRequired,
  playCount: PropTypes.number.isRequired,
  randomUsers: PropTypes.arrayOf(PropTypes.object).isRequired,
};

export default IndexPage;
