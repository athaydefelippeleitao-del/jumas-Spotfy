import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Heart, Music, Plus, Search, Trash2, User, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { searchKey, type Book } from './Library';
import { SectionHeading } from './SectionHeading';

type Artist = { id: string; name: string; photoUrl?: string };
type Item = {
  id: string; title: string; number: number; songbookId: string; category: string;
  artistId?: string; artistIds?: string[]; isFavorite?: boolean; view_count?: number;
};

export function useSongSearch(songs: Item[], books: Book[], artists: Artist[], query: string,
  global: boolean, bookId: string | null, category: string) {
  const term = searchKey(query);
  const byBook = useMemo(() => new Map(books.map(b => [b.id, b])), [books]);
  const byArtist = useMemo(() => new Map(artists.map(a => [a.id, a])), [artists]);
  const active = global || !!bookId;
  // Normalize once when the catalog is opened, not for each keystroke.
  const index = useMemo(() => active ? songs.map(song => ({
    song, title: searchKey(song.title),
    artists: [...new Set([song.artistId, ...(song.artistIds ?? [])])].filter(Boolean) as string[],
  })) : [], [songs, active]);
  return useMemo(() => {
    const artistMatches = term ? artists.filter(a => searchKey(a.name).includes(term)) : artists;
    const bookMatches = term ? books.filter(b => searchKey(b.name).includes(term)) : books;
    const bookIds = new Set(bookMatches.map(b => b.id));
    const artistIds = new Set(artistMatches.map(a => a.id));
    const filteredSongs = !active ? [] : index.filter(({song, title, artists: ids}) => {
      if (!global && song.songbookId !== bookId) return false;
      if (!term) return global || category === 'Todos' || song.category === category;
      return title.includes(term) || String(song.number).includes(term)
        || bookIds.has(song.songbookId) || ids.some(id => artistIds.has(id));
    }).map(({song}) => song).sort((a, b) =>
      global && !term ? (b.view_count ?? 0) - (a.view_count ?? 0) : a.number - b.number);
    return { filteredSongs, artistMatches, bookMatches, byBook, byArtist, term };
  }, [active, artists, books, index, byBook, byArtist, term, global, bookId, category]);
}

const tabs = ['all', 'songs', 'books', 'artists'] as const;
const labels = ['discovery.all', 'discovery.songs', 'library.books', 'songbook.artists'];
const batch = 30;

type Props = {
  query: string;
  onQuery: (query: string) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  results: ReturnType<typeof useSongSearch>;
  selected: string | null;
  compact: boolean;
  onBack: () => void;
  openSong: (id: string) => void;
  openBook: (book: Book) => void;
  openArtist: (id: string) => void;
  toggleFavorite: (id: string) => void;
  onDelete?: (song: Item) => void;
  onCreate?: () => void;
  loading: boolean;
  failed: boolean;
  retry: () => void;
};

export function SearchView({ query, onQuery, inputRef, results, selected, compact, onBack,
  openSong, openBook, openArtist, toggleFavorite, onDelete, onCreate, loading, failed, retry }: Props) {
  const { t } = useTranslation();
  const { filteredSongs, bookMatches, artistMatches, byBook, byArtist, term } = results;
  const [tab, setTab] = useState<typeof tabs[number]>('all');
  const [limit, setLimit] = useState(batch);
  const scroll = useRef(0);
  useLayoutEffect(() => {
    window.scrollTo(0, compact ? 0 : scroll.current);
    return () => { if (!compact) scroll.current = window.scrollY; };
  }, [compact]);
  const changeTab = (next: typeof tab) => { setTab(next); setLimit(batch); };
  const all = tab === 'all';
  const popular = all && !term;
  const books = (all && term) || tab === 'books' ? bookMatches : [];
  const artists = (all && term) || tab === 'artists' ? artistMatches : [];
  const songs = all || tab === 'songs' ? filteredSongs : [];
  const total = books.length + artists.length + songs.length;
  const more = (next: typeof tab, count: number) => (
    <button type="button" className="find-more" onClick={() => {
      if (all && (next !== 'songs' || popular)) changeTab(next);
      else setLimit(n => n + batch);
    }}>{t('discovery.more')} <span>({count})</span><ChevronRight size={16}/></button>
  );

  return (
    <main className={compact ? 'find-page find-compact custom-scrollbar' : 'find-page jumas-page'}>
      {compact ? (
        <button className="find-back" onClick={onBack}><ChevronLeft size={17} />{t('discovery.back')}</button>
      ) : (
        <SectionHeading title={t('library.navigationSearch')} action={onCreate && (
          <button className="jumas-primary" onClick={onCreate} title={t('songbook.newSong')} aria-label={t('songbook.newSong')}>
            <Plus size={18}/><span>{t('songbook.newSong')}</span>
          </button>
        )} />
      )}
      <form role="search" className="find-input" onSubmit={e => { e.preventDefault(); inputRef.current?.blur(); }}>
        <Search size={21} />
        <input type="search" name="search" autoComplete="off" ref={inputRef} value={query}
          onChange={e => { onQuery(e.target.value); setLimit(batch); }}
          placeholder={t('discovery.hint')} aria-label={t('library.search')} />
        {query && <button type="button" aria-label={t('discovery.clear')}
          onClick={() => { onQuery(''); setLimit(batch); inputRef.current?.focus(); }}><X size={18} /></button>}
      </form>
      <div className="find-tabs hide-scrollbar" role="group" aria-label={t('discovery.results')}>
        {tabs.map((name, i) => <button key={name} aria-pressed={tab === name} onClick={() => changeTab(name)}>{t(labels[i])}</button>)}
      </div>
      {failed && <div className="load-error" role="alert">{t('library.error')} <button onClick={retry}>{t('library.again')}</button></div>}
      {loading && <div className="load-error" role="status">{t('common.loading')}</div>}
      {!failed && !loading && !total && <div className="find-empty" role="status">
        <Search size={30} /><h2>{t('discovery.none')}</h2><p>{t('discovery.suggest')}</p>
      </div>}
      {books.length > 0 && <section>
        <h2>{t('library.books')} <small>{books.length}</small></h2>
        <div className="find-grid">
          {books.slice(0, all ? 3 : limit).map(book => <button key={book.id} onClick={() => openBook(book)}>
            <Thumbnail src={book.image} /><span>{book.name}</span><ChevronRight size={17} />
          </button>)}
        </div>
        {books.length > (all ? 3 : limit) && more('books', books.length)}
      </section>}
      {artists.length > 0 && <section>
        <h2>{t('songbook.artists')} <small>{artists.length}</small></h2>
        <div className="find-grid">
          {artists.slice(0, all ? 3 : limit).map(artist => <button key={artist.id} onClick={() => openArtist(artist.id)}>
            <Thumbnail src={artist.photoUrl} artist /><span>{artist.name}</span><ChevronRight size={17} />
          </button>)}
        </div>
        {artists.length > (all ? 3 : limit) && more('artists', artists.length)}
      </section>}
      {songs.length > 0 && <section>
        <h2 aria-live="polite">{popular ? t('songbook.topSongs') : t('discovery.songs')}
          {!popular && <small>{songs.length}</small>}
        </h2>
        <ol className="find-rows">
          {songs.slice(0, popular ? 10 : limit).map((song, i) => {
            const book = byBook.get(song.songbookId);
            const artist = byArtist.get(song.artistId || song.artistIds?.[0] || '');
            return <li key={song.id}>
              <button type="button" className="index-row" aria-current={selected === song.id ? 'true' : undefined}
                onClick={() => openSong(song.id)}>
                {popular && <span className="find-rank">{i + 1}</span>}
                <Thumbnail src={book?.image} />
                <span className="min-w-0">
                  <span className="index-title">{song.title}</span>
                  <span className="index-subtitle">{[artist?.name, book?.name, song.number].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
              <button className="find-favorite" onClick={() => toggleFavorite(song.id)} aria-pressed={!!song.isFavorite}
                aria-label={t(song.isFavorite ? 'songbook.removeFromFavorites' : 'songbook.addToFavorites')}>
                <Heart size={18} fill={song.isFavorite ? 'currentColor' : 'none'} />
              </button>
              {onDelete && <button className="find-delete" aria-label={t('songbook.deleteSong')} onClick={() => onDelete(song)}><Trash2 size={16} /></button>}
            </li>;
          })}
        </ol>
        {songs.length > (popular ? 10 : limit) && more('songs', songs.length)}
      </section>}
    </main>
  );
}

function Thumbnail({ src, artist = false }: { src?: string; artist?: boolean }) {
  return <span className={artist ? 'find-thumb artist' : 'find-thumb'}>
    {artist ? <User size={19}/> : src ? <BookOpen size={18}/> : <Music size={18}/>}
    {src && <img key={src} src={src} loading="lazy" decoding="async" alt="" referrerPolicy="no-referrer"
      onError={event => { event.currentTarget.hidden = true; }} />}
  </span>;
}
