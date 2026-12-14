import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Mail, Lock, User, Loader2, ChevronLeft, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import { Logo } from './Logo';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  isFullScreen?: boolean;
  resetToken?: string;
}

const screens = {
  login: { endpoint: 'login', title: 'welcomeBack', subtitle: 'loginSubtitle', submit: 'login' },
  register: { endpoint: 'register', title: 'createAccount', subtitle: 'registerSubtitle', submit: 'register' },
  recover: { endpoint: 'forgot-password', title: 'recover', subtitle: 'recoverSubtitle', submit: 'sendLink' },
  reset: { endpoint: 'reset-password', title: 'reset', subtitle: 'resetSubtitle', submit: 'reset' },
};

type AuthFieldProps = React.InputHTMLAttributes<HTMLInputElement> & {
  name: string;
  label: string;
  icon: LucideIcon;
};

function AuthField({ name, label, icon: Icon, ...props }: AuthFieldProps) {
  const id = `auth-${name}`;
  return (
    <div>
      <label htmlFor={id} className="block text-[10px] font-bold text-text-secondary uppercase tracking-widest mb-1.5 ml-1">
        {label}
      </label>
      <div className="relative">
        <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-text-secondary">
          <Icon size={18} />
        </div>
        <input
          id={id}
          name={name}
          required
          placeholder={label}
          className="w-full bg-bg-secondary/50 border border-white/5 text-text-primary rounded-2xl pl-11 pr-4 py-3 focus:outline-none focus:ring-2 focus:ring-jumas-green/50 focus:border-jumas-green transition-all"
          {...props}
        />
      </div>
    </div>
  );
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, isFullScreen, resetToken }) => {
  const { t, i18n } = useTranslation();
  const { user, login, logout } = useAuth();
  const [mode, setMode] = useState<'login' | 'register' | 'recover'>('login');
  const authMode = resetToken ? 'reset' : mode;
  const screen = screens[authMode];
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const feedback = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [loadingImage, setLoadingImage] = useState("https://i0.wp.com/schoenstatt.org.br/wp-content/uploads/2017/10/Mater-Admirabilis.jpg?fit=400%2C400&ssl=1");

  useEffect(() => {
    panel.current?.scrollTo(0, 0);
  }, [authMode]);

  useEffect(() => {
    if (error || notice) feedback.current?.scrollIntoView({ block: 'nearest' });
  }, [error, notice, authMode]);

  useEffect(() => {
    if (isOpen) {
      const fetchLoadingImage = (retries = 3) => {
        fetch('/api/settings/loading-image')
          .then(res => res.json())
          .then(data => {
            if (data.url) setLoadingImage(data.url);
          })
          .catch(err => {
            if (retries > 0) {
              setTimeout(() => fetchLoadingImage(retries - 1), 1000);
            } else {
              console.error('Error fetching loading image after retries:', err);
            }
          });
      };
      fetchLoadingImage();
    }
  }, [isOpen]);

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
    <AnimatePresence>
      {isOpen && (
        <div className={isFullScreen ? "fixed inset-0 z-[100] flex items-center justify-center overflow-hidden" : "fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6"}>
          {/* Background Image with Overlay (Same as LoadingScreen) */}
          <div className="absolute inset-0 z-0">
            <div className="absolute inset-0 bg-[#1a1a1a]" />
            <img 
              src="https://images.unsplash.com/photo-1519751138087-5bf79df62d5b?auto=format&fit=crop&w=1920&h=1080&blur=50" 
              alt=""
              className="w-full h-full object-cover opacity-40 mix-blend-overlay"
              referrerPolicy="no-referrer"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/60" />
          </div>

          {/* Background Effects */}
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-jumas-green/5 blur-[120px] rounded-full" />
            <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-jumas-green/5 blur-[120px] rounded-full" />
          </div>

          {!isFullScreen && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={loading ? undefined : onClose}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm z-10"
            />
          )}
          
          <motion.div
            ref={panel}
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            className="relative w-full max-w-md bg-bg-primary/80 backdrop-blur-xl rounded-[2rem] shadow-2xl border border-white/10 max-h-full overflow-y-auto custom-scrollbar z-20"
          >
            <div className="p-8 flex flex-col items-center gap-6 relative">
              {/* Language Toggle in Auth */}
              <div className="absolute top-8 right-8 flex items-center bg-white/5 backdrop-blur-md rounded-xl p-1 border border-white/10">
                <button
                  type="button"
                  onClick={() => i18n.changeLanguage('pt')}
                  className={`w-7 h-7 flex items-center justify-center rounded-lg text-[10px] font-bold transition-all ${
                    (i18n.language || 'es').startsWith('pt')
                      ? 'bg-jumas-green text-white shadow-sm'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  PT
                </button>
                <button
                  type="button"
                  onClick={() => i18n.changeLanguage('es')}
                  className={`w-7 h-7 flex items-center justify-center rounded-lg text-[10px] font-bold transition-all ${
                    (i18n.language || 'es').startsWith('es')
                      ? 'bg-jumas-green text-white shadow-sm'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  ES
                </button>
              </div>

              {authMode !== 'login' && (
                <button 
                  type="button"
                  disabled={loading}
                  onClick={() => changeMode('login')}
                  className="absolute top-8 left-8 p-2 text-text-secondary hover:text-jumas-green transition-colors bg-white/5 rounded-full"
                  title={t('auth.backToLogin')}
                >
                  <ChevronLeft size={20} />
                </button>
              )}
              <div className="relative">
                <motion.div 
                  className="absolute inset-0 bg-jumas-green/20 blur-3xl rounded-full"
                  animate={{ 
                    scale: [1, 1.2, 1],
                    opacity: [0.3, 0.6, 0.3]
                  }}
                  transition={{ repeat: Infinity, duration: 3, ease: "easeInOut" }}
                />
                <div className="relative z-10 flex flex-col items-center">
                  <motion.div
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ delay: 0.2, duration: 0.8 }}
                    className="mb-6 relative"
                  >
                    <img 
                      src={loadingImage} 
                      alt="Mater Admirabilis" 
                      className="w-20 h-20 rounded-full object-cover border-2 border-jumas-green shadow-xl"
                      referrerPolicy="no-referrer"
                    />
                  </motion.div>
                  <Logo size={80} animated={true} className="flex-col gap-4" />
                </div>
              </div>

              <div className="text-center">
                <h2 className="text-2xl font-black text-text-primary tracking-tight">
                  {t(`auth.${screen.title}`)}
                </h2>
                <p className="text-sm text-text-secondary mt-1">
                  {t(`auth.${screen.subtitle}`)}
                </p>
              </div>
            </div>

            <form key={authMode} onSubmit={handleSubmit} className="px-8 pb-8 flex flex-col gap-4">
              {error && (
                <motion.div
                  ref={feedback}
                  role="alert"
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="p-3 bg-red-500/10 border border-red-500/20 text-red-500 rounded-xl text-xs font-bold uppercase tracking-wider text-center"
                >
                  {t(`auth.errors.${error}`, { defaultValue: t('auth.errors.unavailable') })}
                </motion.div>
              )}
              {notice && (
                <div ref={feedback} role="status" className="p-3 rounded-xl text-sm text-center bg-jumas-green/10 text-text-primary">
                  {t(`auth.${notice}`)}
                </div>
              )}

              {(authMode === 'register' || authMode === 'recover') && (
                <AuthField
                  icon={Mail}
                  label={t('auth.email')}
                  name="email"
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={loading}
                />
              )}

              {authMode === 'register' && (
                <AuthField
                  icon={User}
                  label={t('profile.username')}
                  type="text"
                  name="username"
                  maxLength={64}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={loading}
                />
              )}

              {authMode === 'login' && (
                <AuthField
                  icon={User}
                  label={t('auth.identifier')}
                  type="text"
                  name="identifier"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={loading}
                />
              )}

              {authMode !== 'recover' && (
                <AuthField
                  icon={Lock}
                  name="password"
                  type="password"
                  label={authMode === 'reset' ? t('auth.newPassword') : t('auth.password')}
                  autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                  placeholder={authMode === 'login' ? '••••••••' : t('auth.passwordHint')}
                  minLength={authMode === 'login' ? undefined : 8}
                  disabled={loading}
                />
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full mt-4 py-4 bg-gradient-to-r from-jumas-green/80 to-jumas-green text-white rounded-2xl hover:shadow-[0_0_20px_rgba(22,138,68,0.4)] transition-all font-bold tracking-widest uppercase text-xs flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
              >
                {loading ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    {t('common.wait')}
                  </>
                ) : t(`auth.${screen.submit}`)}
              </button>

              <div className="mt-6 text-center flex flex-col gap-4">
                {authMode === 'login' && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => changeMode('recover')}
                    className="text-[10px] text-text-secondary hover:text-jumas-green transition-colors font-bold uppercase tracking-widest"
                  >
                    {t('auth.forgot')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => changeMode(authMode === 'login' ? 'register' : 'login')}
                  className="text-xs text-text-secondary hover:text-jumas-green transition-colors font-bold uppercase tracking-widest"
                >
                  {authMode === 'login' ? t('auth.noAccount')
                    : authMode === 'register' ? t('auth.hasAccount') : t('auth.backToLogin')}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
