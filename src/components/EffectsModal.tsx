import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Headphones, SlidersHorizontal, X } from 'lucide-react';
import type { AudioDeviceStatus, SoundEffectMode } from '../types/music';

interface EffectsModalProps {
  open: boolean;
  onClose: () => void;
  effect: SoundEffectMode;
  onSelectEffect: (effect: SoundEffectMode) => void;
  deviceStatus: AudioDeviceStatus;
  onToggleEightD: () => void;
  onToggleTwsDemo: (connected: boolean) => void;
}

const EFFECTS: Array<{
  id: SoundEffectMode;
  title: string;
  desc: string;
}> = [
  {
    id: 'original',
    title: 'Original · Studio Master',
    desc: 'Multi-band Clarity EQ (75Hz +3.5dB, vokal 8kHz +2dB) + Limiter halus agar lantang dan jernih.',
  },
  {
    id: 'sped_up',
    title: 'Sped Up · 1.22x Viral',
    desc: 'Kecepatan 1.22x dengan pitch naik natural + punchy bass agar ketukan drum tetap padat.',
  },
  {
    id: 'slowed_reverb',
    title: 'Slowed + Cathedral Reverb',
    desc: 'Kecepatan 0.85x dengan gema stereo hangat 2.2 detik & filter lembut untuk suasana dalam.',
  },
  {
    id: 'bass_boost',
    title: 'Bass Boost · Jedag-Jedug',
    desc: 'Filter Sub-Bass 65Hz (+7dB) dengan proteksi anti-clipping khusus DJ remix & jedag-jedug.',
  },
];

export function EffectsModal({
  open,
  onClose,
  effect,
  onSelectEffect,
  deviceStatus,
  onToggleEightD,
  onToggleTwsDemo,
}: EffectsModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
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
          aria-label="Pengaturan Efek Suara"
        >
          <motion.div
            initial={{ transform: 'translate3d(0, 100%, 0)' }}
            animate={{ transform: 'translate3d(0, 0, 0)' }}
            exit={{ transform: 'translate3d(0, 100%, 0)' }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            style={{ willChange: 'transform' }}
            className="w-full max-w-md max-h-[88dvh] overflow-y-auto no-scrollbar bg-[#0E0E13] border-t sm:border border-white/[0.06] rounded-t-[30px] sm:rounded-[30px] p-5 pt-3 space-y-4"
          >
        <div className="flex justify-center pb-1">
          <span className="w-10 h-1 rounded-full bg-white/25" aria-hidden="true" />
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#15151B] text-[#F4F4F5] shrink-0"
              aria-hidden="true"
            >
              <SlidersHorizontal size={16} />
            </span>
            <h2 className="text-lg font-bold tracking-[-0.025em] text-[#F4F4F5]">Efek Suara</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan efek suara"
            className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#15151B] active:scale-[0.96] transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-2">
          {EFFECTS.map((item) => {
            const active = effect === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectEffect(item.id)}
                className={`w-full text-left p-3.5 rounded-xl transition-[transform,background-color,color] duration-150 active:scale-[0.97] ${
                  active
                    ? 'bg-[#FFFFFF] text-[#000000]'
                    : 'bg-[#15151B] text-[#F4F4F5] hover:bg-[#1C1C24]'
                }`}
              >
                <p className="text-sm font-semibold tracking-[-0.02em]">{item.title}</p>
                <p
                  className={`text-xs mt-1 leading-relaxed ${
                    active ? 'text-[#27272A]' : 'text-[#A1A1AA]'
                  }`}
                >
                  {item.desc}
                </p>
              </button>
            );
          })}
        </div>

        <div className="pt-3 border-t border-white/[0.06] space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Headphones
                size={20}
                className={deviceStatus.twsConnected ? 'text-[#F4F4F5] shrink-0' : 'text-[#71717A] shrink-0'}
              />
              <div className="min-w-0">
                <p className="text-sm font-semibold tracking-[-0.02em] text-[#F4F4F5] truncate">
                  8D Spatial Audio
                </p>
                <p className="text-xs text-[#A1A1AA] truncate">
                  {!deviceStatus.twsConnected
                    ? 'Terkunci · Hubungkan TWS atau headset'
                    : deviceStatus.eightDActive
                    ? 'Aktif · Putaran nyaman anti-pusing'
                    : 'Perangkat siap · Ketuk untuk mengaktifkan'}
                </p>
              </div>
            </div>
            {deviceStatus.twsConnected && (
              <button
                type="button"
                onClick={onToggleEightD}
                aria-pressed={deviceStatus.eightDActive}
                aria-label="Aktifkan atau matikan 8D Spatial Audio"
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-colors min-h-[36px] inline-flex items-center gap-1.5 active:scale-[0.96] ${
                  deviceStatus.eightDActive
                    ? 'bg-[#FFFFFF] text-[#000000]'
                    : 'bg-[#15151B] text-[#E4E4E7]'
                }`}
              >
                {deviceStatus.eightDActive ? 'Aktif' : 'Mati'}
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[#A1A1AA] truncate">
              Perangkat:{' '}
              <span className="text-[#F4F4F5] font-medium">{deviceStatus.deviceLabel}</span>
            </span>
            <button
              type="button"
              onClick={() => onToggleTwsDemo(!deviceStatus.twsConnected)}
              className="text-[11px] text-[#A1A1AA] hover:text-[#F4F4F5] underline underline-offset-2 shrink-0"
            >
              {deviceStatus.twsConnected ? 'Reset Perangkat' : 'Simulasi TWS'}
            </button>
          </div>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
