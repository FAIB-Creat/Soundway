import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Plus, X } from 'lucide-react';
import type { Playlist, SoundEffectMode, Track } from '../types/music';
import { getEffectLabel } from '../utils/musicHelpers';

interface AddToPlaylistModalProps {
  track: Track | null;
  activeEffect: SoundEffectMode;
  playlists: Playlist[];
  onClose: () => void;
  onAddTrack: (playlistId: string, track: Track, effect: SoundEffectMode) => void;
  onCreateAndAdd: (playlistName: string, track: Track, effect: SoundEffectMode) => void;
}

export function AddToPlaylistModal({
  track,
  activeEffect,
  playlists,
  onClose,
  onAddTrack,
  onCreateAndAdd,
}: AddToPlaylistModalProps) {
  const [newName, setNewName] = useState('');

  useEffect(() => {
    if (!track) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [track, onClose]);

  const handleQuickCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!track || !newName.trim()) return;
    onCreateAndAdd(newName.trim(), track, activeEffect);
    setNewName('');
    onClose();
  };

  return (
    <AnimatePresence>
      {track && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-[80] bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Simpan ke Playlist"
        >
          <motion.div
            initial={{ transform: 'translate3d(0, 100%, 0)' }}
            animate={{ transform: 'translate3d(0, 0, 0)' }}
            exit={{ transform: 'translate3d(0, 100%, 0)' }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            style={{ willChange: 'transform' }}
            className="w-full max-w-md bg-[#0E0E13] border-t sm:border border-white/[0.06] rounded-t-[30px] sm:rounded-[30px] p-5 pt-3 space-y-4"
          >
        <div className="flex justify-center pb-1">
          <span className="w-10 h-1 rounded-full bg-white/25" aria-hidden="true" />
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-lg font-bold tracking-[-0.025em] text-[#F4F4F5]">
              Simpan ke Playlist
            </h2>
            <p className="text-xs text-[#A1A1AA] truncate">
              {track.title} · Efek: {getEffectLabel(activeEffect)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog simpan playlist"
            className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#15151B] shrink-0 active:scale-[0.96] transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleQuickCreate} className="flex gap-2">
          <input
            type="text"
            maxLength={80}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Buat playlist baru..."
            aria-label="Nama playlist baru"
            className="flex-1 h-11 px-3.5 rounded-xl bg-[#15151B] border border-transparent focus:border-[var(--accent-border)] text-sm text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none transition-colors"
          />
          <button
            type="submit"
            disabled={!newName.trim()}
            className="px-4 h-11 rounded-xl bg-[#FFFFFF] text-[#000000] text-xs font-semibold flex items-center gap-1 disabled:opacity-40 active:scale-[0.96] transition-transform"
          >
            <Plus size={15} />
            <span>Buat</span>
          </button>
        </form>

        <div className="divide-y divide-white/[0.06] max-h-60 overflow-y-auto no-scrollbar">
          {playlists.length === 0 ? (
            <p className="text-xs text-[#71717A] py-4 text-center">
              Belum ada playlist. Ketik nama di atas untuk membuat dan langsung menyimpan lagu ini.
            </p>
          ) : (
            playlists.map((pl) => {
              const alreadySaved = pl.tracks.some((t) => t.track.id === track.id);
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => {
                    onAddTrack(pl.id, track, activeEffect);
                    onClose();
                  }}
                  className="w-full flex items-center justify-between px-1 py-3 hover:bg-[#15151B] text-left transition-colors min-h-[48px] active:scale-[0.98]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#F4F4F5] truncate">{pl.name}</p>
                    <p className="text-xs text-[#71717A] tabular-nums">{pl.tracks.length} lagu</p>
                  </div>
                  {alreadySaved ? (
                    <Check size={16} className="text-[#F4F4F5] shrink-0" />
                  ) : (
                    <Plus size={16} className="text-[#A1A1AA] shrink-0" />
                  )}
                </button>
              );
            })
          )}
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
