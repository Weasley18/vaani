import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-16">
      <h1 className="text-xl font-semibold tracking-tight">There is nothing at this address</h1>
      <p className="mt-1 text-muted">
        The transcript may have been deleted.{' '}
        <Link to="/history" className="text-action underline underline-offset-2">
          See all transcripts
        </Link>
      </p>
    </div>
  );
}
