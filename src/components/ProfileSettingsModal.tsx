import React, { useEffect, useId, useRef, useState } from 'react';
import { Globe, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ProfilePanel } from './ProfileView';

interface ProfileSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenUserManagement: () => void;
  onOpenCategoryManagement: () => void;
  onOpenArtistManagement: () => void;
  onOpenAddSongbook: () => void;
}

interface DialogProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  busy?: boolean;
  compact?: boolean;
}

export function SettingsDialog({ title, onClose, children, busy, compact }: DialogProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={ref} className={compact ? 'profile-dialog profile-compact' : 'profile-dialog'}
      aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={event => { if (!busy && event.target === event.currentTarget) onClose(); }}>
      <header>
        <h2 id={heading}>{title}</h2>
        <button type="button" aria-label={t('users.close')} className="icon-button" onClick={onClose} disabled={busy}>
          <X size={20} aria-hidden />
        </button>
      </header>
      <div className="profile-dialog-body">{children}</div>
    </dialog>
  );
}

export function ProfileSettingsModal({ isOpen, onClose, ...actions }: ProfileSettingsModalProps) {
  const { t, i18n } = useTranslation();
  const [pending, setPending] = useState('');
  const languages = [
    { code: 'pt', label: 'Português' },
    { code: 'es', label: 'Español' },
  ];

  if (!isOpen) return null;
  function close() {
    setPending('');
    onClose();
  }

  return (
    <SettingsDialog title={t('profile.title')} onClose={close}>
      <section className="profile-language">
        <h3><Globe size={17} aria-hidden />{t('profile.language')}</h3>
        {languages.map(language => (
          <button key={language.code} className="profile-alternative" type="button"
            aria-pressed={i18n.resolvedLanguage === language.code} lang={language.code}
            onClick={() => { if (i18n.resolvedLanguage !== language.code) setPending(language.code); }}>
            {language.label}
          </button>
        ))}
      </section>
      <ProfilePanel {...actions} onClose={close} />
      {pending && (
        <SettingsDialog compact title={t('profile.changeLanguageConfirm')} onClose={() => setPending('')}>
          <p>{t('profile.changeLanguageDescription', { language: languages.find(item => item.code === pending)?.label })}</p>
          <div className="profile-save">
            <button type="button" className="profile-alternative" onClick={() => setPending('')}>{t('common.cancel')}</button>
            <button type="button" className="jumas-primary"
              onClick={() => { void i18n.changeLanguage(pending); setPending(''); }}>{t('common.confirm')}</button>
          </div>
        </SettingsDialog>
      )}
    </SettingsDialog>
  );
}
