import React, { useState } from 'react';
import { BookOpen, Home, ListMusic, LogOut, Moon, Search, Sun, User, AudioLines } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from 'react-i18next';

const links = [
  { id: 'home', icon: Home, label: 'songbook.home' },
  { id: 'lists', icon: ListMusic, label: 'songbook.playlists' },
  { id: 'search', icon: Search, label: 'library.navigationSearch' },
  { id: 'academy', icon: BookOpen, label: 'songbook.academy' },
  { id: 'tuner', icon: AudioLines, label: 'songbook.tuner' },
] as const;

export type Destination = typeof links[number]['id'] | 'profile';

interface HeaderProps {
  section: Destination;
  navigate: (destination: Destination) => void;
}

export function Header({ section, navigate }: HeaderProps) {
  const { t, i18n } = useTranslation();
  const { user, logout } = useAuth();
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));

  const toggleTheme = () => {
    const next = !dark;
    document.documentElement.classList.toggle('dark', next);
    setDark(next);
    try { localStorage.setItem('jumas-theme', next ? 'dark' : 'light'); } catch { /* modo privado */ }
  };

  return (
    <header className="site-header">
      <div className="header-inner">
        <button type="button" className="brand" onClick={() => navigate('home')} aria-label={t('library.title')}>
          <img src="/logo.png" alt="" />
          <span>JUMAS<small>{t('songbook.title')}</small></span>
        </button>
        <nav className="library-nav" aria-label={t('library.nav')}>
          {links.map(({ id, icon: Icon, label }) => (
            <button key={id} type="button" aria-current={section === id ? 'page' : undefined}
              onClick={() => navigate(id)}>
              <Icon size={19} strokeWidth={1.8} />
              {t(label)}
            </button>
          ))}
        </nav>
        <div className="header-tools">
          <div className="languages">
            {['pt', 'es'].map(language => (
              <button type="button" key={language} aria-pressed={i18n.resolvedLanguage === language}
                onClick={() => i18n.changeLanguage(language)}>{language.toUpperCase()}</button>
            ))}
          </div>
          <button type="button" className="icon-button" onClick={toggleTheme}
            aria-label={t(dark ? 'library.light' : 'library.dark')}>
            {dark ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          {user && (
            <>
              <button type="button" onClick={() => navigate('profile')} className="header-profile"
                aria-label={t('library.profile')} title={user.name}>
                <span className="header-avatar">
                  {user.photoUrl ? <img src={user.photoUrl} alt="" referrerPolicy="no-referrer" /> : <User size={19} />}
                </span>
                <span className="header-name">{user.name}{user.role === 'admin' && <small>{t('users.role_admin')}</small>}</span>
              </button>
              <button type="button" className="icon-button header-exit" onClick={logout} title={t('auth.logout')}>
                <LogOut size={18} />
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
