import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type TouchEvent } from 'react';
import { motion } from 'motion/react';
import { Disc3, Headphones, Loader2, Pause, Play, RefreshCw, Settings, SlidersHorizontal } from 'lucide-react';
import { MOOD_CATEGORIES, STARTER_TRACKS_BY_MOOD } from '../data/starterTracks';
import { optimizeArtworkUrl } from '../services/audioResolver';
import {
  filterDistinctHomeTracks,
  HOME_ERA_OPTIONS,
  resolveCoverDisplayUrl,
  subscribeCoverBlobReady,
  type HomeEraId,
  type PersonalizedHomeShelves,
} from '../services/musicCatalog';
import type {
  AudioDeviceStatus,
  MoodCategory,
  SoundEffectMode,
  Track,
} from '../types/music';
import { formatTrackCardDuration, getEffectLabel } from '../utils/musicHelpers';
import { pointerPrewarmHandlers } from '../utils/pointerPrewarm';
import type { PlaybackErrorState } from '../utils/playbackStatus';

const UI_EASE = [0.22, 1, 0.36, 1] as const;

export function formatHomeDisplayTitle(title: string): string {
  const raw = (title || '').trim();
  if (!raw) return raw;
  const cleaned = raw
    .replace(
      /\s*[\(\[]\s*(?:from\s+["“']?[^)\]]+["”']?|official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer|mv)|lyric\s*video|lyrics?|lirik|audio|visualizer|hd|hq)\s*[\)\]]/gi,
      ''
    )
    .replace(/\s*[\(\[]\s*(?:feat\.?|ft\.?|featuring)\s+[^)\]]+[\)\]]/gi, '')
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || raw;
}

function InstantCoverImage({
  src,
  alt,
  className = '',
  iconSize = 20,
  sizePx = 160,
}: {
  src?: string;
  alt: string;
  className?: string;
  iconSize?: number;
  sizePx?: number;
}) {
  const [, setBlobTick] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  useEffect(() => subscribeCoverBlobReady(() => setBlobTick((n) => n + 1)), []);

  const cachedOrRaw = resolveCoverDisplayUrl(src);
  const resolvedSrc = cachedOrRaw
    ? sizePx && !cachedOrRaw.startsWith('blob:') && !cachedOrRaw.startsWith('data:')
      ? optimizeArtworkUrl(cachedOrRaw, sizePx) || cachedOrRaw
      : cachedOrRaw
    : '';
  if (!resolvedSrc || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-[#141418] text-[#71717A] select-none ${className}`}
      >
        <Disc3 size={iconSize} />
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      loading="eager"
      decoding="async"
      fetchPriority="high"
      onError={() => setFailed(true)}
      className={`object-cover bg-[#141418] ${className}`}
    />
  );
}

function AccentPlayingBars({ className = 'h-3.5' }: { className?: string }) {
  return (
    <span className={`inline-flex items-end gap-[2px] shrink-0 ${className}`} aria-hidden="true">
      <span
        className="w-[2.5px] h-full rounded-full eq-bar-1"
        style={{ backgroundColor: 'var(--accent)' }}
      />
      <span
        className="w-[2.5px] h-full rounded-full eq-bar-2"
        style={{ backgroundColor: 'var(--accent)' }}
      />
      <span
        className="w-[2.5px] h-full rounded-full eq-bar-3"
        style={{ backgroundColor: 'var(--accent)' }}
      />
    </span>
  );
}

interface HomeViewProps {
  selectedMood: MoodCategory;
  onSelectMood: (mood: MoodCategory) => void;
  tracks: Track[];
  youtubeTrendingTracks: Track[];
  crossPlatformHitTracks: Track[];
  personalizedTracks?: Track[];
  personalizedSubtitle?: string;
  personalizedShelves?: PersonalizedHomeShelves;
  isPersonalizedLoading?: boolean;
  selectedEra: HomeEraId;
  onSelectEra: (era: HomeEraId) => void;
  eraTracks: Track[];
  isEraLoading?: boolean;
  currentTrack: Track | null;
  isPlaying: boolean;
  isLoading: boolean;
  playbackError?: PlaybackErrorState | null;
  isHomeLoading?: boolean;
  isRefreshingHome?: boolean;
  onRefreshHome?: () => void;
  effect: SoundEffectMode;
  deviceStatus: AudioDeviceStatus;
  onPlayTrack: (track: Track, queue: Track[]) => void;
  onTogglePlay: () => void;
  onOpenEffects: () => void;
  onOpenSettings?: () => void;
  onOpenFullPlayer: () => void;
}

export const HomeView = memo(function HomeView({
  selectedMood,
  onSelectMood,
  tracks,
  youtubeTrendingTracks,
  crossPlatformHitTracks,
  personalizedShelves,
  selectedEra,
  onSelectEra,
  eraTracks,
  isEraLoading = false,
  currentTrack,
  isPlaying: rawIsPlaying,
  isLoading: rawIsLoading,
  playbackError = null,
  isHomeLoading = false,
  isRefreshingHome = false,
  onRefreshHome,
  effect,
  deviceStatus,
  onPlayTrack,
  onTogglePlay,
  onOpenEffects,
  onOpenSettings,
  onOpenFullPlayer,
}: HomeViewProps) {
  const hasCurrentTrackError = Boolean(
    playbackError && currentTrack && playbackError.trackId === currentTrack.id
  );
  const isLoading = Boolean(rawIsLoading) && !hasCurrentTrackError;
  const isPlaying = Boolean(rawIsPlaying) && !hasCurrentTrackError;
  const activeMoodTracks =
    tracks.length > 0
      ? tracks
      : STARTER_TRACKS_BY_MOOD[selectedMood]?.length
      ? STARTER_TRACKS_BY_MOOD[selectedMood]
      : STARTER_TRACKS_BY_MOOD['Viral TikTok'];

  const {
    quickLaunchTracks,
    featuredTrack,
    featuredQueue,
    forYouTracks,
    visibleYoutubeTrending,
    visibleCrossPlatformHits,
    visibleEraTracks,
  } = useMemo(() => {
    const usedIds = new Set<string>();
    const usedCoreTitles = new Set<string>();

    const quickLaunch = filterDistinctHomeTracks(activeMoodTracks, usedIds, usedCoreTitles, 4, {
      preferUniquePrimaryArtist: true,
      strictUniquePrimaryArtist: true,
      excludeBlacklistedHome: true,
      moodTab: selectedMood,
    });
    const heroCandidate =
      filterDistinctHomeTracks(activeMoodTracks, usedIds, usedCoreTitles, 1, {
        excludeBlacklistedHome: true,
        moodTab: selectedMood,
      })[0] || null;

    const forYou = personalizedShelves?.enabled
      ? filterDistinctHomeTracks(
          personalizedShelves.topShelfTracks || [],
          usedIds,
          usedCoreTitles,
          8,
          { excludeBlacklistedHome: true }
        )
      : [];

    const ytTrending = filterDistinctHomeTracks(youtubeTrendingTracks, usedIds, usedCoreTitles, 15, {
      excludeBlacklistedHome: true,
      moodTab: selectedMood,
    });
    const topHits = filterDistinctHomeTracks(crossPlatformHitTracks, usedIds, usedCoreTitles, 10, {
      excludeBlacklistedHome: true,
      moodTab: selectedMood,
    });
    const era = filterDistinctHomeTracks(eraTracks, usedIds, usedCoreTitles, 8, {
      excludeBlacklistedHome: true,
    });

    const featured = heroCandidate || ytTrending[0] || quickLaunch[0] || null;
    const fQueue = featured ? [featured, ...quickLaunch, ...ytTrending] : quickLaunch;

    return {
      quickLaunchTracks: quickLaunch,
      featuredTrack: featured,
      featuredQueue: fQueue,
      forYouTracks: forYou,
      visibleYoutubeTrending: heroCandidate ? ytTrending : ytTrending.slice(1),
      visibleCrossPlatformHits: topHits,
      visibleEraTracks: era,
    };
  }, [
    personalizedShelves,
    activeMoodTracks,
    selectedMood,
    youtubeTrendingTracks,
    crossPlatformHitTracks,
    eraTracks,
  ]);

  const handleCardMainTap = (track: Track, queue: Track[]) => {
    if (currentTrack?.id === track.id) {
      onOpenFullPlayer();
    } else {
      onPlayTrack(track, queue);
    }
  };

  const handleRightPlayButtonTap = (track: Track, queue: Track[]) => {
    if (currentTrack?.id === track.id) {
      onTogglePlay();
    } else {
      onPlayTrack(track, queue);
    }
  };

  const pullStartYRef = useRef<number | null>(null);
  const [pullOffsetPx, setPullOffsetPx] = useState(0);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (!onRefreshHome || isRefreshingHome || e.touches.length !== 1) return;
    const scrollParent = e.currentTarget.closest('main');
    if (scrollParent && scrollParent.scrollTop > 4) return;
    pullStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (pullStartYRef.current === null || !onRefreshHome || isRefreshingHome) return;
    const delta = e.touches[0].clientY - pullStartYRef.current;
    if (delta <= 8) {
      if (pullOffsetPx !== 0) setPullOffsetPx(0);
      return;
    }
    const damped = Math.min(68, Math.round((delta - 8) * 0.45));
    setPullOffsetPx(damped);
  };

  const handleTouchEnd = () => {
    if (pullStartYRef.current === null) return;
    const shouldTrigger = pullOffsetPx >= 48 && Boolean(onRefreshHome) && !isRefreshingHome;
    pullStartYRef.current = null;
    setPullOffsetPx(0);
    if (shouldTrigger) {
      onRefreshHome?.();
    }
  };

  const showPullIndicator = isRefreshingHome || pullOffsetPx > 14;

  return (
    <div
      className="space-y-6 pb-36"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {showPullIndicator && (
        <div
          style={{
            transform: `translate3d(0, ${isRefreshingHome ? 0 : Math.min(10, Math.round(pullOffsetPx * 0.25))}px, 0)`,
            opacity: isRefreshingHome ? 1 : Math.min(1, pullOffsetPx / 48),
          }}
          className="flex items-center justify-center gap-2 pt-1 text-[11px] font-medium text-[#A1A1AA] transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
          aria-live="polite"
        >
          {isRefreshingHome ? (
            <Loader2 size={14} className="animate-spin text-[#F4F4F5]" />
          ) : (
            <RefreshCw
              size={14}
              style={{ transform: `rotate(${Math.round(pullOffsetPx * 3)}deg)` }}
              className="text-[#F4F4F5]"
            />
          )}
          <span>
            {isRefreshingHome
              ? 'Memperbarui lagu viral...'
              : pullOffsetPx >= 48
              ? 'Lepas untuk perbarui'
              : 'Tarik untuk perbarui'}
          </span>
        </div>
      )}
      <header className="flex items-center justify-between gap-4 pt-1">
        <h1 className="text-[30px] sm:text-[32px] font-bold tracking-[-0.025em] text-[#F4F4F5] leading-tight truncate">
          Beranda
        </h1>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenEffects}
            aria-label="Pengaturan Efek Suara"
            className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#141418] active:scale-[0.96] transition-[transform,background-color,color] duration-150 shrink-0"
          >
            <SlidersHorizontal size={20} strokeWidth={1.8} />
          </button>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Pengaturan Aplikasi"
              className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#141418] active:scale-[0.96] transition-[transform,background-color,color] duration-150 shrink-0"
            >
              <Settings size={20} strokeWidth={1.8} />
            </button>
          )}
        </div>
      </header>

      <div className="relative">
        <div
          className="flex items-center gap-2 overflow-x-auto no-scrollbar pr-8 pb-0.5"
          role="tablist"
          aria-label="Filter suasana musik"
        >
          {MOOD_CATEGORIES.map((mood) => {
            const active = selectedMood === mood;
            return (
              <button
                key={mood}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectMood(mood)}
                className={`relative px-4 py-1.5 rounded-full text-[13px] font-semibold whitespace-nowrap shrink-0 min-h-[34px] transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[0.94] ${
                  active
                    ? 'bg-[#F5F5F7] text-[#09090B]'
                    : 'bg-[#15151C] text-[#A1A1AA] hover:bg-[#1D1D26] hover:text-[#F5F5F7]'
                }`}
              >
                <span className="relative z-10">{mood}</span>
              </button>
            );
          })}
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-[#000000] via-[#000000]/75 to-transparent"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-5">
          {isHomeLoading && quickLaunchTracks.length === 0 ? (
            <div className="h-[116px] flex flex-col items-center justify-center bg-[#0D0D11] rounded-xl p-4 text-center gap-2">
              <Loader2 size={22} className="animate-spin text-[#F4F4F5]" />
              <p className="text-xs font-medium text-[#A1A1AA]">
                Menyiapkan lagu pilihan Soundway...
              </p>
            </div>
          ) : (
            <section className="space-y-4" aria-label="Putar Cepat">
              <div className="grid grid-cols-2 gap-2" data-testid="speed-dial-grid">
                {quickLaunchTracks.map((track, idx) => {
                  const isCurrent = currentTrack?.id === track.id;
                  return (
                    <button
                      key={`quick_${track.id}`}
                      type="button"
                      {...pointerPrewarmHandlers(isCurrent ? null : track)}
                      onClick={() => handleCardMainTap(track, quickLaunchTracks)}
                      aria-label={
                        isCurrent
                          ? `Buka pemutar penuh untuk ${track.title}`
                          : `Putar ${track.title} oleh ${track.artist}`
                      }
                      style={{ '--stagger-delay': `${idx * 25}ms` } as CSSProperties}
                      className={`h-[58px] w-full rounded-[18px] p-1.5 pr-2.5 flex items-center gap-2.5 text-left animate-stagger-in transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[0.95] ${
                        isCurrent ? 'bg-[#1D1D26]' : 'bg-[#14141A] hover:bg-[#1D1D26]'
                      }`}
                    >
                      <InstantCoverImage
                        src={track.artworkUrl}
                        alt={track.title}
                        className="w-[46px] h-[46px] rounded-[13px] shrink-0"
                        iconSize={16}
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-[12.5px] font-semibold tracking-[-0.02em] truncate leading-tight ${
                            isCurrent ? 'text-[#FFFFFF]' : 'text-[#F4F4F5]'
                          }`}
                        >
                          {formatHomeDisplayTitle(track.title)}
                        </p>
                        <p className="text-[11px] text-[#71717A] truncate leading-tight mt-0.5">
                          {track.artist}
                        </p>
                      </div>
                      {isCurrent && (
                        <div className="shrink-0">
                          {isLoading ? (
                            <span className="flex items-center gap-0.5" aria-hidden="true">
                              <span
                                className="w-1 h-1 rounded-full micro-wave-dot"
                                style={{ backgroundColor: 'var(--accent)', animationDelay: '0ms' }}
                              />
                              <span
                                className="w-1 h-1 rounded-full micro-wave-dot"
                                style={{ backgroundColor: 'var(--accent)', animationDelay: '150ms' }}
                              />
                              <span
                                className="w-1 h-1 rounded-full micro-wave-dot"
                                style={{ backgroundColor: 'var(--accent)', animationDelay: '300ms' }}
                              />
                            </span>
                          ) : isPlaying ? (
                            <AccentPlayingBars className="h-3" />
                          ) : (
                            <Play size={12} className="text-[#A1A1AA]" />
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {featuredTrack && (
                <div
                  style={{
                    backgroundColor: '#0E0E13',
                    backgroundImage:
                      'radial-gradient(85% 130% at 0% 0%, var(--accent-soft) 0%, rgba(14,14,19,0.72) 56%, #000000 100%)',
                  }}
                  className="rounded-[26px] p-3.5 flex items-center gap-3.5 transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[0.97]"
                >
                  <button
                    type="button"
                    {...pointerPrewarmHandlers(currentTrack?.id === featuredTrack.id ? null : featuredTrack)}
                    onClick={() => handleCardMainTap(featuredTrack, featuredQueue)}
                    className="flex items-center gap-3.5 flex-1 min-w-0 text-left"
                    aria-label={`Putar pilihan utama ${featuredTrack.title}`}
                  >
                    <InstantCoverImage
                      src={featuredTrack.artworkUrl}
                      alt={featuredTrack.title}
                      sizePx={256}
                      className="w-[76px] h-[76px] rounded-[18px] shrink-0"
                      iconSize={24}
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <span
                        className="inline-block text-[11px] font-semibold tracking-tight"
                        style={{ color: 'var(--accent)' }}
                      >
                        {selectedMood === 'Viral TikTok' ? 'Pas banget buat sekarang' : selectedMood}
                      </span>
                      <p className="text-[16px] font-bold tracking-[-0.025em] text-[#F4F4F5] truncate leading-snug">
                        {formatHomeDisplayTitle(featuredTrack.title)}
                      </p>
                      {(() => {
                        const cardDur = formatTrackCardDuration(featuredTrack.duration);
                        return (
                          <div className="flex items-center gap-1.5 min-w-0 text-xs text-[#A1A1AA]">
                            <span className="truncate">{featuredTrack.artist}</span>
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

                  <button
                    type="button"
                    onClick={() => handleRightPlayButtonTap(featuredTrack, featuredQueue)}
                    aria-label={
                      currentTrack?.id === featuredTrack.id && isPlaying
                        ? `Jeda ${featuredTrack.title}`
                        : `Putar ${featuredTrack.title}`
                    }
                    className="w-11 h-11 rounded-full bg-[#FFFFFF] text-[#000000] flex items-center justify-center shrink-0 hover:bg-[#F4F4F5] active:scale-[0.96] transition-transform duration-150"
                  >
                    {currentTrack?.id === featuredTrack.id && isLoading ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : currentTrack?.id === featuredTrack.id && isPlaying ? (
                      <Pause size={17} fill="currentColor" />
                    ) : (
                      <Play size={17} fill="currentColor" className="ml-0.5" />
                    )}
                  </button>
                </div>
              )}
            </section>
          )}
        </div>

        <aside className="hidden lg:flex lg:col-span-5 flex-col gap-4 bg-[#0D0D11] rounded-xl p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold tracking-[-0.025em] text-[#F4F4F5]">
              {currentTrack ? 'Sedang Diputar' : 'Siap Diputar'}
            </h2>
            <span className="text-xs text-[#71717A]">{getEffectLabel(effect)}</span>
          </div>

          {currentTrack ? (
            <button
              type="button"
              onClick={onOpenFullPlayer}
              className="flex items-center gap-3.5 text-left p-2.5 rounded-lg bg-[#141418] hover:bg-[#1B1B22] active:scale-[0.97] transition-[transform,background-color] duration-150"
            >
              <InstantCoverImage
                src={currentTrack.artworkUrl}
                alt={currentTrack.title}
                sizePx={256}
                className="w-16 h-16 rounded-lg shrink-0"
                iconSize={22}
              />
              <div className="min-w-0 flex-1">
                <p className="text-base font-semibold tracking-[-0.02em] text-[#F4F4F5] truncate">
                  {formatHomeDisplayTitle(currentTrack.title)}
                </p>
                <p className="text-sm text-[#A1A1AA] truncate mt-0.5">{currentTrack.artist}</p>
                <p className="text-xs text-[#71717A] mt-1">Ketuk untuk buka layar penuh</p>
              </div>
            </button>
          ) : (
            <div className="p-3.5 rounded-lg bg-[#141418] text-sm text-[#A1A1AA]">
              Pilih lagu cepat di samping atau jelajahi tangga lagu dan rekomendasi di bawah.
            </div>
          )}

          <div className="pt-2.5 border-t border-white/[0.06] flex items-center justify-between text-xs text-[#71717A]">
            <span className="flex items-center gap-2 truncate">
              <Headphones
                size={14}
                className={deviceStatus.twsConnected ? 'text-[#E4E4E7] shrink-0' : 'shrink-0'}
              />
              <span className="truncate">{deviceStatus.deviceLabel}</span>
            </span>
            <span className="shrink-0">
              {deviceStatus.twsConnected
                ? deviceStatus.eightDActive
                  ? '8D Audio Aktif'
                  : 'Siap 8D · Stereo'
                : 'Stereo Normal'}
            </span>
          </div>
        </aside>
      </div>

      {forYouTracks.length > 0 && (
        <section className="space-y-3" aria-label={personalizedShelves?.topShelfTitle || 'Untuk Kamu'}>
          <div className="flex items-baseline justify-between gap-2 min-w-0">
            <h2 className="text-[17px] font-bold text-[#F4F4F5] tracking-[-0.025em] truncate">
              {personalizedShelves?.topShelfTitle || 'Untuk Kamu'}
            </h2>
            {personalizedShelves?.topShelfSubtitle && (
              <span className="text-[11px] text-[#71717A] truncate">
                {personalizedShelves.topShelfSubtitle}
              </span>
            )}
          </div>

          <div className="flex items-stretch gap-3 overflow-x-auto no-scrollbar pb-1 snap-x">
            {forYouTracks.map((track) => {
              const isCurrent = currentTrack?.id === track.id;
              return (
                <div
                  key={`top_shelf_${track.id}`}
                  className="snap-start w-[144px] shrink-0 flex flex-col gap-2 active:scale-[0.95] transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
                >
                  <div className="relative aspect-square w-full rounded-[18px] overflow-hidden bg-[#15151C]">
                    <button
                      type="button"
                      {...pointerPrewarmHandlers(isCurrent ? null : track)}
                      onClick={() => handleCardMainTap(track, forYouTracks)}
                      className="w-full h-full block"
                      aria-label={
                        isCurrent ? `Buka pemutar penuh ${track.title}` : `Putar ${track.title}`
                      }
                    >
                      <InstantCoverImage
                        src={track.artworkUrl}
                        alt={track.title}
                        sizePx={256}
                        className="w-full h-full"
                        iconSize={24}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRightPlayButtonTap(track, forYouTracks)}
                      aria-label={
                        isCurrent && isPlaying ? `Jeda ${track.title}` : `Putar ${track.title}`
                      }
                      className="absolute right-2 bottom-2 w-8 h-8 rounded-full bg-[#FFFFFF] text-[#000000] flex items-center justify-center active:scale-95 transition-transform"
                    >
                      {isCurrent && isLoading ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : isCurrent && isPlaying ? (
                        <Pause size={13} fill="currentColor" />
                      ) : (
                        <Play size={13} fill="currentColor" className="ml-0.5" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCardMainTap(track, forYouTracks)}
                    className="min-w-0 text-left px-0.5"
                  >
                    <p
                      className={`text-[13px] font-semibold tracking-[-0.02em] truncate leading-snug ${
                        isCurrent ? 'text-[#FFFFFF]' : 'text-[#F4F4F5]'
                      }`}
                    >
                      {formatHomeDisplayTitle(track.title)}
                    </p>
                    <p className="text-[11px] text-[#71717A] truncate mt-0.5">{track.artist}</p>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {visibleYoutubeTrending.length > 0 && (
        <section className="space-y-2" aria-label="Sedang Viral di TikTok">
          <div className="flex items-baseline justify-between gap-2 min-w-0">
            <h2 className="text-[17px] font-bold text-[#F4F4F5] tracking-[-0.025em] truncate">
              Sedang Viral di TikTok
            </h2>
            <span className="text-[11px] text-[#71717A] shrink-0">Indonesia &amp; Global</span>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {visibleYoutubeTrending.slice(0, 15).map((track, idx) => {
              const isCurrent = currentTrack?.id === track.id;
              const rankStr = String(idx + 1).padStart(2, '0');
              const isTopThree = idx < 3;
              return (
                <div
                  key={`yt_trending_${track.id}`}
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
                    onClick={() => handleCardMainTap(track, visibleYoutubeTrending)}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[48px] active:scale-[0.98] transition-transform duration-150"
                    aria-label={
                      isCurrent ? `Buka pemutar penuh ${track.title}` : `Putar ${track.title}`
                    }
                  >
                    <span
                      className="w-6 text-xs font-mono font-semibold tabular-nums text-center shrink-0"
                      style={{
                        color: isCurrent
                          ? 'var(--accent)'
                          : isTopThree
                          ? 'var(--accent)'
                          : '#71717A',
                        opacity: isCurrent || isTopThree ? 1 : 0.8,
                      }}
                    >
                      {rankStr}
                    </span>
                    <InstantCoverImage
                      src={track.artworkUrl}
                      alt={track.title}
                      className="w-12 h-12 rounded-lg shrink-0"
                      iconSize={18}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isCurrent && isPlaying && !isLoading && (
                          <AccentPlayingBars className="h-3" />
                        )}
                        <p
                          className={`text-[14px] font-semibold tracking-[-0.02em] truncate ${
                            isCurrent ? 'text-[#FFFFFF]' : 'text-[#F4F4F5]'
                          }`}
                        >
                          {formatHomeDisplayTitle(track.title)}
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
                    onClick={() => handleRightPlayButtonTap(track, visibleYoutubeTrending)}
                    aria-label={
                      isCurrent && isPlaying ? `Jeda ${track.title}` : `Putar ${track.title}`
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

      {visibleCrossPlatformHits.length > 0 && (
        <section className="space-y-2" aria-label="Soundway Top Hits">
          <div className="flex items-baseline justify-between gap-2 min-w-0">
            <h2 className="text-[17px] font-bold text-[#F4F4F5] tracking-[-0.025em] truncate">
              Soundway Top Hits
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-[#71717A] shrink-0">
              01–{String(Math.min(10, visibleCrossPlatformHits.length)).padStart(2, '0')}
            </span>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {visibleCrossPlatformHits.slice(0, 10).map((track, idx) => {
              const isCurrent = currentTrack?.id === track.id;
              const rankStr = String(idx + 1).padStart(2, '0');
              const isTopThree = idx < 3;
              return (
                <div
                  key={`cross_hit_${track.id}`}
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
                    onClick={() => handleCardMainTap(track, visibleCrossPlatformHits)}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[48px] active:scale-[0.98] transition-transform duration-150"
                    aria-label={
                      isCurrent ? `Buka pemutar penuh ${track.title}` : `Putar ${track.title}`
                    }
                  >
                    <span
                      className="w-6 text-xs font-mono font-semibold tabular-nums text-center shrink-0"
                      style={{
                        color: isCurrent
                          ? 'var(--accent)'
                          : isTopThree
                          ? 'var(--accent)'
                          : '#71717A',
                        opacity: isCurrent || isTopThree ? 1 : 0.8,
                      }}
                    >
                      {rankStr}
                    </span>
                    <InstantCoverImage
                      src={track.artworkUrl}
                      alt={track.title}
                      className="w-12 h-12 rounded-lg shrink-0"
                      iconSize={18}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isCurrent && isPlaying && !isLoading && (
                          <AccentPlayingBars className="h-3" />
                        )}
                        <p
                          className={`text-[14px] font-semibold tracking-[-0.02em] truncate ${
                            isCurrent ? 'text-[#FFFFFF]' : 'text-[#F4F4F5]'
                          }`}
                        >
                          {formatHomeDisplayTitle(track.title)}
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
                    onClick={() => handleRightPlayButtonTap(track, visibleCrossPlatformHits)}
                    aria-label={
                      isCurrent && isPlaying ? `Jeda ${track.title}` : `Putar ${track.title}`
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

      <section className="space-y-3" aria-label="Jelajahi Era dan Genre">
        <div className="min-w-0">
          <h2 className="text-[17px] font-bold text-[#F4F4F5] tracking-[-0.025em] truncate">
            Jelajahi Era &amp; Genre
          </h2>
          <p className="text-xs text-[#71717A] truncate mt-0.5">
            {HOME_ERA_OPTIONS.find((e) => e.id === selectedEra)?.subtitle}
          </p>
        </div>

        <div className="relative">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pr-8 pb-0.5">
            {HOME_ERA_OPTIONS.map((era) => {
              const active = selectedEra === era.id;
              return (
                <button
                  key={era.id}
                  type="button"
                  onClick={() => onSelectEra(era.id)}
                  className={`relative px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 min-h-[34px] transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[0.94] ${
                    active
                      ? 'bg-[#F5F5F7] text-[#09090B]'
                      : 'bg-[#15151C] text-[#A1A1AA] hover:bg-[#1D1D26] hover:text-[#F5F5F7]'
                  }`}
                >
                  <span className="relative z-10">{era.label}</span>
                </button>
              );
            })}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-[#000000] via-[#000000]/75 to-transparent"
          />
        </div>

        {isEraLoading && visibleEraTracks.length === 0 ? (
          <div className="py-8 flex items-center justify-center gap-2.5 text-xs text-[#A1A1AA]">
            <Loader2 size={16} className="animate-spin text-[#F4F4F5]" />
            <span>Memuat koleksi lagu pilihan...</span>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {visibleEraTracks.map((track, idx) => {
              const isCurrent = currentTrack?.id === track.id;
              return (
                <div
                  key={`era_${selectedEra}_${track.id}`}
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
                    onClick={() => handleCardMainTap(track, visibleEraTracks)}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[48px] active:scale-[0.98] transition-transform duration-150"
                    aria-label={
                      isCurrent ? `Buka pemutar penuh ${track.title}` : `Putar ${track.title}`
                    }
                  >
                    <InstantCoverImage
                      src={track.artworkUrl}
                      alt={track.title}
                      className="w-12 h-12 rounded-lg shrink-0"
                      iconSize={18}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isCurrent && isPlaying && !isLoading && (
                          <AccentPlayingBars className="h-3" />
                        )}
                        <p
                          className={`text-[14px] font-semibold tracking-[-0.02em] truncate ${
                            isCurrent ? 'text-[#FFFFFF]' : 'text-[#F4F4F5]'
                          }`}
                        >
                          {formatHomeDisplayTitle(track.title)}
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
                    onClick={() => handleRightPlayButtonTap(track, visibleEraTracks)}
                    aria-label={
                      isCurrent && isPlaying ? `Jeda ${track.title}` : `Putar ${track.title}`
                    }
                    className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-[#D4D4D8] hover:text-white hover:bg-[#141418] active:scale-[0.94] transition-[transform,background-color] duration-150 shrink-0"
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
        )}
      </section>
    </div>
  );
});
