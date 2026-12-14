import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Crown } from 'lucide-react';

const portrait = '/mae-rainha.jpg';

export function LoadingScreen() {
  const { t } = useTranslation();
  const [image, setImage] = useState(portrait);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/settings/loading-image', { signal: controller.signal })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data?.url && !controller.signal.aborted) setImage(data.url);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  return (
    <main className="opening" role="status" aria-live="polite">
      <div className="opening-inner">
        <div className="medallion">
          <Crown aria-hidden size={32} strokeWidth={1.45} />
          <img src={image} alt="Mater Ter Admirabilis" referrerPolicy="no-referrer"
            onError={() => setImage(portrait)} />
        </div>
        <h1>{t('library.title')}</h1>
        <p>{t('library.identity')}</p>
        <div className="opening-progress" aria-hidden="true" />
        <span className="sr-only">{t('library.opening')}</span>
      </div>
    </main>
  );
}
