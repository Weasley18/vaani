import type { AppConfig } from '@vaani/shared';
import { createContext, use } from 'react';

export const ConfigContext = createContext<AppConfig | null>(null);

export function useConfig() {
  const config = use(ConfigContext);
  if (!config) throw new Error('useConfig must be used inside ConfigContext');
  return config;
}
