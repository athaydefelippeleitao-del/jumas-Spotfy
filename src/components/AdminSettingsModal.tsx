import React, { useEffect, useRef, useState } from 'react';
import { Download, Loader2, Save, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PictureEditor } from './ProfileView';
import { SettingsDialog } from './ProfileSettingsModal';
import './profile.css';

interface AdminSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const defaultImage = '/mae-rainha.jpg';
const defaultIcon = '/logo.png';

async function readBackup(file: File) {
  let content: string;
  if (/\.zip$/i.test(file.name)) {
    const { default: JSZip } = await import('jszip');
    const archive = await JSZip.loadAsync(await file.arrayBuffer());
    const entry = archive.file(/(^|\/)data\.json$/i)[0];
    if (!entry) throw new Error();
    content = await entry.async('string');
  } else if (/\.json$/i.test(file.name)) {
    content = await file.text();
  } else {
    throw new Error();
  }
  const data = JSON.parse(content.replace(/^\uFEFF/, ''));
  if (!Array.isArray(data?.songs) || !Array.isArray(data?.songbooks)) throw new Error();
  return data;
}

export function AdminSettingsModal({ isOpen, onClose }: AdminSettingsModalProps) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState<'settings' | 'backup' | 'restore' | null>(null);
  const [loadingImage, setLoadingImage] = useState('');
  const [icon, setIcon] = useState('');
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const restoreInput = useRef<HTMLInputElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function fetchImage(path: string) {
      const response = await fetch(path, { signal });
      if (!response.ok) throw new Error();
      const { url } = await response.json();
      return url || (path.endsWith('app-icon') ? defaultIcon : defaultImage);
    }

    setLoading(true);
    setFailed(false);
    setFeedback(null);
    setPendingFile(null);
    Promise.all([fetchImage('/api/settings/loading-image'), fetchImage('/api/settings/app-icon')])
      .then(([loadingImage, icon]) => {
        if (signal.aborted) return;
        setLoadingImage(loadingImage);
        setIcon(icon);
      })
      .catch(() => { if (!signal.aborted) setFailed(true); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => {
      controller.abort();
      window.clearTimeout(closeTimer.current);
    };
  }, [isOpen, retry]);

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (saving || failed) return;
    if (!loadingImage.trim() || !icon.trim()) {
      setFeedback({ error: true, text: t('auth.errors.required') });
      return;
    }
    setSaving('settings');
    setFeedback(null);
    async function saveImage(path: string, url: string) {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim() }),
      });
      if (!response.ok) throw new Error();
    }

    const results = await Promise.allSettled([
      saveImage('/api/settings/loading-image', loadingImage),
      saveImage('/api/settings/app-icon', icon),
    ]);
    if (results.some(result => result.status === 'rejected')) {
      setFeedback({ error: true, text: t('common.saveError') });
      setSaving(null);
      return;
    }
    setFeedback({ error: false, text: t('users.saved') });
    closeTimer.current = window.setTimeout(() => {
      setSaving(null);
      onClose();
    }, 1500);
  }

  async function handleBackup() {
    if (saving) return;
    setSaving('backup');
    setFeedback(null);
    try {
      const { default: JSZip } = await import('jszip');
      const response = await fetch('/api/backup');
      if (!response.ok) throw new Error();
      const data = await response.json();
      const now = new Date();
      const zip = new JSZip();
      zip.file('data.json', JSON.stringify(data, null, 2));
      zip.file('readme.txt', t('library.title') + '\n' + now.toLocaleString());
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `jumas-backup-${now.toISOString().split('T')[0]}.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      setFeedback({ error: false, text: t('settings.backupOk') });
    } catch {
      setFeedback({ error: true, text: t('auth.errors.unavailable') });
    } finally {
      setSaving(null);
    }
  }

  async function executeRestore() {
    if (!pendingFile || saving) return;
    setPendingFile(null);
    setSaving('restore');
    setFeedback(null);
    try {
      const data = await readBackup(pendingFile).catch(() => null);
      if (!data) {
        setFeedback({ error: true, text: t('settings.invalidFile') });
        return;
      }
      const response = await fetch('/api/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (response.ok) {
        setFeedback({ error: false, text: t('settings.restoreOk') });
      } else {
        const result = await response.json().catch(() => ({}));
        setFeedback({ error: true, text: result.error || t('common.saveError') });
      }
    } catch {
      setFeedback({ error: true, text: t('common.connError') });
    } finally {
      setSaving(null);
    }
  }

  if (!isOpen) return null;

  return (
    <SettingsDialog title={t('settings.title')} onClose={onClose} busy={!!saving}>
      {loading ? (
        <p className="profile-feedback" role="status">
          <Loader2 className="animate-spin" size={20} aria-hidden />{t('common.loading')}
        </p>
      ) : (
        <form onSubmit={handleSave} aria-busy={!!saving}>
          <fieldset disabled={!!saving} className="profile-options">
            {failed ? (
              <div className="profile-picture-actions">
                <p className="profile-feedback" role="alert">{t('auth.errors.unavailable')}</p>
                <button type="button" className="profile-alternative"
                  onClick={() => setRetry(value => value + 1)}>{t('library.again')}</button>
              </div>
            ) : (
              <>
                <PictureEditor kind="splash" value={loadingImage} onChange={setLoadingImage}
                  onReset={() => setLoadingImage(defaultImage)}>
                  <h3>{t('settings.splash')}</h3>
                </PictureEditor>
                <PictureEditor kind="icon" value={icon} onChange={setIcon} onReset={() => setIcon(defaultIcon)}>
                  <h3>{t('settings.icon')}</h3>
                  <p>{t('settings.preview')}</p>
                </PictureEditor>
              </>
            )}
            <section className="profile-backup">
              <h3>{t('settings.backupTitle')}</h3>
              <button type="button" className="profile-alternative" onClick={handleBackup}>
                {saving === 'backup' ? <Loader2 size={18} aria-hidden className="animate-spin" /> : <Download size={18} aria-hidden />}
                <span>{t('settings.backup')}<small>ZIP</small></span>
              </button>
              <input type="file" ref={restoreInput} accept=".json,.zip" hidden
                onChange={event => {
                  setPendingFile(event.target.files?.[0] ?? null);
                  event.target.value = '';
                }} />
              <button type="button" className="profile-alternative" onClick={() => restoreInput.current?.click()}>
                {saving === 'restore' ? <Loader2 size={18} aria-hidden className="animate-spin" /> : <Upload size={18} aria-hidden />}
                <span>{t('settings.restore')}<small>JSON / ZIP</small></span>
              </button>
            </section>
          </fieldset>
          <div className="profile-save">
            {feedback && (
              <p role={feedback.error ? 'alert' : 'status'} className="profile-feedback">{feedback.text}</p>
            )}
            <button type="button" className="profile-alternative" onClick={onClose} disabled={!!saving}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="jumas-primary" disabled={!!saving || failed}>
              {saving === 'settings' && !feedback
                ? <Loader2 className="animate-spin" size={17} aria-hidden />
                : <Save size={17} aria-hidden />}
              {t('profile.save')}
            </button>
          </div>
        </form>
      )}

      {pendingFile && (
        <SettingsDialog compact title={t('settings.confirmRestore')} onClose={() => setPendingFile(null)}>
          <p><strong>{pendingFile.name}</strong></p>
          <p>{t('settings.warning')}</p>
          <div className="profile-save">
            <button type="button" className="profile-alternative" onClick={() => setPendingFile(null)}>
              {t('common.cancel')}
            </button>
            <button type="button" className="profile-danger" onClick={executeRestore}>{t('common.confirm')}</button>
          </div>
        </SettingsDialog>
      )}
    </SettingsDialog>
  );
}
