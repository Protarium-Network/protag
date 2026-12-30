import { Container, Nav, Navbar } from 'react-bootstrap';
import Link from 'next/link';
import { useRouter } from 'next/router';
import UserMenu from '@/components/shared/UserMenu';

function AppNavbar() {
  const router = useRouter();

  return (
    <Navbar
      className={`bg-brand ${router.pathname === '/' ? '' : 'mb-4'}`}
      collapseOnSelect
      expand="lg"
      bg=""
      variant="dark"
    >
      <Container>
        <Link href="/" passHref>
          <Navbar.Brand as="span" className="fw-bold">
            <img alt="" className="me-2" height={36} src="/logo.png" />
            Protag
          </Navbar.Brand>
        </Link>
        <Navbar.Toggle aria-controls="navbar" />
        <Navbar.Collapse id="navbar">
          <Nav className="me-auto">
            <Link href="/" passHref legacyBehavior>
              <Nav.Link active={router.pathname === '/'}>Home</Nav.Link>
            </Link>
            <Link href="/game-leaderboard" passHref legacyBehavior>
              <Nav.Link active={router.pathname === '/game-leaderboard'}>
                Leaderboard
              </Nav.Link>
            </Link>
          </Nav>
          <Nav className="ms-auto">
            <UserMenu />
          </Nav>
        </Navbar.Collapse>
      </Container>
    </Navbar>
  );
}

export default AppNavbar;
