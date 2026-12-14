import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, User as UserIcon, Shield, ShieldAlert, Loader2, Edit2, Check, Mail, MapPin, Calendar, Camera, Search, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from 'react-i18next';

interface User {
  id: number;
  username: string;
  email?: string;
  name: string;
  role: 'admin' | 'user';
  last_active: string;
  city?: string;
  age?: number | null;
  photoUrl?: string;
}

type Changes = Partial<User> & { password?: string; currentPassword?: string };

interface ConfirmState {
  user: User;
  newRole: 'admin' | 'user';
  changes?: Changes;
}

function searchText(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export const UserManagementModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t, i18n } = useTranslation();
  const { user: currentUser, login, syncSession } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; message: string } | null>(null);
  const [saving, setSaving] = useState<{ id: number; action: 'edit' | 'role' | 'delete' } | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<Changes>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<User | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const listRequest = useRef<AbortController | null>(null);
  const busy = saving !== null;
  const paused = busy || editingId !== null || !!confirmState || !!deleteConfirm;

  const handlePhotoUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = '';
    if (file.size > 2 * 1024 * 1024 || !/^image\/(jpeg|png|webp|gif|avif)$/i.test(file.type)) {
      setFeedback({ error: true, message: t(file.size > 2 * 1024 * 1024 ? 'common.imageSizeError' : 'common.invalidFormat') });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setEditForm(previous => previous.id === editingId
      ? { ...previous, photoUrl: reader.result as string } : previous);
    reader.readAsDataURL(file);
  };

  async function fetchUsers() {
    if (listRequest.current) return;
    const controller = new AbortController();
    listRequest.current = controller;
    try {
      const res = await fetch('/api/users', { signal: controller.signal, cache: 'no-store' });
      if (res.status === 401 || res.status === 403) {
        onClose();
        void syncSession();
        return;
      }
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (!Array.isArray(data.users)) throw new Error();
      if (!controller.signal.aborted) {
        setUsers(data.users);
        setLoadError(false);
      }
    } catch {
      if (!controller.signal.aborted) setLoadError(true);
    } finally {
      if (listRequest.current === controller) {
        listRequest.current = null;
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    if (paused) return;
    const refresh = () => { if (!document.hidden) void fetchUsers(); };
    refresh();
    const interval = window.setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      listRequest.current?.abort();
      listRequest.current = null;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [paused]);

  useEffect(() => {
    if (!feedback || feedback.error) return;
    const timer = window.setTimeout(() => setFeedback(null), 3000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const isOnline = (lastActive: string) => {
    if (!lastActive) return false;
    const lastActiveDate = new Date(lastActive); // Supabase returns full ISO with timezone
    if (isNaN(lastActiveDate.getTime())) return false;
    const now = new Date();
    const diffInMinutes = (now.getTime() - lastActiveDate.getTime()) / (1000 * 60);
    return diffInMinutes < 5;
  };

  const formatLastActive = (lastActive: string) => {
    if (!lastActive) return t('users.neverActive');
    const lastActiveDate = new Date(lastActive);
    if (isNaN(lastActiveDate.getTime())) return t('users.neverActive');
    const now = new Date();
    const diffInMinutes = Math.floor((now.getTime() - lastActiveDate.getTime()) / (1000 * 60));
    
    if (diffInMinutes < 1) return t('users.now');
    if (diffInMinutes < 60) return t('users.minutesAgo', { count: diffInMinutes });
    
    const diffInHours = Math.floor(diffInMinutes / 60);
    if (diffInHours < 24) return t('users.hoursAgo', { count: diffInHours });

    // Show date and time for older entries
    return lastActiveDate.toLocaleString(i18n.language === 'es' ? 'es-ES' : 'pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const filteredUsers = useMemo(() => {
    const query = searchText(searchQuery);
    return users.filter(user => [user.name, user.username, user.email]
      .some(value => value && searchText(value).includes(query)));
  }, [users, searchQuery]);

  const cancelEditing = () => {
    setEditForm({});
    setEditingId(null);
  };

  const startEditing = (user: User) => {
    setFeedback(null);
    setEditingId(user.id);
    setEditForm({ ...user });
  };

  async function save(user: User, action: 'edit' | 'role' | 'delete', changes?: Changes) {
    if (busy) return;
    setSaving({ id: user.id, action });
    setConfirmState(null);
    setDeleteConfirm(null);
    setFeedback(null);
    try {
      const path = '/api/users/' + user.id + (action === 'role' ? '/role' : '');
      const response = await fetch(path, action === 'delete' ? { method: 'DELETE' } : {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 401 || result.code === 'denied') {
          onClose();
          void syncSession();
          return;
        }
        const key = result.code === 'currentPassword' ? 'profile.currentPasswordError' : 'auth.errors.' + result.code;
        setFeedback({ error: true, message: t(key, { defaultValue: result.error || t('common.updateError') }) });
        return;
      }
      if (action === 'delete') {
        setUsers(previous => previous.filter(account => account.id !== user.id));
      } else {
        setUsers(previous => previous.map(account => account.id === user.id ? { ...account, ...result.user } : account));
        if (user.id === currentUser?.id) login(result.user);
      }
      cancelEditing();
      const message = { edit: 'users.saved', role: 'users.changes', delete: 'users.deleteUserSuccess' };
      setFeedback({ error: false, message: t(message[action]) });
    } catch {
      setFeedback({ error: true, message: t('common.connError') });
    } finally {
      setSaving(null);
    }
  }

  function handleUpdate(user: User) {
    const changes: Changes = {};
    for (const key of ['name', 'username', 'email', 'city', 'photoUrl'] as const) {
      if (editForm[key] !== user[key]) changes[key] = editForm[key];
    }
    if (editForm.age !== user.age) changes.age = editForm.age;
    if (editForm.role !== user.role) changes.role = editForm.role;
    if (editForm.password) changes.password = editForm.password;
    if (changingAccess && editForm.currentPassword) changes.currentPassword = editForm.currentPassword;
    if (changes.role) {
      setConfirmState({ user, newRole: changes.role, changes });
    } else if (Object.keys(changes).length) {
      void save(user, 'edit', changes);
    } else {
      cancelEditing();
    }
  }

  const handleToggleRole = () => {
    if (!confirmState) return;
    const { user, newRole, changes } = confirmState;
    if (changes) void save(user, 'edit', changes);
    else void save(user, 'role', { role: newRole });
  };

  const changingAccess = editingId === currentUser?.id && (
    !!editForm.password || editForm.username !== currentUser.username || editForm.email !== currentUser.email
  );

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4" role="dialog" aria-modal="true" aria-label={t('users.manage')}>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={busy ? undefined : onClose}
          className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        />
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          className="relative w-full max-w-2xl bg-bg-elevated rounded-3xl shadow-2xl overflow-hidden border border-border-color flex flex-col max-h-[94dvh] sm:max-h-[85dvh]"
        >
          <div className="p-6 border-b border-border-color flex items-center justify-between bg-bg-secondary/50 shrink-0">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-jumas-green/10 text-jumas-green rounded-xl">
                <Shield size={24} />
              </div>
              <div>
                <h2 className="text-xl font-bold text-text-primary">{t('users.manage')}</h2>
                <p className="text-xs text-text-secondary">{t('users.description')}</p>
              </div>
            </div>
            <button
              onClick={onClose}
              aria-label={t('users.close')}
              disabled={busy}
              className="p-2 text-text-secondary hover:text-text-primary hover:bg-bg-secondary rounded-full transition-colors"
            >
              <X size={24} />
            </button>
          </div>

          <div className="px-4 sm:px-6 overflow-y-auto overscroll-contain flex-1 min-h-0 custom-scrollbar">
            {!loading && (
              <div className="mb-3 sticky top-0 z-10 bg-bg-elevated pt-4 pb-2">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" size={18} />
                  <input
                    type="text"
                    aria-label={t('users.searchPlaceholder')}
                    disabled={editingId !== null || busy}
                    placeholder={t('users.searchPlaceholder')}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full bg-bg-secondary/80 border border-border-color rounded-2xl pl-10 pr-4 py-3 text-sm focus:ring-2 focus:ring-jumas-green/50 outline-none transition-all placeholder:text-text-secondary/50"
                  />
                  {searchQuery && editingId === null && (
                    <button 
                      onClick={() => setSearchQuery('')}
                      aria-label={t('users.clear')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary hover:text-text-primary"
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
                {loadError && (
                  <div role="alert" className="flex items-center justify-between gap-2 pt-3 text-sm text-text-primary">
                    {t('users.loadError')}
                    <button className="font-bold text-jumas-green" onClick={fetchUsers}>{t('users.retry')}</button>
                  </div>
                )}
                {feedback && (
                  <p role={feedback.error ? 'alert' : 'status'} className={`pt-3 text-sm font-medium ${feedback.error ? 'text-red-500' : 'text-jumas-green'}`}>
                    {feedback.message}
                  </p>
                )}
              </div>
            )}

            {loading ? (
              <div className="flex flex-col items-center justify-center py-12 gap-4">
                <Loader2 className="animate-spin text-jumas-green" size={40} />
                <p className="text-text-secondary font-medium">{t('common.loading')}</p>
              </div>
            ) : (
              <div className="space-y-3 pb-4">
                {!loadError && filteredUsers.length === 0 ? (
                  <div className="text-center py-12">
                    <p className="text-text-secondary">{t('users.noUsersFound', { query: searchQuery })}</p>
                  </div>
                ) : (
                  filteredUsers.map(user => (
                    <div
                      key={user.id}
                      className="flex flex-col p-4 bg-bg-secondary/30 rounded-2xl border border-border-color/50 hover:border-jumas-green/30 transition-all group gap-4"
                    >
                      {editingId === user.id ? (
                        <form className="space-y-4" onSubmit={event => { event.preventDefault(); handleUpdate(user); }}>
                        <fieldset disabled={busy} className="min-w-0 space-y-4">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-text-secondary uppercase px-1">{t('profile.name')}</label>
                              <input
                                type="text"
                                required
                                aria-label={t('profile.name')}
                                value={editForm.name || ''}
                                onChange={e => setEditForm({ ...editForm, name: e.target.value })}
                                className="w-full bg-bg-elevated border border-border-color rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-jumas-green/50"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-text-secondary uppercase px-1">{t('profile.username')}</label>
                              <input
                                type="text"
                                required
                                maxLength={64}
                                aria-label={t('profile.username')}
                                value={editForm.username || ''}
                                onChange={e => setEditForm({ ...editForm, username: e.target.value })}
                                className="w-full bg-bg-elevated border border-border-color rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-jumas-green/50"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-text-secondary uppercase px-1">{t('profile.email')}</label>
                              <input
                                type="email"
                                aria-label={t('profile.email')}
                                value={editForm.email || ''}
                                onChange={e => setEditForm({ ...editForm, email: e.target.value })}
                                className="w-full bg-bg-elevated border border-border-color rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-jumas-green/50"
                              />
                            </div>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-text-secondary uppercase px-1">{t('profile.city')}</label>
                              <input
                                type="text"
                                aria-label={t('profile.city')}
                                value={editForm.city || ''}
                                onChange={e => setEditForm({ ...editForm, city: e.target.value })}
                                className="w-full bg-bg-elevated border border-border-color rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-jumas-green/50"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-text-secondary uppercase px-1">{t('profile.age')}</label>
                              <input
                                type="number"
                                aria-label={t('profile.age')}
                                min="0"
                                value={editForm.age ?? ''}
                                onChange={e => setEditForm({ ...editForm, age: e.target.value ? Number(e.target.value) : null })}
                                className="w-full bg-bg-elevated border border-border-color rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-jumas-green/50"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-text-secondary uppercase px-1">{t('users.role')}</label>
                              <select
                                disabled={user.id === currentUser?.id}
                                aria-label={t('users.role')}
                                value={editForm.role}
                                onChange={e => setEditForm({ ...editForm, role: e.target.value as 'admin' | 'user' })}
                                className="w-full bg-bg-elevated border border-border-color rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-jumas-green/50"
                              >
                                <option value="user">{t('users.role_user')}</option>
                                <option value="admin">{t('users.role_admin')}</option>
                              </select>
                            </div>
                            <div className="space-y-1 sm:col-span-3">
                              <label className="text-[10px] font-bold text-text-secondary uppercase px-1">{t('profile.password')}</label>
                              <input
                                type="password"
                                aria-label={t('profile.password')}
                                autoComplete="new-password"
                                minLength={8}
                                placeholder={t('profile.passwordPlaceholder')}
                                value={editForm.password || ''}
                                onChange={e => setEditForm({ ...editForm, password: e.target.value })}
                                className="w-full bg-bg-elevated border border-border-color rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-jumas-green/50"
                              />
                            </div>
                            {changingAccess && (
                              <label className="space-y-1 sm:col-span-3">
                                <span className="text-[10px] font-bold text-text-secondary uppercase px-1">{t('profile.currentPassword')}</span>
                                <input type="password" required autoComplete="current-password" value={editForm.currentPassword || ''}
                                  onChange={e => setEditForm({ ...editForm, currentPassword: e.target.value })}
                                  className="w-full bg-bg-elevated border border-border-color rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-jumas-green/50" />
                              </label>
                            )}
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between px-1">
                              <label className="text-[10px] font-bold text-text-secondary uppercase">{t('users.userPhoto')}</label>
                              <button 
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="text-[9px] font-bold text-jumas-green uppercase hover:underline"
                              >
                                {t('profile.upload')}
                              </button>
                            </div>
                            <div className="flex items-center gap-3">
                              <div 
                                onClick={() => fileInputRef.current?.click()}
                                className="w-10 h-10 rounded-full overflow-hidden bg-bg-elevated border border-border-color flex-shrink-0 cursor-pointer hover:border-jumas-green transition-colors"
                              >
                                {editForm.photoUrl ? (
                                  <img src={editForm.photoUrl} alt="Preview" className="w-full h-full object-cover" />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-text-secondary">
                                    <Camera size={16} />
                                  </div>
                                )}
                              </div>
                              <input
                                type="text"
                                aria-label={t('users.userPhoto')}
                                value={editForm.photoUrl?.startsWith('/api/users/') || editForm.photoUrl?.startsWith('data:') ? '' : (editForm.photoUrl || '')}
                                onChange={e => setEditForm({ ...editForm, photoUrl: e.target.value })}
                                placeholder={t('users.photoPlaceholder')}
                                className="min-w-0 flex-1 bg-bg-elevated border border-border-color rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-jumas-green/50"
                              />
                              {editForm.photoUrl && (
                                <button type="button" aria-label={t('users.removePhoto')} onClick={() => setEditForm({ ...editForm, photoUrl: '' })}>
                                  <X size={18} />
                                </button>
                              )}
                            </div>
                            <input 
                              type="file" 
                              ref={fileInputRef} 
                              onChange={handlePhotoUpload} 
                              accept="image/*" 
                              className="hidden" 
                            />
                          </div>
                          <div className="flex justify-end gap-2 pt-2">
                            <button
                              type="button"
                              onClick={cancelEditing}
                              className="px-4 py-2 text-xs font-bold text-text-secondary hover:bg-bg-secondary rounded-xl transition-all"
                            >
                              {t('common.cancel')}
                            </button>
                            <button
                              type="submit"
                              disabled={busy}
                              className="px-4 py-2 text-xs font-bold bg-jumas-green text-white rounded-xl hover:bg-jumas-green/90 transition-all flex items-center gap-2"
                            >
                              {busy ? <Loader2 className="animate-spin" size={14} /> : <Check size={14} />}
                              {t('common.save')}
                            </button>
                          </div>
                        </fieldset>
                        </form>
                      ) : (
                        <>
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="flex items-center gap-4 min-w-0">
                              <div className="relative flex-shrink-0">
                                <div className={`w-12 h-12 rounded-full overflow-hidden flex items-center justify-center ${user.role === 'admin' ? 'bg-jumas-green/10 text-jumas-green' : 'bg-bg-secondary text-text-secondary'}`}>
                                  {user.photoUrl ? (
                                    <img loading="lazy" src={user.photoUrl} alt={user.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                                  ) : (
                                    <UserIcon size={24} />
                                  )}
                                </div>
                                <div className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-2 border-bg-elevated ${isOnline(user.last_active) ? 'bg-green-500' : 'bg-gray-400'}`} />
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <h3 className="font-bold text-text-primary truncate">{user.name}</h3>
                                  {isOnline(user.last_active) && (
                                    <span className="text-[10px] font-bold text-green-500 uppercase tracking-wider flex-shrink-0">{t('users.online')}</span>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                  <p className="text-sm text-text-secondary truncate flex items-center gap-1">
                                    <UserIcon size={12} /> {user.username}
                                  </p>
                                  {user.email && (
                                    <p className="text-xs text-text-secondary/80 flex items-center gap-1 break-all">
                                      <Mail size={12} /> {user.email}
                                    </p>
                                  )}
                                  {user.city && (
                                    <p className="text-xs text-text-secondary/80 flex items-center gap-1">
                                      <MapPin size={12} /> {user.city}
                                    </p>
                                  )}
                                  {user.age && (
                                    <p className="text-xs text-text-secondary/80 flex items-center gap-1">
                                      <Calendar size={12} /> {user.age} {t('users.years')}
                                    </p>
                                  )}
                                </div>
                                <p className="text-[10px] text-text-secondary/60 mt-0.5">
                                  {t('users.lastSeenSimple')} {formatLastActive(user.last_active)}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center shrink-0 justify-between sm:justify-end gap-3 pt-3 sm:pt-0 border-t sm:border-t-0 border-border-color/30">
                              <div className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                user.role === 'admin' 
                                  ? 'bg-jumas-green/10 text-jumas-green' 
                                  : 'bg-bg-secondary text-text-secondary'
                              }`}>
                                {user.role === 'admin' ? t('users.role_admin') : t('users.role_user')}
                              </div>
                              
                              <div className="flex items-center gap-1">
                                <button
                                  onClick={() => startEditing(user)}
                                  disabled={paused}
                                  className="p-2 text-text-secondary hover:text-jumas-green hover:bg-jumas-green/10 rounded-xl transition-all"
                                  title={t('users.edit')}
                                >
                                  <Edit2 size={20} />
                                </button>
                                <button
                                  onClick={() => setConfirmState({ user, newRole: user.role === 'admin' ? 'user' : 'admin' })}
                                  disabled={paused || user.id === currentUser?.id}
                                  className={`p-2 rounded-xl transition-all disabled:opacity-40 ${
                                    user.role === 'admin'
                                      ? 'text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20'
                                      : 'text-jumas-green hover:bg-jumas-green/10'
                                  }`}
                                  title={user.role === 'admin' ? t('users.removePrivileges') : t('users.makeAdmin')}
                                >
                                  {saving?.id === user.id && saving.action === 'role' ? (
                                    <Loader2 className="animate-spin" size={20} />
                                  ) : user.role === 'admin' ? (
                                    <ShieldAlert size={20} />
                                  ) : (
                                    <Shield size={20} />
                                  )}
                                </button>
                                <button
                                  onClick={() => setDeleteConfirm(user)}
                                  disabled={paused || user.id === currentUser?.id}
                                  className="p-2 text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-all disabled:opacity-40"
                                  title={t('users.deleteUser')}
                                >
                                  {saving?.id === user.id && saving.action === 'delete' ? (
                                    <Loader2 className="animate-spin" size={20} />
                                  ) : (
                                    <Trash2 size={20} />
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="hidden sm:block p-4 bg-bg-secondary/30 border-t border-border-color text-center">
            <p className="text-xs text-text-secondary">
              {t('users.footer')}
            </p>
          </div>
        </motion.div>

        {/* Confirmation Modal */}
        <AnimatePresence>
          {confirmState && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px]"
            >
              <motion.div
                initial={{ scale: 0.9, opacity: 0, y: 10 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.9, opacity: 0, y: 10 }}
                className="w-full max-w-sm bg-bg-elevated rounded-3xl shadow-2xl p-6 border border-border-color"
              >
                <div className="flex flex-col items-center text-center gap-4">
                  <div className={`p-4 rounded-2xl ${confirmState.newRole === 'admin' ? 'bg-jumas-green/10 text-jumas-green' : 'bg-red-500/10 text-red-500'}`}>
                    {confirmState.newRole === 'admin' ? <Shield size={32} /> : <ShieldAlert size={32} />}
                  </div>
                  
                  <div>
                    <h3 className="text-lg font-bold text-text-primary">
                      {confirmState.newRole === 'admin' ? t('users.promote') : t('users.demote')}
                    </h3>
                    <p className="text-sm text-text-secondary mt-1">
                      {confirmState.newRole === 'admin' 
                        ? t('users.promoteDescription', { name: confirmState.user.name })
                        : t('users.demoteDescription', { name: confirmState.user.name })}
                    </p>
                  </div>

                  <div className="flex flex-col w-full gap-2 mt-2">
                    <button
                      onClick={handleToggleRole}
                      className={`w-full py-3 rounded-2xl font-bold text-sm transition-all ${
                        confirmState.newRole === 'admin'
                          ? 'bg-jumas-green text-white hover:bg-jumas-green/90'
                          : 'bg-red-500 text-white hover:bg-red-600'
                      }`}
                    >
                      {confirmState.newRole === 'admin' ? t('users.confirmPromote') : t('users.confirmDemote')}
                    </button>
                    <button
                      onClick={() => setConfirmState(null)}
                      className="w-full py-3 rounded-2xl font-bold text-sm text-text-secondary hover:bg-bg-secondary transition-all"
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Delete User Confirmation Modal */}
        <AnimatePresence>
          {deleteConfirm && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px]"
            >
              <motion.div
                initial={{ scale: 0.9, opacity: 0, y: 10 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.9, opacity: 0, y: 10 }}
                className="w-full max-w-sm bg-bg-elevated rounded-3xl shadow-2xl p-6 border border-border-color"
              >
                <div className="flex flex-col items-center text-center gap-4">
                  <div className="p-4 rounded-2xl bg-red-500/10 text-red-500">
                    <Trash2 size={32} />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-text-primary">{t('users.deleteUser')}</h3>
                    <p className="text-sm text-text-secondary mt-1">
                      {t('users.deleteUserConfirm', { name: deleteConfirm.name })}
                    </p>
                  </div>
                  <div className="flex flex-col w-full gap-2 mt-2">
                    <button
                      onClick={() => save(deleteConfirm, 'delete')}
                      className="w-full py-3 rounded-2xl font-bold text-sm bg-red-500 text-white hover:bg-red-600 transition-all"
                    >
                      {t('common.delete')}
                    </button>
                    <button
                      onClick={() => setDeleteConfirm(null)}
                      className="w-full py-3 rounded-2xl font-bold text-sm text-text-secondary hover:bg-bg-secondary transition-all"
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </AnimatePresence>
  );
};
