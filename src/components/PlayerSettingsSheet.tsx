import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useDragControls } from 'motion/react';
import {
  AudioLines,
  BatteryCharging,
  BellOff,
  Check,
  Disc3,
  FastForward,
  Moon,
  PictureInPicture2,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Type,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  getBatteryOptimizationStatus,
  getDynamicIslandStatus,
  openBatteryOptimizationSettings,
  openOverlayPermissionSettings,
  registerNativeAppActiveListener,
  setDynamicIslandEnabled,
  type DynamicIslandStatus,
} from '../services/nativePlaybackBridge';
import type {
  CapsuleDisplayMode,
  LyricsTextSize,
  SleepTimerPreset,
  Track,
} from '../types/music';
import type { SystemCapsuleCapability } from '../utils/capsuleDisplay';
import { estimateTrackBpm, formatDuration } from '../utils/musicHelpers';
import { APP_VERSION } from '../version';

export interface ActiveSleepTimerInfo {
  preset: SleepTimerPreset;
  totalMs: number;
  remainingMs: number;
}

interface PlayerSettingsSheetProps {
  open: boolean;
  initialTab?: 'settings' | 'sleep';
  onClose: () => void;
  track?: Track | null;
  duration: number;
  masterVolume: number;
  onChangeMasterVolume: (volume: number) => void;
  lyricsTextSize: LyricsTextSize;
  onChangeLyricsTextSize: (size: LyricsTextSize) => void;
  nightComfortActive: boolean;
  onToggleNightComfort: (enabled: boolean) => void;
  autoSkipIntroOutro: boolean;
  onToggleAutoSkipIntroOutro: (enabled: boolean) => void;
  capsuleDisplayMode: CapsuleDisplayMode;
  onChangeCapsuleDisplayMode: (mode: CapsuleDisplayMode) => void;
  capsuleCapability: SystemCapsuleCapability;
  capsuleDismissedTemp?: boolean;
  onRestoreCapsule?: () => void;
  isNativeAndroid?: boolean;
  overlayPermissionGranted?: boolean;
  onRequestOverlayPermission?: () => void;
  dynamicIslandStatus?: DynamicIslandStatus | null;
  onDynamicIslandStatusChange?: (status: DynamicIslandStatus) => void;
  islandOffsetDp?: number;
  onChangeIslandOffsetDp?: (offsetDp: number) => void;
  sleepTimer: ActiveSleepTimerInfo | null;
  onSelectSleepTimer: (preset: SleepTimerPreset) => void;
  onCancelSleepTimer: () => void;
  onClearCache?: () => void;
}

const SLEEP_PRESETS: Array<{ value: SleepTimerPreset; label: string }> = [
  { value: 5, label: '5 mnt' },
  { value: 15, label: '15 mnt' },
  { value: 30, label: '30 mnt' },
  { value: 45, label: '45 mnt' },
  { value: 60, label: '60 mnt' },
  { value: 'end_of_track', label: 'Akhir Lagu' },
];

const LYRIC_SIZE_OPTIONS: Array<{ value: LyricsTextSize; label: string }> = [
  { value: 'small', label: 'Kecil' },
  { value: 'medium', label: 'Sedang' },
  { value: 'large', label: 'Besar' },
];

const CAPSULE_MODE_OPTIONS: Array<{
  value: CapsuleDisplayMode;
  title: string;
  description: string;
}> = [
  {
    value: 'auto',
    title: 'Otomatis',
    description: 'Sesuaikan dengan kapsul bawaan perangkat',
  },
  {
    value: 'always_mini',
    title: 'Kapsul Mini Soundway',
    description: 'Tampilkan kapsul lirik melayang ringkas',
  },
  {
    value: 'notification_only',
    title: 'Panel Sistem Saja',
    description: 'Hanya kontrol di layar kunci & notifikasi',
  },
];

const SHEET_EASE = [0.22, 1, 0.36, 1] as const;

function formatTimerClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const PlayerSettingsSheet = memo(function PlayerSettingsSheet({
  open,
  initialTab = 'settings',
  onClose,
  track,
  duration,
  masterVolume,
  onChangeMasterVolume,
  lyricsTextSize,
  onChangeLyricsTextSize,
  nightComfortActive,
  onToggleNightComfort,
  autoSkipIntroOutro,
  onToggleAutoSkipIntroOutro,
  capsuleDisplayMode,
  onChangeCapsuleDisplayMode,
  capsuleCapability,
  capsuleDismissedTemp = false,
  onRestoreCapsule,
  isNativeAndroid = false,
  overlayPermissionGranted = false,
  onRequestOverlayPermission,
  dynamicIslandStatus = null,
  onDynamicIslandStatusChange,
  islandOffsetDp = 13,
  onChangeIslandOffsetDp,
  sleepTimer,
  onSelectSleepTimer,
  onCancelSleepTimer,
  onClearCache,
}: PlayerSettingsSheetProps) {
  const [activeTab, setActiveTab] = useState<'settings' | 'sleep'>(initialTab);
  const [localIslandStatus, setLocalIslandStatus] = useState<DynamicIslandStatus | null>(
    dynamicIslandStatus
  );
  const [isTogglingIsland, setIsTogglingIsland] = useState(false);
  const [batteryIgnoring, setBatteryIgnoring] = useState<boolean | null>(null);
  const [cacheCleared, setCacheCleared] = useState(false);
  const [draftVolumePct, setDraftVolumePct] = useState<number | null>(null);
  const dragControls = useDragControls();

  useEffect(() => {
    if (dynamicIslandStatus) {
      setLocalIslandStatus(dynamicIslandStatus);
    }
  }, [dynamicIslandStatus]);

  const refreshIslandStatus = useCallback(async () => {
    try {
      const next = await getDynamicIslandStatus();
      setLocalIslandStatus(next);
      onDynamicIslandStatusChange?.(next);
    } catch {
      // ignore bridge errors
    }
    if (isNativeAndroid) {
      try {
        const b = await getBatteryOptimizationStatus();
        setBatteryIgnoring(b.ignoring);
      } catch {
        setBatteryIgnoring(false);
      }
    }
  }, [isNativeAndroid, onDynamicIslandStatusChange]);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setCacheCleared(false);
      void refreshIslandStatus();
    }
  }, [open, initialTab, refreshIslandStatus]);

  useEffect(() => {
    if (!open) return;
    const handleResumeRefresh = () => {
      void refreshIslandStatus();
    };
    const handleVisibilityRefresh = () => {
      if (document.visibilityState === 'visible') {
        void refreshIslandStatus();
      }
    };
    window.addEventListener('soundway:resume', handleResumeRefresh);
    document.addEventListener('visibilitychange', handleVisibilityRefresh);
    const unsubAppActive = registerNativeAppActiveListener(handleResumeRefresh);
    return () => {
      window.removeEventListener('soundway:resume', handleResumeRefresh);
      document.removeEventListener('visibilitychange', handleVisibilityRefresh);
      unsubAppActive();
    };
  }, [open, refreshIslandStatus]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const safeDuration = duration > 0 ? duration : track && track.duration > 0 ? track.duration : 210;
  const committedVolumePercent = Math.round(Math.max(0, Math.min(1, masterVolume)) * 100);
  const volumePercent = draftVolumePct !== null ? draftVolumePct : committedVolumePercent;
  const estimatedBpm = useMemo(() => (track ? estimateTrackBpm(track) : 0), [track]);
  const releaseYear = useMemo(() => {
    if (!track?.releaseDate) return 'Terbaru';
    const match = track.releaseDate.match(/\d{4}/);
    return match ? match[0] : track.releaseDate;
  }, [track?.releaseDate]);

  const albumLabel = track?.album?.trim()
    ? track.album.trim()
    : track?.releaseDate
    ? `Single (${releaseYear})`
    : 'Single Digital';

  const ringRadius = 72;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const timerProgress = useMemo(() => {
    if (!sleepTimer || sleepTimer.totalMs <= 0) return 0;
    return Math.max(0, Math.min(1, sleepTimer.remainingMs / sleepTimer.totalMs));
  }, [sleepTimer]);
  const ringDashOffset = ringCircumference * (1 - timerProgress);

  const effectiveIslandStatus = localIslandStatus || dynamicIslandStatus;
  const effectiveCanDrawOverlays = effectiveIslandStatus
    ? effectiveIslandStatus.canDrawOverlays
    : overlayPermissionGranted;
  const effectiveUserEnabled = effectiveIslandStatus
    ? effectiveIslandStatus.userExplicitlySet
      ? effectiveIslandStatus.userEnabled
      : !effectiveIslandStatus.hasNativeSystemIsland && effectiveCanDrawOverlays
    : overlayPermissionGranted;
  const detectedSystemLabel = effectiveIslandStatus?.detectedSystemName?.trim() || 'Sistem';
  const dynamicIslandSubtitle = effectiveUserEnabled
    ? effectiveCanDrawOverlays
      ? 'Aktif'
      : 'Perlu izin tampil di atas aplikasi'
    : effectiveIslandStatus?.hasNativeSystemIsland
    ? `Dynamic Island bawaan HP terdeteksi (${detectedSystemLabel})`
    : 'Mati';

  const handleToggleDynamicIsland = useCallback(async () => {
    if (isTogglingIsland) return;
    setIsTogglingIsland(true);
    try {
      const nextEnabled = !effectiveUserEnabled;
      const res = await setDynamicIslandEnabled(nextEnabled);
      if (nextEnabled && (res.needsPermission || !res.canDrawOverlays)) {
        if (isNativeAndroid) {
          await openOverlayPermissionSettings();
        } else {
          onRequestOverlayPermission?.();
        }
      }
      await refreshIslandStatus();
    } finally {
      setIsTogglingIsland(false);
    }
  }, [
    effectiveUserEnabled,
    isNativeAndroid,
    isTogglingIsland,
    onRequestOverlayPermission,
    refreshIslandStatus,
  ]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: SHEET_EASE }}
          onClick={onClose}
          className="fixed inset-0 z-[70] bg-black/80 flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Menu Pengaturan Pemutar dan Sleep Timer"
        >
          <motion.div
            initial={{ transform: 'translate3d(0, 100%, 0)' }}
            animate={{ transform: 'translate3d(0, 0, 0)' }}
            exit={{ transform: 'translate3d(0, 100%, 0)' }}
            transition={{ duration: 0.24, ease: SHEET_EASE }}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 320 }}
            dragElastic={{ top: 0, bottom: 0.24 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 72 || info.velocity.y > 420) {
                onClose();
              }
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[88dvh] rounded-t-[30px] sm:rounded-[30px] bg-[#0E0E13] border-t sm:border border-white/[0.06] flex flex-col overflow-hidden"
          >
            <div
              onPointerDown={(e) => {
                if ((e.target as HTMLElement | null)?.closest('button')) return;
                dragControls.start(e);
              }}
              className="pt-3 pb-3.5 px-5 shrink-0 touch-none select-none cursor-grab active:cursor-grabbing border-b border-white/[0.06]"
            >
              <button
                type="button"
                onClick={onClose}
                aria-label="Geser ke bawah atau ketuk untuk menutup panel"
                className="w-full flex items-center justify-center pb-3 -mt-1 focus:outline-none"
              >
                <span className="w-10 h-1 rounded-full bg-white/20" />
              </button>

              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[14px] bg-[#15151C] flex items-center justify-center text-[#F5F5F7] shrink-0">
                  {activeTab === 'sleep' ? <Moon size={18} /> : <SlidersHorizontal size={18} />}
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-[15px] font-semibold tracking-[-0.02em] text-[#F5F5F7] truncate">
                    {activeTab === 'sleep' ? 'Sleep Timer' : 'Pengaturan Pemutar'}
                  </h3>
                  <p className="text-[12px] text-[#A1A1AA] truncate">
                    {track ? `${track.title} · ${track.artist}` : `Soundway · v${APP_VERSION}`}
                  </p>
                </div>
              </div>

              <div
                className="grid grid-cols-2 relative p-1 rounded-full bg-[#15151C] mt-3.5"
                role="tablist"
                aria-label="Pilih bagian menu pemutar"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-full bg-[#F5F5F7] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  style={{
                    transform:
                      activeTab === 'sleep' ? 'translate3d(100%, 0, 0)' : 'translate3d(0, 0, 0)',
                    willChange: 'transform',
                  }}
                />
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'settings'}
                  onClick={() => setActiveTab('settings')}
                  className={`relative z-10 min-h-[40px] rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors duration-200 ${
                    activeTab === 'settings'
                      ? 'text-[#09090B]'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  <SlidersHorizontal size={14} aria-hidden="true" />
                  <span className="whitespace-nowrap">Pengaturan</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'sleep'}
                  onClick={() => setActiveTab('sleep')}
                  className={`relative z-10 min-h-[40px] rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors duration-200 ${
                    activeTab === 'sleep'
                      ? 'text-[#09090B]'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  <Moon size={14} aria-hidden="true" />
                  <span className="whitespace-nowrap">Sleep Timer</span>
                  {sleepTimer && (
                    <span
                      className={`text-[10px] font-mono tabular-nums shrink-0 whitespace-nowrap ${
                        activeTab === 'sleep' ? 'text-[#09090B]/70' : 'text-white/80'
                      }`}
                    >
                      ·{' '}
                      {sleepTimer.preset === 'end_of_track'
                        ? 'Akhir'
                        : formatTimerClock(sleepTimer.remainingMs)}
                    </span>
                  )}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 no-scrollbar pb-[max(1.5rem,env(safe-area-inset-bottom))]">
              {activeTab === 'settings' ? (
                <>
                  <section className="rounded-[22px] bg-[#15151C] p-4 space-y-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#F5F5F7] min-w-0">
                        {volumePercent === 0 ? (
                          <VolumeX size={15} className="text-[#A1A1AA] shrink-0" />
                        ) : (
                          <Volume2 size={15} className="text-[#F5F5F7] shrink-0" />
                        )}
                        <span className="truncate">Pengatur Volume Presisi</span>
                      </div>
                      <span className="tabular-nums font-semibold text-sm text-white shrink-0 whitespace-nowrap">
                        {volumePercent}%
                      </span>
                    </div>

                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={volumePercent}
                      onInput={(e) => {
                        const pct = Number((e.target as HTMLInputElement).value);
                        setDraftVolumePct(pct);
                        onChangeMasterVolume(pct / 100);
                      }}
                      onChange={(e) => {
                        const pct = Number(e.target.value);
                        setDraftVolumePct(pct);
                        onChangeMasterVolume(pct / 100);
                      }}
                      onPointerUp={() => setDraftVolumePct(null)}
                      onPointerCancel={() => setDraftVolumePct(null)}
                      onBlur={() => setDraftVolumePct(null)}
                      aria-label="Volume utama pemutar"
                      style={{
                        background: `linear-gradient(to right, var(--accent) ${volumePercent}%, rgba(255,255,255,0.12) ${volumePercent}%)`,
                      }}
                      className="w-full h-1.5 rounded-full soundway-slider"
                    />

                    <div className="grid grid-cols-2 gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setDraftVolumePct(null);
                          onChangeMasterVolume(0);
                        }}
                        className={`min-h-[38px] rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[0.94] ${
                          volumePercent === 0
                            ? 'bg-[#F5F5F7] text-[#09090B]'
                            : 'bg-[#1D1D26] text-white/80 hover:text-white'
                        }`}
                      >
                        <VolumeX size={14} />
                        <span>Mute (0%)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDraftVolumePct(null);
                          onChangeMasterVolume(1);
                        }}
                        className={`min-h-[38px] rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[0.94] ${
                          volumePercent === 100
                            ? 'bg-[#F5F5F7] text-[#09090B]'
                            : 'bg-[#1D1D26] text-white/80 hover:text-white'
                        }`}
                      >
                        <Volume2 size={14} />
                        <span>Max (100%)</span>
                      </button>
                    </div>
                  </section>

                  <section className="divide-y divide-white/[0.06]">
                    <div className="py-3.5 space-y-2.5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#F5F5F7]">
                        <Type size={14} className="text-[#A1A1AA]" />
                        <span>Ukuran Teks Lirik</span>
                      </div>
                      <div
                        className="grid grid-cols-3 relative p-1 rounded-full bg-[#15151C]"
                        role="radiogroup"
                        aria-label="Pilih ukuran teks lirik"
                      >
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(33.3333%-2.67px)] rounded-full bg-[#F5F5F7] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
                          style={{
                            transform: `translate3d(${
                              lyricsTextSize === 'large'
                                ? 200
                                : lyricsTextSize === 'medium'
                                ? 100
                                : 0
                            }%, 0, 0)`,
                            willChange: 'transform',
                          }}
                        />
                        {LYRIC_SIZE_OPTIONS.map((opt) => {
                          const active = lyricsTextSize === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => onChangeLyricsTextSize(opt.value)}
                              className={`relative z-10 min-h-[38px] rounded-full text-xs font-semibold transition-colors duration-200 ${
                                active
                                  ? 'text-[#09090B]'
                                  : 'text-white/65 hover:text-white'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#F5F5F7]">
                          <Moon size={14} className="text-[#A1A1AA] shrink-0" />
                          <span>Night Comfort Mode</span>
                        </div>
                        <p className="text-[11px] text-[#A1A1AA] mt-0.5 leading-snug">
                          Suara lebih adem buat dengerin malam hari
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={nightComfortActive}
                        aria-label="Night Comfort Mode"
                        onClick={() => onToggleNightComfort(!nightComfortActive)}
                        className="min-w-[48px] min-h-[44px] flex items-center justify-end shrink-0 active:scale-[0.94] transition-transform duration-150"
                      >
                        <span
                          className={`relative block w-12 h-7 rounded-full transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                            nightComfortActive ? 'bg-[#F5F5F7]' : 'bg-white/[0.14]'
                          }`}
                        >
                          <span
                            style={{
                              transform: nightComfortActive
                                ? 'translate3d(20px, 0, 0)'
                                : 'translate3d(0, 0, 0)',
                              willChange: 'transform',
                            }}
                            className={`absolute top-1 left-1 block w-5 h-5 rounded-full transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                              nightComfortActive ? 'bg-[#09090B]' : 'bg-[#F5F5F7]'
                            }`}
                          />
                        </span>
                      </button>
                    </div>

                    <div className="py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#F5F5F7]">
                          <FastForward size={14} className="text-[#A1A1AA] shrink-0" />
                          <span>Auto-Skip Intro &amp; Hening</span>
                        </div>
                        <p className="text-[11px] text-[#A1A1AA] mt-0.5 leading-snug">
                          Lewati jeda hening panjang awal dan akhir
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={autoSkipIntroOutro}
                        aria-label="Auto-Skip Intro dan Hening"
                        onClick={() => onToggleAutoSkipIntroOutro(!autoSkipIntroOutro)}
                        className="min-w-[48px] min-h-[44px] flex items-center justify-end shrink-0 active:scale-[0.94] transition-transform duration-150"
                      >
                        <span
                          className={`relative block w-12 h-7 rounded-full transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                            autoSkipIntroOutro ? 'bg-[#F5F5F7]' : 'bg-white/[0.14]'
                          }`}
                        >
                          <span
                            style={{
                              transform: autoSkipIntroOutro
                                ? 'translate3d(20px, 0, 0)'
                                : 'translate3d(0, 0, 0)',
                              willChange: 'transform',
                            }}
                            className={`absolute top-1 left-1 block w-5 h-5 rounded-full transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                              autoSkipIntroOutro ? 'bg-[#09090B]' : 'bg-[#F5F5F7]'
                            }`}
                          />
                        </span>
                      </button>
                    </div>
                  </section>

                  <section aria-label="Tampilan Kapsul dan Layar Kunci" className="space-y-2.5 pt-2 border-t border-white/[0.06]">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#F4F4F5]">
                        <Smartphone size={14} className="text-[#A1A1AA] shrink-0" />
                        <span>Tampilan Kapsul &amp; Layar Kunci</span>
                      </div>
                      <p className="text-[11px] text-[#71717A] leading-snug">
                        {capsuleCapability.detectedLabel}
                      </p>
                    </div>

                    <div
                      className="divide-y divide-white/[0.06]"
                      role="radiogroup"
                      aria-label="Mode tampilan kapsul dan layar kunci"
                    >
                      {CAPSULE_MODE_OPTIONS.map((opt) => {
                        const active = capsuleDisplayMode === opt.value;
                        const ModeIcon =
                          opt.value === 'auto'
                            ? AudioLines
                            : opt.value === 'always_mini'
                            ? PictureInPicture2
                            : BellOff;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => onChangeCapsuleDisplayMode(opt.value)}
                            className={`w-full min-h-[54px] text-left px-2.5 py-2.5 rounded-[18px] flex items-center gap-3 transition-colors duration-150 ${
                              active
                                ? 'bg-[#15151C] text-[#F5F5F7]'
                                : 'text-[#D4D4D8] hover:bg-[#15151C]/60'
                            }`}
                          >
                            <span
                              className={`w-9 h-9 rounded-[14px] flex items-center justify-center shrink-0 transition-colors duration-200 ${
                                active
                                  ? 'bg-[#F5F5F7] text-[#09090B]'
                                  : 'bg-[#15151C] text-[#71717A]'
                              }`}
                            >
                              <ModeIcon size={15} aria-hidden="true" />
                            </span>

                            <span className="min-w-0 flex-1">
                              <span className="block text-xs font-semibold leading-snug text-[#F5F5F7]">
                                {opt.title}
                              </span>
                              <span className="block text-[11px] text-[#A1A1AA] mt-0.5 leading-snug truncate">
                                {opt.description}
                              </span>
                            </span>

                            <span
                              className="w-4 flex items-center justify-center shrink-0"
                              aria-hidden="true"
                            >
                              <span
                                className={`w-2 h-2 rounded-full transition-[transform,opacity] duration-200 ${
                                  active
                                    ? 'bg-[#F5F5F7] scale-100 opacity-100'
                                    : 'bg-white/20 scale-75 opacity-0'
                                }`}
                              />
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="rounded-[22px] bg-[#15151C] px-4 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-[#F5F5F7]">
                          Dynamic Island
                        </p>
                        {effectiveUserEnabled && !effectiveCanDrawOverlays ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (isNativeAndroid) {
                                void openOverlayPermissionSettings().then(() =>
                                  refreshIslandStatus()
                                );
                              } else {
                                onRequestOverlayPermission?.();
                              }
                            }}
                            className="text-left text-[11px] text-[#F4F4F5] underline underline-offset-2 mt-0.5 leading-snug"
                          >
                            {dynamicIslandSubtitle}
                          </button>
                        ) : (
                          <p className="text-[11px] text-[#A1A1AA] mt-0.5 leading-snug">
                            {dynamicIslandSubtitle}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={effectiveUserEnabled}
                        aria-label="Dynamic Island"
                        disabled={isTogglingIsland}
                        onClick={() => void handleToggleDynamicIsland()}
                        className="min-w-[48px] min-h-[44px] flex items-center justify-end shrink-0"
                      >
                        <span
                          className={`relative block w-12 h-7 rounded-full transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                            effectiveUserEnabled ? 'bg-[#F4F4F5]' : 'bg-white/[0.12]'
                          }`}
                        >
                          <span
                            style={{
                              transform: effectiveUserEnabled
                                ? 'translate3d(20px, 0, 0)'
                                : 'translate3d(0, 0, 0)',
                              willChange: 'transform',
                            }}
                            className={`absolute top-1 left-1 block w-5 h-5 rounded-full transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                              effectiveUserEnabled ? 'bg-[#000000]' : 'bg-[#F4F4F5]'
                            }`}
                          />
                        </span>
                      </button>
                    </div>

                    {isNativeAndroid && (
                      <div className="rounded-[22px] bg-[#15151C] px-4 py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <BatteryCharging size={14} className="text-[#A1A1AA] shrink-0" />
                            <p className="text-xs font-semibold text-[#F5F5F7] truncate">
                              Pemutaran Latar Belakang
                            </p>
                          </div>
                          <p className="text-[11px] text-[#A1A1AA] mt-0.5 leading-snug">
                            {batteryIgnoring
                              ? 'Aktif · Musik tetap jalan saat layar mati'
                              : 'Perlu Diizinkan · Xiaomi/Oppo/Vivo/Samsung: pilih Tanpa Pembatasan'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            void openBatteryOptimizationSettings().then(() =>
                              refreshIslandStatus()
                            );
                          }}
                          className={`min-h-[34px] px-3 rounded-full text-[11px] font-semibold shrink-0 whitespace-nowrap transition-transform duration-150 active:scale-[0.95] ${
                            batteryIgnoring
                              ? 'bg-[#1D1D26] text-[#D4D4D8]'
                              : 'bg-[#F5F5F7] text-[#09090B]'
                          }`}
                        >
                          {batteryIgnoring ? 'Aktif' : 'Izinkan'}
                        </button>
                      </div>
                    )}

                    {onChangeIslandOffsetDp && (
                      <div className="rounded-[22px] bg-[#15151C] px-4 py-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#F4F4F5]">
                              Posisi Vertikal Dynamic Island (Luar Aplikasi)
                            </p>
                            <p className="text-[11px] text-[#A1A1AA] mt-0.5 leading-snug">
                              Menyelaraskan posisi vertikal kapsul tepat di bawah status bar
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {islandOffsetDp !== 0 && (
                              <button
                                type="button"
                                onClick={() => onChangeIslandOffsetDp(0)}
                                className="px-2 py-1 rounded-lg bg-[#1C1C24] text-[10px] font-semibold text-[#D4D4D8]"
                              >
                                Default
                              </button>
                            )}
                            <span className="text-xs font-mono font-semibold tabular-nums text-[#F4F4F5]">
                              {islandOffsetDp > 0 ? `+${islandOffsetDp}dp` : `${islandOffsetDp}dp`}
                            </span>
                          </div>
                        </div>

                        <input
                          type="range"
                          min={-12}
                          max={20}
                          step={1}
                          value={islandOffsetDp}
                          onChange={(e) => onChangeIslandOffsetDp(Number(e.target.value))}
                          aria-label="Posisi Vertikal Dynamic Island"
                          style={{
                            background: `linear-gradient(to right, #F4F4F5 ${Math.round(
                              ((islandOffsetDp + 12) / 32) * 100
                            )}%, rgba(255,255,255,0.12) ${Math.round(
                              ((islandOffsetDp + 12) / 32) * 100
                            )}%)`,
                          }}
                          className="w-full h-1.5 rounded-full soundway-slider"
                        />

                        <div className="flex items-center justify-between text-[10px] font-mono text-[#71717A]">
                          <span>-12dp (Naik)</span>
                          <span>0dp (Bawah Status Bar)</span>
                          <span>+20dp (Turun)</span>
                        </div>
                      </div>
                    )}

                    {capsuleDismissedTemp && onRestoreCapsule && (
                      <button
                        type="button"
                        onClick={onRestoreCapsule}
                        className="w-full min-h-[44px] rounded-full bg-[#15151C] text-xs font-semibold text-[#F5F5F7] hover:bg-[#1D1D26] flex items-center justify-center gap-2 transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[0.95]"
                      >
                        <RotateCcw size={14} aria-hidden="true" />
                        <span>Tampilkan Kembali Kapsul Melayang</span>
                      </button>
                    )}
                  </section>

                  {track && (
                    <section className="pt-2 border-t border-white/[0.06]">
                      <div className="py-2.5 flex items-center gap-2 text-xs font-semibold text-[#F4F4F5]">
                        <Disc3 size={14} className="text-[#A1A1AA]" />
                        <span>Detail Lengkap Lagu</span>
                      </div>

                      <dl className="divide-y divide-white/[0.06] text-xs">
                        <div className="py-2.5 flex flex-col gap-0.5">
                          <dt className="text-[11px] text-[#71717A]">Judul Lengkap</dt>
                          <dd className="text-[#F4F4F5] font-medium leading-snug break-words">
                            {track.title}
                          </dd>
                        </div>
                        <div className="py-2.5 flex items-start justify-between gap-4">
                          <dt className="text-[#71717A] shrink-0">Artis</dt>
                          <dd className="text-[#E4E4E7] text-right font-medium break-words">
                            {track.artist}
                          </dd>
                        </div>
                        <div className="py-2.5 flex items-start justify-between gap-4">
                          <dt className="text-[#71717A] shrink-0">Album / Rilis</dt>
                          <dd className="text-[#E4E4E7] text-right break-words">{albumLabel}</dd>
                        </div>
                        <div className="py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-[#71717A]">Tahun Rilis</dt>
                          <dd className="text-[#E4E4E7] font-mono tabular-nums">{releaseYear}</dd>
                        </div>
                        <div className="py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-[#71717A]">Durasi Asli</dt>
                          <dd className="text-[#E4E4E7] font-mono tabular-nums">
                            {formatDuration(safeDuration)}
                          </dd>
                        </div>
                        <div className="py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-[#71717A]">Perkiraan Tempo</dt>
                          <dd className="text-[#E4E4E7] font-mono tabular-nums">
                            ~{estimatedBpm} BPM
                          </dd>
                        </div>
                        <div className="py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-[#71717A]">Status Kualitas</dt>
                          <dd className="text-[#F4F4F5] font-semibold">Lossless Spatial Ready</dd>
                        </div>
                      </dl>
                    </section>
                  )}

                  {onClearCache && (
                    <section className="pt-2 border-t border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => {
                          onClearCache();
                          setCacheCleared(true);
                          window.setTimeout(() => setCacheCleared(false), 2600);
                        }}
                        className="w-full min-h-[48px] rounded-[20px] bg-[#15151C] hover:bg-[#1D1D26] px-4 py-3 flex items-center justify-between gap-3 text-left transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[0.97]"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#F4F4F5]">
                            {cacheCleared ? 'Cache dibersihkan' : 'Bersihkan Cache'}
                          </p>
                          <p className="text-[11px] text-[#71717A] mt-0.5 leading-snug">
                            Hapus cache katalog &amp; lirik sementara tanpa menghapus playlist
                          </p>
                        </div>
                        {cacheCleared ? (
                          <Check size={16} className="text-[#F4F4F5] shrink-0" />
                        ) : (
                          <Trash2 size={15} className="text-[#A1A1AA] shrink-0" />
                        )}
                      </button>
                    </section>
                  )}

                  <footer className="pt-1 pb-2 px-1 flex items-center justify-between gap-3">
                    <span className="text-xs text-[#71717A] font-mono tabular-nums whitespace-nowrap">
                      Soundway · v{APP_VERSION}
                    </span>
                    <span className="text-[11px] text-[#71717A]">
                      Pembaruan otomatis aktif
                    </span>
                  </footer>
                </>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-[24px] bg-[#15151C] py-5 px-4 flex flex-col items-center justify-center">
                    <div className="relative w-44 h-44 flex items-center justify-center">
                      <svg
                        viewBox="0 0 180 180"
                        className="w-full h-full -rotate-90"
                        aria-hidden="true"
                      >
                        <circle
                          cx="90"
                          cy="90"
                          r={ringRadius}
                          fill="none"
                          stroke="rgba(255,255,255,0.08)"
                          strokeWidth="7"
                        />
                        <circle
                          cx="90"
                          cy="90"
                          r={ringRadius}
                          fill="none"
                          stroke={sleepTimer ? 'var(--accent)' : 'rgba(255,255,255,0.16)'}
                          strokeWidth="7"
                          strokeLinecap="round"
                          strokeDasharray={ringCircumference}
                          strokeDashoffset={sleepTimer ? ringDashOffset : ringCircumference}
                          className="transition-[stroke-dashoffset] duration-300 ease-out"
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-5">
                        <Moon
                          size={18}
                          className={`mb-1.5 ${
                            sleepTimer ? 'text-[#F4F4F5]' : 'text-[#71717A]'
                          }`}
                        />
                        {sleepTimer ? (
                          <>
                            <span className="text-2xl font-bold font-mono tabular-nums text-[#F4F4F5] tracking-tight">
                              {formatTimerClock(sleepTimer.remainingMs)}
                            </span>
                            <span className="text-[11px] text-[#A1A1AA] mt-1">
                              {sleepTimer.preset === 'end_of_track'
                                ? 'Berhenti di akhir lagu'
                                : 'Menuju jeda otomatis'}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-base font-semibold text-[#E4E4E7]">
                              Timer Mati
                            </span>
                            <span className="text-[11px] text-[#71717A] mt-1">
                              Pilih durasi di bawah
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <p className="text-[11px] text-[#A1A1AA] text-center max-w-xs mt-2 leading-relaxed">
                      Volume meredup halus selama 15 detik sebelum jeda.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    {SLEEP_PRESETS.map((preset) => {
                      const active = sleepTimer?.preset === preset.value;
                      return (
                        <button
                          key={String(preset.value)}
                          type="button"
                          onClick={() => onSelectSleepTimer(preset.value)}
                          className={`min-h-[46px] px-3 rounded-full text-xs font-semibold transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[0.94] ${
                            active
                              ? 'bg-[#F5F5F7] text-[#09090B]'
                              : 'bg-[#15151C] text-[#F5F5F7] hover:bg-[#1D1D26]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  {sleepTimer && (
                    <button
                      type="button"
                      onClick={onCancelSleepTimer}
                      className="w-full min-h-[44px] rounded-full bg-[#15151C] text-xs font-semibold text-white/85 hover:bg-[#1D1D26] transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[0.95]"
                    >
                      Matikan Sleep Timer
                    </button>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
