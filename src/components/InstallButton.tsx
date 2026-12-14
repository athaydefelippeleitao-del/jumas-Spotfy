import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Download, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { requestInstall, useInstall } from '../hooks/useInstall';

function guideForDevice() {
  const { userAgent, maxTouchPoints } = navigator;
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(userAgent)) return 'android';
  if (/Edg\//.test(userAgent)) return 'edge';
  if (/Macintosh/.test(userAgent) && !/Chrome\//.test(userAgent)) return 'mac';
  return 'chrome';
}

function Guide({ close, prompt }: { close: () => void; prompt?: () => void }) {
  const { t } = useTranslation();
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const platform = guideForDevice();
  // Compartilhe apenas a raiz, nunca parâmetros de conta ou recuperação.
  const url = new URL('/', location.origin).href;

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setManual(true);
    }
  }

  return createPortal(
    <dialog className="install-guide" ref={dialog} aria-labelledby={title} onCancel={close}
      onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div className="install-body">
        <div className="install-heading">
          <img src="/jumas-192.png" width="50" height="50" alt="" />
          <h2 id={title}>{t('install.title')}</h2>
          <button type="button" aria-label={t('install.close')} onClick={close}><X size={21} /></button>
        </div>
        <ol>
          {[1, 2, 3].map(step => (
            <li key={step}><span aria-hidden>{step}</span>{t(`install.${platform}${step}`)}</li>
          ))}
        </ol>
        <p>{t('install.already')}</p>
        {manual ? (
          <input readOnly aria-label={t('install.copy')} value={url}
            onFocus={e => e.target.select()} onClick={e => e.currentTarget.select()} />
        ) : (
          <button type="button" className="install-copy" onClick={copy} aria-live="polite">
            {copied ? <Check size={17} /> : <Copy size={17} />}
            {t(copied ? 'install.copied' : 'install.copy')}
          </button>
        )}
        {prompt && <button type="button" className="jumas-primary" onClick={prompt}>
          <Download size={17} />{t('install.button')}
        </button>}
      </div>
    </dialog>,
    document.body,
  );
}

export function InstallButton() {
  const { t } = useTranslation();
  const status = useInstall();
  const [guide, setGuide] = useState(false);

  if (status === 'installed') return null;
  const install = async () => {
    const showHelp = await requestInstall();
    setGuide(showHelp);
  };
  return (
    <>
      <button className="install-button" type="button" onClick={install}
        aria-label={t('install.button')} disabled={status === 'busy'}>
        <Download size={17} strokeWidth={2} aria-hidden />
        <span>{t('install.button')}</span>
        <span className="install-short">{t('install.short')}</span>
      </button>
      {guide && <Guide close={() => setGuide(false)} prompt={status === 'ready' ? install : undefined} />}
    </>
  );
}
