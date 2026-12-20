import type { PointerEvent as ReactPointerEvent } from 'react';
import type { Track } from '../types/music';

export function registerPriorityLoadingGuard(_fn: () => boolean): void {
  // no-op: pointerdown prewarm disabled to keep tap-to-play direct and deterministic
}

export function triggerPointerDownPrewarm(
  _track: Track | null | undefined,
  _e?: ReactPointerEvent<HTMLElement>
): void {
  // disabled
}

export function handlePointerMovePrewarmCancel(_e: ReactPointerEvent<HTMLElement>): void {
  // disabled
}

export function handlePointerCancelPrewarm(): void {
  // disabled
}

export function pointerPrewarmHandlers(_track: Track | null | undefined): Record<string, never> {
  return {};
}
