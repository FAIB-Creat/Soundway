import { memo, useMemo, useState, type CSSProperties } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Heart,
  ListMusic,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { Playlist, SoundEffectMode, Track } from '../types/music';
import { formatTrackCardDuration, getEffectLabel } from '../utils/musicHelpers';
import { TrackArtwork } from './TrackArtwork';
import { pointerPrewarmHandlers } from '../utils/pointerPrewarm';

const UI_EASE = [0.22, 1, 0.36, 1] as const;

interface LibraryViewProps {
  playlists: Playlist[];
  likedTracks: Track[];
  currentTrack: Track | null;
  isPlaying: boolean;
  isLoading: boolean;
  onCreatePlaylist: (name: string) => void;
  onRenamePlaylist: (playlistId: string, newName: string) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onRemoveTrack: (playlistId: string, trackId: string) => void;
  onToggleLike: (track: Track) => void;
  onTogglePlay: () => void;
  onOpenFullPlayer: () => void;
  onPlayTrackWithEffect: (
    track: Track,
    effect: SoundEffectMode,
    queue: Track[],
    isCustomPlaylist?: boolean
  ) => void;
}

type LibraryFilterTab = 'semua' | 'playlist' | 'disukai';

const FILTER_TABS: Array<{ id: LibraryFilterTab; label: string }> = [
  { id: 'semua', label: 'Semua' },
  { id: 'playlist', label: 'Playlist' },
  { id: 'disukai', label: 'Disukai' },
];

function PlaylistCollage({ tracks }: { tracks: Playlist['tracks'] }) {
  if (tracks.length === 0) {
    return (
      <div className="w-[52px] h-[52px] rounded-lg bg-[#141418] flex items-center justify-center text-[#71717A] shrink-0">
        <ListMusic size={20} />
      </div>
    );
  }

  if (tracks.length === 1) {
    return (
      <TrackArtwork
        src={tracks[0].track.artworkUrl}
        alt={tracks[0].track.title}
        sizePx={160}
        className="w-[52px] h-[52px] rounded-lg shrink-0"
        iconSize={20}
      />
    );
  }

  const fourTracks = tracks.slice(0, 4);
  return (
    <div className="w-[52px] h-[52px] rounded-lg overflow-hidden grid grid-cols-2 grid-rows-2 gap-[1px] bg-[#000000] shrink-0">
      {Array.from({ length: 4 }).map((_, idx) => {
        const item = fourTracks[idx] || fourTracks[idx % fourTracks.length];
        return (
          <TrackArtwork
            key={idx}
            src={item.track.artworkUrl}
            alt={item.track.title}
            sizePx={160}
            className="w-full h-full"
            iconSize={10}
          />
        );
      })}
    </div>
  );
}

export const LibraryView = memo(function LibraryView({
  playlists,
  likedTracks,
  currentTrack,
  isPlaying,
  isLoading,
  onCreatePlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onRemoveTrack,
  onToggleLike,
  onTogglePlay,
  onOpenFullPlayer,
  onPlayTrackWithEffect,
}: LibraryViewProps) {
  const [selectedView, setSelectedView] = useState<'list' | 'liked' | string>('list');
  const [filterTab, setFilterTab] = useState<LibraryFilterTab>('semua');
  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');

  const activePlaylist =
    selectedView !== 'list' && selectedView !== 'liked'
      ? playlists.find((p) => p.id === selectedView) || null
      : null;

  const isPlayingLikedTrack = useMemo(
    () => Boolean(currentTrack && likedTracks.some((t) => t.id === currentTrack.id)),
    [currentTrack, likedTracks]
  );

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onCreatePlaylist(newName.trim());
    setNewName('');
    setIsCreating(false);
  };

  const handleQuickPlayLiked = () => {
    if (likedTracks.length === 0) return;
    if (isPlayingLikedTrack) {
      onTogglePlay();
    } else {
      onPlayTrackWithEffect(likedTracks[0], 'original', likedTracks);
    }
  };

  if (selectedView === 'liked') {
    return (
      <div className="space-y-5 pb-36">
        <header className="pt-2 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedView('list')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#A1A1AA] hover:text-[#F4F4F5] min-h-[44px] pr-3 active:scale-[0.96] transition-transform"
          >
            <ChevronLeft size={18} />
            <span>Koleksi</span>
          </button>
          {likedTracks.length > 0 && (
            <button
              type="button"
              onClick={handleQuickPlayLiked}
              aria-label={isPlayingLikedTrack && isPlaying ? 'Jeda Lagu Disukai' : 'Putar Lagu Disukai'}
              className="w-10 h-10 rounded-full bg-[#FFFFFF] text-[#000000] flex items-center justify-center active:scale-[0.96] transition-transform"
            >
              {isPlayingLikedTrack && isLoading ? (
                <Loader2 size={16} className="animate-spin" />
              ) : isPlayingLikedTrack && isPlaying ? (
                <Pause size={16} fill="currentColor" />
              ) : (
                <Play size={16} fill="currentColor" className="ml-0.5" />
              )}
            </button>
          )}
        </header>

        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-rose-950/95 via-[#251018] to-[#111115] flex items-center justify-center text-white shrink-0">
            <Heart size={26} fill="currentColor" className="text-rose-400" />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-[-0.025em] text-[#F4F4F5]">
              Lagu Disukai
            </h1>
            <p className="text-xs text-[#A1A1AA] tabular-nums">
              {likedTracks.length} lagu tersimpan
            </p>
          </div>
        </div>

        {likedTracks.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <Heart size={24} className="mx-auto text-[#52525B]" strokeWidth={1.6} />
            <p className="text-sm font-semibold text-[#F4F4F5]">Belum ada lagu yang disukai</p>
            <p className="text-xs text-[#71717A]">
              Ketuk ikon hati pada pemutar lagu untuk menyimpannya di sini.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {likedTracks.map((track, idx) => {
              const isCurrent = currentTrack?.id === track.id;
              return (
                <div
                  key={track.id}
                  style={
                    idx < 6
                      ? ({ '--stagger-delay': `${idx * 25}ms` } as CSSProperties)
                      : undefined
                  }
                  className={`flex items-center gap-2 py-2.5 transition-colors duration-150 ${
                    idx < 6 ? 'animate-stagger-in' : ''
                  } ${isCurrent ? 'bg-[#0D0D11] -mx-2 px-2 rounded-lg' : ''}`}
                >
                  <button
                    type="button"
                    {...pointerPrewarmHandlers(isCurrent ? null : track)}
                    onClick={() =>
                      isCurrent
                        ? onOpenFullPlayer()
                        : onPlayTrackWithEffect(track, 'original', likedTracks)
                    }
                    className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[48px] active:scale-[0.98] transition-transform"
                  >
                    <TrackArtwork
                      src={track.artworkUrl}
                      alt={track.title}
                      sizePx={160}
                      className="w-12 h-12 rounded-lg shrink-0"
                      iconSize={17}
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
                      <span className="text-xs font-mono tabular-nums text-[#71717A] shrink-0 whitespace-nowrap">
                        {cardDur}
                      </span>
                    ) : null;
                  })()}
                  <button
                    type="button"
                    onClick={() =>
                      isCurrent
                        ? onTogglePlay()
                        : onPlayTrackWithEffect(track, 'original', likedTracks)
                    }
                    aria-label={isCurrent && isPlaying ? `Jeda ${track.title}` : `Putar ${track.title}`}
                    className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full text-[#F4F4F5] hover:bg-[#141418] active:scale-[0.96] shrink-0"
                  >
                    {isCurrent && isLoading ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : isCurrent && isPlaying ? (
                      <Pause size={16} />
                    ) : (
                      <Play size={16} className="text-[#A1A1AA] ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleLike(track)}
                    aria-label={`Hapus ${track.title} dari lagu disukai`}
                    className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full text-rose-400 hover:bg-[#141418] active:scale-[0.96]"
                  >
                    <Heart size={16} fill="currentColor" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  if (activePlaylist) {
    const queue = activePlaylist.tracks.map((item) => ({
      ...item.track,
      preferredEffect: item.savedEffect,
    }));
    return (
      <div className="space-y-5 pb-36">
        <header className="pt-2 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setIsRenaming(false);
              setSelectedView('list');
            }}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#A1A1AA] hover:text-[#F4F4F5] min-h-[44px] pr-3 active:scale-[0.96] transition-transform"
          >
            <ChevronLeft size={18} />
            <span>Koleksi</span>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setRenameDraft(activePlaylist.name);
                setIsRenaming((prev) => !prev);
              }}
              aria-label={`Ubah nama playlist ${activePlaylist.name}`}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#141418] active:scale-[0.96] transition-colors"
            >
              <Pencil size={17} />
            </button>
            <button
              type="button"
              onClick={() => {
                setIsRenaming(false);
                onDeletePlaylist(activePlaylist.id);
                setSelectedView('list');
              }}
              aria-label={`Hapus playlist ${activePlaylist.name}`}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[#A1A1AA] hover:text-red-400 hover:bg-[#141418] active:scale-[0.96] transition-colors"
            >
              <Trash2 size={18} />
            </button>
          </div>
        </header>

        <div className="flex items-center gap-4">
          <PlaylistCollage tracks={activePlaylist.tracks} />
          <div className="min-w-0 flex-1 space-y-1">
            {isRenaming ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = renameDraft.trim();
                  if (!trimmed) return;
                  onRenamePlaylist(activePlaylist.id, trimmed);
                  setIsRenaming(false);
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  autoFocus
                  maxLength={80}
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  aria-label="Nama baru playlist"
                  className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-[#141418] border border-[var(--accent-border)] text-sm font-semibold text-[#F4F4F5] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!renameDraft.trim()}
                  aria-label="Simpan nama playlist"
                  className="w-10 h-10 rounded-lg bg-[#FFFFFF] text-[#000000] flex items-center justify-center shrink-0 disabled:opacity-40 active:scale-[0.95]"
                >
                  <Check size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => setIsRenaming(false)}
                  aria-label="Batal ubah nama playlist"
                  className="w-10 h-10 rounded-lg bg-[#141418] text-[#A1A1AA] flex items-center justify-center shrink-0 active:scale-[0.95]"
                >
                  <X size={16} />
                </button>
              </form>
            ) : (
              <h1 className="text-2xl font-bold tracking-[-0.025em] text-[#F4F4F5] break-words">
                {activePlaylist.name}
              </h1>
            )}
            <p className="text-xs text-[#A1A1AA] tabular-nums">
              {activePlaylist.tracks.length} lagu
            </p>
          </div>
        </div>

        {activePlaylist.tracks.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <p className="text-sm font-semibold text-[#F4F4F5]">Playlist masih kosong</p>
            <p className="text-xs text-[#71717A]">
              Ketuk ikon + pada lagu di Cari atau Pemutar Penuh untuk menambahkannya di sini.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {activePlaylist.tracks.map((item, idx) => {
              const isCurrent = currentTrack?.id === item.track.id;
              return (
                <div
                  key={item.track.id}
                  style={
                    idx < 6
                      ? ({ '--stagger-delay': `${idx * 25}ms` } as CSSProperties)
                      : undefined
                  }
                  className={`flex items-center gap-2 py-2.5 transition-colors duration-150 ${
                    idx < 6 ? 'animate-stagger-in' : ''
                  } ${isCurrent ? 'bg-[#0D0D11] -mx-2 px-2 rounded-lg' : ''}`}
                >
                  <button
                    type="button"
                    {...pointerPrewarmHandlers(isCurrent ? null : item.track)}
                    onClick={() =>
                      isCurrent
                        ? onOpenFullPlayer()
                        : onPlayTrackWithEffect(item.track, item.savedEffect, queue, true)
                    }
                    className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[48px] active:scale-[0.98] transition-transform"
                  >
                    <TrackArtwork
                      src={item.track.artworkUrl}
                      alt={item.track.title}
                      sizePx={160}
                      className="w-12 h-12 rounded-lg shrink-0"
                      iconSize={17}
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
                          {item.track.title}
                        </p>
                      </div>
                      <p className="text-xs text-[#71717A] truncate mt-0.5">
                        {item.track.artist} · {getEffectLabel(item.savedEffect)}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      isCurrent
                        ? onTogglePlay()
                        : onPlayTrackWithEffect(item.track, item.savedEffect, queue, true)
                    }
                    aria-label={
                      isCurrent && isPlaying
                        ? `Jeda ${item.track.title}`
                        : `Putar ${item.track.title}`
                    }
                    className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full text-[#F4F4F5] hover:bg-[#141418] active:scale-[0.96] shrink-0"
                  >
                    {isCurrent && isLoading ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : isCurrent && isPlaying ? (
                      <Pause size={16} />
                    ) : (
                      <Play size={16} className="text-[#A1A1AA] ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveTrack(activePlaylist.id, item.track.id)}
                    aria-label={`Hapus ${item.track.title} dari playlist`}
                    className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full text-[#71717A] hover:text-red-400 active:scale-[0.96]"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-36">
      <header className="pt-1 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-[30px] sm:text-[32px] font-bold tracking-[-0.025em] text-[#F4F4F5] leading-tight">
            Koleksi
          </h1>
          <button
            type="button"
            onClick={() => setIsCreating((prev) => !prev)}
            aria-label="Buat Playlist Baru"
            className="h-9 px-3.5 rounded-full bg-[#15151C] text-[#F5F5F7] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#1D1D26] active:scale-[0.94] transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
          >
            <Plus size={15} />
            <span>Buat</span>
          </button>
        </div>

        <div
          className="relative grid grid-cols-3 border-b border-white/[0.06]"
          role="tablist"
          aria-label="Filter koleksi"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-[1px] left-0 w-1/3 flex justify-center transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              transform: `translate3d(${Math.max(
                0,
                FILTER_TABS.findIndex((t) => t.id === filterTab)
              ) * 100}%, 0, 0)`,
              willChange: 'transform',
            }}
          >
            <span className="w-12 h-[2px] rounded-full bg-[#F5F5F7]" />
          </span>
          {FILTER_TABS.map((tab) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilterTab(tab.id)}
                className={`relative pb-2.5 pt-1 text-[13px] font-semibold transition-colors duration-200 ${
                  active ? 'text-[#FFFFFF]' : 'text-[#6B6B76] hover:text-[#A1A1AA]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {isCreating && (
        <form
          onSubmit={handleCreateSubmit}
          className="bg-[#0D0D11] rounded-xl p-4 space-y-3"
        >
          <label htmlFor="new-playlist-name" className="block text-xs font-medium text-[#A1A1AA]">
            Nama Playlist
          </label>
          <input
            id="new-playlist-name"
            type="text"
            autoFocus
            maxLength={80}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Misal: Malam Santai / JJ Mobil"
            className="w-full h-11 px-3.5 rounded-lg bg-[#141418] border border-transparent focus:border-[var(--accent-border)] text-sm text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none transition-colors"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setIsCreating(false);
                setNewName('');
              }}
              className="px-4 py-2 rounded-lg text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] min-h-[38px] active:scale-[0.96] transition-transform"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={!newName.trim()}
              className="px-5 py-2 rounded-lg bg-[#FFFFFF] text-[#000000] text-xs font-semibold disabled:opacity-40 min-h-[38px] active:scale-[0.96] transition-transform"
            >
              Simpan
            </button>
          </div>
        </form>
      )}

      {filterTab !== 'playlist' && (
        <div className="w-full rounded-[24px] bg-[#0E0E13] p-3 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedView('liked')}
            className="flex items-center gap-3.5 min-w-0 flex-1 text-left active:scale-[0.97] transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
          >
            <div className="w-[54px] h-[54px] rounded-[16px] bg-gradient-to-br from-rose-950/95 via-[#251018] to-[#15151C] flex items-center justify-center shrink-0">
              <Heart size={22} fill="currentColor" className="text-rose-400" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-bold tracking-[-0.02em] text-[#F5F5F7] truncate">
                Lagu Disukai
              </p>
              <p className="text-xs text-[#71717A] mt-0.5 tabular-nums">
                {likedTracks.length} lagu tersimpan
              </p>
            </div>
          </button>

          {likedTracks.length > 0 ? (
            <button
              type="button"
              onClick={handleQuickPlayLiked}
              aria-label={isPlayingLikedTrack && isPlaying ? 'Jeda Lagu Disukai' : 'Putar Lagu Disukai'}
              className="w-10 h-10 rounded-full bg-[#FFFFFF] text-[#000000] flex items-center justify-center shrink-0 hover:bg-[#F4F4F5] active:scale-[0.96] transition-transform duration-150"
            >
              {isPlayingLikedTrack && isLoading ? (
                <Loader2 size={15} className="animate-spin" />
              ) : isPlayingLikedTrack && isPlaying ? (
                <Pause size={15} fill="currentColor" />
              ) : (
                <Play size={15} fill="currentColor" className="ml-0.5" />
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSelectedView('liked')}
              aria-label="Buka Lagu Disukai"
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#71717A] hover:text-[#F4F4F5] shrink-0 active:scale-[0.96] transition-transform"
            >
              <ChevronRight size={18} />
            </button>
          )}
        </div>
      )}

      {filterTab === 'disukai' && likedTracks.length > 0 && (
        <section className="space-y-2 border-t border-white/[0.06] pt-2" aria-label="Daftar Lagu Disukai">
          <div className="divide-y divide-white/[0.06]">
            {likedTracks.map((track, idx) => {
              const isCurrent = currentTrack?.id === track.id;
              return (
                <div
                  key={`liked_tab_${track.id}`}
                  style={
                    idx < 6
                      ? ({ '--stagger-delay': `${idx * 25}ms` } as CSSProperties)
                      : undefined
                  }
                  className={`flex items-center gap-2 py-2.5 transition-colors duration-150 ${
                    idx < 6 ? 'animate-stagger-in' : ''
                  } ${isCurrent ? 'bg-[#0D0D11] -mx-2 px-2 rounded-lg' : ''}`}
                >
                  <button
                    type="button"
                    {...pointerPrewarmHandlers(isCurrent ? null : track)}
                    onClick={() =>
                      isCurrent
                        ? onOpenFullPlayer()
                        : onPlayTrackWithEffect(track, 'original', likedTracks)
                    }
                    className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[48px] active:scale-[0.98] transition-transform"
                  >
                    <TrackArtwork
                      src={track.artworkUrl}
                      alt={track.title}
                      sizePx={160}
                      className="w-12 h-12 rounded-lg shrink-0"
                      iconSize={17}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold tracking-[-0.02em] text-[#F4F4F5] truncate">
                        {track.title}
                      </p>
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
                    onClick={() => onToggleLike(track)}
                    aria-label={`Hapus ${track.title} dari lagu disukai`}
                    className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full text-rose-400 active:scale-[0.96]"
                  >
                    <Heart size={16} fill="currentColor" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {filterTab !== 'disukai' && (
        playlists.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-3">
            <ListMusic size={28} strokeWidth={1.6} className="mx-auto text-[#52525B]" />
            <div className="space-y-1">
              <p className="text-[15px] font-semibold tracking-[-0.02em] text-[#F5F5F7]">
                Kosong nih, tambah lagu yuk
              </p>
              <p className="text-xs text-[#71717A] max-w-xs mx-auto">
                Kumpulin lagu favorit kamu bareng efek pilihan di satu playlist.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsCreating(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#15151C] text-[#F5F5F7] text-xs font-semibold hover:bg-[#1D1D26] active:scale-[0.94] transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] min-h-[38px]"
            >
              <Plus size={14} />
              <span>Buat Playlist</span>
            </button>
          </div>
        ) : (
          <section className="space-y-2 border-t border-white/[0.06] pt-3" aria-label="Daftar Playlist">
            <h2 className="text-xs font-semibold text-[#71717A] tracking-wide">
              Playlist Saya
            </h2>
            <div className="divide-y divide-white/[0.06]">
              {playlists.map((pl, idx) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => setSelectedView(pl.id)}
                  style={
                    idx < 6
                      ? ({ '--stagger-delay': `${idx * 25}ms` } as CSSProperties)
                      : undefined
                  }
                  className={`w-full flex items-center justify-between gap-3 py-2.5 text-left active:scale-[0.98] transition-transform duration-150 min-h-[64px] ${
                    idx < 6 ? 'animate-stagger-in' : ''
                  }`}
                >
                  <div className="flex items-center gap-3.5 flex-1 min-w-0">
                    <PlaylistCollage tracks={pl.tracks} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm sm:text-base font-semibold tracking-[-0.02em] text-[#F4F4F5] truncate">
                        {pl.name}
                      </p>
                      <p className="text-xs text-[#71717A] mt-0.5 tabular-nums">
                        {pl.tracks.length} lagu
                      </p>
                    </div>
                  </div>
                  <ChevronRight size={18} className="text-[#71717A] shrink-0" />
                </button>
              ))}
            </div>
          </section>
        )
      )}
    </div>
  );
});
