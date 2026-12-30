import { Container } from 'react-bootstrap';
import Link from 'next/link';
import ENV from '@/lib/constants/environmentVariables';

function AppFooter() {
  return (
    <footer className="site-footer mt-auto py-3">
      <Container className="d-flex flex-wrap justify-content-between gap-2">
        <span>
          Protag by Protarium Network. Based on{' '}
          <a href="https://github.com/RiiConnect24/RiiTag-Next">RiiTag</a> by
          RiiConnect24 and{' '}
          <a href="https://github.com/t0g3pii/RiiTag-Next">t0g3pii</a>.
        </span>
        {ENV.STAGING === 'true' && (
          <strong>This is a preview. Data may be deleted at any time.</strong>
        )}
        <span className="d-flex flex-wrap gap-3">
          <Link href="/credits">Credits</Link>
          <Link href="/about">About</Link>
          <Link href="/privacy-policy">Privacy Policy</Link>
          <Link href="/tos">Terms of Service</Link>
          <a href="https://github.com/Protarium-Network/protag">Source code</a>
        </span>
      </Container>
    </footer>
  );
}

export default AppFooter;
