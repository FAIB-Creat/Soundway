import { memo, useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  ChevronLeft,
  Heart,
  Loader2,
  Pause,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { SEARCH_GENRE_CARDS, type GenreCardItem } from '../data/starterTracks';
import type { Track } from '../types/music';
import { formatTrackCardDuration } from '../utils/musicHelpers';
import { TrackArtwork } from './TrackArtwork';
import { ViralEmblem } from './ViralEmblem';
import { pointerPrewarmHandlers } from '../utils/pointerPrewarm';

const DUOTONE_GENRE_STYLES = [
  'linear-gradient(135deg, #1E1B2E 0%, #0D0D11 100%)',
  'linear-gradient(135deg, #16242C 0%, #0D0D11 100%)',
  'linear-gradient(135deg, #2B1922 0%, #0D0D11 100%)',
  'linear-gradient(135deg, #1A261F 0%, #0D0D11 100%)',
  'linear-gradient(135deg, #292118 0%, #0D0D11 100%)',
  'linear-gradient(135deg, #1F1F29 0%, #0D0D11 100%)',
];

interface SearchViewProps {
  query: string;
  onQueryChange: (q: string) => void;
  onSearchSubmit: (q: string) => void;
  onClearSearch: () => void;
  results: Track[];
  viralTracks?: Track[];
  isSearching: boolean;
  hasSearched: boolean;
  history: string[];
  onRemoveHistory: (term: string) => void;
  onClearHistory: () => void;
  currentTrack: Track | null;
  isPlaying: boolean;
  isLoading: boolean;
  likedTrackIds: Set<string>;
  onToggleLike: (track: Track) => void;
  onPlayTrack: (track: Track, queue: Track[]) => void;
  onTogglePlay: () => void;
  onOpenFullPlayer: () => void;
  onSaveTrackToPlaylist: (track: Track) => void;
  hasTopCapsule?: boolean;
}

export const SearchView = memo(function SearchView({
  query,
  onQueryChange,
  onSearchSubmit,
  onClearSearch,
  results,
  viralTracks: incomingViralTracks = [],
  isSearching,
  hasSearched,
  history,
  onRemoveHistory,
  onClearHistory,
  currentTrack,
  isPlaying,
  isLoading,
  likedTrackIds,
  onToggleLike,
  onPlayTrack,
  onTogglePlay,
  onOpenFullPlayer,
  onSaveTrackToPlaylist,
  hasTopCapsule = false,
}: SearchViewProps) {
  const INITIAL_VISIBLE_COUNT = 25;
  const VISIBLE_STEP = 25;

  const [focused, setFocused] = useState(false);
  const [activeGenreTitle, setActiveGenreTitle] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_COUNT);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_COUNT);
  }, [results]);

  const viralTracks = incomingViralTracks.slice(0, 6);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      setActiveGenreTitle(null);
      onSearchSubmit(query.trim());
    }
  };

  const handleGenreClick = (genre: GenreCardItem) => {
    setActiveGenreTitle(genre.title);
    onQueryChange(genre.query);
    onSearchSubmit(genre.query);
  };

  const handleResetToDiscover = () => {
    setActiveGenreTitle(null);
    onClearSearch();
  };

  const showingResults = isSearching || hasSearched;
  const topMatch = results.length > 0 ? results[0] : null;
  const secondaryLimit = Math.max(0, visibleCount - 1);
  const secondaryResults = results.length > 1 ? results.slice(1, 1 + secondaryLimit) : [];
  const remainingCount = Math.max(0, results.length - (1 + secondaryResults.length));

  useEffect(() => {
    if (remainingCount <= 0) return;
    const node = loadMoreSentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) => Math.min(results.length, prev + VISIBLE_STEP));
        }
      },
      { rootMargin: '240px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [remainingCount, results.length]);

  return (
    <div className="space-y-5 pb-36">
      <header
        className={`sticky top-0 z-20 -mx-4 sm:-mx-6 px-4 sm:px-6 pb-3.5 bg-[#000000] border-b border-white/[0.06] space-y-3.5 ${
          hasTopCapsule ? 'pt-14' : 'pt-4 sm:pt-5'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-[30px] sm:text-[32px] font-bold tracking-[-0.025em] text-[#F4F4F5] leading-tight">
            Cari
          </h1>
          {showingResults && (
            <button
              type="button"
              onClick={handleResetToDiscover}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#A1A1AA] hover:text-[#F4F4F5] min-h-[36px] px-3 rounded-full bg-[#141418] active:scale-[0.96] transition-[transform,color] duration-150"
            >
              <ChevronLeft size={14} />
              <span>Jelajahi</span>
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="relative">
          <Search
            size={18}
            className="absolute left-4 top-1/2 -translate-y-1/2 text-[#A1A1AA] pointer-events-none"
          />
          <input
            type="text"
            inputMode="search"
            value={query}
            onChange={(e) => {
              const val = e.target.value;
              onQueryChange(val);
              if (!val.trim()) {
                setActiveGenreTitle(null);
                onClearSearch();
              }
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder="Cari judul lagu, artis, atau potongan lirik..."
            aria-label="Cari judul lagu, artis, atau potongan lirik"
            style={{
              borderColor: focused ? 'var(--accent-border)' : 'transparent',
            }}
            className={`w-full h-12 pl-11 pr-12 rounded-full text-sm text-[#F5F5F7] placeholder:text-[#71717A] border transition-colors duration-200 focus:outline-none ${
              focused ? 'bg-[#1D1D26]' : 'bg-[#15151C]'
            }`}
          />
          {query && (
            <button
              type="button"
              onClick={handleResetToDiscover}
              aria-label="Bersihkan kolom pencarian"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-[#A1A1AA] hover:text-[#F4F4F5] active:scale-[0.96]"
            >
              <X size={16} />
            </button>
          )}
        </form>
      </header>

      {isSearching ? (
        <div className="flex flex-col items-center justify-center py-14 text-center space-y-3">
          <Loader2 size={24} className="animate-spin text-[#F4F4F5]" />
          <p className="text-sm text-[#A1A1AA]">
            {activeGenreTitle
              ? `Memuat daftar lagu ${activeGenreTitle}...`
              : 'Mencari lagu & potongan lirik...'}
          </p>
        </div>
      ) : hasSearched && results.length === 0 ? (
        <div className="py-12 text-center space-y-1.5">
          <p className="text-sm font-semibold text-[#F4F4F5]">Lagu tidak ditemukan</p>
          <p className="text-xs text-[#71717A]">
            Coba kata kunci lain seperti nama penyanyi atau judul lagu.
          </p>
        </div>
      ) : hasSearched && topMatch ? (
        <section className="space-y-4" aria-label="Hasil pencarian">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold tracking-[-0.02em] text-[#F4F4F5]">
              {activeGenreTitle || 'Hasil Pencarian'}
            </h2>
            <p className="text-xs text-[#71717A] tabular-nums">{results.length} lagu</p>
          </div>

          {(() => {
            const isCurrent = currentTrack?.id === topMatch.id;
            const isLiked = likedTrackIds.has(topMatch.id);
            return (
              <div
                style={{
                  backgroundColor: '#0E0E13',
                  backgroundImage:
                    'radial-gradient(85% 130% at 0% 0%, var(--accent-soft) 0%, rgba(14,14,19,0.7) 56%, #000000 100%)',
                }}
                className="rounded-[24px] p-3.5 flex items-center gap-3 transition-colors duration-200"
              >
                <button
                  type="button"
                  {...pointerPrewarmHandlers(isCurrent ? null : topMatch)}
                  onClick={() => (isCurrent ? onOpenFullPlayer() : onPlayTrack(topMatch, []))}
                  className="flex items-center gap-3 flex-1 min-w-0 text-left active:scale-[0.98] transition-transform"
                  aria-label={
                    isCurrent
                      ? `Buka pemutar penuh untuk ${topMatch.title}`
                      : `Putar ${topMatch.title} oleh ${topMatch.artist}`
                  }
                >
                  <TrackArtwork
                    src={topMatch.artworkUrl}
                    alt={topMatch.title}
                    className="w-16 h-16 rounded-[16px] shrink-0"
                    iconSize={20}
                    sizePx={256}
                  />
                  <div className="min-w-0 flex-1">
                    <span
                      className="inline-block text-[11px] font-semibold tracking-wide"
                      style={{ color: 'var(--accent)' }}
                    >
                      Teratas
                    </span>
                    <p className="text-[15px] font-bold tracking-[-0.02em] text-[#F4F4F5] line-clamp-2 leading-snug mt-0.5">
                      {topMatch.title}
                    </p>
                    {(() => {
                      const cardDur = formatTrackCardDuration(topMatch.duration);
                      return (
                        <div className="flex items-center gap-1.5 min-w-0 text-xs text-[#A1A1AA] mt-0.5">
                          <span className="truncate">{topMatch.artist}</span>
                          {cardDur && (
                            <>
                              <span aria-hidden="true" className="shrink-0">·</span>
                              <span className="shrink-0 whitespace-nowrap font-mono tabular-nums text-[#D4D4D8]">
                                {cardDur}
                              </span>
                            </>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </button>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleLike(topMatch)}
                    aria-label={
                      isLiked
                        ? `Hapus ${topMatch.title} dari lagu disukai`
                        : `Sukai ${topMatch.title}`
                    }
                    className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 active:scale-[0.96] ${
                      isLiked ? 'text-rose-400' : 'text-[#71717A] hover:text-[#F4F4F5]'
                    }`}
                  >
                    <Heart size={16} fill={isLiked ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSaveTrackToPlaylist(topMatch)}
                    aria-label={`Simpan ${topMatch.title} ke playlist`}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5] shrink-0 active:scale-[0.96]"
                  >
                    <Plus size={17} />
                  </button>
                  <button
                    type="button"
                    onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(topMatch, []))}
                    aria-label={
                      isCurrent && isPlaying ? `Jeda ${topMatch.title}` : `Putar ${topMatch.title}`
                    }
                    className="w-10 h-10 ml-0.5 rounded-full bg-[#FFFFFF] text-[#000000] flex items-center justify-center shrink-0 active:scale-[0.96] transition-transform"
                  >
                    {isCurrent && isLoading ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : isCurrent && isPlaying ? (
                      <Pause size={15} fill="currentColor" />
                    ) : (
                      <Play size={15} fill="currentColor" className="ml-0.5" />
                    )}
                  </button>
                </div>
              </div>
            );
          })()}

          {secondaryResults.length > 0 && (
            <div className="divide-y divide-white/[0.06]">
              {secondaryResults.map((track, idx) => {
                const isCurrent = currentTrack?.id === track.id;
                const isLiked = likedTrackIds.has(track.id);
                return (
                  <div
                    key={track.id}
                    style={
                      idx < 6
                        ? ({ '--stagger-delay': `${idx * 25}ms` } as CSSProperties)
                        : undefined
                    }
                    className={`flex items-center gap-1.5 py-2.5 perf-track-card transition-colors duration-150 ${
                      idx < 6 ? 'animate-stagger-in' : ''
                    } ${isCurrent ? 'bg-[#0D0D11] -mx-2 px-2 rounded-lg' : ''}`}
                  >
                    <button
                      type="button"
                      {...pointerPrewarmHandlers(isCurrent ? null : track)}
                      onClick={() => (isCurrent ? onOpenFullPlayer() : onPlayTrack(track, []))}
                      aria-label={
                        isCurrent
                          ? `Buka pemutar penuh untuk ${track.title}`
                          : `Putar ${track.title} oleh ${track.artist}`
                      }
                      className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[48px] active:scale-[0.98] transition-transform duration-150"
                    >
                      <TrackArtwork
                        src={track.artworkUrl}
                        alt={track.title}
                        className="w-12 h-12 rounded-lg shrink-0"
                        iconSize={17}
                        sizePx={256}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isCurrent && isPlaying && !isLoading && (
                            <span className="flex items-end gap-[2px] h-3 shrink-0" aria-hidden="true">
                              <span
                                className="w-[2px] h-full rounded-full eq-bar-1"
                                style={{ backgroundColor: 'var(--accent)' }}
                              />
                              <span
                                className="w-[2px] h-full rounded-full eq-bar-2"
                                style={{ backgroundColor: 'var(--accent)' }}
                              />
                              <span
                                className="w-[2px] h-full rounded-full eq-bar-3"
                                style={{ backgroundColor: 'var(--accent)' }}
                              />
                            </span>
                          )}
                          <p className="text-sm font-semibold tracking-[-0.02em] text-[#F4F4F5] truncate">
                            {track.title}
                          </p>
                        </div>
                        <p className="text-xs text-[#71717A] truncate mt-0.5">{track.artist}</p>
                      </div>
                    </button>

                    {(() => {
                      const cardDur = formatTrackCardDuration(track.duration);
                      return cardDur ? (
                        <span className="text-xs font-mono tabular-nums text-[#71717A] shrink-0 whitespace-nowrap mr-1">
                          {cardDur}
                        </span>
                      ) : null;
                    })()}

                    {isCurrent && (
                      <button
                        type="button"
                        onClick={onTogglePlay}
                        aria-label={isPlaying ? `Jeda ${track.title}` : `Putar ${track.title}`}
                        className="min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center text-[#F4F4F5] hover:bg-[#141418] active:scale-[0.96] transition-transform shrink-0"
                      >
                        {isLoading ? (
                          <Loader2 size={15} className="animate-spin" />
                        ) : isPlaying ? (
                          <Pause size={16} />
                        ) : (
                          <Play size={16} className="ml-0.5" />
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onToggleLike(track)}
                      aria-label={
                        isLiked
                          ? `Hapus ${track.title} dari lagu disukai`
                          : `Sukai ${track.title}`
                      }
                      className={`min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center transition-colors shrink-0 active:scale-[0.96] ${
                        isLiked
                          ? 'text-rose-400 hover:bg-[#141418]'
                          : 'text-[#71717A] hover:text-[#F4F4F5] hover:bg-[#141418]'
                      }`}
                    >
                      <Heart size={16} fill={isLiked ? 'currentColor' : 'none'} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSaveTrackToPlaylist(track)}
                      aria-label={`Simpan ${track.title} ke playlist`}
                      className="min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#141418] active:scale-[0.96] transition-transform shrink-0"
                    >
                      <Plus size={17} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {remainingCount > 0 && (
            <div ref={loadMoreSentinelRef} className="pt-2 pb-1 flex justify-center">
              <button
                type="button"
                onClick={() =>
                  setVisibleCount((prev) => Math.min(results.length, prev + VISIBLE_STEP))
                }
                className="w-full min-h-[44px] rounded-full bg-[#15151C] hover:bg-[#1D1D26] text-xs font-semibold text-[#F5F5F7] active:scale-[0.96] transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] tabular-nums"
              >
                Muat lebih banyak ({remainingCount} lagu lagi)
              </button>
            </div>
          )}
        </section>
      ) : (
        <div className="space-y-6">
          {history.length > 0 && (
            <section className="space-y-2.5" aria-label="Riwayat pencarian">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-[#71717A] tracking-wide">
                  Pencarian Terakhir
                </h2>
                <button
                  type="button"
                  onClick={onClearHistory}
                  className="text-xs text-[#71717A] hover:text-[#F4F4F5] py-1 px-2 active:scale-[0.96]"
                >
                  Hapus Semua
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {history.map((term) => (
                  <div
                    key={term}
                    className="inline-flex items-center rounded-full bg-[#141418] pl-3.5 pr-1.5 py-1"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveGenreTitle(null);
                        onQueryChange(term);
                        onSearchSubmit(term);
                      }}
                      className="text-xs font-medium text-[#E4E4E7] hover:text-white pr-1.5 py-1 active:scale-[0.96]"
                    >
                      {term}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveHistory(term)}
                      aria-label={`Hapus riwayat ${term}`}
                      className="w-6 h-6 rounded-full flex items-center justify-center text-[#71717A] hover:text-[#F4F4F5]"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3" aria-label="Kategori dan Genre">
            <h2 className="text-[17px] font-bold tracking-[-0.025em] text-[#F4F4F5]">
              Kategori Suasana &amp; Genre
            </h2>
            <div className="grid grid-cols-2 gap-2.5">
              {SEARCH_GENRE_CARDS.map((genre, idx) => (
                <button
                  key={genre.id}
                  type="button"
                  onClick={() => handleGenreClick(genre)}
                  style={{
                    backgroundImage: DUOTONE_GENRE_STYLES[idx % DUOTONE_GENRE_STYLES.length],
                    ...(idx < 6 ? { '--stagger-delay': `${idx * 25}ms` } : {}),
                  } as CSSProperties}
                  className={`relative overflow-hidden rounded-[22px] p-3.5 text-left min-h-[92px] flex flex-col justify-between active:scale-[0.94] transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] perf-dial-card ${
                    idx < 6 ? 'animate-stagger-in' : ''
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-4 -bottom-4 w-16 h-16 rounded-full bg-white/[0.05]"
                  />
                  <p className="relative z-10 text-sm font-bold tracking-[-0.02em] text-[#F5F5F7] leading-snug">
                    {genre.title}
                  </p>
                  <p className="relative z-10 text-[11px] text-[#A1A1AA] line-clamp-2 leading-relaxed mt-1">
                    {genre.subtitle}
                  </p>
                </button>
              ))}
            </div>
          </section>

          {viralTracks.length > 0 && (
            <section className="space-y-2" aria-label="Sedang Viral di TikTok">
              <div className="flex items-center gap-2">
                <ViralEmblem size={16} />
                <h2 className="text-[17px] font-bold tracking-[-0.025em] text-[#F4F4F5]">
                  Sedang Viral di TikTok
                </h2>
              </div>

              <div className="divide-y divide-white/[0.06]">
                {viralTracks.map((track, idx) => {
                  const isCurrent = currentTrack?.id === track.id;
                  const rankStr = String(idx + 1).padStart(2, '0');
                  return (
                    <div
                      key={track.id}
                      style={
                        idx < 6
                          ? ({ '--stagger-delay': `${idx * 25}ms` } as CSSProperties)
                          : undefined
                      }
                      className={`flex items-center gap-2.5 py-2.5 perf-track-card transition-colors duration-150 ${
                        idx < 6 ? 'animate-stagger-in' : ''
                      } ${isCurrent ? 'bg-[#0D0D11] -mx-2 px-2 rounded-lg' : ''}`}
                    >
                      <button
                        type="button"
                        {...pointerPrewarmHandlers(isCurrent ? null : track)}
                        onClick={() =>
                          isCurrent ? onOpenFullPlayer() : onPlayTrack(track, viralTracks)
                        }
                        className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[48px] active:scale-[0.98] transition-transform duration-150"
                      >
                        <span
                          className="w-6 text-xs font-mono font-semibold tabular-nums text-center shrink-0"
                          style={{ color: isCurrent || idx < 3 ? 'var(--accent)' : '#71717A' }}
                        >
                          {rankStr}
                        </span>
                        <TrackArtwork
                          src={track.artworkUrl}
                          alt={track.title}
                          className="w-12 h-12 rounded-lg shrink-0"
                          iconSize={18}
                          sizePx={256}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {isCurrent && isPlaying && !isLoading && (
                              <span className="flex items-end gap-[2px] h-3 shrink-0" aria-hidden="true">
                                <span
                                  className="w-[2px] h-full rounded-full eq-bar-1"
                                  style={{ backgroundColor: 'var(--accent)' }}
                                />
                                <span
                                  className="w-[2px] h-full rounded-full eq-bar-2"
                                  style={{ backgroundColor: 'var(--accent)' }}
                                />
                                <span
                                  className="w-[2px] h-full rounded-full eq-bar-3"
                                  style={{ backgroundColor: 'var(--accent)' }}
                                />
                              </span>
                            )}
                            <p className="text-[14px] font-semibold tracking-[-0.02em] text-[#F4F4F5] truncate">
                              {track.title}
                            </p>
                          </div>
                          <p className="text-xs text-[#71717A] truncate mt-0.5">{track.artist}</p>
                        </div>
                      </button>

                      {(() => {
                        const cardDur = formatTrackCardDuration(track.duration);
                        return cardDur ? (
                          <span className="text-xs font-mono tabular-nums text-[#71717A] shrink-0 whitespace-nowrap">
                            {cardDur}
                          </span>
                        ) : null;
                      })()}

                      <button
                        type="button"
                        onClick={() =>
                          isCurrent ? onTogglePlay() : onPlayTrack(track, viralTracks)
                        }
                        aria-label={
                          isCurrent && isPlaying
                            ? `Jeda ${track.title}`
                            : `Putar cepat ${track.title}`
                        }
                        className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center shrink-0 text-[#D4D4D8] hover:text-white hover:bg-[#141418] active:scale-[0.94] transition-[transform,background-color] duration-150"
                      >
                        {isCurrent && isLoading ? (
                          <Loader2 size={15} className="animate-spin" />
                        ) : isCurrent && isPlaying ? (
                          <Pause size={15} />
                        ) : (
                          <Play size={15} className="ml-0.5" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
});
