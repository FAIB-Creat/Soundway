import { memo, type CSSProperties } from 'react';
import { SlidersHorizontal, User, Play, Pause, Headphones, Loader2 } from 'lucide-react';
import { MOOD_CATEGORIES, STARTER_TRACKS_BY_MOOD } from '../data/starterTracks';
import {
  HOME_ERA_OPTIONS,
  type HomeEraId,
  type PersonalizedHomeShelves,
} from '../services/musicCatalog';
import type {
  AudioDeviceStatus,
  MoodCategory,
  SoundEffectMode,
  Track,
} from '../types/music';
import { formatDuration, getEffectLabel } from '../utils/musicHelpers';
import { TrackArtwork } from './TrackArtwork';

interface HomeViewProps {
  selectedMood: MoodCategory;
  onSelectMood: (mood: MoodCategory) => void;
  tracks: Track[];
  youtubeTrendingTracks: Track[];
  crossPlatformHitTracks: Track[];
  personalizedTracks: Track[];
  personalizedSubtitle: string;
  personalizedShelves?: PersonalizedHomeShelves;
  isPersonalizedLoading?: boolean;
  selectedEra: HomeEraId;
  onSelectEra: (era: HomeEraId) => void;
  eraTracks: Track[];
  isEraLoading?: boolean;
  currentTrack: Track | null;
  isPlaying: boolean;
  isLoading: boolean;
  isHomeLoading?: boolean;
  effect: SoundEffectMode;
  deviceStatus: AudioDeviceStatus;
  onPlayTrack: (track: Track, queue: Track[]) => void;
  onTogglePlay: () => void;
  onOpenEffects: () => void;
  onOpenFullPlayer: () => void;
}

export const HomeView = memo(function HomeView({
  selectedMood,
  onSelectMood,
  tracks,
  youtubeTrendingTracks,
  crossPlatformHitTracks,
  personalizedTracks,
  personalizedSubtitle,
  personalizedShelves,
  isPersonalizedLoading = false,
  selectedEra,
  onSelectEra,
  eraTracks,
  isEraLoading = false,
  currentTrack,
  isPlaying,
  isLoading,
  isHomeLoading = false,
  effect,
  deviceStatus,
  onPlayTrack,
  onTogglePlay,
  onOpenEffects,
  onOpenFullPlayer,
}: HomeViewProps) {
  const activeMoodTracks =
    tracks.length > 0
      ? tracks
      : STARTER_TRACKS_BY_MOOD[selectedMood]?.length
      ? STARTER_TRACKS_BY_MOOD[selectedMood]
      : STARTER_TRACKS_BY_MOOD['Viral TikTok'];
  const speedDialTracks = activeMoodTracks.slice(0, 9);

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

  return (
    <div className="space-y-7 pb-36">
      {/* Clean Top Header: Left standalone "Beranda", Right borderless Equalizer & Profile icons */}
      <header className="flex items-center justify-between gap-4 pt-2">
        <h1 className="text-[28px] sm:text-3xl font-bold tracking-tight text-[#F4F4F5] truncate">
          Beranda
        </h1>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onOpenEffects}
            aria-label="Pengaturan Efek Suara"
            className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[#D4D4D8] hover:text-white hover:bg-white/[0.06] active:scale-[0.94] active:opacity-75 transition-all duration-150"
          >
            <SlidersHorizontal size={20} strokeWidth={1.8} />
          </button>
        </div>
      </header>

      {/* Borderless Horizontal Mood Filter Chips */}
      <div
        className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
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
              className={`px-3.5 py-2 rounded-full text-xs sm:text-[13px] font-medium whitespace-nowrap shrink-0 min-h-[36px] transition-all duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] ${
                active
                  ? 'bg-[#F4F4F5] text-[#0A0A0C]'
                  : 'bg-white/[0.08] text-[#A1A1AA] hover:bg-white/[0.14] hover:text-[#F4F4F5]'
              }`}
            >
              {mood}
            </button>
          );
        })}
      </div>

      {/* Personalized Beranda Shelves (rendered at top once user has listening history or likes) */}
      {personalizedShelves?.enabled && personalizedShelves.topShelfTracks.length > 0 && (
        <section className="space-y-3" aria-label={personalizedShelves.topShelfTitle}>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#F4F4F5] tracking-tight truncate">
              {personalizedShelves.topShelfTitle}
            </h2>
            <p className="text-xs text-[#71717A] truncate mt-0.5">
              {personalizedShelves.topShelfSubtitle}
            </p>
          </div>

          <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1 snap-x">
            {personalizedShelves.topShelfTracks.slice(0, 10).map((track, idx) => {
              const isCurrent = currentTrack?.id === track.id;
              return (
                <div
                  key={`top_shelf_${track.id}`}
                  style={{ '--stagger-delay': `${Math.min(idx, 10) * 30}ms` } as CSSProperties}
                  className={`snap-start w-[244px] sm:w-[264px] shrink-0 rounded-xl p-2 flex items-center gap-2.5 animate-stagger-in perf-dial-card active:scale-[0.97] transition-all duration-150 ${
                    isCurrent
                      ? 'bg-white/[0.10]'
                      : 'bg-white/[0.04] hover:bg-white/[0.07]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleCardMainTap(track, personalizedShelves.topShelfTracks)}
                    className="flex items-center gap-2.5 flex-1 min-w-0 text-left min-h-[44px]"
                    aria-label={
                      isCurrent
                        ? `Buka pemutar penuh ${track.title}`
                        : `Putar ${track.title}`
                    }
                  >
                    <TrackArtwork
                      src={track.artworkUrl}
                      alt={track.title}
                      className="w-12 h-12 rounded-lg shrink-0"
                      iconSize={18}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium text-[#E4E4E7] truncate leading-snug">
                        {track.title}
                      </p>
                      <p className="text-xs text-[#71717A] truncate mt-0.5 tabular-nums">
                        {track.artist} · {formatDuration(track.duration)}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRightPlayButtonTap(track, personalizedShelves.topShelfTracks)}
                    aria-label={
                      isCurrent && isPlaying ? `Jeda ${track.title}` : `Putar ${track.title}`
                    }
                    className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center shrink-0 text-[#E4E4E7] hover:text-white hover:bg-white/[0.08] active:scale-95 transition-all"
                  >
                    {isCurrent && isLoading ? (
                      <span className="flex items-center justify-center gap-0.5" aria-hidden="true">
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '0ms' }} />
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '150ms' }} />
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '300ms' }} />
                      </span>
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

      {personalizedShelves?.enabled &&
        personalizedShelves.artistShelves.map(
          (shelf) =>
            shelf.tracks.length > 0 && (
              <section
                key={`artist_shelf_${shelf.artistKey}`}
                className="space-y-3"
                aria-label={shelf.title}
              >
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-bold text-[#F4F4F5] tracking-tight truncate">
                    {shelf.title}
                  </h2>
                  <p className="text-xs text-[#71717A] truncate mt-0.5">{shelf.subtitle}</p>
                </div>

                <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1 snap-x">
                  {shelf.tracks.slice(0, 10).map((track, idx) => {
                    const isCurrent = currentTrack?.id === track.id;
                    return (
                      <div
                        key={`artist_shelf_${shelf.artistKey}_${track.id}`}
                        style={{ '--stagger-delay': `${Math.min(idx, 10) * 30}ms` } as CSSProperties}
                        className={`snap-start w-[244px] sm:w-[264px] shrink-0 rounded-xl p-2 flex items-center gap-2.5 animate-stagger-in perf-dial-card active:scale-[0.97] transition-all duration-150 ${
                          isCurrent
                            ? 'bg-white/[0.10]'
                            : 'bg-white/[0.04] hover:bg-white/[0.07]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleCardMainTap(track, shelf.tracks)}
                          className="flex items-center gap-2.5 flex-1 min-w-0 text-left min-h-[44px]"
                          aria-label={
                            isCurrent
                              ? `Buka pemutar penuh ${track.title}`
                              : `Putar ${track.title}`
                          }
                        >
                          <TrackArtwork
                            src={track.artworkUrl}
                            alt={track.title}
                            className="w-12 h-12 rounded-lg shrink-0"
                            iconSize={18}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-medium text-[#E4E4E7] truncate leading-snug">
                              {track.title}
                            </p>
                            <p className="text-xs text-[#71717A] truncate mt-0.5 tabular-nums">
                              {track.artist} · {formatDuration(track.duration)}
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRightPlayButtonTap(track, shelf.tracks)}
                          aria-label={
                            isCurrent && isPlaying ? `Jeda ${track.title}` : `Putar ${track.title}`
                          }
                          className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center shrink-0 text-[#E4E4E7] hover:text-white hover:bg-white/[0.08] active:scale-95 transition-all"
                        >
                          {isCurrent && isLoading ? (
                            <span className="flex items-center justify-center gap-0.5" aria-hidden="true">
                              <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '0ms' }} />
                              <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '150ms' }} />
                              <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '300ms' }} />
                            </span>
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
            )
        )}

      {personalizedShelves?.enabled && personalizedShelves.vibeShelfTracks.length > 0 && (
        <section className="space-y-3" aria-label={personalizedShelves.vibeShelfTitle}>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#F4F4F5] tracking-tight truncate">
              {personalizedShelves.vibeShelfTitle}
            </h2>
            <p className="text-xs text-[#71717A] truncate mt-0.5">
              {personalizedShelves.vibeShelfSubtitle}
            </p>
          </div>

          <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1 snap-x">
            {personalizedShelves.vibeShelfTracks.slice(0, 10).map((track, idx) => {
              const isCurrent = currentTrack?.id === track.id;
              return (
                <div
                  key={`vibe_shelf_${track.id}`}
                  style={{ '--stagger-delay': `${Math.min(idx, 10) * 30}ms` } as CSSProperties}
                  className={`snap-start w-[244px] sm:w-[264px] shrink-0 rounded-xl p-2 flex items-center gap-2.5 animate-stagger-in perf-dial-card active:scale-[0.97] transition-all duration-150 ${
                    isCurrent
                      ? 'bg-white/[0.10]'
                      : 'bg-white/[0.04] hover:bg-white/[0.07]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleCardMainTap(track, personalizedShelves.vibeShelfTracks)}
                    className="flex items-center gap-2.5 flex-1 min-w-0 text-left min-h-[44px]"
                    aria-label={
                      isCurrent
                        ? `Buka pemutar penuh ${track.title}`
                        : `Putar ${track.title}`
                    }
                  >
                    <TrackArtwork
                      src={track.artworkUrl}
                      alt={track.title}
                      className="w-12 h-12 rounded-lg shrink-0"
                      iconSize={18}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium text-[#E4E4E7] truncate leading-snug">
                        {track.title}
                      </p>
                      <p className="text-xs text-[#71717A] truncate mt-0.5 tabular-nums">
                        {track.artist} · {formatDuration(track.duration)}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRightPlayButtonTap(track, personalizedShelves.vibeShelfTracks)}
                    aria-label={
                      isCurrent && isPlaying ? `Jeda ${track.title}` : `Putar ${track.title}`
                    }
                    className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center shrink-0 text-[#E4E4E7] hover:text-white hover:bg-white/[0.08] active:scale-95 transition-all"
                  >
                    {isCurrent && isLoading ? (
                      <span className="flex items-center justify-center gap-0.5" aria-hidden="true">
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '0ms' }} />
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '150ms' }} />
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '300ms' }} />
                      </span>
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

      {/* Main Content: Mobile 3x3 Speed Dial Grid, Desktop balanced 2-column layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <section className="lg:col-span-7 space-y-3" aria-label="Grid Utama 9 Kotak Cepat">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#F4F4F5] tracking-tight leading-snug">
              {selectedMood === 'Viral TikTok' ? 'Viral TikTok Hari Ini' : `Pilihan ${selectedMood}`}
            </h2>
            <p className="text-xs text-[#71717A] mt-0.5">
              {selectedMood === 'Viral TikTok'
                ? 'Pilihan Teratas · Diperbarui Otomatis'
                : '9 Kotak Cepat'}
            </p>
          </div>

          {isHomeLoading && speedDialTracks.length === 0 ? (
            <div className="aspect-square w-full max-w-sm mx-auto flex flex-col items-center justify-center bg-white/[0.03] rounded-2xl space-y-3 p-6 text-center">
              <Loader2 size={30} className="animate-spin text-[#F4F4F5]" />
              <p className="text-sm font-medium text-[#F4F4F5]">Memuat lagu pilihan Soundway...</p>
              <p className="text-xs text-[#71717A]">Menyiapkan lagu terpopuler yang paling banyak diputar</p>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5" data-testid="speed-dial-grid">
              {speedDialTracks.map((track, idx) => {
                const isCurrent = currentTrack?.id === track.id;
                return (
                  <div
                    key={track.id}
                    style={{ '--stagger-delay': `${idx * 30}ms` } as CSSProperties}
                    className="group min-w-0 w-full relative animate-stagger-in perf-dial-card"
                  >
                    <button
                      type="button"
                      aria-label={
                        isCurrent
                          ? `Buka pemutar penuh untuk ${track.title}`
                          : `Putar ${track.title} oleh ${track.artist}`
                      }
                      onClick={() => handleCardMainTap(track, activeMoodTracks)}
                      className="w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-[10px]"
                    >
                      <div
                        className={`relative aspect-square w-full rounded-[10px] overflow-hidden bg-[#141418] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-active:scale-[0.96] ${
                          isCurrent
                            ? 'ring-1 ring-white/45 shadow-[0_10px_28px_rgba(0,0,0,0.62)]'
                            : ''
                        }`}
                      >
                        <TrackArtwork
                          src={track.artworkUrl}
                          alt={track.title}
                          className="w-full h-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.03]"
                          iconSize={26}
                        />
                        {isCurrent && isPlaying && !isLoading && (
                          <div className="absolute top-1.5 left-1.5 px-1.5 py-1 rounded bg-black/75 flex items-end gap-[2px] h-4">
                            <span className="w-[2px] h-full bg-[#F4F4F5] rounded-full eq-bar-1" />
                            <span className="w-[2px] h-full bg-[#F4F4F5] rounded-full eq-bar-2" />
                            <span className="w-[2px] h-full bg-[#D4D4D8] rounded-full eq-bar-3" />
                          </div>
                        )}
                        <div
                          className={`pointer-events-none absolute inset-0 transition-opacity duration-200 ${
                            isCurrent
                              ? 'bg-gradient-to-t from-black/45 via-transparent to-transparent opacity-100'
                              : 'bg-gradient-to-t from-black/35 via-transparent to-transparent opacity-0 group-hover:opacity-100'
                          }`}
                        />
                      </div>
                      <div className="mt-1.5 space-y-0.5 min-w-0">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="text-[11px] font-mono tabular-nums text-[#71717A] shrink-0">
                            {idx + 1}.
                          </span>
                          <p
                            className={`text-[13px] font-medium truncate leading-snug ${
                              isCurrent ? 'text-white' : 'text-[#E4E4E7]'
                            }`}
                          >
                            {track.title}
                          </p>
                        </div>
                        <p className="text-[11px] text-[#71717A] truncate leading-tight pl-4">
                          {track.artist}
                        </p>
                      </div>
                    </button>

                    {/* Separate Play/Pause button on bottom-right of cover */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRightPlayButtonTap(track, activeMoodTracks);
                      }}
                      aria-label={
                        isCurrent && isPlaying
                          ? `Jeda ${track.title}`
                          : `Putar ${track.title}`
                      }
                      className={`absolute right-1.5 bottom-[46px] w-7 h-7 rounded-full bg-[#F4F4F5] text-[#0A0A0C] flex items-center justify-center shadow-md transition-all active:scale-90 ${
                        isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                      }`}
                    >
                      {isCurrent && isLoading ? (
                        <span className="flex items-center justify-center gap-0.5" aria-hidden="true">
                          <span className="w-1 h-1 rounded-full bg-[#0A0A0C] micro-wave-dot" style={{ animationDelay: '0ms' }} />
                          <span className="w-1 h-1 rounded-full bg-[#0A0A0C] micro-wave-dot" style={{ animationDelay: '150ms' }} />
                          <span className="w-1 h-1 rounded-full bg-[#0A0A0C] micro-wave-dot" style={{ animationDelay: '300ms' }} />
                        </span>
                      ) : isCurrent && isPlaying ? (
                        <Pause size={12} />
                      ) : (
                        <Play size={12} className="ml-0.5" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Desktop companion panel */}
        <aside className="hidden lg:flex lg:col-span-5 flex-col gap-4 bg-white/[0.03] rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold tracking-tight text-[#F4F4F5]">
              {currentTrack ? 'Sedang Diputar' : 'Siap Diputar'}
            </h2>
            <span className="text-xs text-[#71717A]">{getEffectLabel(effect)}</span>
          </div>

          {currentTrack ? (
            <button
              type="button"
              onClick={onOpenFullPlayer}
              className="flex items-center gap-3.5 text-left p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.07] active:scale-[0.98] transition-all duration-150"
            >
              <TrackArtwork
                src={currentTrack.artworkUrl}
                alt={currentTrack.title}
                className="w-18 h-18 rounded-lg shrink-0"
                iconSize={24}
              />
              <div className="min-w-0 flex-1">
                <p className="text-base font-semibold text-[#F4F4F5] truncate">
                  {currentTrack.title}
                </p>
                <p className="text-sm text-[#A1A1AA] truncate mt-0.5">
                  {currentTrack.artist}
                </p>
                <p className="text-xs text-[#71717A] mt-1.5">
                  Ketuk untuk buka layar penuh
                </p>
              </div>
            </button>
          ) : (
            <div className="p-3.5 rounded-xl bg-white/[0.02] text-sm text-[#A1A1AA]">
              Pilih salah satu dari 9 lagu pilihan di samping atau jelajahi lagu viral dan rekomendasi personal di bawah.
            </div>
          )}

          <div className="pt-2.5 border-t border-white/[0.06] flex items-center justify-between text-xs text-[#71717A]">
            <span className="flex items-center gap-2 truncate">
              <Headphones size={14} className={deviceStatus.twsConnected ? 'text-[#E4E4E7] shrink-0' : 'shrink-0'} />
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

      {/* Section 1: Sedang Viral di TikTok */}
      {youtubeTrendingTracks.length > 0 && (
        <section className="space-y-3" aria-label="Sedang Viral di TikTok">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#F4F4F5] tracking-tight truncate">
              Sedang Viral di TikTok
            </h2>
            <p className="text-xs text-[#71717A] truncate mt-0.5">
              Lagu paling viral di TikTok Indonesia &amp; Global saat ini
            </p>
          </div>

          <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1 snap-x">
            {youtubeTrendingTracks.slice(0, 12).map((track, idx) => {
              const isCurrent = currentTrack?.id === track.id;
              return (
                <div
                  key={`yt_trending_${track.id}`}
                  style={{ '--stagger-delay': `${Math.min(idx, 10) * 30}ms` } as CSSProperties}
                  className={`snap-start w-[244px] sm:w-[264px] shrink-0 rounded-xl p-2 flex items-center gap-2.5 animate-stagger-in perf-dial-card active:scale-[0.97] transition-all duration-150 ${
                    isCurrent
                      ? 'bg-white/[0.10]'
                      : 'bg-white/[0.04] hover:bg-white/[0.07]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleCardMainTap(track, youtubeTrendingTracks)}
                    className="flex items-center gap-2.5 flex-1 min-w-0 text-left min-h-[44px]"
                    aria-label={
                      isCurrent
                        ? `Buka pemutar penuh ${track.title}`
                        : `Putar ${track.title}`
                    }
                  >
                    <TrackArtwork
                      src={track.artworkUrl}
                      alt={track.title}
                      className="w-12 h-12 rounded-lg shrink-0"
                      iconSize={18}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium text-[#E4E4E7] truncate leading-snug">
                        {track.title}
                      </p>
                      <p className="text-xs text-[#71717A] truncate mt-0.5 tabular-nums">
                        #{idx + 1} · {track.artist} · {formatDuration(track.duration)}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRightPlayButtonTap(track, youtubeTrendingTracks)}
                    aria-label={
                      isCurrent && isPlaying ? `Jeda ${track.title}` : `Putar ${track.title}`
                    }
                    className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center shrink-0 text-[#E4E4E7] hover:text-white hover:bg-white/[0.08] active:scale-95 transition-all"
                  >
                    {isCurrent && isLoading ? (
                      <span className="flex items-center justify-center gap-0.5" aria-hidden="true">
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '0ms' }} />
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '150ms' }} />
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '300ms' }} />
                      </span>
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

      {/* Section 2: Soundway Top Hits */}
      {crossPlatformHitTracks.length > 0 && (
        <section className="space-y-3" aria-label="Soundway Top Hits">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#F4F4F5] tracking-tight truncate">
              Soundway Top Hits
            </h2>
            <p className="text-xs text-[#71717A] truncate mt-0.5">
              Lagu terpopuler yang paling banyak diputar saat ini
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {crossPlatformHitTracks.slice(0, 10).map((track, idx) => {
              const isCurrent = currentTrack?.id === track.id;
              return (
                <div
                  key={`cross_hit_${track.id}`}
                  style={{ '--stagger-delay': `${Math.min(idx, 10) * 30}ms` } as CSSProperties}
                  className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl animate-stagger-in perf-track-card active:scale-[0.98] transition-all duration-150 ${
                    isCurrent
                      ? 'bg-white/[0.09]'
                      : 'hover:bg-white/[0.05]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleCardMainTap(track, crossPlatformHitTracks)}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[44px]"
                    aria-label={
                      isCurrent
                        ? `Buka pemutar penuh ${track.title}`
                        : `Putar ${track.title}`
                    }
                  >
                    <span className="w-5 text-xs font-mono tabular-nums text-[#71717A] text-center shrink-0">
                      {idx + 1}
                    </span>
                    <TrackArtwork
                      src={track.artworkUrl}
                      alt={track.title}
                      className="w-11 h-11 rounded-lg shrink-0"
                      iconSize={18}
                    />
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-medium truncate ${isCurrent ? 'text-white' : 'text-[#E4E4E7]'}`}>
                        {track.title}
                      </p>
                      <p className="text-xs text-[#71717A] truncate mt-0.5 tabular-nums">
                        {track.artist} · {formatDuration(track.duration)}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRightPlayButtonTap(track, crossPlatformHitTracks)}
                    aria-label={
                      isCurrent && isPlaying ? `Jeda ${track.title}` : `Putar ${track.title}`
                    }
                    className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center shrink-0 text-[#D4D4D8] hover:text-white hover:bg-white/[0.08] active:scale-95 transition-all"
                  >
                    {isCurrent && isLoading ? (
                      <span className="flex items-center justify-center gap-0.5" aria-hidden="true">
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '0ms' }} />
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '150ms' }} />
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '300ms' }} />
                      </span>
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

      {/* Section 3: Untuk Kamu (Berdasarkan Genre & Artis Favoritmu) */}
      <section className="space-y-3" aria-label="Untuk Kamu">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-bold text-[#F4F4F5] tracking-tight truncate">
            Untuk Kamu
          </h2>
          <p className="text-xs text-[#71717A] truncate mt-0.5">{personalizedSubtitle}</p>
        </div>

        {isPersonalizedLoading && personalizedTracks.length === 0 ? (
          <div className="bg-white/[0.03] rounded-2xl p-6 flex items-center justify-center gap-2.5 text-xs text-[#A1A1AA]">
            <Loader2 size={16} className="animate-spin text-[#F4F4F5]" />
            <span>Menyiapkan rekomendasi sesuai seleramu...</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {personalizedTracks.slice(0, 8).map((track, idx) => {
              const isCurrent = currentTrack?.id === track.id;
              return (
                <div
                  key={`for_you_${track.id}`}
                  style={{ '--stagger-delay': `${Math.min(idx, 8) * 30}ms` } as CSSProperties}
                  className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl animate-stagger-in perf-track-card active:scale-[0.98] transition-all duration-150 ${
                    isCurrent
                      ? 'bg-white/[0.09]'
                      : 'hover:bg-white/[0.05]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleCardMainTap(track, personalizedTracks)}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[44px]"
                    aria-label={
                      isCurrent
                        ? `Buka pemutar penuh ${track.title}`
                        : `Putar ${track.title}`
                    }
                  >
                    <TrackArtwork
                      src={track.artworkUrl}
                      alt={track.title}
                      className="w-11 h-11 rounded-lg shrink-0"
                      iconSize={18}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isCurrent && isPlaying && !isLoading && (
                          <span className="flex items-end gap-[2px] h-3 shrink-0" aria-hidden="true">
                            <span className="w-[2px] h-full bg-[#F4F4F5] rounded-full eq-bar-1" />
                            <span className="w-[2px] h-full bg-[#F4F4F5] rounded-full eq-bar-2" />
                            <span className="w-[2px] h-full bg-[#D4D4D8] rounded-full eq-bar-3" />
                          </span>
                        )}
                        <p className={`text-sm font-medium truncate ${isCurrent ? 'text-white' : 'text-[#E4E4E7]'}`}>
                          {track.title}
                        </p>
                      </div>
                      <p className="text-xs text-[#71717A] truncate mt-0.5 tabular-nums">
                        {track.artist} · {formatDuration(track.duration)}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRightPlayButtonTap(track, personalizedTracks)}
                    aria-label={
                      isCurrent && isPlaying ? `Jeda ${track.title}` : `Putar ${track.title}`
                    }
                    className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center shrink-0 text-[#D4D4D8] hover:text-white hover:bg-white/[0.08] active:scale-95 transition-all"
                  >
                    {isCurrent && isLoading ? (
                      <span className="flex items-center justify-center gap-0.5" aria-hidden="true">
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '0ms' }} />
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '150ms' }} />
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '300ms' }} />
                      </span>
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

      {/* Section 4: Jelajahi Era & Genre */}
      <section className="space-y-3" aria-label="Jelajahi Era dan Genre">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-bold text-[#F4F4F5] tracking-tight truncate">
            Jelajahi Era &amp; Genre
          </h2>
          <p className="text-xs text-[#71717A] truncate mt-0.5">
            {HOME_ERA_OPTIONS.find((e) => e.id === selectedEra)?.subtitle}
          </p>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {HOME_ERA_OPTIONS.map((era) => {
            const active = selectedEra === era.id;
            return (
              <button
                key={era.id}
                type="button"
                onClick={() => onSelectEra(era.id)}
                className={`px-3.5 py-2 rounded-full text-xs font-medium whitespace-nowrap shrink-0 min-h-[36px] transition-all duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] ${
                  active
                    ? 'bg-[#F4F4F5] text-[#0A0A0C]'
                    : 'bg-white/[0.08] text-[#A1A1AA] hover:bg-white/[0.14] hover:text-[#F4F4F5]'
                }`}
              >
                {era.label}
              </button>
            );
          })}
        </div>

        {isEraLoading && eraTracks.length === 0 ? (
          <div className="bg-white/[0.03] rounded-2xl p-6 flex items-center justify-center gap-2.5 text-xs text-[#A1A1AA]">
            <Loader2 size={16} className="animate-spin text-[#F4F4F5]" />
            <span>Memuat koleksi lagu pilihan...</span>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.05]">
            {eraTracks.slice(0, 8).map((track, idx) => {
              const isCurrent = currentTrack?.id === track.id;
              return (
                <div
                  key={`era_${selectedEra}_${track.id}`}
                  style={{ '--stagger-delay': `${Math.min(idx, 8) * 30}ms` } as CSSProperties}
                  className={`flex items-center gap-3 px-2 py-2.5 rounded-xl animate-stagger-in perf-track-card active:scale-[0.98] transition-all duration-150 ${
                    isCurrent ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleCardMainTap(track, eraTracks)}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[44px]"
                    aria-label={
                      isCurrent
                        ? `Buka pemutar penuh ${track.title}`
                        : `Putar ${track.title}`
                    }
                  >
                    <TrackArtwork
                      src={track.artworkUrl}
                      alt={track.title}
                      className="w-11 h-11 rounded-lg shrink-0"
                      iconSize={17}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isCurrent && isPlaying && !isLoading && (
                          <span className="flex items-end gap-[2px] h-3 shrink-0" aria-hidden="true">
                            <span className="w-[2px] h-full bg-[#F4F4F5] rounded-full eq-bar-1" />
                            <span className="w-[2px] h-full bg-[#F4F4F5] rounded-full eq-bar-2" />
                            <span className="w-[2px] h-full bg-[#D4D4D8] rounded-full eq-bar-3" />
                          </span>
                        )}
                        <p className={`text-sm font-medium truncate ${isCurrent ? 'text-white' : 'text-[#E4E4E7]'}`}>
                          {track.title}
                        </p>
                      </div>
                      <p className="text-xs text-[#71717A] truncate mt-0.5 tabular-nums">
                        {track.artist} · {formatDuration(track.duration)}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRightPlayButtonTap(track, eraTracks)}
                    aria-label={
                      isCurrent && isPlaying ? `Jeda ${track.title}` : `Putar ${track.title}`
                    }
                    className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-[#D4D4D8] hover:text-white hover:bg-white/[0.08] active:scale-95 transition-all shrink-0"
                  >
                    {isCurrent && isLoading ? (
                      <span className="flex items-center justify-center gap-0.5" aria-hidden="true">
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '0ms' }} />
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '150ms' }} />
                        <span className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot" style={{ animationDelay: '300ms' }} />
                      </span>
                    ) : isCurrent && isPlaying ? (
                      <Pause size={16} />
                    ) : (
                      <Play size={16} className="ml-0.5" />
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
