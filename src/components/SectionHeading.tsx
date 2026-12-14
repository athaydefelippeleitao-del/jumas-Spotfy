import React from 'react';
import { Crown } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function SectionHeading({ title, action }: { title: string; action?: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="jumas-heading">
      <div className="jumas-titles">
        <span><Crown size={17} strokeWidth={1.6} aria-hidden />{t('library.title')}</span>
        <h1>{title}</h1>
      </div>
      {action && <div className="jumas-action">{action}</div>}
    </div>
  );
}
