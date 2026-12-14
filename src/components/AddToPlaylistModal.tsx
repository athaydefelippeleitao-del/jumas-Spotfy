import React, { useEffect, useId, useRef, useState } from 'react';
import { ListMusic, Plus, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './playlists.css';

interface AddToPlaylistModalProps {
  isOpen: boolean;
  onClose: () => void;
  songId: string | null;
  playlists: { id: string; name: string }[];
  onAdd: (playlistId: string, songId: string) => void | boolean | Promise<void | boolean>;
  onCreate?: (name: string) => Promise<string | null>;
  showToast?: (message: string, type?: any) => void;
}

interface PlaylistDialogProps {
  title: string;
  busy: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

export function PlaylistDialog({ title, busy, onClose, children }: PlaylistDialogProps) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="playlist-dialog custom-scrollbar"
      aria-labelledby={titleId}
      aria-busy={busy}
      onCancel={event => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={event => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className="playlist-dialog-body">
        <div className="playlist-dialog-header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" aria-label={t('users.close')} className="playlist-icon-btn" disabled={busy} onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

interface PlaylistNameFormProps {
  busy: boolean;
  onSubmit: (name: string) => void;
}

export function PlaylistNameForm({ busy, onSubmit }: PlaylistNameFormProps) {
  const { t } = useTranslation();
  const [name, setName] = useState('');

  return (
    <form className="playlist-form" onSubmit={event => {
      event.preventDefault();
      if (name.trim() && !busy) onSubmit(name.trim());
    }}>
      <label>
        {t('playlists.playlistName')}
        <input
          name="name"
          autoFocus
          required
          disabled={busy}
          value={name}
          onChange={event => setName(event.target.value)}
          placeholder={t('playlists.placeholderPlaylistName')}
        />
      </label>
      <button className="jumas-primary" type="submit" disabled={busy || !name.trim()}>
        {busy ? t('common.wait') : t('playlists.createPlaylist')}
      </button>
    </form>
  );
}

export function AddToPlaylistModal(props: AddToPlaylistModalProps) {
  if (!props.isOpen || !props.songId) return null;
  return <PlaylistPicker {...props} />;
}

function PlaylistPicker({ onClose, songId, playlists, onAdd, onCreate, showToast }: AddToPlaylistModalProps) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function add(name: string, existingId?: string) {
    if (!songId || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const id = existingId ?? await onCreate?.(name);
      if (!id) {
        setFailed(true);
        return;
      }
      // A created playlist is already saved even if adding its first song fails.
      setCreating(false);
      if (await onAdd(id, songId) === false) {
        setFailed(true);
        return;
      }
      showToast?.(t('playlists.added', { name }));
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <PlaylistDialog title={t('playlists.addToList')} busy={busy} onClose={onClose}>
      {failed && <p role="alert">{t('common.saveError')}</p>}
      {creating ? (
        <>
          <PlaylistNameForm busy={busy} onSubmit={name => add(name)} />
          <button type="button" className="playlist-text-btn" disabled={busy} onClick={() => {
            setCreating(false);
            setFailed(false);
          }}>
            {t('common.back')}
          </button>
        </>
      ) : (
        <>
          {onCreate && (
            <button type="button" className="playlist-text-btn" disabled={busy} onClick={() => {
              setCreating(true);
              setFailed(false);
            }}>
              <Plus size={18} />{t('playlists.newPlaylist')}
            </button>
          )}
          {playlists.length === 0 ? (
            <p className="playlist-message">{t('playlists.emptyLists')}</p>
          ) : (
            <ul className="playlist-picker">
              {playlists.map(playlist => (
                <li key={playlist.id}>
                  <button type="button" disabled={busy} onClick={() => add(playlist.name, playlist.id)}>
                    <ListMusic size={20} />
                    <span>{playlist.name}</span>
                    <Plus size={18} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </PlaylistDialog>
  );
}
