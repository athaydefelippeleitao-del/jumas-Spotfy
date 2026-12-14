import React, { useEffect, useRef, useState } from 'react';
import { Heart, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

type Entry = { id: string; number: number; title: string; category: string; isFavorite?: boolean };
interface Props {
  songs: Entry[];
  selected: string | null;
  open: (id: string) => void;
  favorite: (id: string) => void;
  remove?: (item: Entry) => void;
}

const pageSize = 48;

export function BookIndex({ songs, selected, open, favorite, remove }: Props) {
  const { t } = useTranslation();
  const more = useRef<HTMLButtonElement>(null);
  // O filtro continua consultando o livro inteiro, mesmo antes de rolar.
  const [limit, setLimit] = useState(() => matchMedia('(max-width: 900px)').matches ? pageSize : Infinity);
  const next = () => setLimit(n => n + pageSize);
  useEffect(() => {
    const marker = more.current;
    if (!marker || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect();
        next();
      }
    }, { root: marker.closest('.custom-scrollbar'), rootMargin: '0px 0px 450px' });
    observer.observe(marker);
    return () => observer.disconnect();
  }, [limit, songs.length]);

  return (
    <>
      <ul className="index-rows">
        {songs.slice(0, limit).map((song, i) => (
          <li key={song.id} className="relative group" aria-setsize={songs.length} aria-posinset={i + 1}>
            <button onClick={() => open(song.id)} className={`index-row ${remove ? 'with-edit' : ''}`}
              aria-current={selected === song.id ? 'true' : undefined}>
              <span className="index-number">{song.number}</span>
              <span className="min-w-0">
                <span className="index-title">{song.title}</span>
                <span className="index-subtitle">{song.category}</span>
              </span>
            </button>
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
              <button onClick={() => favorite(song.id)}
                className={`p-2 transition-colors ${song.isFavorite ? 'text-red-500' : 'text-text-secondary hover:text-red-500'}`}
                aria-pressed={!!song.isFavorite}
                title={t(song.isFavorite ? 'songbook.removeFromFavorites' : 'songbook.addToFavorites')}>
                <Heart size={18} fill={song.isFavorite ? 'currentColor' : 'none'} />
              </button>
              {remove && (
                <button onClick={() => remove(song)} aria-label={t('songbook.deleteSong')}
                  className="p-2 text-text-secondary hover:text-red-500 rounded-xl transition-colors md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100">
                  <Trash2 size={18} />
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {limit < songs.length && <button className="find-more" ref={more} onClick={next}>{t('discovery.more')}</button>}
    </>
  );
}
