import { useSyncExternalStore } from 'react';

type Choice = { outcome: 'accepted' | 'dismissed' };
type InstallEvent = Event & {
  prompt: () => Promise<Choice | void>;
  userChoice: Promise<Choice>;
};

const device = navigator as Navigator & {
  standalone?: boolean;
  install?: () => Promise<unknown>;
  userAgentData?: { brands?: { brand: string }[]; platform?: string };
};
const { userAgent, maxTouchPoints, userAgentData } = device;
const ios = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
const android = /Android/i.test(userAgent);
const desktopOpera = !ios && !android && (
  /\b(?:OPR|OPRGX|Opera)\b/i.test(userAgent) ||
  userAgentData?.brands?.some(({ brand }) => /Opera/i.test(brand)) ||
  'opr' in window
);

export function guideForDevice() {
  if (ios) return 'ios';
  if (android) return 'android';
  if (desktopOpera && (/Windows/i.test(userAgent) || userAgentData?.platform === 'Windows')) return 'operaWindows';
  if (/Edg\//.test(userAgent)) return 'edge';
  if (/Macintosh/.test(userAgent) && (desktopOpera || !/Chrome\//.test(userAgent))) return 'mac';
  return 'chrome';
}

const standalone = matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay), (display-mode: minimal-ui)');
// O atalho do Windows já abre o app e inicia seu próprio servidor.
const desktopLauncher = location.origin === 'http://127.0.0.1:43471';
let invitation: InstallEvent | undefined;
let installed = false;
let pending = false;
let installUnavailable = false;
const changes = new EventTarget();
const notify = () => changes.dispatchEvent(new Event('change'));

function subscribe(callback: () => void) {
  changes.addEventListener('change', callback);
  return () => changes.removeEventListener('change', callback);
}

function state() {
  if (desktopLauncher || installed || standalone.matches || device.standalone) return 'installed';
  // O Opera de computador pode expor a API sem abrir a janela de instalação.
  if (desktopOpera) return 'menu';
  if (pending) return 'busy';
  return invitation || (!installUnavailable && typeof device.install === 'function') ? 'ready' : 'menu';
}

// O convite pode chegar durante a abertura, antes de o botão ser montado.
window.addEventListener('beforeinstallprompt', event => {
  if (desktopOpera) return;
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

async function nativeChoice(prompt?: InstallEvent) {
  if (prompt) {
    const choice = await prompt.prompt() || await prompt.userChoice;
    return choice?.outcome;
  }
  await device.install!();
  return 'accepted' as const;
}

// Retorna true quando o navegador precisa de instruções pelo menu.
export async function requestInstall(): Promise<boolean> {
  const status = state();
  if (status !== 'ready') return status === 'menu';
  const prompt = invitation;

  // Cada convite só permite uma chamada, feita dentro do clique do usuário.
  invitation = undefined;
  pending = true;
  notify();
  let timer: number | undefined;
  try {
    // Limite a espera tanto pela abertura quanto pela resposta do navegador.
    const outcome = await Promise.race([
      nativeChoice(prompt),
      new Promise<'timeout'>(resolve => {
        timer = window.setTimeout(() => resolve('timeout'), ios || android ? 60000 : 8000);
      }),
    ]);
    if (outcome === 'timeout') {
      installUnavailable = true;
      return !installed;
    }
    if (outcome === 'accepted') installed = true;
    return false;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return false;
    if (!prompt) installUnavailable = true;
    return !installed;
  } finally {
    window.clearTimeout(timer);
    pending = false;
    notify();
  }
}
