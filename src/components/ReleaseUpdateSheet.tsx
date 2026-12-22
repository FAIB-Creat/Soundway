import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useDragControls } from 'motion/react';
import { Check, Download, RefreshCw } from 'lucide-react';
import { APP_VERSION, CHANGELOG } from '../version';
import {
  downloadAndInstallReleaseApk,
  type AppReleaseInfo,
} from '../services/appUpdateService';

const SHEET_EASE = [0.22, 1, 0.36, 1] as const;

interface ReleaseUpdateSheetProps {
  open: boolean;
  mode: 'update' | 'whats_new';
  availableRelease: AppReleaseInfo | null;
  isChecking: boolean;
  checkStatus: 'idle' | 'checking' | 'up_to_date' | 'update_available' | 'error';
  onDeferUpdate: () => void;
  onClose: () => void;
  onRetryCheck: () => void;
}

export function ReleaseUpdateSheet({
  open,
  mode,
  availableRelease,
  isChecking,
  checkStatus,
  onDeferUpdate,
  onClose,
  onRetryCheck,
}: ReleaseUpdateSheetProps) {
  const dragControls = useDragControls();
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const downloadAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) {
      downloadAbortRef.current?.abort();
      downloadAbortRef.current = null;
      setDownloadProgress(null);
      setDownloadError(null);
    }
  }, [open]);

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

  const showUpdateView = mode === 'update' && availableRelease !== null;
  const currentEntry = CHANGELOG[0];

  const handleStartInstall = async () => {
    if (!availableRelease || downloadProgress !== null) return;
    setDownloadError(null);
    setDownloadProgress(0);
    const controller = new AbortController();
    downloadAbortRef.current = controller;

    try {
      await downloadAndInstallReleaseApk({
        release: availableRelease,
        onProgress: (pct) => setDownloadProgress(pct),
        signal: controller.signal,
      });
      window.setTimeout(() => {
        setDownloadProgress(null);
      }, 1200);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setDownloadProgress(null);
      setDownloadError('Unduhan gagal dimulai. Periksa koneksi lalu coba lagi.');
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: SHEET_EASE }}
          onClick={showUpdateView ? onDeferUpdate : onClose}
          className="fixed inset-0 z-[85] bg-black/80 flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={showUpdateView ? 'Pembaruan Soundway Tersedia' : 'Catatan Rilis Soundway'}
        >
          <motion.div
            initial={{ transform: 'translate3d(0, 100%, 0)' }}
            animate={{ transform: 'translate3d(0, 0, 0)' }}
            exit={{ transform: 'translate3d(0, 100%, 0)' }}
            transition={{ duration: 0.24, ease: SHEET_EASE }}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 280 }}
            dragElastic={{ top: 0, bottom: 0.24 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 72 || info.velocity.y > 420) {
                if (showUpdateView) onDeferUpdate();
                else onClose();
              }
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[84dvh] rounded-t-[30px] sm:rounded-[30px] bg-[#0E0E13] border-t sm:border border-white/[0.06] flex flex-col overflow-hidden"
          >
            <div
              onPointerDown={(e) => {
                if ((e.target as HTMLElement | null)?.closest('button')) return;
                dragControls.start(e);
              }}
              className="pt-3 pb-4 px-5 shrink-0 touch-none select-none cursor-grab active:cursor-grabbing border-b border-white/[0.08]"
            >
              <button
                type="button"
                onClick={showUpdateView ? onDeferUpdate : onClose}
                aria-label="Tutup panel pembaruan"
                className="w-full flex items-center justify-center pb-3 -mt-1 focus:outline-none"
              >
                <span className="w-10 h-1 rounded-full bg-white/25" />
              </button>

              {showUpdateView && availableRelease ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-[#A1A1AA] font-mono tabular-nums">
                    <span className="text-[#F4F4F5] font-semibold">{availableRelease.tagName}</span>
                    <span aria-hidden="true">·</span>
                    <span>Dari v{APP_VERSION}</span>
                  </div>
                  <h3 className="text-lg font-bold tracking-[-0.025em] text-[#F4F4F5]">
                    Pembaruan Soundway Tersedia
                  </h3>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-[#A1A1AA] font-mono tabular-nums">
                    <span>Soundway</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#F4F4F5]">v{APP_VERSION}</span>
                    <span aria-hidden="true">·</span>
                    <span>{currentEntry?.date || 'Desember 2026'}</span>
                  </div>
                  <h3 className="text-lg font-bold tracking-[-0.025em] text-[#F4F4F5]">
                    {currentEntry?.title || 'Catatan Rilis Soundway'}
                  </h3>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 no-scrollbar pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              {showUpdateView && availableRelease ? (
                <>
                  <div className="rounded-xl bg-[#15151B] px-4 py-3.5 space-y-2.5">
                    <p className="text-xs font-medium text-[#A1A1AA]">Catatan Pembaruan</p>
                    {availableRelease.notes.length > 0 ? (
                      <ul className="space-y-2 text-[13px] text-[#E4E4E7] leading-relaxed">
                        {availableRelease.notes.map((line, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-[#F4F4F5]/70 mt-2 shrink-0"
                              aria-hidden="true"
                            />
                            <span>{line}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[13px] text-[#E4E4E7] leading-relaxed">
                        Peningkatan performa audio, kestabilan streaming, serta perbaikan antarmuka terbaru.
                      </p>
                    )}
                  </div>

                  {downloadProgress !== null && (
                    <div className="rounded-xl bg-[#15151B] px-4 py-3.5 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#E4E4E7] font-medium">
                          {downloadProgress >= 100
                            ? 'Menyiapkan pemasangan...'
                            : 'Mengunduh paket pembaruan...'}
                        </span>
                        <span className="font-mono tabular-nums text-[#F4F4F5] font-semibold">
                          {downloadProgress}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-white/[0.1] overflow-hidden">
                        <div
                          className="h-full w-full origin-left rounded-full bg-[#F4F4F5] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
                          style={{
                            transform: `scaleX(${Math.max(0.04, Math.min(1, downloadProgress / 100))})`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {downloadError && (
                    <p className="text-xs text-rose-300 px-1">{downloadError}</p>
                  )}

                  <div className="grid grid-cols-5 gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={onDeferUpdate}
                      disabled={downloadProgress !== null && downloadProgress < 100}
                      className="col-span-2 min-h-[46px] rounded-xl bg-[#15151B] text-xs font-semibold text-[#D4D4D8] hover:text-[#F4F4F5] hover:bg-[#1C1C24] transition-colors disabled:opacity-45 active:scale-[0.96]"
                    >
                      Tunda
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleStartInstall()}
                      disabled={downloadProgress !== null}
                      className="col-span-3 min-h-[46px] rounded-xl bg-[#FFFFFF] text-[#000000] text-xs font-semibold hover:bg-[#F4F4F5] active:scale-[0.96] transition-transform flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap px-3"
                    >
                      <Download size={15} aria-hidden="true" />
                      <span>Unduh &amp; Pasang Sekarang</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-[#15151B] px-4 py-3">
                    <div className="flex items-center gap-2.5 text-xs text-[#E4E4E7] min-w-0">
                      {isChecking ? (
                        <RefreshCw
                          size={14}
                          className="text-[#F4F4F5] animate-spin shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <Check size={14} className="text-[#F4F4F5] shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate">
                        {isChecking
                          ? 'Memeriksa rilis terbaru di GitHub...'
                          : checkStatus === 'error'
                          ? 'Versi v' + APP_VERSION + ' aktif (pemeriksaan jaringan ditunda)'
                          : `Versi terbaru sudah terpasang · v${APP_VERSION}`}
                      </span>
                    </div>
                    {!isChecking && (
                      <button
                        type="button"
                        onClick={onRetryCheck}
                        className="text-[11px] font-medium text-[#A1A1AA] hover:text-[#F4F4F5] min-h-[36px] px-2 shrink-0 whitespace-nowrap"
                      >
                        Periksa Lagi
                      </button>
                    )}
                  </div>

                  <div className="divide-y divide-white/[0.06]">
                    {CHANGELOG.map((entry) => (
                      <section key={entry.version} className="py-3.5 first:pt-1 space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#F4F4F5]">{entry.title}</span>
                          <span className="font-mono tabular-nums text-[#71717A] shrink-0">
                            v{entry.version}
                          </span>
                        </div>
                        <ul className="space-y-2 text-[13px] text-[#A1A1AA] leading-relaxed">
                          {entry.notes.map((note, idx) => (
                            <li key={idx} className="flex items-start gap-2.5">
                              <span
                                className="w-1.5 h-1.5 rounded-full bg-white/35 mt-2 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{note}</span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={onClose}
                    className="w-full min-h-[46px] rounded-xl bg-[#15151B] text-xs font-semibold text-[#F4F4F5] hover:bg-[#1C1C24] transition-colors active:scale-[0.97]"
                  >
                    Tutup
                  </button>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
