import { useSyncExternalStore } from 'react';

function subscribe(update: () => void) {
  const observer = new MutationObserver(update);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
}

const dark = () => document.documentElement.classList.contains('dark');

export function setDark(enabled: boolean) {
  document.documentElement.classList.toggle('dark', enabled);
  try { localStorage.setItem('jumas-theme', enabled ? 'dark' : 'light'); } catch { /* navegação privada */ }
}

export function useTheme() {
  return useSyncExternalStore(subscribe, dark);
}
