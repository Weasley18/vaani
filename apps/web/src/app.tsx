import { useQuery } from '@tanstack/react-query';
import { Direction } from 'radix-ui';
import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { Toaster } from 'sonner';
import { Shell } from './components/shell.tsx';
import { Button } from './components/ui/button.tsx';
import { Notice } from './components/notice.tsx';
import { isRightToLeft, t, useLanguage } from './i18n/index.ts';
import { ConfigContext } from './lib/config.ts';
import { api } from './lib/api.ts';
import { HistoryPage } from './pages/history.tsx';
import { NotFoundPage } from './pages/not-found.tsx';
import { StudioPage } from './pages/studio.tsx';

const EditorPage = lazy(() => import('./pages/editor.tsx'));
const PerformancePage = lazy(() => import('./pages/performance.tsx'));

export function App() {
  const { shown } = useLanguage();
  const config = useQuery({ queryKey: ['config'], queryFn: api.signIn, staleTime: 60_000 });

  if (config.isPending) return <div className="h-dvh bg-frame" />;
  if (!config.data) {
    return (
      <main className="mx-auto max-w-lg px-5 py-24">
        <Notice title={t('common.loadFailed')} tone="problem">
          <p>{config.error?.message}</p>
          <Button className="mt-3" onClick={() => config.refetch()}>
            {t('common.tryAgain')}
          </Button>
        </Notice>
      </main>
    );
  }
  return (
    <Direction.Provider dir={isRightToLeft(shown) ? 'rtl' : 'ltr'}>
      <ConfigContext value={config.data}>
        <BrowserRouter>
          <Shell>
            <Suspense>
              <Routes>
                <Route index element={<StudioPage />} />
                <Route path="history" element={<HistoryPage />} />
                <Route path="transcripts/:id" element={<EditorPage />} />
                <Route path="performance" element={<PerformancePage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </Shell>
        </BrowserRouter>
        <Toaster
          position="bottom-right"
          toastOptions={{ className: '!rounded-xl !border-0 !bg-frame !font-sans !text-[15px] !text-[#eef3ee] !shadow-lg' }}
        />
      </ConfigContext>
    </Direction.Provider>
  );
}
