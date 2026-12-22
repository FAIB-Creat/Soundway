import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, ChevronUp, ListMusic, Play, Trash2, X } from 'lucide-react';
import type { Track } from '../types/music';
import { formatTrackCardDuration } from '../utils/musicHelpers';
import { TrackArtwork } from './TrackArtwork';
import { pointerPrewarmHandlers } from '../utils/pointerPrewarm';

interface QueueSheetProps {
  open: boolean;
  onClose: () => void;
  currentTrack: Track;
  queue: Track[];
  onPlayTrack: (track: Track) => void;
  onRemoveTrack?: (trackId: string) => void;
  onMoveTrack?: (fromIndex: number, toIndex: number) => void;
}

const SHEET_EASE = [0.22, 1, 0.36, 1] as const;

export function QueueSheet({
  open,
  onClose,
  currentTrack,
  queue,
  onPlayTrack,
  onRemoveTrack,
  onMoveTrack,
}: QueueSheetProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const handleBack = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('soundway:back', handleBack, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('soundway:back', handleBack, true);
    };
  }, [open, onClose]);

  const currentIdx = queue.findIndex((t) => t.id === currentTrack.id);
  const upcomingEntries = queue
    .map((track, index) => ({ track, index }))
    .filter(({ track, index }) =>
      currentIdx >= 0 ? index > currentIdx : track.id !== currentTrack.id
    );

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: SHEET_EASE }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-[75] bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Antrean Lagu"
        >
          <motion.div
            initial={{ transform: 'translate3d(0, 100%, 0)' }}
            animate={{ transform: 'translate3d(0, 0, 0)' }}
            exit={{ transform: 'translate3d(0, 100%, 0)' }}
            transition={{ duration: 0.24, ease: SHEET_EASE }}
            style={{ willChange: 'transform' }}
            className="w-full max-w-md max-h-[82dvh] bg-[#0E0E13] border-t sm:border border-white/[0.06] rounded-t-[30px] sm:rounded-[30px] flex flex-col overflow-hidden"
          >
            <div className="pt-3 pb-3 px-5 shrink-0 border-b border-white/[0.08]">
              <div className="flex justify-center pb-2.5">
                <span className="w-10 h-1 rounded-full bg-white/25" aria-hidden="true" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#15151B] text-[#F4F4F5] shrink-0"
                    aria-hidden="true"
                  >
                    <ListMusic size={16} />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold tracking-[-0.025em] text-[#F4F4F5] truncate">
                      Antrean Putar
                    </h2>
                    <p className="text-[11px] text-[#71717A] tabular-nums">
                      {upcomingEntries.length} lagu berikutnya
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Tutup antrean"
                  className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#15151B] active:scale-[0.96] transition-colors shrink-0"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar px-5 py-3 space-y-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold tracking-tight text-[#A1A1AA]">
                  Lagi diputar
                </p>
                <div className="flex items-center gap-3 p-2.5 rounded-[18px] bg-[#15151C]">
                  <TrackArtwork
                    src={currentTrack.artworkUrl}
                    alt={currentTrack.title}
                    sizePx={160}
                    className="w-11 h-11 rounded-lg shrink-0"
                    iconSize={16}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[#F4F4F5] truncate">
                      {currentTrack.title}
                    </p>
                    <p className="text-xs text-[#A1A1AA] truncate mt-0.5">
                      {currentTrack.artist}
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold tracking-tight text-[#A1A1AA]">
                  Berikutnya
                </p>
                {upcomingEntries.length === 0 ? (
                  <p className="text-xs text-[#71717A] py-8 text-center">
                    Belum ada lagu di antrean berikutnya. Soundway akan melanjutkan lagu serupa secara otomatis.
                  </p>
                ) : (
                  <div className="divide-y divide-white/[0.06]">
                    {upcomingEntries.map(({ track, index }, pos) => {
                      const cardDur = formatTrackCardDuration(track.duration);
                      const canMoveUp = onMoveTrack && pos > 0;
                      const canMoveDown = onMoveTrack && pos < upcomingEntries.length - 1;
                      const prevQueueIndex = pos > 0 ? upcomingEntries[pos - 1].index : index;
                      const nextQueueIndex =
                        pos < upcomingEntries.length - 1
                          ? upcomingEntries[pos + 1].index
                          : index;
                      return (
                        <div
                          key={`${track.id}_${index}`}
                          className="flex items-center gap-2 py-2"
                        >
                          <button
                            type="button"
                            {...pointerPrewarmHandlers(track)}
                            onClick={() => {
                              onPlayTrack(track);
                              onClose();
                            }}
                            className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[46px] active:scale-[0.98] transition-transform"
                            aria-label={`Putar ${track.title}`}
                          >
                            <TrackArtwork
                              src={track.artworkUrl}
                              alt={track.title}
                              sizePx={160}
                              className="w-10 h-10 rounded-lg shrink-0"
                              iconSize={15}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-[13px] font-semibold text-[#F4F4F5] truncate">
                                {track.title}
                              </p>
                              <div className="flex items-center gap-1.5 text-[11px] text-[#71717A] min-w-0">
                                <span className="truncate">{track.artist}</span>
                                {cardDur && (
                                  <>
                                    <span aria-hidden="true" className="shrink-0">·</span>
                                    <span className="font-mono tabular-nums shrink-0 whitespace-nowrap">
                                      {cardDur}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </button>

                          <div className="flex items-center gap-0.5 shrink-0">
                            {onMoveTrack && (
                              <>
                                <button
                                  type="button"
                                  disabled={!canMoveUp}
                                  onClick={() => onMoveTrack(index, prevQueueIndex)}
                                  aria-label={`Naikkan ${track.title}`}
                                  className="w-8 h-8 rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#15151B] disabled:opacity-25 active:scale-[0.94]"
                                >
                                  <ChevronUp size={15} />
                                </button>
                                <button
                                  type="button"
                                  disabled={!canMoveDown}
                                  onClick={() => onMoveTrack(index, nextQueueIndex)}
                                  aria-label={`Turunkan ${track.title}`}
                                  className="w-8 h-8 rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#15151B] disabled:opacity-25 active:scale-[0.94]"
                                >
                                  <ChevronDown size={15} />
                                </button>
                              </>
                            )}
                            {onRemoveTrack ? (
                              <button
                                type="button"
                                onClick={() => onRemoveTrack(track.id)}
                                aria-label={`Hapus ${track.title} dari antrean`}
                                className="w-8 h-8 rounded-full flex items-center justify-center text-[#71717A] hover:text-red-400 hover:bg-[#15151B] active:scale-[0.94]"
                              >
                                <Trash2 size={14} />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  onPlayTrack(track);
                                  onClose();
                                }}
                                aria-label={`Putar ${track.title}`}
                                className="w-8 h-8 rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#15151B]"
                              >
                                <Play size={13} className="ml-0.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
