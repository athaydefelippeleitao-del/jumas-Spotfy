import React, { useEffect, useRef, useState } from 'react';
import {
  BookPlus, Camera, Check, ChevronDown, ChevronRight, ImagePlus, KeyRound, Loader2,
  LogOut, MicVocal, RotateCcw, Save, Settings, Tags, UserRound, Users,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import { SectionHeading } from './SectionHeading';
import { InstallButton } from './InstallButton';
import { setDark, useTheme } from '../hooks/useTheme';
import './profile.css';

interface ProfileViewProps {
  onOpenUserManagement: () => void;
  onOpenCategoryManagement: () => void;
  onOpenArtistManagement: () => void;
  onOpenAddSongbook: () => void;
  onOpenAdminSettings: () => void;
}

interface PictureProps {
  kind: 'profile' | 'splash' | 'icon';
  value: string;
  onChange: (url: string) => void;
  onReset?: () => void;
  children: React.ReactNode;
}

export function PictureEditor({ kind, value, onChange, onReset, children }: PictureProps) {
  const { t } = useTranslation();
  const picker = useRef<HTMLInputElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState('');
  const [broken, setBroken] = useState('');
  const isProfile = kind === 'profile';
  const label = isProfile ? t('profile.photo') : t(`settings.${kind}`);

  function update(value: string) {
    setBroken('');
    setError('');
    onChange(value);
  }

  function upload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = '';
    if (file.size > 2 * 1024 * 1024) {
      setError(t('profile.imageSizeError'));
      return;
    }
    if (!file.type.startsWith('image/')) {
      setError(t('common.invalidFormat'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => update(reader.result as string);
    reader.onerror = () => setError(t('common.invalidFormat'));
    reader.readAsDataURL(file);
  }

  return (
    <section className={`profile-picture picture-${kind}`} aria-label={label}>
      <button type="button" className="profile-frame" onClick={() => picker.current?.click()}
        aria-label={label + ' · ' + t('settings.upload')}>
        <span className="profile-portrait">
          {value && value !== broken ? (
            <img src={value} alt="" referrerPolicy="no-referrer" onError={() => setBroken(value)} />
          ) : <UserRound size={32} aria-hidden />}
        </span>
        {kind === 'icon' && <small>JUMAS</small>}
        <span className="profile-camera"><Camera size={15} aria-hidden /></span>
      </button>
      <input ref={picker} type="file" accept="image/*" hidden onChange={upload} />
      <div className="profile-picture-copy">
        {children}
        <button type="button" className="profile-text-button" aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>
          {t('settings.changePhoto')} <ChevronDown size={15} aria-hidden />
        </button>
      </div>
      {expanded && (
        <div className="profile-picture-editor">
          <div className="profile-picture-actions">
            <button type="button" className="profile-alternative" onClick={() => picker.current?.click()}>
              <ImagePlus size={17} aria-hidden />{t('settings.upload')}
            </button>
            {onReset ? (
              <button type="button" className="profile-text-button" onClick={() => { setError(''); onReset(); }}>
                <RotateCcw size={15} aria-hidden />{t('settings.reset')}
              </button>
            ) : value && (
              <button type="button" className="profile-text-button" onClick={() => update('')}>
                {t('users.removePhoto')}
              </button>
            )}
          </div>
          <label className="profile-field">
            {t('settings.imageUrl')}
            <input type="text" inputMode="url" placeholder="https://…" autoComplete="off"
              value={value.startsWith('data:') ? '' : value} onChange={e => update(e.target.value)} />
          </label>
        </div>
      )}
      {error && <p role="alert" className="profile-feedback">{error}</p>}
    </section>
  );
}

type PanelProps = Omit<ProfileViewProps, 'onOpenAdminSettings'> & {
  onOpenAdminSettings?: () => void;
  onClose?: () => void;
};

export function ProfilePanel({ onClose, ...actions }: PanelProps) {
  const { user, login, logout } = useAuth();
  const { t } = useTranslation();
  const [name, setName] = useState(user?.name || '');
  const [username, setUsername] = useState(user?.username || '');
  const [email, setEmail] = useState(user?.email || '');
  const [city, setCity] = useState(user?.city || '');
  const [age, setAge] = useState(user?.age?.toString() || '');
  const [photoUrl, setPhotoUrl] = useState(user?.photoUrl || '');
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);

  // Uma edição no painel de contas também pode alterar este perfil.
  useEffect(() => {
    setName(user?.name || '');
    setUsername(user?.username || '');
    setEmail(user?.email || '');
    setCity(user?.city || '');
    setAge(user?.age?.toString() || '');
    setPhotoUrl(user?.photoUrl || '');
  }, [user?.name, user?.username, user?.email, user?.city, user?.age, user?.photoUrl]);

  const changingAccess = !!password
    || email.trim().toLowerCase() !== (user?.email || '').trim().toLowerCase()
    || username.trim().toLowerCase() !== (user?.username || '').trim().toLowerCase();

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const response = await fetch('/api/auth/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name, email, city, age: age ? Number(age) : null,
          username: username.trim() !== user?.username ? username : undefined,
          photoUrl: photoUrl === (user?.photoUrl || '') ? undefined : photoUrl,
          password: password || undefined,
          currentPassword: changingAccess ? currentPassword : undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        const text = data.code === 'currentPassword' ? t('profile.currentPasswordError')
          : t(`auth.errors.${data.code}`, { defaultValue: data.error || t('profile.error') });
        setFeedback({ error: true, text });
        return;
      }
      login(data.user);
      setFeedback({ error: false, text: t('profile.success') });
      setPassword('');
      setCurrentPassword('');
    } catch {
      setFeedback({ error: true, text: t('profile.connError') });
    } finally {
      setSaving(false);
    }
  }

  const adminActions = [
    { label: 'profile.manageUsers', icon: Users, open: actions.onOpenUserManagement },
    { label: 'profile.manageCategories', icon: Tags, open: actions.onOpenCategoryManagement },
    { label: 'profile.manageArtists', icon: MicVocal, open: actions.onOpenArtistManagement },
    { label: 'profile.newSongbook', icon: BookPlus, open: actions.onOpenAddSongbook },
    { label: 'settings.title', icon: Settings, open: actions.onOpenAdminSettings },
  ];

  return (
    <form className="profile-layout" onSubmit={handleSubmit} aria-busy={saving} onChange={() => setFeedback(null)}>
      <fieldset disabled={saving} className="profile-box profile-identity">
        <PictureEditor kind="profile" value={photoUrl} onChange={setPhotoUrl}>
          <h2>{user?.name}</h2>
          <p>@{user?.username}</p>
        </PictureEditor>
      </fieldset>

      <fieldset disabled={saving} className="profile-box profile-edit">
        <div className="profile-group">
          <h2><UserRound size={20} aria-hidden />{t('settings.details')}</h2>
          <label className="profile-field profile-wide">
            {t('profile.name')}
            <input name="name" autoComplete="name" required value={name} onChange={e => setName(e.target.value)} />
          </label>
          <label className="profile-field">
            {t('profile.city')}
            <input name="city" autoComplete="address-level2" value={city} onChange={e => setCity(e.target.value)} />
          </label>
          <label className="profile-field">
            {t('profile.age')}
            <input name="age" inputMode="numeric" type="number" value={age} onChange={e => setAge(e.target.value)} />
          </label>
        </div>

        <div className="profile-group">
          <h2><KeyRound size={20} aria-hidden />{t('settings.access')}</h2>
          <label className="profile-field profile-wide">
            {t('profile.username')}
            <input name="username" autoComplete="username" autoCapitalize="none" maxLength={64}
              spellCheck={false} required value={username} onChange={e => setUsername(e.target.value)} />
          </label>
          <label className="profile-field profile-wide">
            {t('profile.email')}
            <input type="email" name="email" autoComplete="email" required={!onClose}
              value={email} onChange={e => setEmail(e.target.value)} />
          </label>
          <label className="profile-field profile-wide">
            {t('profile.password')}
            <input type="password" name="password" autoComplete="new-password" minLength={8} value={password}
              placeholder={t('profile.passwordPlaceholder')} onChange={e => setPassword(e.target.value)} />
          </label>
          {changingAccess && (
            <label className="profile-field profile-wide">
              {t('profile.currentPassword')}
              <input type="password" name="currentPassword" autoComplete="current-password" required
                value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} />
            </label>
          )}
        </div>
        <div className="profile-save">
          {feedback && (
            <p className="profile-feedback" role={feedback.error ? 'alert' : 'status'}>
              {!feedback.error && <Check size={16} aria-hidden />}{feedback.text}
            </p>
          )}
          <button type="submit" className="jumas-primary">
            {saving ? <Loader2 size={17} className="animate-spin" aria-hidden /> : <Save size={17} aria-hidden />}
            {t('profile.save')}
          </button>
        </div>
      </fieldset>

      {!onClose && <Preferences />}
      {user?.role === 'admin' && (
        <section className="profile-box profile-admin">
          <h2>{t('profile.admin')}</h2>
          {adminActions.map(({ label, icon: Icon, open }) => open && (
            <button type="button" key={label} disabled={saving} onClick={() => { onClose?.(); open(); }}>
              <Icon aria-hidden size={18} /><span>{t(label)}</span><ChevronRight aria-hidden size={16} />
            </button>
          ))}
        </section>
      )}

      <button type="button" className="profile-logout" disabled={saving} onClick={() => { logout(); onClose?.(); }}>
        <LogOut size={17} aria-hidden />{t('profile.logout')}
      </button>
    </form>
  );
}

function Preferences() {
  const { t, i18n } = useTranslation();
  const dark = useTheme();
  return (
    <section className="profile-box profile-preferences">
      <h2><Settings size={19} aria-hidden />{t('settings.personal')}</h2>
      <div>
        {t('settings.theme')}
        <div role="group" className="languages" aria-label={t('settings.theme')}>
          <button type="button" aria-pressed={!dark} onClick={() => setDark(false)}>{t('settings.light')}</button>
          <button type="button" aria-pressed={dark} onClick={() => setDark(true)}>{t('settings.dark')}</button>
        </div>
      </div>
      <div>
        {t('profile.language')}
        <div role="group" className="languages" aria-label={t('profile.language')}>
          {['pt', 'es'].map(code => (
            <button type="button" key={code} aria-pressed={i18n.resolvedLanguage === code}
              onClick={() => i18n.changeLanguage(code)}>{code.toUpperCase()}</button>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ProfileView(props: ProfileViewProps) {
  const { t } = useTranslation();
  return (
    <main className="jumas-page">
      <SectionHeading title={t('library.profile')} action={<InstallButton />} />
      <ProfilePanel {...props} />
    </main>
  );
}
