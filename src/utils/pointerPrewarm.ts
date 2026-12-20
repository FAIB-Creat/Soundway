import type { PointerEvent as ReactPointerEvent } from 'react';
import type { Track } from '../types/music';
import { cancelWarmTrackStream, isDataSaverActive, warmTrackStream } from '../services/audioResolver';

let activeStartX = 0;
let activeStartY = 0;
let trackingActive = false;
let priorityLoadingCheck: (() => boolean) | null = null;

export function registerPriorityLoadingGuard(fn: () => boolean): void {
  priorityLoadingCheck = fn;
}

export function triggerPointerDownPrewarm(track: Track | null | undefined, e?: ReactPointerEvent<HTMLElement>): void {
  if (!track || !track.title || track.source === 'local') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (isDataSaverActive()) return;
  if (priorityLoadingCheck && priorityLoadingCheck()) return;
  if (e) {
    activeStartX = e.clientX;
    activeStartY = e.clientY;
    trackingActive = true;
  }
  void warmTrackStream(track);
}

export function handlePointerMovePrewarmCancel(e: ReactPointerEvent<HTMLElement>): void {
  if (!trackingActive) return;
  const dx = Math.abs(e.clientX - activeStartX);
  const dy = Math.abs(e.clientY - activeStartY);
  if (dx > 10 || dy > 10) {
    trackingActive = false;
    cancelWarmTrackStream();
  }
}

export function handlePointerCancelPrewarm(): void {
  if (!trackingActive) return;
  trackingActive = false;
  cancelWarmTrackStream();
}

export function pointerPrewarmHandlers(track: Track | null | undefined) {
  return {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => triggerPointerDownPrewarm(track, e),
    onPointerMove: handlePointerMovePrewarmCancel,
    onPointerCancel: handlePointerCancelPrewarm,
  };
}
