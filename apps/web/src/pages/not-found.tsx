import { Link } from 'react-router';
import { t } from '@/i18n';

export function NotFoundPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-16">
      <h1 className="text-xl font-semibold tracking-tight">{t('notFound.title')}</h1>
      <p className="mt-1 text-muted">
        {t('notFound.about')}{' '}
        <Link to="/history" className="text-action underline underline-offset-2">
          {t('notFound.link')}
        </Link>
      </p>
    </div>
  );
}
