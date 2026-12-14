import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2, Lock, Mail, User, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import { OpeningBrand } from './LoadingScreen';
import { Logo } from './Logo';
import { InstallButton } from './InstallButton';

interface AuthModalProps {
  image: string;
  onClose: () => void;
  resetToken?: string;
}

const screens = {
  login: { endpoint: 'login', title: 'welcomeBack', submit: 'login' },
  register: { endpoint: 'register', title: 'createAccount', submit: 'register' },
  recover: { endpoint: 'forgot-password', title: 'recover', submit: 'sendLink' },
  reset: { endpoint: 'reset-password', title: 'reset', submit: 'reset' },
};

type AuthFieldProps = React.InputHTMLAttributes<HTMLInputElement> & {
  name: string;
  label: string;
  icon: LucideIcon;
};

function AuthField({ name, label, icon: Icon, type, ...props }: AuthFieldProps) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const id = `auth-${name}`;
  const isPassword = type === 'password';

  return (
    <div className="access-field">
      <label htmlFor={id}>{label}</label>
      <div className="access-input">
        <Icon size={18} aria-hidden="true" />
        <input id={id} name={name} required type={isPassword && visible ? 'text' : type} {...props} />
        {isPassword && (
          <button type="button" aria-label={t(visible ? 'auth.hidePassword' : 'auth.showPassword')}
            onClick={() => setVisible(previous => !previous)} disabled={props.disabled}>
            {visible ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        )}
      </div>
    </div>
  );
}

export function AuthModal({ image, onClose, resetToken }: AuthModalProps) {
  const { t, i18n } = useTranslation();
  const { user, login, logout } = useAuth();
  const [mode, setMode] = useState<'login' | 'register' | 'recover'>('login');
  const authMode = resetToken ? 'reset' : mode;
  const screen = screens[authMode];
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const feedback = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    panel.current?.scrollTo(0, 0);
  }, [authMode]);

  useEffect(() => {
    if (error || notice) feedback.current?.scrollIntoView({ block: 'nearest' });
  }, [error, notice, authMode]);

  const changeMode = (next: typeof mode) => {
    setError('');
    setNotice('');
    setMode(next);
    if (resetToken) onClose();
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;

    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const username = String(form.get('username') ?? '').trim();
    const password = String(form.get('password') ?? '');
    const identifier = String(form.get('identifier') ?? '').trim();
    const language = i18n.resolvedLanguage === 'pt' ? 'pt' : 'es';
    const payload = {
      login: { identifier, password },
      register: { email, username, password },
      recover: { email, language },
      reset: { token: resetToken, password },
    };

    setNotice('');
    setError('');
    if (authMode === 'register' && (!username || username.includes('@'))) {
      setError('username');
      return;
    }
    if ((authMode === 'register' || authMode === 'reset') && new TextEncoder().encode(password).length > 72) {
      setError('password');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(`/api/auth/${screen.endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload[authMode]),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.code || 'unavailable');
        return;
      }
      if (authMode === 'recover' || authMode === 'reset') {
        if (authMode === 'reset' && user) logout();
        changeMode('login');
        setNotice(authMode === 'recover' ? 'checkEmail' : 'passwordChanged');
        return;
      }
      login(data.user);
      onClose();
    } catch {
      setError('unavailable');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="access-page" ref={panel}>
      <div className="access-top">
        <Logo showText={false} size={58} />
        <InstallButton />
        <div className="languages">
          {['pt', 'es'].map(language => (
            <button key={language} type="button" aria-pressed={i18n.resolvedLanguage === language}
              onClick={() => i18n.changeLanguage(language)}>
              {language.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="access-layout">
        <div className="access-brand">
          <OpeningBrand image={image} title={authMode === 'login' ? undefined : t(`auth.${screen.title}`)} />
        </div>

        <section className="access-panel" aria-label={t(`auth.${screen.title}`)}>
          {authMode === 'recover' && <p className="access-hint">{t('auth.recoverSubtitle')}</p>}
          {authMode === 'reset' && <p className="access-hint">{t('auth.resetSubtitle')}</p>}

          <form key={authMode} onSubmit={handleSubmit} aria-busy={loading}>
            {error && (
              <div ref={feedback} role="alert" className="access-feedback">
                {t(`auth.errors.${error}`, { defaultValue: t('auth.errors.unavailable') })}
              </div>
            )}
            {notice && (
              <div ref={feedback} role="status" className="access-feedback">
                {t(`auth.${notice}`)}
              </div>
            )}
            {(authMode === 'register' || authMode === 'recover') && (
              <AuthField icon={Mail} name="email" type="email" label={t('auth.email')}
                placeholder={t('auth.emailExample')} autoComplete="email" autoCapitalize="none"
                spellCheck={false} disabled={loading} />
            )}
            {authMode === 'register' && (
              <AuthField icon={User} type="text" name="username" label={t('profile.username')}
                maxLength={64} autoComplete="username" autoCapitalize="none" spellCheck={false}
                placeholder={t('auth.usernameHint')} disabled={loading} />
            )}
            {authMode === 'login' && (
              <AuthField icon={User} type="text" name="identifier" label={t('auth.identifier')}
                autoComplete="username" autoCapitalize="none" spellCheck={false}
                placeholder={t('auth.identifierHint')} disabled={loading} />
            )}
            {authMode !== 'recover' && (
              <AuthField icon={Lock} name="password" type="password"
                label={authMode === 'reset' ? t('auth.newPassword') : t('auth.password')}
                autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                placeholder={authMode === 'login' ? '••••••••' : t('auth.passwordHint')}
                minLength={authMode === 'login' ? undefined : 8} disabled={loading} />
            )}
            {authMode === 'login' && (
              <button type="button" className="access-forgot" disabled={loading}
                onClick={() => changeMode('recover')}>
                {t('auth.forgot')}
              </button>
            )}
            <button type="submit" className="access-submit" disabled={loading}>
              {loading ? (
                <><Loader2 size={18} className="animate-spin" />{t('common.wait')}</>
              ) : (
                <>{t(`auth.${screen.submit}`)}<ArrowRight size={18} /></>
              )}
            </button>
          </form>

          <div className="access-switch">
            {authMode === 'login' || authMode === 'register' ? (
              <>
                <span>{t(authMode === 'login' ? 'auth.noAccount' : 'auth.hasAccount')}</span>
                <button type="button" disabled={loading}
                  onClick={() => changeMode(authMode === 'login' ? 'register' : 'login')}>
                  {t(authMode === 'login' ? 'auth.signUp' : 'auth.login')}
                </button>
              </>
            ) : (
              <button type="button" disabled={loading} onClick={() => changeMode('login')}>
                <ArrowLeft size={16} />{t('auth.backToLogin')}
              </button>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
