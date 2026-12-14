import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { categories as initialCategories } from '../data/mockData';
import { ChevronLeft, Search, Music, Maximize2, Minimize2, Plus, Trash2, Edit2, ChevronRight, Heart, FileText, ExternalLink, Minus, Type, Play, Pause, FastForward, Rewind, MousePointer2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { DeleteConfirmModal } from './DeleteConfirmModal';
import { DeleteSongbookConfirmModal } from './DeleteSongbookConfirmModal';
import { ManageCategoriesModal } from './ManageCategoriesModal';
import { ManageArtistsModal } from './ManageArtistsModal';
import { PdfViewer } from './PdfViewer';
import { Header, type Destination } from './Header';
import { Library, searchKey, type Book } from './Library';
import { UserManagementModal } from './UserManagementModal';
import { ProfileView } from './ProfileView';
import { Tuner } from './Tuner';
import { PlaylistsView } from './PlaylistsView';
import { AcademyView } from './AcademyView';
import { AddToPlaylistModal } from './AddToPlaylistModal';
import { Toast, ToastType } from './Toast';
import { Settings, User, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { renderSongContent, extractChords, extractCustomChords } from '../utils/chordParser';
import { ChordDiagrams } from './ChordDiagrams';
import { SongCover } from './SongCover';
import { loadFromCache, saveToCache } from '../hooks/useOfflineCache';

const AddSongModal = React.lazy(() => import('./AddSongModal').then(module => ({ default: module.AddSongModal })));
const AddSongbookModal = React.lazy(() => import('./AddSongbookModal').then(module => ({ default: module.AddSongbookModal })));
const AdminSettingsModal = React.lazy(() => import('./AdminSettingsModal').then(module => ({ default: module.AdminSettingsModal })));
function groupSongLinks(song?: { videoUrl?: string; videoUrls?: string[] }) {
  const recordings: string[] = [];
  const documents: { url: string; type: 'pdf' | 'source' }[] = [];
  const urls = song?.videoUrls?.length ? song.videoUrls : song?.videoUrl ? [song.videoUrl] : [];
  for (const url of urls) {
    let parsed: URL;
    try {
      parsed = new URL(url, window.location.origin);
    } catch {
      recordings.push(url);
      continue;
    }
    if (parsed.pathname.toLowerCase().endsWith('.pdf')) {
      documents.push({ url, type: 'pdf' });
    } else if (parsed.hostname === 'alvarezroquebenjamin-ctrl.github.io' && parsed.pathname.startsWith('/cancionerobenja/')) {
      documents.push({ url, type: 'source' });
    } else {
      recordings.push(url);
    }
  }
  return { recordings, documents };
}

export const Songbook: React.FC = () => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const favoritesKey = `favorites:${user?.id}`;
  const historyKey = `recentSongIds:${user?.id}`;

  // O catálogo é compartilhado. Somente os IDs dos favoritos pertencem à conta.
  const applyCachedFavorites = (catalog: any[]) => {
    const favorites = new Set(loadFromCache<string[]>(favoritesKey) ?? []);
    return catalog.map(song => ({ ...song, isFavorite: favorites.has(song.id) }));
  };

  const [songbooks, setSongbooks] = useState<Book[]>(() => {
    const cached = loadFromCache<any[]>('songbooks');
    return cached && cached.length > 0 ? cached : [];
  });
  const [categories, setCategories] = useState<string[]>(initialCategories);
  const [artists, setArtists] = useState<{id: string, name: string, photoUrl?: string, biography?: string}[]>(() => {
    const cached = loadFromCache<any[]>('artists');
    return cached && cached.length > 0 ? cached : [];
  });
  const [songs, setSongs] = useState<any[]>(() => {
    return applyCachedFavorites(loadFromCache<any[]>('songs') ?? []);
  });
  const [playlists, setPlaylists] = useState<any[]>([]);
  const [isLoadingSongbooks, setIsLoadingSongbooks] = useState(true);
  const [isLoadingSongs, setIsLoadingSongs] = useState(true);

  useEffect(() => {
    if (user && songs.length) {
      saveToCache(favoritesKey, songs.filter(song => song.isFavorite).map(song => song.id));
    }
  }, [songs, favoritesKey, user]);

  const [loadAttempt, setLoadAttempt] = useState(0);
  const [catalogError, setCatalogError] = useState(false);
  const [songsError, setSongsError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const get = async (resource: string) => {
      const response = await fetch('/api/' + resource, { signal });
      if (!response.ok) throw new Error(resource);
      const data = await response.json();
      return { rows: data[resource], offline: response.headers.has('X-Offline') };
    };

    setCatalogError(false);
    setSongsError(false);
    setIsLoadingSongbooks(true);
    setIsLoadingSongs(true);

    get('songbooks').then(({ rows }) => {
      if (signal.aborted) return;
      const fresh = rows.map((book: Book) => ({ ...book, id: String(book.id) }));
      setSongbooks(fresh);
      saveToCache('songbooks', fresh);
    }).catch(() => {
      if (!signal.aborted) setCatalogError(true);
    }).finally(() => {
      if (!signal.aborted) setIsLoadingSongbooks(false);
    });

    get('songs').then(({ rows, offline }) => {
      if (signal.aborted) return;
      const fresh = rows.map((song: any) => ({
        ...song,
        id: String(song.id),
        songbookId: String(song.songbookId),
        artistId: song.artistId ? String(song.artistId) : null,
        artistIds: (song.artistIds || []).map(String),
        isFavorite: !!song.isFavorite,
      }));
      setSongs(offline ? applyCachedFavorites(fresh) : fresh);
      saveToCache('songs', fresh.map(({ isFavorite, ...song }) => song));
    }).catch(() => {
      if (!signal.aborted) setSongsError(true);
    }).finally(() => {
      if (!signal.aborted) setIsLoadingSongs(false);
    });

    get('artists').then(({ rows }) => {
      if (signal.aborted) return;
      const fresh = rows.map((artist: any) => ({ ...artist, id: String(artist.id) }));
      setArtists(fresh);
      saveToCache('artists', fresh);
    }).catch(() => { /* mantém os artistas disponíveis offline */ });

    get('playlists').then(({ rows }) => {
      if (!signal.aborted) setPlaylists(rows.map((playlist: any) => ({ ...playlist, id: String(playlist.id) })));
    }).catch(() => { /* as listas pessoais precisam de conexão */ });
    return () => controller.abort();
  }, [loadAttempt]);

  const [activeSongbookId, setActiveSongbookId] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState('Todos');
  const [selectedSongId, setSelectedSongId] = useState<string | null>(null);
  const [selectedArtistProfileId, setSelectedArtistProfileId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isAddSongbookModalOpen, setIsAddSongbookModalOpen] = useState(false);
  const [songbookToEdit, setSongbookToEdit] = useState<{id: string, name: string, image?: string, pdfUrl?: string} | null>(null);
  const [songToDelete, setSongToDelete] = useState<{id: string, title: string} | null>(null);
  const [songToEdit, setSongToEdit] = useState<any>(null);
  const [songbookToDelete, setSongbookToDelete] = useState<{id: string, name: string, songCount: number} | null>(null);
  const [isGlobalSearchActive, setIsGlobalSearchActive] = useState(false);
  const [readingMode, setReadingMode] = useState(false);
  const pendingBook = React.useRef<string | null>(null);
  const [isListsActive, setIsListsActive] = useState(false);
  const [wasInLists, setWasInLists] = useState(false);
  const [isProfileActive, setIsProfileActive] = useState(false);
  const [isPdfActive, setIsPdfActive] = useState(false);
  const [isManageCategoriesModalOpen, setIsManageCategoriesModalOpen] = useState(false);
  const [isManageArtistsModalOpen, setIsManageArtistsModalOpen] = useState(false);
  const [isManageUsersModalOpen, setIsManageUsersModalOpen] = useState(false);
  const [isAdminSettingsModalOpen, setIsAdminSettingsModalOpen] = useState(false);
  const [isTunerActive, setIsTunerActive] = useState(false);
  const [isAcademyActive, setIsAcademyActive] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: ToastType; isVisible: boolean }>({
    message: '',
    type: 'success',
    isVisible: false
  });
  const [recentSongIds, setRecentSongIds] = useState<string[]>(() => loadFromCache<string[]>(historyKey) ?? []);

  useEffect(() => {
    if (user) saveToCache(historyKey, recentSongIds, Number.MAX_SAFE_INTEGER);
  }, [recentSongIds, historyKey, user]);

  useEffect(() => {
    if (selectedSongId) {
      setRecentSongIds(prev => {
        const filtered = prev.filter(id => id !== selectedSongId);
        return [selectedSongId, ...filtered].slice(0, 20);
      });
    }
  }, [selectedSongId]);
  useEffect(() => {
    if (selectedSongId && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
      accumulatedScrollRef.current = 0;
      setIsAutoScrolling(false);
    }
  }, [selectedSongId]);

  const [isAddToPlaylistModalOpen, setIsAddToPlaylistModalOpen] = useState(false);
  const [songToAddToPlaylist, setSongToAddToPlaylist] = useState<string | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('jumas-score-size'));
      if (saved >= 6 && saved <= 32) return saved;
    } catch { /* modo privado */ }
    return window.innerWidth < 560 ? 14 : 16;
  });

  useEffect(() => {
    try { localStorage.setItem('jumas-score-size', String(fontSize)); } catch { /* modo privado */ }
  }, [fontSize]);
  const [activeChord, setActiveChord] = useState<string | null>(null);
  const [songTab, setSongTab] = useState<'principal' | 'simplified' | 'lyrics'>('principal');

  const [isAutoScrolling, setIsAutoScrolling] = useState(false);
  const [showAutoScrollPanel, setShowAutoScrollPanel] = useState(false);
  const isAutoScrollingRef = React.useRef(false);
  const accumulatedScrollRef = React.useRef(0);
  
  useEffect(() => {
    isAutoScrollingRef.current = isAutoScrolling;
  }, [isAutoScrolling]);

  const [scrollSpeed, setScrollSpeed] = useState(50); // 1-100
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const handleScroll = () => {
      // With relative scrolling, we don't need to sync a position ref.
      // We just reset the sub-pixel accumulator if the user scrolls manually
      // while auto-scroll is off to ensure a clean start.
      if (!isAutoScrollingRef.current) {
        accumulatedScrollRef.current = 0;
      }
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => container.removeEventListener('scroll', handleScroll);
  }, [selectedSongId]); // Re-attach when song changes

  useEffect(() => {
    if (!showAutoScrollPanel) {
      setIsAutoScrolling(false);
    }
  }, [showAutoScrollPanel]);

  useEffect(() => {
    if (!isAutoScrolling) return;
    
    let lastTime = performance.now();
    let accumulated = 0;
    let frameId: number;
    let active = true;

    // Find the actual scrollable element - walk up the DOM tree
    const findScrollableElement = (): HTMLElement | null => {
      let el = scrollContainerRef.current;
      while (el) {
        if (el.scrollHeight > el.clientHeight + 5) {
          return el;
        }
        el = el.parentElement;
      }
      return null;
    };

    const tick = (now: number) => {
      if (!active) return;

      const delta = Math.min(now - lastTime, 100); // cap to avoid huge jumps
      lastTime = now;

      // Speed: 5px/s (1%) to 305px/s (100%)
      const speed = (5 + (scrollSpeed * 3)) / 1000;
      accumulated += speed * delta;

      if (accumulated >= 1) {
        const move = Math.floor(accumulated);
        accumulated -= move;
        
        const scrollEl = findScrollableElement();
        
        if (scrollEl) {
          // Scroll the found scrollable element
          const prevTop = scrollEl.scrollTop;
          scrollEl.scrollTop = prevTop + move;
          
          const isAtBottom = Math.ceil(scrollEl.scrollTop + scrollEl.clientHeight) >= scrollEl.scrollHeight - 5;
          if (isAtBottom) {
            setIsAutoScrolling(false);
            return;
          }
        } else {
          // Fallback: scroll the window
          const prevY = window.scrollY;
          window.scrollBy(0, move);
          
          const isAtBottom = Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight - 5;
          if (isAtBottom || window.scrollY === prevY) {
            setIsAutoScrolling(false);
            return;
          }
        }
      }
      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => {
      active = false;
      cancelAnimationFrame(frameId);
    };
  }, [isAutoScrolling, scrollSpeed]);

  useEffect(() => {
    setActiveChord(null);
    setSongTab('principal');
    setIsAutoScrolling(false);
  }, [selectedSongId]);

  useEffect(() => { setActiveChord(null); }, [songTab]);

  const searchInputRef = React.useRef<HTMLInputElement>(null);

  // Derive categories for the active songbook or favorites
  const currentSongs = isListsActive 
    ? songs.filter(s => s.isFavorite)
    : songs.filter(s => s.songbookId === activeSongbookId);
    
  const currentCategories = Array.from(new Set(currentSongs.map(s => s.category)));
  const displayCategories = categories.filter(c => currentCategories.includes(c));
  const customCategories = currentCategories.filter(c => !categories.includes(c)).sort();
  const finalCategories = Array.from(new Set(['Todos', ...displayCategories, ...customCategories]));

  const topSongs = React.useMemo(() => isGlobalSearchActive
    ? [...songs].sort((a, b) => (b.view_count || 0) - (a.view_count || 0)).slice(0, 10)
    : [], [songs, isGlobalSearchActive]);
  useEffect(() => {
    if (!selectedSongId) setReadingMode(false);
  }, [selectedSongId]);

  useEffect(() => {
    if (!readingMode) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setReadingMode(false);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [readingMode]);

  useEffect(() => {
    if (activeSongbookId || isListsActive) {
      if (finalCategories.length > 0 && !finalCategories.includes(activeCategory)) {
        setActiveCategory('Todos');
      } else if (finalCategories.length === 0) {
        setActiveCategory('Todos');
      }
    }
  }, [activeSongbookId, isListsActive, songs]);

  const handleAddOrEditSongbook = async (newSongbook: { id: string; name: string; image?: string; pdfUrl?: string }, importedSongs?: any[]) => {
    let bookCreated = false;
    try {
      if (songbookToEdit) {
        const res = await fetch(`/api/songbooks/${newSongbook.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...newSongbook,
            // Unchanged attachments may be large legacy data URLs. Leave them in place.
            pdfUrl: newSongbook.pdfUrl === songbookToEdit.pdfUrl ? undefined : newSongbook.pdfUrl ?? null
          })
        });
        if (res.ok) {
          setSongbooks(prev => prev.map(sb => sb.id === newSongbook.id ? newSongbook : sb));
          alert('Cancioneiro atualizado com sucesso!');
        } else {
          const data = await res.json().catch(() => null);
          throw new Error(data?.error || t('songbook.saveRetry'));
        }
      } else {
        const res = await fetch('/api/songbooks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newSongbook)
        });
        if (res.ok) {
          bookCreated = true;
          const data = await res.json();
          const createdSb = { ...data.songbook, id: data.songbook.id.toString() };
          setSongbooks(prev => [...prev, createdSb]);
          
          // Automatically select the new songbook
          setActiveSongbookId(createdSb.id);
          setSearchQuery('');
          
          // If it has a PDF and no songs are being imported, show the PDF view
          if (createdSb.pdfUrl && (!importedSongs || importedSongs.length === 0)) {
            setIsPdfActive(true);
          } else {
            setIsPdfActive(false);
          }
          
          if (importedSongs && importedSongs.length > 0) {
            for (const s of importedSongs) {
              const imported = await fetch('/api/songs', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...s, songbookId: createdSb.id })
              });
              if (!imported.ok) throw new Error(t('songbook.importIncomplete'));
            }
            // Refresh songs
            const songRes = await fetch('/api/songs');
            if (songRes.ok) {
              const songData = await songRes.json();
              setSongs(songData.songs.map((s: any) => ({ 
                ...s, 
                id: s.id.toString(), 
                songbookId: s.songbookId.toString(),
                artistId: s.artistId?.toString(),
                artistIds: s.artistIds || [],
                isFavorite: !!s.isFavorite
              })));
            }
          }
          alert('Cancioneiro criado com sucesso!');
        } else {
          const data = await res.json().catch(() => null);
          throw new Error(data?.error || t('songbook.saveRetry'));
        }
      }
    } catch (error) {
      if (!bookCreated) throw error;
      // The book already exists. Retrying creation could add it a second time.
      alert(t('songbook.importIncomplete'));
    }
    
    setSongbookToEdit(null);
  };

  const handleAddSong = async (newSong: { 
    id?: string; 
    title: string; 
    category: string; 
    number: number; 
    content: string; 
    content_simplified?: string;
    content_lyrics?: string;
    songbookId: string; 
    artistId?: string; 
    imageUrl?: string; 
    videoUrl?: string;
    videoUrls?: string[];
  }) => {
    try {
      if (newSong.id) {
        // Edit existing song
        const res = await fetch(`/api/songs/${newSong.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newSong)
        });
        
        if (res.ok) {
          const saved = await res.json();
          const changes = 'imageUrl' in saved ? { ...newSong, imageUrl: saved.imageUrl } : newSong;
          setSongs(prev => prev.map(s => s.id === newSong.id ? { ...s, ...changes } : s));
          
          if (!categories.includes(newSong.category)) {
            setCategories(prev => [...prev, newSong.category]);
          }
        } else {
          alert('Erro ao editar cifra');
        }
      } else {
        // Add new song
        const res = await fetch('/api/songs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newSong)
        });
        
        if (res.ok) {
          const data = await res.json();
          const songEntry = {
            ...data.song,
            id: data.song.id.toString(),
            songbookId: data.song.songbookId.toString(),
            artistId: data.song.artistId ? data.song.artistId.toString() : null,
            artistIds: data.song.artistIds || [],
            isFavorite: !!data.song.isFavorite,
            videoUrl: data.song.videoUrl,
            videoUrls: data.song.videoUrls || []
          };
          
          setSongs(prev => [...prev, songEntry].sort((a, b) => a.number - b.number));
          
          if (!categories.includes(newSong.category)) {
            setCategories(prev => [...prev, newSong.category]);
          }
          
          setActiveSongbookId(songEntry.songbookId);
          setActiveCategory(songEntry.category);
          setSelectedSongId(songEntry.id);
          setSelectedArtistProfileId(null);
        } else {
          alert('Erro ao adicionar cifra');
        }
      }
    } catch (error) {
      console.error('Failed to save song', error);
      alert('Erro de conexão ao salvar cifra');
    }
    setSongToEdit(null);
  };

  const handleDeleteSong = async (id: string) => {
    try {
      const res = await fetch(`/api/songs/${id}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        setSongs(prev => prev.filter(s => s.id !== id));
        if (selectedSongId === id) {
          setSelectedSongId(null);
        }
      }
    } catch (error) {
      console.error('Failed to delete song', error);
    }
  };

  const incrementViewCount = async (id: string) => {
    try {
      await fetch(`/api/songs/${id}/view`, { method: 'POST' });
      setSongs(prev => prev.map(s => s.id === id ? { ...s, view_count: (s.view_count || 0) + 1 } : s));
    } catch (error) {
      console.error('Failed to increment view count', error);
    }
  };

  const showToast = (message: string, type: ToastType = 'success') => {
    setToast({ message, type, isVisible: true });
  };

  const toggleFavorite = async (id: string) => {
    try {
      const res = await fetch(`/api/songs/${id}/favorite`, {
        method: 'POST'
      });
      if (res.ok) {
        const data = await res.json();
        setSongs(prev => prev.map(s => s.id === id ? { ...s, isFavorite: data.isFavorite } : s));
        showToast(data.isFavorite ? t('songbook.addedToFavorites') : t('songbook.removedFromFavorites'));
      } else if (res.status === 401) {
        showToast(t('songbook.mustBeLoggedIn'), 'error');
      } else {
        const data = await res.json();
        showToast(data.error || t('songbook.errorFavoriting'), 'error');
      }
    } catch (error) {
      console.error('Failed to toggle favorite', error);
      showToast(t('profile.connError'), 'error');
    }
  };

  const searchTerm = searchKey(searchQuery);
  const filteredSongs = React.useMemo(() => {
    if (!isGlobalSearchActive && !activeSongbookId) return [];
    return songs.filter(song => {
      if (!isGlobalSearchActive && song.songbookId !== activeSongbookId) return false;
      if (!searchTerm) return isGlobalSearchActive || activeCategory === 'Todos' || song.category === activeCategory;
      const book = songbooks.find(item => item.id === song.songbookId);
      const byArtist = artists.some(artist =>
        (artist.id === song.artistId || song.artistIds?.includes(artist.id)) && searchKey(artist.name).includes(searchTerm));
      return byArtist || searchKey(song.title).includes(searchTerm) || String(song.number).includes(searchTerm)
        || !!(book && searchKey(book.name).includes(searchTerm));
    }).sort((a, b) => a.number - b.number);
  }, [songs, artists, songbooks, searchTerm, activeCategory, activeSongbookId, isGlobalSearchActive]);

  const filteredArtists = isGlobalSearchActive && searchTerm
    ? artists.filter(artist => searchKey(artist.name).includes(searchTerm)) : [];

  const handleNextSong = () => {
    if (!selectedSongId || filteredSongs.length <= 1) return;
    const currentIndex = filteredSongs.findIndex(s => s.id === selectedSongId);
    const nextIndex = (currentIndex + 1) % filteredSongs.length;
    setSelectedSongId(filteredSongs[nextIndex].id);
  };

  const handlePrevSong = () => {
    if (!selectedSongId || filteredSongs.length <= 1) return;
    const currentIndex = filteredSongs.findIndex(s => s.id === selectedSongId);
    const prevIndex = (currentIndex - 1 + filteredSongs.length) % filteredSongs.length;
    setSelectedSongId(filteredSongs[prevIndex].id);
  };

  const selectedSong = songs.find(s => s.id === selectedSongId);
  const { recordings, documents } = groupSongLinks(selectedSong);
  const chordContent = songTab === 'principal' ? selectedSong?.content :
    songTab === 'simplified' ? selectedSong?.content_simplified : '';
  const activeSongbook = songbooks.find(sb => sb.id === activeSongbookId);
  useEffect(() => {
    if (!pendingBook.current || isLoadingSongs) return;
    if (pendingBook.current === activeSongbookId && activeSongbook?.pdfUrl && !currentSongs.length && !songsError && !selectedSongId) {
      setIsPdfActive(true);
    }
    pendingBook.current = null;
  }, [activeSongbookId, isLoadingSongs, currentSongs.length, activeSongbook?.pdfUrl, songsError, selectedSongId]);

  const selectedArtist = selectedSong?.artistId ? artists.find(a => a.id === selectedSong?.artistId) : null;
  const selectedArtistProfile = artists.find(a => a.id === selectedArtistProfileId);

  const navigate = (destination: Destination, query = '') => {
    setActiveSongbookId(null);
    setActiveCategory('Todos');
    setSelectedSongId(null);
    setSelectedArtistProfileId(null);
    setSelectedPlaylistId(null);
    setWasInLists(false);
    setIsPdfActive(false);
    setShowAutoScrollPanel(false);
    setSearchQuery(query);
    setIsGlobalSearchActive(destination === 'search');
    setIsListsActive(destination === 'lists');
    setIsProfileActive(destination === 'profile');
    setIsTunerActive(destination === 'tuner');
    setIsAcademyActive(destination === 'academy');
    if (destination === 'search') {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  };

  const section = isListsActive ? 'lists' : isAcademyActive ? 'academy' : isProfileActive ? 'profile'
    : isTunerActive ? 'tuner' : isGlobalSearchActive ? 'search' : 'home';
  const header = <Header section={section} navigate={navigate} />;
  const retryCatalog = () => setLoadAttempt(attempt => attempt + 1);
  const waitingForSongs = isLoadingSongs && !songs.length;

  const renderModals = () => (
    <>
      {isAddModalOpen && (
        <React.Suspense fallback={<div className="modal-wait" role="status">{t('common.loading')}</div>}>
          <AddSongModal
            isOpen={isAddModalOpen}
            onClose={() => {
              setIsAddModalOpen(false);
              setSongToEdit(null);
            }}
            onAdd={handleAddSong}
            categories={categories}
            songbooks={songbooks}
            activeSongbookId={activeSongbookId || songbooks[0]?.id || ''}
            artists={artists}
            editData={songToEdit}
          />
        </React.Suspense>
      )}

      {isAddSongbookModalOpen && (
        <React.Suspense fallback={<div className="modal-wait" role="status">{t('common.loading')}</div>}>
          <AddSongbookModal
            isOpen={isAddSongbookModalOpen}
            onClose={() => {
              setIsAddSongbookModalOpen(false);
              setSongbookToEdit(null);
            }}
            onAdd={handleAddOrEditSongbook}
            editData={songbookToEdit}
          />
        </React.Suspense>
      )}

      <DeleteConfirmModal
        isOpen={!!songToDelete}
        onClose={() => setSongToDelete(null)}
        onConfirm={() => {
          if (songToDelete) {
            handleDeleteSong(songToDelete.id);
            setSongToDelete(null);
          }
        }}
        songTitle={songToDelete?.title || ''}
      />

      <DeleteSongbookConfirmModal 
        isOpen={!!songbookToDelete}
        onClose={() => setSongbookToDelete(null)}
        songbookName={songbookToDelete?.name || ''}
        songCount={songbookToDelete?.songCount || 0}
        onConfirm={async () => {
          if (songbookToDelete) {
            try {
              const res = await fetch(`/api/songbooks/${songbookToDelete.id}`, { method: 'DELETE' });
              if (res.ok) {
                setSongbooks(prev => prev.filter(item => item.id !== songbookToDelete.id));
                setSongs(prev => prev.filter(s => s.songbookId !== songbookToDelete.id));
              }
            } catch (error) {
              console.error('Failed to delete songbook', error);
            } finally {
              setSongbookToDelete(null);
            }
          }
        }}
      />

      <ManageCategoriesModal
        isOpen={isManageCategoriesModalOpen}
        onClose={() => setIsManageCategoriesModalOpen(false)}
        categories={categories}
        onUpdateCategories={setCategories}
        songs={songs}
        onUpdateSongs={setSongs}
      />

      <ManageArtistsModal
        isOpen={isManageArtistsModalOpen}
        onClose={() => setIsManageArtistsModalOpen(false)}
        artists={artists}
        onUpdateArtists={setArtists}
        songs={songs}
        onUpdateSongs={setSongs}
      />

      {isAdmin && isManageUsersModalOpen && (
        <UserManagementModal onClose={() => setIsManageUsersModalOpen(false)} />
      )}

      {isAdminSettingsModalOpen && (
        <React.Suspense fallback={<div className="modal-wait" role="status">{t('common.loading')}</div>}>
          <AdminSettingsModal
            isOpen={isAdminSettingsModalOpen}
            onClose={() => setIsAdminSettingsModalOpen(false)}
          />
        </React.Suspense>
      )}
    </>
  );

  if (isListsActive) {
    return (
      <>
        {header}
        <div className="flex-1 flex flex-col overflow-hidden">
          <PlaylistsView 
            recentSongIds={recentSongIds}
            onSelectPlaylist={(id) => {
              setSelectedPlaylistId(id);
            }}
            onSelectSong={(id) => {
              const song = songs.find(s => s.id === id);
              if (song) {
                setActiveSongbookId(song.songbookId);
                setSelectedSongId(id);
                setIsListsActive(false);
                setWasInLists(true);
                setIsTunerActive(false);
                setIsPdfActive(false);
                incrementViewCount(id);
              }
            }}
            selectedPlaylistId={selectedPlaylistId}
            songs={songs}
            artists={artists}
            playlists={playlists}
            setPlaylists={setPlaylists}
          />
        </div>
        {renderModals()}
        <AddToPlaylistModal 
          isOpen={isAddToPlaylistModalOpen}
          onClose={() => setIsAddToPlaylistModalOpen(false)}
          songId={songToAddToPlaylist}
          playlists={playlists}
          onAdd={async (playlistId, songId) => {
            try {
              const res = await fetch(`/api/playlists/${playlistId}/songs`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ songId })
              });
              if (res.ok) {
                setIsAddToPlaylistModalOpen(false);
              } else {
                const data = await res.json();
                showToast(data.error || 'Erro ao adicionar música', 'error');
              }
            } catch (error) {
              console.error('Failed to add song to playlist', error);
              showToast('Erro ao adicionar música', 'error');
            }
          }}
          showToast={showToast}
        />
      </>
    );
  }

  if (isAcademyActive) {
    return (
      <>
        {header}
        <div className="flex-1 flex flex-col overflow-hidden">
          <AcademyView />
        </div>
        {renderModals()}
      </>
    );
  }

  if (isProfileActive) {
    return (
      <>
        {header}
        <div className="flex-1 container mx-auto max-w-7xl p-4 md:p-6 overflow-y-auto">
          <ProfileView 
            onOpenUserManagement={() => setIsManageUsersModalOpen(true)}
            onOpenCategoryManagement={() => setIsManageCategoriesModalOpen(true)}
            onOpenArtistManagement={() => setIsManageArtistsModalOpen(true)}
            onOpenAddSongbook={() => setIsAddSongbookModalOpen(true)}
            onOpenAdminSettings={() => setIsAdminSettingsModalOpen(true)}
          />
        </div>
        {renderModals()}
      </>
    );
  }

  if (isTunerActive) {
    return (
      <>
        {header}
        <div className="flex-1 container mx-auto max-w-7xl p-4 md:p-6 overflow-y-auto pb-24">
          <div className="bg-bg-elevated rounded-3xl border border-border-color shadow-sm overflow-hidden min-h-[600px] flex flex-col">
            <div className="p-4 md:p-6 border-b border-border-color bg-bg-elevated/80 backdrop-blur-md flex items-center gap-4 sticky top-0 z-10">
              <button 
                className="p-2 bg-bg-secondary rounded-full text-text-secondary hover:text-text-primary transition-colors flex items-center gap-2"
                onClick={() => setIsTunerActive(false)}
                title={t("common.back")}
              >
                <ChevronLeft size={24} />
                <span className="sr-only">{t('common.back')}</span>
              </button>
              <h2 className="font-bold text-xl text-text-primary">{t('songbook.tuner')}</h2>
            </div>
            <div className="flex-1 flex flex-col">
              <Tuner />
            </div>
          </div>
        </div>
        {renderModals()}
      </>
    );
  }



  if (!activeSongbookId && !selectedSongId && !isGlobalSearchActive) {
    return (
      <>
        {header}
        <Library
          books={songbooks}
          songs={songs}
          loading={isLoadingSongbooks && !songbooks.length}
          loadingSongs={isLoadingSongs}
          error={(catalogError && !songbooks.length) || (songsError && !songs.length)}
          admin={isAdmin}
          onRetry={retryCatalog}
          onEdit={book => {
            setSongbookToEdit(book);
            setIsAddSongbookModalOpen(true);
          }}
          onDelete={(book, songCount) => setSongbookToDelete({ id: book.id, name: book.name, songCount })}
          onOpen={(book, count) => {
            pendingBook.current = isLoadingSongs && !count ? book.id : null;
            setActiveSongbookId(book.id);
            setActiveCategory('Todos');
            setIsPdfActive(!isLoadingSongs && !songsError && count === 0 && !!book.pdfUrl);
          }}
          onSearch={query => navigate('search', query)}
        />
        {renderModals()}
      </>
    );
  }

  return (
    <>
      {header}
      <div className={`reader ${readingMode && selectedSong ? 'reading-mode' : ''}`}>
        {/* Categories Sidebar (Desktop) / Header (Mobile) */}
      <div className={`reader-side ${selectedSongId || selectedArtistProfileId || isPdfActive ? "collapsed-on-mobile" : ""}`}>
        
        {/* Back to Songbooks & Title */}
        <div className="book-title">
          {!isGlobalSearchActive ? (
            <>
              <button 
                onClick={() => {
                  setActiveSongbookId(null);
                  setSelectedSongId(null);
                  setSelectedArtistProfileId(null);
                  setSearchQuery('');
                  setIsPdfActive(false);
                }}
                className="return-books group"
              >
                <ChevronLeft size={20} className="group-hover:-translate-x-1 transition-transform" />
                <span className="font-medium text-sm">{t('library.books')}</span>
              </button>
              <div className="flex items-center justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <h2 className="font-bold text-2xl md:text-xl text-text-primary tracking-tight leading-tight line-clamp-2">
                    {activeSongbook?.name}
                  </h2>
                </div>
                <div className="flex items-center gap-1">
                  {activeSongbook?.pdfUrl && (
                    <button 
                      onClick={() => {
                        pendingBook.current = null;
                        setIsPdfActive(!isPdfActive);
                        setSelectedSongId(null);
                        setSelectedArtistProfileId(null);
                      }}
                      className={`p-2 rounded-full transition-colors ${isPdfActive ? 'bg-jumas-green text-white shadow-lg shadow-jumas-green/20' : 'text-text-secondary hover:text-jumas-green bg-bg-secondary md:bg-transparent md:p-1'}`}
                      title={isPdfActive ? t('songbook.viewChords') : t('songbook.viewPdf')}
                    >
                      {isPdfActive ? <Music size={18} /> : <FileText size={18} />}
                    </button>
                  )}
                  {isAdmin && (
                    <button 
                      onClick={() => {
                        setSongbookToEdit(activeSongbook || null);
                        setIsAddSongbookModalOpen(true);
                      }}
                      className="text-text-secondary hover:text-jumas-green p-2 bg-bg-secondary rounded-full md:bg-transparent md:p-1 transition-colors"
                      title={t('songbook.editSongbook')}
                    >
                      <Edit2 size={16} />
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold text-2xl md:text-xl text-text-primary tracking-tight leading-tight">
                {t('songbook.globalSearch')}
              </h2>
              <button 
                onClick={() => {
                  setIsGlobalSearchActive(false);
                  setSelectedArtistProfileId(null);
                  setSearchQuery('');
                  setSelectedSongId(null);
                }}
                className="text-text-secondary hover:text-red-500 p-2 bg-bg-secondary rounded-full transition-colors"
                title={t('songbook.closeSearch')}
              >
                <Plus size={20} className="rotate-45" />
              </button>
            </div>
          )}
        </div>

        {!isGlobalSearchActive && !isTunerActive && (
          <div className="category-browser">
            <div className="flex items-center justify-between px-2 mb-3">
              <h2 className="font-bold text-xs uppercase tracking-wider text-text-secondary">{t('songbook.categories')}</h2>
              <div className="flex items-center gap-1">
                {isAdmin && (
                  <div className="hidden md:flex items-center gap-1">
                    <button 
                      onClick={() => setIsManageArtistsModalOpen(true)}
                      className="flex items-center gap-1.5 text-text-secondary hover:text-jumas-green p-1.5 hover:bg-bg-secondary rounded-lg transition-all group"
                      title={t('profile.manageArtists')}
                    >
                      <User size={16} />
                    </button>
                    <button 
                      onClick={() => setIsManageCategoriesModalOpen(true)}
                      className="flex items-center gap-1.5 text-text-secondary hover:text-jumas-green p-1.5 hover:bg-bg-secondary rounded-lg transition-all group"
                      title={t('profile.manageCategories')}
                    >
                      <Settings size={16} />
                    </button>
                    <button 
                      onClick={() => setIsManageUsersModalOpen(true)}
                      className="flex items-center gap-1.5 text-text-secondary hover:text-jumas-green p-1.5 hover:bg-bg-secondary rounded-lg transition-all group"
                      title={t('profile.manageUsers')}
                    >
                      <ShieldCheck size={16} />
                    </button>
                  </div>
                )}
                <button 
                  onClick={() => {
                    setIsProfileActive(true);
                    setIsGlobalSearchActive(false);
                    setIsListsActive(false);
                    setIsPdfActive(false);
                    setActiveSongbookId(null);
                    setSelectedSongId(null);
                    setSelectedArtistProfileId(null);
                  }}
                  className="flex items-center gap-1.5 text-text-secondary hover:text-jumas-green p-1.5 hover:bg-bg-secondary rounded-lg transition-all group"
                  title={t('profile.title')}
                >
                  <Settings size={16} />
                </button>
              </div>
            </div>
            <div className="categories custom-scrollbar">
              {finalCategories.map((cat, index) => {
                const isActive = activeCategory === cat && !searchQuery;
                return (
                  <button
                    key={`sidebar-cat-${cat}-${index}`}
                    onClick={() => { 
                      setActiveCategory(cat); 
                      setSelectedSongId(null); 
                      setSelectedArtistProfileId(null);
                      setSearchQuery(''); 
                    }}
                    aria-pressed={isActive}
                  >
                    {cat === 'Todos' ? t('songbook.all') : cat}
                  </button>
                );
              })}
              {!isLoadingSongs && !currentSongs.length && !songsError && (
                <div className="px-4 py-3 text-sm text-text-secondary text-center w-full">
                  {t('songbook.noSongs')}
                </div>
              )}
            </div>
          </div>
        )}
        
        {isAdmin && (
          <div className="pt-4 border-t border-border-color mt-auto">
            <button
              onClick={() => setIsAddModalOpen(true)}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-jumas-green/10 text-jumas-green hover:bg-jumas-green hover:text-white rounded-xl transition-all font-bold shadow-sm"
            >
              <Plus size={20} />
              {t('songbook.newSong')}
            </button>
          </div>
        )}
      </div>

      {/* Song List */}
      <div className={`song-list ${selectedSongId || selectedArtistProfileId || isPdfActive ? 'collapsed-on-mobile' : ''}`}>
        <div className="p-4 border-b border-border-color bg-bg-elevated">
          <div className="relative w-full">
            <input
              ref={searchInputRef}
              aria-label={t("common.search")}
              type="text"
              placeholder={isGlobalSearchActive ? t('songbook.searchSongArtist') : t('songbook.searchSongNumber')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-bg-secondary border border-border-color text-text-primary rounded-2xl md:rounded-xl py-3 md:py-2.5 pl-4 pr-10 focus:outline-none focus:ring-2 focus:ring-jumas-green/50 focus:border-jumas-green transition-all text-sm md:text-base"
            />
            <div className="absolute right-0 top-0 h-full px-4 pointer-events-none flex items-center text-text-secondary">
              <Search size={18} />
            </div>
          </div>
        </div>
        <div className="overflow-y-auto flex-1 p-2 custom-scrollbar min-h-0">
          <AnimatePresence mode="popLayout">
            {isGlobalSearchActive && !searchQuery && topSongs.length > 0 && (
              <div className="mb-8">
                <h3 className="px-4 py-2 text-lg font-black text-text-primary tracking-tight">{t('songbook.topSongs')}</h3>
                <motion.ul className="flex flex-col gap-1">
                  {topSongs.map((song, index) => (
                    <motion.li 
                      key={`top-${song.id}-${index}`}
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                    >
                      <button
                        onClick={() => {
                          setSelectedSongId(song.id);
                          setIsPdfActive(false);
                          setIsTunerActive(false);
                          incrementViewCount(song.id);
                        }}
                        className="w-full text-left px-4 py-3 rounded-2xl hover:bg-bg-secondary transition-all flex items-center gap-4 group"
                      >
                        <span className="text-lg font-bold text-text-secondary w-6 text-center group-hover:text-jumas-green transition-colors">
                          {index + 1}
                        </span>
                        <SongCover 
                          song={song} 
                          artist={artists.find(a => a.id === song.artistId)} 
                          className="w-12 h-12 rounded-xl"
                          iconSize={20}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="block text-base font-bold text-text-primary truncate">{song.title}</span>
                            <ShieldCheck size={14} className="text-blue-500 flex-shrink-0" />
                          </div>
                          <span className="block text-xs text-text-secondary truncate mt-0.5">
                            {(song.artistIds && song.artistIds.length > 0) ? song.artistIds.map(id => artists.find(a => a.id === id)?.name).filter(Boolean).join(', ') : (artists.find(a => a.id === song.artistId)?.name || t('songbook.unknownArtist'))}
                          </span>
                        </div>
                      </button>
                    </motion.li>
                  ))}
                </motion.ul>
              </div>
            )}

            {filteredArtists.length > 0 && (
              <div className="mb-4">
                <h3 className="px-4 py-2 text-xs font-bold text-text-secondary uppercase tracking-wider">{t('songbook.artists')}</h3>
                <motion.ul className="flex flex-col gap-1.5">
                  {filteredArtists.map((artist, index) => (
                    <motion.li 
                      key={`artist-${artist.id}-${index}`}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                    >
                      <button
                        onClick={() => {
                          setSelectedArtistProfileId(artist.id);
                          setSelectedSongId(null);
                          setIsPdfActive(false);
                          setIsTunerActive(false);
                        }}
                        className={`w-full text-left px-4 py-3 rounded-2xl md:rounded-xl transition-all duration-200 border flex items-center gap-3 ${
                          selectedArtistProfileId === artist.id 
                            ? 'bg-jumas-green/10 font-bold text-jumas-green border-jumas-green/20 shadow-sm' 
                            : 'text-text-primary bg-bg-elevated md:bg-transparent hover:bg-bg-secondary border-transparent'
                        }`}
                      >
                        {artist.photoUrl ? (
                          <img src={artist.photoUrl} alt={artist.name} className="w-8 h-8 rounded-full object-cover border border-border-color" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-bg-secondary border border-border-color flex items-center justify-center text-text-secondary">
                            <User size={14} />
                          </div>
                        )}
                        <span className="text-sm md:text-base leading-tight truncate font-medium">{artist.name}</span>
                      </button>
                    </motion.li>
                  ))}
                </motion.ul>
              </div>
            )}

            {waitingForSongs ? (
              <div role="status" className="p-3 text-text-secondary">
                <span className="sr-only">{t('common.loading')}</span>
                {Array.from({ length: 6 }, (_, i) => <div className="song-placeholder" key={i} />)}
              </div>
            ) : songsError && !songs.length ? (
              <div className="load-error" role="alert">{t('library.error')} <button onClick={retryCatalog}>{t('library.again')}</button></div>
            ) : (filteredSongs.length > 0 || filteredArtists.length > 0) ? (
              <div className="mb-4">
                {filteredArtists.length > 0 && (
                  <h3 className="px-4 py-2 text-xs font-bold text-text-secondary uppercase tracking-wider">Músicas</h3>
                )}
                <ul className="index-rows">
                  {filteredSongs.map(song => (
                    <li key={song.id} className="relative group">
                    <button
                      onClick={() => {
                        setSelectedSongId(song.id);
                        setIsPdfActive(false);
                        setIsTunerActive(false);
                        incrementViewCount(song.id);
                      }}
                      className={`index-row ${isAdmin ? 'with-edit' : ''}`}
                      aria-current={selectedSongId === song.id ? 'true' : undefined}
                    >
                      <span className="index-number">{song.number}</span>
                      <div className="min-w-0">
                        <span className="index-title">{song.title}</span>
                        <span className="index-subtitle">
                          {isGlobalSearchActive ? songbooks.find(book => book.id === song.songbookId)?.name : song.category}
                        </span>
                      </div>
                    </button>
                    <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(song.id);
                        }}
                        className={`p-2 transition-colors ${song.isFavorite ? 'text-red-500' : 'text-text-secondary hover:text-red-500'}`}
                        title={song.isFavorite ? t('songbook.removeFromFavorites') : t('songbook.addToFavorites')}
                      >
                        <Heart size={18} fill={song.isFavorite ? "currentColor" : "none"} />
                      </button>
                      {isAdmin && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setSongToDelete({ id: song.id, title: song.title });
                          }}
                          className={`p-2 text-text-secondary hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-colors opacity-100 md:opacity-0 md:group-hover:opacity-100 ${selectedSongId === song.id ? 'opacity-100' : ''}`}
                          aria-label={t('songbook.deleteSong')}
                        >
                          <Trash2 size={18} />
                        </button>
                      )}
                    </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="p-12 text-center text-text-secondary flex flex-col items-center"
              >
                <div className="w-16 h-16 bg-bg-secondary rounded-full flex items-center justify-center mb-4">
                  <Music size={32} className="opacity-20" />
                </div>
                <p className="text-sm font-medium mb-4">{t('songbook.noSongsFound')}</p>
                {activeSongbook?.pdfUrl && (
                  <button
                    onClick={() => {
                      setIsPdfActive(true);
                      setSelectedSongId(null);
                    }}
                    className="flex items-center gap-2 px-4 py-2 bg-jumas-green text-white rounded-xl font-bold hover:bg-green-700 transition-colors shadow-md shadow-jumas-green/20"
                  >
                    <FileText size={18} />
                    {t('songbook.viewOriginalPdf')}
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Song Details */}
      <div className={`score ${!selectedSongId && !isPdfActive && !selectedArtistProfileId ? 'collapsed-on-mobile' : ''}`}>
        <AnimatePresence mode="wait">
          {isPdfActive && activeSongbook?.pdfUrl ? (
            <motion.div
              key="pdf-viewer"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex flex-col h-full"
            >
              <div className="p-3 border-b border-border-color bg-bg-elevated/80 backdrop-blur-md flex items-center justify-between gap-3 sticky top-0 z-10">
                <div className="flex items-center gap-3 md:gap-4 overflow-hidden flex-1">
                  <button 
                    className="p-2 bg-bg-secondary rounded-full text-text-secondary hover:text-text-primary transition-colors flex items-center gap-2"
                    onClick={() => setIsPdfActive(false)}
                    title={t('common.back')}
                  >
                    <ChevronLeft size={24} />
                    <span className="hidden md:inline font-bold text-sm">{t('common.back')}</span>
                  </button>
                  <div className="overflow-hidden">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="bg-jumas-green/10 text-jumas-green text-[10px] md:text-xs font-bold px-1.5 py-0.5 rounded uppercase tracking-wider">
                        {t('pdf.title')}
                      </span>
                    </div>
                    <h2 className="font-bold text-lg md:text-2xl text-text-primary tracking-tight truncate">{activeSongbook.name}</h2>
                  </div>
                </div>
                <button 
                  onClick={() => setIsPdfActive(false)}
                  className="hidden sm:block px-4 py-2 bg-bg-secondary text-text-primary hover:bg-jumas-green hover:text-white rounded-xl transition-all font-bold text-sm"
                >
                  {t('songbook.backToChords')}
                </button>
              </div>
              <div className="flex-1 bg-bg-secondary/20 relative min-h-0">
                <PdfViewer base64Url={activeSongbook.pdfUrl} />
              </div>
            </motion.div>
          ) : selectedSong ? (
            <motion.div 
              key={selectedSong.id}
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.02 }}
              transition={{ duration: 0.2 }}
              className="flex flex-col h-full relative"
            >
              <div className="score-head">
                <div className="flex items-center gap-3 md:gap-4 overflow-hidden w-full md:flex-1">
                  <button 
                    className="p-2 bg-bg-secondary rounded-full text-text-secondary hover:text-text-primary transition-colors flex items-center gap-2 flex-shrink-0"
                    onClick={() => {
                      setSelectedSongId(null);
                      if (wasInLists) {
                        setIsListsActive(true);
                        setWasInLists(false);
                      }
                    }}
                    title={t("common.back")}
                  >
                    <ChevronLeft size={24} />
                    <span className="hidden md:inline font-bold text-sm">{t('common.back')}</span>
                  </button>
                  <div className="overflow-hidden flex-1">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="bg-jumas-green/10 text-jumas-green text-[10px] md:text-xs font-bold px-1.5 py-0.5 rounded uppercase tracking-wider flex-shrink-0">
                        #{selectedSong.number}
                      </span>
                      <span className="text-[10px] md:text-xs text-text-secondary font-bold uppercase tracking-widest truncate">
                        {selectedSong.category}
                      </span>
                    </div>
                    <h2>{selectedSong.title}</h2>
                  </div>
                  <button type="button" className="icon-button shrink-0" onClick={() => setReadingMode(value => !value)}
                    title={t(readingMode ? 'library.exitRead' : 'library.read')} aria-pressed={readingMode}>
                    {readingMode ? <Minimize2 size={19} /> : <Maximize2 size={19} />}
                  </button>
                </div>
                <div className="score-controls hide-scrollbar">
                  <div className="flex items-center bg-bg-secondary rounded-xl p-1 mr-1">
                    <button 
                      onClick={() => setShowAutoScrollPanel(!showAutoScrollPanel)}
                      className={`p-1.5 rounded-lg transition-all flex items-center justify-center ${showAutoScrollPanel ? 'bg-jumas-green text-white shadow-md' : 'text-text-secondary hover:text-jumas-green hover:bg-bg-primary'}`}
                      title={showAutoScrollPanel ? t('songbook.hideScrollControls') : t('songbook.showScrollControls')}
                    >
                      <motion.div
                         animate={{ rotate: showAutoScrollPanel ? 180 : 0 }}
                         transition={{ duration: 0.3 }}
                      >
                        <MousePointer2 size={18} />
                      </motion.div>
                    </button>
                    <div className="w-px h-4 bg-border-color mx-1" />
                    <button 
                      onClick={() => setFontSize(prev => Math.max(6, prev - 2))}
                      className="p-1.5 text-text-secondary hover:text-jumas-green hover:bg-bg-primary rounded-lg transition-all flex items-center justify-center"
                      title={t('songbook.decreaseFont')}
                    >
                      <Minus size={16} />
                      <Type size={14} className="ml-0.5" />
                    </button>
                    <div className="w-px h-4 bg-border-color mx-1" />
                    <button 
                      onClick={() => setFontSize(prev => Math.min(32, prev + 2))}
                      className="p-1.5 text-text-secondary hover:text-jumas-green hover:bg-bg-primary rounded-lg transition-all flex items-center justify-center"
                      title={t('songbook.increaseFont')}
                    >
                      <Plus size={16} />
                      <Type size={18} className="ml-0.5" />
                    </button>
                  </div>
                  <button
                    onClick={() => {
                      setSongToAddToPlaylist(selectedSong.id);
                      setIsAddToPlaylistModalOpen(true);
                    }}
                    className="p-2.5 rounded-xl text-text-secondary hover:text-jumas-green hover:bg-bg-secondary transition-all"
                    title={t('playlists.addToList')}
                  >
                    <Plus size={20} />
                  </button>
                  <button
                    onClick={() => toggleFavorite(selectedSong.id)}
                    className={`p-2.5 rounded-xl transition-all ${selectedSong.isFavorite ? 'text-red-500 bg-red-50 dark:bg-red-900/20' : 'text-text-secondary hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20'}`}
                    title={selectedSong.isFavorite ? t('songbook.removeFromFavorites') : t('songbook.addToFavorites')}
                  >
                    <Heart size={20} fill={selectedSong.isFavorite ? "currentColor" : "none"} />
                  </button>
                  <div className="flex items-center bg-bg-secondary rounded-xl p-1 mr-1 md:mr-2">
                    <button 
                      onClick={handlePrevSong}
                      className="p-1.5 md:p-2 text-text-secondary hover:text-jumas-green hover:bg-bg-primary rounded-lg transition-all"
                      title={t('songbook.previous')}
                    >
                      <ChevronLeft size={20} />
                    </button>
                    <div className="w-px h-4 bg-border-color mx-1" />
                    <button 
                      onClick={handleNextSong}
                      className="p-1.5 md:p-2 text-text-secondary hover:text-jumas-green hover:bg-bg-primary rounded-lg transition-all"
                      title={t('songbook.next')}
                    >
                      <ChevronRight size={20} />
                    </button>
                  </div>
                  {isAdmin && (
                    <>
                      <button
                        onClick={() => {
                          setSongToEdit(selectedSong);
                          setIsAddModalOpen(true);
                        }}
                        className="p-2.5 text-text-secondary hover:text-jumas-green hover:bg-jumas-green/10 rounded-xl transition-colors"
                        title="Editar cifra"
                      >
                        <Edit2 size={20} />
                      </button>
                      <button
                        onClick={() => setSongToDelete({ id: selectedSong.id, title: selectedSong.title })}
                        className="p-2.5 text-text-secondary hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-colors"
                        title="Excluir cifra"
                      >
                        <Trash2 size={20} />
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div 
                ref={scrollContainerRef}
                className="score-body custom-scrollbar"
              >
                <div className="max-w-4xl mx-auto">
                  {selectedArtist && (
                    <button 
                      onClick={() => {
                        setSelectedArtistProfileId(selectedArtist.id);
                        setSelectedSongId(null);
                      }}
                      className="artist-link group"
                    >
                      {selectedArtist.photoUrl ? (
                        <img src={selectedArtist.photoUrl} alt={selectedArtist.name} className="w-16 h-16 rounded-full object-cover border-2 border-border-color flex-shrink-0 group-hover:border-jumas-green/30 transition-colors" />
                      ) : (
                        <div className="w-16 h-16 rounded-full bg-bg-secondary border-2 border-border-color flex items-center justify-center text-text-secondary flex-shrink-0 group-hover:border-jumas-green/30 transition-colors">
                          <User size={24} />
                        </div>
                      )}
                      <div className="flex-1">
                        <h3 className="font-bold text-text-primary text-lg group-hover:text-jumas-green transition-colors">{selectedArtist.name}</h3>
                        {selectedArtist.biography && (
                          <p className="text-sm text-text-secondary mt-1 leading-relaxed line-clamp-2">{selectedArtist.biography}</p>
                        )}
                      </div>
                      <div className="self-center text-text-secondary opacity-100 md:opacity-0 group-hover:opacity-100 transition-opacity">
                        <ChevronRight size={20} />
                      </div>
                    </button>
                  )}
                  
                  {(recordings.length > 0 || documents.length > 0) && (
                    <div className="score-links">
                      {recordings.map(url => (
                        <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                          <Play size={14} fill="currentColor" />
                          {url.includes('spotify.com') ? t('songbook.listenOnSpotify')
                            : /youtube\.com|youtu\.be/.test(url) ? t('songbook.listenOnYouTube') : t('songbook.listenMusic')}
                        </a>
                      ))}
                      {documents.map(({ url, type }) => (
                        <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                          {type === 'pdf' ? <FileText size={15} /> : <ExternalLink size={15} />}
                          {t(type === 'pdf' ? 'songbook.songPdf' : 'songbook.chordSource')}
                        </a>
                      ))}
                    </div>
                  )}

                  {(selectedSong.content_simplified || selectedSong.content_lyrics) && (
                  <div className="flex items-center gap-1 mb-6 bg-bg-secondary/50 p-1 rounded-2xl border border-border-color/50 overflow-x-auto hide-scrollbar">
                    <button
                      onClick={() => setSongTab('principal')}
                      className={`px-4 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${
                        songTab === 'principal' 
                          ? 'bg-jumas-green text-white shadow-lg shadow-jumas-green/20' 
                          : 'text-text-secondary hover:text-text-primary hover:bg-bg-secondary'
                      }`}
                    >
                      {t('songbook.tabPrincipal')}
                    </button>
                    {selectedSong.content_simplified && (
                      <button
                        onClick={() => setSongTab('simplified')}
                        className={`px-4 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${
                          songTab === 'simplified' 
                            ? 'bg-jumas-green text-white shadow-lg shadow-jumas-green/20' 
                            : 'text-text-secondary hover:text-text-primary hover:bg-bg-secondary'
                        }`}
                      >
                        {t('songbook.tabSimplified')}
                      </button>
                    )}
                    {selectedSong.content_lyrics && (
                      <button
                        onClick={() => setSongTab('lyrics')}
                        className={`px-4 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${
                          songTab === 'lyrics' 
                            ? 'bg-jumas-green text-white shadow-lg shadow-jumas-green/20' 
                            : 'text-text-secondary hover:text-text-primary hover:bg-bg-secondary'
                        }`}
                      >
                        {t('songbook.tabLyrics')}
                      </button>
                    )}
                  </div>
                  )}

                  <ChordDiagrams 
                    chords={extractChords(chordContent || '')}
                    customChords={extractCustomChords(chordContent || '')}

                    highlightedChord={activeChord}
                    onDismiss={() => setActiveChord(null)}
                  />

                  <pre 
                    className="font-mono text-text-primary whitespace-pre leading-relaxed overflow-x-auto pb-4 custom-scrollbar"
                    style={{ fontSize: `${fontSize}px` }}
                  >
                    {renderSongContent(
                      songTab === 'principal' ? selectedSong.content : 
                      songTab === 'simplified' ? selectedSong.content_simplified : 
                      selectedSong.content_lyrics || selectedSong.content, 
                      songTab === 'lyrics', 
                      (chord) => setActiveChord(chord)
                    )}
                  </pre>
                </div>
              </div>
            </motion.div>
          ) : selectedArtistProfile ? (
            <motion.div 
              key={`profile-${selectedArtistProfile.id}`}
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.02 }}
              transition={{ duration: 0.2 }}
              className="flex flex-col h-full"
            >
              <div className="p-4 md:p-6 border-b border-border-color bg-bg-elevated/80 backdrop-blur-md flex items-center justify-between gap-4 sticky top-0 z-10">
                <div className="flex items-center gap-3 md:gap-4 overflow-hidden flex-1">
                  <button 
                    className="p-2 bg-bg-secondary rounded-full text-text-secondary hover:text-text-primary transition-colors flex items-center gap-2"
                    onClick={() => setSelectedArtistProfileId(null)}
                    title={t('songbook.back')}
                  >
                    <ChevronLeft size={24} />
                    <span className="hidden md:inline font-bold text-sm">{t('songbook.back')}</span>
                  </button>
                  <div className="overflow-hidden">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="bg-jumas-green/10 text-jumas-green text-[10px] md:text-xs font-bold px-1.5 py-0.5 rounded uppercase tracking-wider">
                        {t('songbook.artistProfile')}
                      </span>
                    </div>
                    <h2 className="font-bold text-lg md:text-2xl text-text-primary tracking-tight truncate">{selectedArtistProfile.name}</h2>
                  </div>
                </div>
              </div>
              <div className="p-5 md:p-8 overflow-y-auto flex-1 custom-scrollbar bg-bg-secondary/20 pb-32 md:pb-8">
                <div className="max-w-2xl mx-auto">
                  <div className="mb-8 flex flex-col items-center text-center">
                    {selectedArtistProfile.photoUrl ? (
                      <img src={selectedArtistProfile.photoUrl} alt={selectedArtistProfile.name} className="w-24 h-24 md:w-32 md:h-32 rounded-full object-cover border-4 border-bg-elevated shadow-lg mb-4" />
                    ) : (
                      <div className="w-24 h-24 md:w-32 md:h-32 rounded-full bg-bg-elevated border-4 border-bg-secondary shadow-lg flex items-center justify-center text-text-secondary mb-4">
                        <User size={40} className="md:hidden" />
                        <User size={48} className="hidden md:block" />
                      </div>
                    )}
                    <h1 className="text-2xl md:text-3xl font-bold text-text-primary mb-2">{selectedArtistProfile.name}</h1>
                    {selectedArtistProfile.biography && (
                      <p className="text-sm md:text-base text-text-secondary leading-relaxed max-w-lg">{selectedArtistProfile.biography}</p>
                    )}
                  </div>
                  
                  <div className="mt-12">
                    <h3 className="text-lg font-bold text-text-primary mb-4 flex items-center gap-2">
                      <Music size={20} className="text-jumas-green" />
                      {t('songbook.songsBy', { name: selectedArtistProfile.name })}
                    </h3>
                    <div className="bg-bg-elevated rounded-3xl border border-border-color overflow-hidden shadow-sm">
                      {songs.filter(s => s.artistId?.toString() === selectedArtistProfile.id.toString()).length > 0 ? (
                        <ul className="divide-y divide-border-color">
                          {songs.filter(s => s.artistId?.toString() === selectedArtistProfile.id.toString()).map((song, index) => (
                            <li key={`${song.id}-${index}`}>
                              <button
                                onClick={() => {
                                  setSelectedSongId(song.id);
                                  setSelectedArtistProfileId(null);
                                  setIsTunerActive(false);
                                }}
                                className="w-full text-left px-6 py-4 hover:bg-bg-secondary transition-colors flex items-center justify-between group gap-4"
                              >
                                <SongCover 
                                  song={song} 
                                  artist={selectedArtistProfile} 
                                  className="w-10 h-10 rounded-lg flex-shrink-0"
                                  iconSize={20}
                                />
                                <div className="flex-1 min-w-0">
                                  <span className="font-medium text-text-primary block truncate">{song.title}</span>
                                  <span className="text-xs text-text-secondary mt-1 block truncate">{songbooks.find(sb => sb.id === song.songbookId)?.name}</span>
                                </div>
                                <ChevronRight size={18} className="text-text-secondary opacity-100 md:opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="p-8 text-center text-text-secondary text-sm">
                          {t('songbook.noSongsByArtist')}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          ) : !selectedSongId ? (
            <motion.div 
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="score-empty"
            >
              <div className="flex flex-col items-center max-w-sm">
                {activeSongbook?.image ? (
                  <img className="selected-cover" src={activeSongbook.image} alt="" referrerPolicy="no-referrer" />
                ) : <Music size={36} className="mb-6 text-text-secondary" />}
                <h3 className="text-xl font-bold text-text-primary mb-2">{t('songbook.selectSong')}</h3>
                <p className="text-sm text-text-secondary">{t('songbook.selectSongDesc')}</p>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      {renderModals()}
      </div>

      {/* Auto-scroll controls - Now optional via showAutoScrollPanel */}
      <AnimatePresence>
        {selectedSong && !isPdfActive && showAutoScrollPanel && (
            <motion.div 
              initial={{ y: 100, x: '-50%', opacity: 0 }}
              animate={{ 
                y: 0, 
                x: '-50%', 
                opacity: 1,
                boxShadow: isAutoScrolling 
                  ? ['0 10px 40px -10px rgba(74, 222, 128, 0.2)', '0 10px 40px -10px rgba(74, 222, 128, 0.5)', '0 10px 40px -10px rgba(74, 222, 128, 0.2)']
                  : '0 10px 40px -10px rgba(0, 0, 0, 0.3)'
              }}
              transition={{ 
                opacity: { duration: 0.3 },
                y: { type: 'spring', damping: 20, stiffness: 100 },
                boxShadow: { repeat: Infinity, duration: 2 }
              }}
              exit={{ y: 100, x: '-50%', opacity: 0 }}
              className={`fixed bottom-24 md:bottom-10 left-1/2 bg-bg-elevated/95 backdrop-blur-xl border-2 shadow-2xl rounded-full px-5 py-2.5 flex items-center gap-4 z-[100] transition-colors duration-500 ${isAutoScrolling ? 'border-jumas-green/50' : 'border-border-color'}`}
            >
            <div className="flex items-center gap-3 pr-4 border-r border-border-color">
              <div className="flex flex-col items-start hidden sm:flex">
                <span className="text-[10px] font-bold text-jumas-green uppercase tracking-widest leading-none mb-1">{t('songbook.autoScroll')}</span>
                <span className="text-[9px] text-text-secondary font-medium uppercase leading-none">{isAutoScrolling ? t('songbook.scrollActive') : t('songbook.scrollPaused')}</span>
              </div>
              <button 
                onClick={() => setIsAutoScrolling(!isAutoScrolling)}
                className={`p-3 rounded-full ${isAutoScrolling ? 'bg-jumas-green text-white shadow-lg shadow-jumas-green/20' : 'bg-bg-secondary text-text-primary'} hover:scale-110 active:scale-95 transition-all`}
                title={isAutoScrolling ? t('songbook.stopScroll') : t('songbook.startScroll')}
              >
                {isAutoScrolling ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}
              </button>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex flex-col items-start hidden sm:flex mr-2">
                <span className="text-[10px] font-bold text-text-secondary uppercase tracking-widest leading-none mb-1">{t('songbook.speed')}</span>
                <span className="text-[9px] text-text-secondary font-medium uppercase leading-none">{scrollSpeed}%</span>
              </div>
              <button 
                onClick={() => setScrollSpeed(Math.max(1, scrollSpeed - 10))}
                className="p-1.5 text-text-secondary hover:text-jumas-green transition-colors"
                title={t('songbook.decreaseSpeed')}
              >
                <Rewind size={18} />
              </button>
              <input 
                type="range" 
                min="1" 
                max="100" 
                value={scrollSpeed}
                onChange={(e) => setScrollSpeed(Number(e.target.value))}
                className="w-24 md:w-32 h-1.5 bg-bg-secondary rounded-lg appearance-none cursor-pointer accent-jumas-green"
              />
              <button 
                onClick={() => setScrollSpeed(Math.min(100, scrollSpeed + 10))}
                className="p-1.5 text-text-secondary hover:text-jumas-green transition-colors"
                title={t('songbook.increaseSpeed')}
              >
                <FastForward size={18} />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      
      <Toast 
        message={toast.message}
        type={toast.type}
        isVisible={toast.isVisible}
        onClose={() => setToast(prev => ({ ...prev, isVisible: false }))}
      />
    </>
  );
};
