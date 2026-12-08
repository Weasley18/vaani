import '@fontsource-variable/anek-latin/wght.css';
import '@fontsource-variable/anek-devanagari/wght.css';
import '@fontsource/tiro-devanagari-hindi/latin-400.css';
import '@fontsource/tiro-devanagari-hindi/latin-ext-400.css';
import '@fontsource/tiro-devanagari-hindi/devanagari-400.css';
import './styles/index.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app.tsx';
import { ApiError } from './lib/api.ts';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      // Asking again does not change the answer to a 4xx.
      retry: (failures, error) => failures < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
