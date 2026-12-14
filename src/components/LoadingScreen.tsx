import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Crown } from 'lucide-react';

const portrait = '/mae-rainha.jpg';

export function useOpeningImage() {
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

  return image;
}

export function OpeningBrand({ image, title }: { image: string; title?: string }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="medallion">
        <Crown aria-hidden size={32} strokeWidth={1.45} />
        <img src={image} alt="Mater Ter Admirabilis" referrerPolicy="no-referrer"
          onError={event => {
            if (event.currentTarget.getAttribute('src') !== portrait) event.currentTarget.src = portrait;
          }} />
      </div>
      <h1>{title ?? t('library.title')}</h1>
      <p>{t('library.identity')}</p>
    </>
  );
}

export function LoadingScreen({ image }: { image: string }) {
  const { t } = useTranslation();
  return (
    <main className="opening" role="status" aria-live="polite">
      <div className="opening-inner">
        <OpeningBrand image={image} />
        <div className="opening-progress" aria-hidden="true" />
        <span className="sr-only">{t('library.opening')}</span>
      </div>
    </main>
  );
}
