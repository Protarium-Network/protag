import { Card } from 'react-bootstrap';
import ExportButton from '@/components/account/ExportButton';
import DeleteAccountButton from '@/components/account/DeleteAccountButton';
import RefreshTagButton from '@/components/account/RefreshTagButton';

export default function AccountCard() {
  return (
    <Card className="mb-3">
      <Card.Header className="h5">Protag Account</Card.Header>
      <Card.Body>
        <div className="d-flex gap-1 flex-column flex-sm-row">
          <RefreshTagButton />
          <ExportButton />
          <DeleteAccountButton />
        </div>
      </Card.Body>
    </Card>
  );
}
