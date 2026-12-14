import { useSyncExternalStore } from 'react';

type Choice = { outcome: 'accepted' | 'dismissed' };
type InstallEvent = Event & {
  prompt: () => Promise<Choice | void>;
  userChoice: Promise<Choice>;
};

const device = navigator as Navigator & {
  standalone?: boolean;
  install?: () => Promise<unknown>;
};
const standalone = matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay), (display-mode: minimal-ui)');
// O atalho do Windows já abre o app e inicia seu próprio servidor.
const desktopLauncher = location.origin === 'http://127.0.0.1:43471';
let invitation: InstallEvent | undefined;
let installed = false;
let pending = false;
const changes = new EventTarget();
const notify = () => changes.dispatchEvent(new Event('change'));

function subscribe(callback: () => void) {
  changes.addEventListener('change', callback);
  return () => changes.removeEventListener('change', callback);
}

function state() {
  if (desktopLauncher || installed || standalone.matches || device.standalone) return 'installed';
  if (pending) return 'busy';
  return invitation || typeof device.install === 'function' ? 'ready' : 'menu';
}

// O convite pode chegar durante a abertura, antes de o botão ser montado.
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  invitation = event as InstallEvent;
  installed = false;
  notify();
});
window.addEventListener('appinstalled', () => {
  installed = true;
  invitation = undefined;
  notify();
});
standalone.addEventListener?.('change', notify);

export function useInstall() {
  return useSyncExternalStore(subscribe, state);
}

// Retorna true quando o navegador precisa de instruções pelo menu.
export async function requestInstall(): Promise<boolean> {
  if (state() === 'installed' || pending) return false;
  const prompt = invitation;
  if (!prompt && !device.install) return true;

  // Cada convite só permite uma chamada, feita dentro do clique do usuário.
  invitation = undefined;
  pending = true;
  notify();
  try {
    if (prompt) {
      const choice = await prompt.prompt() || await prompt.userChoice;
      if (choice?.outcome === 'accepted') installed = true;
    } else {
      await device.install!();
      installed = true;
    }
    return false;
  } catch (error) {
    return !(error instanceof DOMException && error.name === 'AbortError');
  } finally {
    pending = false;
    notify();
  }
}
