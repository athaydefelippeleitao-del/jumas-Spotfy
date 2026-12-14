import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Heart, History, ListMusic, Music, Plus, Search, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PlaylistDialog, PlaylistNameForm } from './AddToPlaylistModal';
import { searchKey } from './Library';
import { SectionHeading } from './SectionHeading';
import { SongCover } from './SongCover';
import './playlists.css';

interface Playlist {
  id: string;
  name: string;
  description?: string;
  date?: string;
  shareId: string;
  playlist_songs?: { count: number }[];
}

interface Song {
  id: string;
  title: string;
  isFavorite?: boolean;
  artistId?: string | number;
  artistIds?: (string | number)[];
}

interface PlaylistsViewProps {
  onSelectPlaylist: (id: string | null) => void;
  onSelectSong: (id: string) => void;
  selectedPlaylistId: string | null;
  recentSongIds: string[];
  songs: Song[];
  artists: { id: string; name: string }[];
  playlists: Playlist[];
  setPlaylists: React.Dispatch<React.SetStateAction<Playlist[]>>;
  listsStatus?: React.ReactNode;
}

type Dialog =
  | { kind: 'create' }
  | { kind: 'search' }
  | { kind: 'delete'; playlist: Playlist }
  | { kind: 'remove'; song: Song };

export function PlaylistsView({
  onSelectPlaylist, onSelectSong, selectedPlaylistId, recentSongIds, songs, artists, playlists, setPlaylists, listsStatus,
}: PlaylistsViewProps) {
  const { t } = useTranslation();
  const [createdOnly, setCreatedOnly] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [search, setSearch] = useState('');
  const [matchLimit, setMatchLimit] = useState(15);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [savedSongs, setSavedSongs] = useState<Song[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const artistNames = useMemo(() => new Map(artists.map(artist => [String(artist.id), artist.name])), [artists]);
  const recent = useMemo(() => {
    const byId = new Map(songs.map(song => [song.id, song]));
    return Array.from(new Set(recentSongIds)).map(id => byId.get(id)).filter((song): song is Song => !!song);
  }, [songs, recentSongIds]);
  const favorites = useMemo(() => songs.filter(song => song.isFavorite), [songs]);

  const shortcuts = [
    { id: 'recentes', name: t('playlists.recent'), songs: recent, icon: History, more: 'playlists.viewAllRecent' },
    { id: 'favoritas', name: t('playlists.favorites'), songs: favorites, icon: Heart, more: 'playlists.viewAllFavorites' },
  ];
  const shortcut = shortcuts.find(list => list.id === selectedPlaylistId);
  const playlist = shortcut ?? playlists.find(list => list.id === selectedPlaylistId);
  const editableId = shortcut ? null : selectedPlaylistId;
  const tracks = shortcut?.songs ?? savedSongs;

  useEffect(() => {
    setSavedSongs(null);
    setLoadFailed(false);
    if (!editableId) return;
    const controller = new AbortController();

    async function loadSongs() {
      try {
        const response = await fetch(`/api/playlists/${editableId}`, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (controller.signal.aborted) return;
        setSavedSongs(data.songs.map((song: Song) => ({ ...song, id: String(song.id) })));
      } catch {
        if (!controller.signal.aborted) setLoadFailed(true);
      }
    }

    loadSongs();
    return () => controller.abort();
  }, [editableId, attempt]);

  function credits(song: Song) {
    const ids = song.artistIds?.length ? song.artistIds : [song.artistId];
    return ids.map(id => artistNames.get(String(id))).filter(Boolean).join(', ');
  }

  function findSongs() {
    const term = searchKey(search);
    if (!term) return [];
    const existing = new Set(savedSongs?.map(song => song.id));
    const results: Song[] = [];
    for (const song of songs) {
      if (existing.has(song.id)) continue;
      if (searchKey(song.title).includes(term) || searchKey(credits(song)).includes(term)) {
        results.push(song);
        if (results.length > matchLimit) break;
      }
    }
    return results;
  }

  function closeDialog() {
    setDialog(null);
    setSearch('');
    setMatchLimit(15);
    setError('');
  }

  function updateSongs(next: Song[]) {
    setSavedSongs(next);
    setPlaylists(lists => lists.map(list => list.id === editableId
      ? { ...list, playlist_songs: [{ count: next.length }] }
      : list));
  }

  async function submit(change: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await change();
      closeDialog();
    } catch {
      setError(dialog?.kind === 'delete' || dialog?.kind === 'remove' ? 'common.deleteError' : 'common.saveError');
    } finally {
      setBusy(false);
    }
  }

  async function createPlaylist(name: string) {
    const response = await fetch('/api/playlists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, description: '', date: null }),
    });
    if (!response.ok) throw new Error();
    const { playlist } = await response.json();
    const created = { ...playlist, id: String(playlist.id), playlist_songs: [{ count: 0 }] };
    setPlaylists(lists => [created, ...lists]);
  }

  async function addSong(song: Song) {
    if (!editableId || !savedSongs) return;
    const response = await fetch(`/api/playlists/${editableId}/songs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ songId: song.id }),
    });
    if (!response.ok) throw new Error();
    updateSongs([...savedSongs, song]);
  }

  async function confirmRemoval() {
    if (dialog?.kind === 'delete') {
      const id = dialog.playlist.id;
      const response = await fetch(`/api/playlists/${id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error();
      setPlaylists(lists => lists.filter(list => list.id !== id));
    }
    if (dialog?.kind === 'remove' && editableId && savedSongs) {
      const id = dialog.song.id;
      const response = await fetch(`/api/playlists/${editableId}/songs/${id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error();
      updateSongs(savedSongs.filter(song => song.id !== id));
    }
  }

  function songButton(song: Song, adding = false) {
    return (
      <button type="button" className="playlist-track" disabled={busy}
        onClick={() => adding ? submit(() => addSong(song)) : onSelectSong(song.id)}>
        <SongCover song={song} className="playlist-cover" iconSize={18} />
        <span className="playlist-name">
          <strong>{song.title}</strong>
          <small>{credits(song) || t('songbook.unknownArtist')}</small>
        </span>
        {adding && <Plus size={19} />}
      </button>
    );
  }

  function renderDialog() {
    if (!dialog) return null;
    const common = { busy, onClose: closeDialog };
    const warning = error && <p role="alert">{t(error)}</p>;
    if (dialog.kind === 'create') {
      return (
        <PlaylistDialog title={t('playlists.newPlaylist')} {...common}>
          {warning}
          <PlaylistNameForm busy={busy} onSubmit={name => submit(() => createPlaylist(name))} />
        </PlaylistDialog>
      );
    }
    if (dialog.kind === 'search') {
      const matches = findSongs();
      return (
        <PlaylistDialog title={t('playlists.addSongTitle')} {...common}>
          {warning}
          <div className="playlist-search">
            <Search size={18} />
            <input type="search" autoFocus autoComplete="off" placeholder={t('playlists.searchPlaceholder')}
              aria-label={t('playlists.searchPlaceholder')} value={search} disabled={busy}
              onChange={event => { setMatchLimit(15); setSearch(event.target.value); }} />
          </div>
          {matches.length > 0 ? (
            <ul className="playlist-results custom-scrollbar">
              {matches.slice(0, matchLimit).map(song => <li key={song.id}>{songButton(song, true)}</li>)}
              {matches.length > matchLimit && (
                <li><button type="button" className="playlist-text-btn" onClick={() => setMatchLimit(n => n + 15)}>
                  {t('discovery.more')}
                </button></li>
              )}
            </ul>
          ) : search.trim() && <p className="playlist-message" role="status">{t('playlists.noSongsFound')}</p>}
        </PlaylistDialog>
      );
    }
    const deleting = dialog.kind === 'delete';
    return (
      <PlaylistDialog title={t(deleting ? 'playlists.deleteConfirmTitle' : 'playlists.removeConfirmTitle')} {...common}>
        {warning}
        <p className="playlist-confirm">
          {deleting
            ? t('playlists.deleteConfirmMessage', { name: dialog.playlist.name })
            : t('playlists.removeConfirmMessage', { title: dialog.song.title })}
        </p>
        <div className="playlist-decision">
          <button type="button" onClick={closeDialog} disabled={busy}>{t('common.cancel')}</button>
          <button type="button" onClick={() => submit(confirmRemoval)} disabled={busy}>
            {busy ? t('common.wait') : t(deleting ? 'playlists.confirmDelete' : 'playlists.removeFromList')}
          </button>
        </div>
      </PlaylistDialog>
    );
  }

  const action = selectedPlaylistId ? (
    <button type="button" className="jumas-primary" onClick={() => onSelectPlaylist(null)}>
      <ChevronLeft size={19} />{t('common.back')}
    </button>
  ) : (
    <button type="button" className="jumas-primary" disabled={!!listsStatus} onClick={() => setDialog({ kind: 'create' })}>
      <Plus size={18} />{t('playlists.newPlaylist')}
    </button>
  );

  return (
    <main className="jumas-page">
      <SectionHeading title={t('songbook.playlists')} action={action} />
      {selectedPlaylistId ? (
        <section className="playlist-detail">
          <div className="playlist-detail-heading">
            <div>
              <h2>{playlist?.name}</h2>
              {tracks && <small>{t('library.songs', { count: tracks.length })}</small>}
            </div>
            {editableId && tracks && tracks.length > 0 && (
              <button type="button" className="jumas-primary" onClick={() => setDialog({ kind: 'search' })}>
                <Plus size={18} />{t('playlists.addSongTitle')}
              </button>
            )}
          </div>
          {loadFailed ? (
            <div className="load-error" role="alert">
              <p>{t('playlists.loadError')}</p>
              <button type="button" onClick={() => setAttempt(value => value + 1)}>{t('library.again')}</button>
            </div>
          ) : !tracks ? (
            <p className="playlist-message" role="status">{t('common.loading')}</p>
          ) : tracks.length === 0 ? (
            <div className="playlist-empty">
              <Music size={28} />
              <p>{t('playlists.emptyPlaylist')}</p>
              {editableId && (
                <button type="button" className="jumas-primary" onClick={() => setDialog({ kind: 'search' })}>
                  <Plus size={18} />{t('playlists.addFirstSong')}
                </button>
              )}
            </div>
          ) : (
            <ul className="playlist-tracks">
              {tracks.map(song => (
                <li key={song.id}>
                  {songButton(song)}
                  {editableId && (
                    <button type="button" className="playlist-icon-btn playlist-destructive"
                      title={t('playlists.removeFromList')} aria-label={`${t('playlists.removeFromList')} · ${song.title}`}
                      onClick={() => setDialog({ kind: 'remove', song })}>
                      <Trash2 size={17} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <>
          <div className="playlist-filters" role="group" aria-label={t('playlists.title')}>
            <button type="button" aria-pressed={!createdOnly} onClick={() => setCreatedOnly(false)}>
              {t('playlists.tabAll')}
            </button>
            <button type="button" aria-pressed={createdOnly} onClick={() => setCreatedOnly(true)}>
              {t('playlists.tabCreated')}
            </button>
          </div>

          {!createdOnly && (
            <div className="playlist-shortcuts">
              {shortcuts.map(list => (
                <section key={list.id}>
                  <h2>
                    <button type="button" onClick={() => onSelectPlaylist(list.id)}>
                      <span className="playlist-emblem"><list.icon size={23} strokeWidth={1.7} /></span>
                      <span className="playlist-name">
                        <strong>{list.name}</strong>
                        <small>{t('library.songs', { count: list.songs.length })}</small>
                      </span>
                      <ChevronRight size={20} />
                    </button>
                  </h2>
                  {list.songs.length > 0 && (
                    <ul>
                      {list.songs.slice(0, 3).map(song => <li key={song.id}>{songButton(song)}</li>)}
                    </ul>
                  )}
                  {list.songs.length > 3 && (
                    <button type="button" className="playlist-text-btn" onClick={() => onSelectPlaylist(list.id)}>
                      {t(list.more, { count: list.songs.length })}
                      <ChevronRight size={16} />
                    </button>
                  )}
                </section>
              ))}
            </div>
          )}

          {listsStatus || (playlists.length > 0 ? (
            <ul className="playlist-collection" aria-label={t('playlists.tabCreated')}>
              {playlists.map(list => {
                const count = list.playlist_songs?.[0]?.count;
                return (
                  <li key={list.id}>
                    <button type="button" className="playlist-open" onClick={() => onSelectPlaylist(list.id)}>
                      <span className="playlist-emblem"><ListMusic size={22} /></span>
                      <span className="playlist-name">
                        <strong>{list.name}</strong>
                        {count != null && <small>{t('library.songs', { count })}</small>}
                      </span>
                    </button>
                    <button type="button" className="playlist-icon-btn playlist-destructive"
                      title={t('playlists.deleteList')} aria-label={`${t('playlists.deleteList')} · ${list.name}`}
                      onClick={() => setDialog({ kind: 'delete', playlist: list })}>
                      <Trash2 size={17} />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="playlist-empty">
              <ListMusic size={28} />
              <p>{t('playlists.emptyLists')}</p>
            </div>
          ))}
        </>
      )}
      {renderDialog()}
    </main>
  );
}
