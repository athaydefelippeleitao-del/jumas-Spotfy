import React, { useMemo, useState } from 'react';
import { ArrowRight, BookOpen, ChevronRight, Crown, Edit2, LayoutGrid, List, Music, Plus, Search, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { InstallButton } from './InstallButton';

export type Book = { id: string; name: string; image?: string; pdfUrl?: string };
type Song = { id: string; title: string; number: number; songbookId: string; category: string };

interface LibraryProps {
  books: Book[];
  songs: Song[];
  loading: boolean;
  loadingSongs: boolean;
  error: boolean;
  admin: boolean;
  onRetry: () => void;
  onEdit: (book: Book | null) => void;
  onDelete: (book: Book, count: number) => void;
  onOpen: (book: Book, count: number) => void;
  onSearch: (query: string) => void;
}

export function searchKey(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

export function Library({ books, songs, loading, loadingSongs, error, admin,
  onRetry, onEdit, onDelete, onOpen, onSearch }: LibraryProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [list, setList] = useState(() => {
    try { return localStorage.getItem('jumas-books') === 'list'; } catch { return false; }
  });
  const counts = useMemo(() => {
    const result = new Map<string, number>();
    for (const song of songs) result.set(song.songbookId, (result.get(song.songbookId) ?? 0) + 1);
    return result;
  }, [songs]);

  const setView = (isList: boolean) => {
    setList(isList);
    try { localStorage.setItem('jumas-books', isList ? 'list' : 'grid'); } catch { /* modo privado */ }
  };
  const term = searchKey(query);
  const matches = term && books.filter(book => searchKey(book.name).includes(term));
  const search = () => onSearch(query.trim());

  return (
    <main className="library">
      <section className="shrine">
        <div className="shrine-copy">
          <div className="identity"><Crown size={20} strokeWidth={1.6} />{t('library.identity')}</div>
          <h1>{t('library.title')}</h1>
          <InstallButton />
          <form role="search" onSubmit={event => { event.preventDefault(); search(); }}
            onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setSuggestionsOpen(false); }}>
            <div className="library-search">
              <Search size={21} />
              <input name="library" placeholder={t('library.searchHint')} aria-label={t('library.search')}
                autoComplete="off" value={query} onFocus={() => setSuggestionsOpen(true)}
                onChange={e => { setQuery(e.target.value); setSuggestionsOpen(true); }}
                onKeyDown={e => { if (e.key === 'Escape') setSuggestionsOpen(false); }} />
              {query && <button type="button" aria-label={t('users.clear')} onClick={() => setQuery('')}><X size={18} /></button>}
              <button type="submit" className="search-go" aria-label={t('common.search')}><ArrowRight size={20} /></button>
            </div>
            {matches && suggestionsOpen && (
              <div className="suggestions" onMouseDown={event => event.preventDefault()}>
                {matches.slice(0, 4).map(book => (
                  <button type="button" key={book.id} onClick={() => onOpen(book, counts.get(book.id) || 0)}>
                    <BookOpen size={17} />{book.name}
                  </button>
                ))}
                <button type="submit"><Search size={17} />{t('library.searchAll')}<ChevronRight size={16} /></button>
              </div>
            )}
          </form>
        </div>
      </section>

      <div className="library-heading">
        <h2>{t('library.books')}</h2>
        <div className="heading-rule" />
        {admin && (
          <button className="create-book" onClick={() => onEdit(null)} title={t('songbook.newSongbookTitle')}>
            <Plus size={19} /><span>{t('songbook.newSongbookTitle')}</span>
          </button>
        )}
        <div className="view-switch">
          <button aria-pressed={!list} title={t('library.grid')} onClick={() => setView(false)}><LayoutGrid size={18} /></button>
          <button aria-pressed={list} title={t('library.list')} onClick={() => setView(true)}><List size={20} /></button>
        </div>
      </div>
      {error && (
        <div className="load-error" role="alert">
          {t('library.error')} <button onClick={onRetry}>{t('library.again')}</button>
        </div>
      )}
      <div className={list ? 'book-list' : 'book-grid'} aria-busy={loading}>
        {loading && Array.from({ length: 6 }, (_, i) => <div key={i} className="book-placeholder" />)}
        {books.map((book, index) => {
          const count = counts.get(book.id) || 0;
          return (
            <article className="book" key={book.id}>
              <button className="book-link" onClick={() => onOpen(book, count)}>
                <div className="book-cover">
                  <BookOpen size={36} strokeWidth={1.3} />
                  {book.image && <img loading={index < 4 ? 'eager' : 'lazy'} decoding="async" src={book.image} alt="" referrerPolicy="no-referrer"
                    onError={event => { event.currentTarget.hidden = true; }} key={book.image} />}
                </div>
                <div className="book-info">
                  <h3>{book.name}</h3>
                  <span>
                    {loadingSongs && !count ? '…' : count === 0 && book.pdfUrl ? t('songbook.viewPdf') : t('library.songs', { count })}
                  </span>
                </div>
                {list && !admin && <ChevronRight size={19} />}
              </button>
              {admin && (
                <div className="book-edit">
                  <button title={t('common.edit')} onClick={() => onEdit(book)}><Edit2 size={15} /></button>
                  <button title={t('common.delete')} onClick={() => onDelete(book, count)} disabled={loadingSongs}><Trash2 size={15} /></button>
                </div>
              )}
            </article>
          );
        })}
      </div>
      {!loading && !books.length && !error && (
        <div className="my-12 text-center text-text-secondary">
          <Music className="mx-auto mb-4" />
          {t(admin ? 'songbook.emptyStateDesc' : 'songbook.emptyStateDescLimited')}
        </div>
      )}
    </main>
  );
}
