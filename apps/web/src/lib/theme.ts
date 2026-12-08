import { useState } from 'react';

const root = document.documentElement;

/** The initial class is set by public/theme.js before first paint. */
export function useTheme() {
  const [dark, setDark] = useState(() => root.classList.contains('dark'));
  const toggle = () => {
    root.classList.toggle('dark', !dark);
    localStorage.setItem('vaani-theme', dark ? 'light' : 'dark');
    setDark(!dark);
  };
  return { dark, toggle };
}
