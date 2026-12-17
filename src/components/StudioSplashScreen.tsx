import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';

export const SPLASH_SEEN_SESSION_KEY = 'soundway_splash_seen_v1';
export const STUDIO_SPLASH_DURATION_MS = 350;

const STUDIO_EASE = [0.22, 1, 0.36, 1] as const;

export function shouldShowStudioSplashThisSession(): boolean {
  try {
    if (typeof sessionStorage === 'undefined') return false;
    return sessionStorage.getItem(SPLASH_SEEN_SESSION_KEY) !== '1';
  } catch {
    return false;
  }
}

export function markStudioSplashSeenThisSession(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(SPLASH_SEEN_SESSION_KEY, '1');
    }
  } catch {
    // ignore private storage restrictions
  }
}

interface StudioSplashScreenProps {
  onComplete: () => void;
}

export function StudioSplashScreen({ onComplete }: StudioSplashScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const [isExiting, setIsExiting] = useState(false);

  useEffect(() => {
    markStudioSplashSeenThisSession();

    if (prefersReducedMotion) {
      const exitTimer = window.setTimeout(() => setIsExiting(true), 120);
      const doneTimer = window.setTimeout(() => onComplete(), 240);
      return () => {
        window.clearTimeout(exitTimer);
        window.clearTimeout(doneTimer);
      };
    }

    const exitTimer = window.setTimeout(() => setIsExiting(true), 190);
    const doneTimer = window.setTimeout(() => onComplete(), STUDIO_SPLASH_DURATION_MS);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onComplete, prefersReducedMotion]);

  return (
    <motion.div
      aria-label="Soundway Studio Splash"
      role="presentation"
      initial={{ opacity: 1 }}
      animate={{ opacity: isExiting ? 0 : 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: STUDIO_EASE }}
      className={`fixed inset-0 z-[100] bg-[#000000] flex items-center justify-center overflow-hidden select-none will-change-[opacity] ${
        isExiting ? 'pointer-events-none' : ''
      }`}
    >
      <div className="relative flex flex-col items-center justify-center px-6">
        <motion.div
          initial={
            prefersReducedMotion
              ? { opacity: 1, scale: 1 }
              : { opacity: 0, scale: 0.9 }
          }
          animate={
            isExiting
              ? { opacity: 0, scale: 1.02 }
              : { opacity: 1, scale: 1 }
          }
          transition={{ duration: 0.22, ease: STUDIO_EASE }}
          className="relative z-10 w-24 h-24 rounded-[26px] overflow-hidden border border-white/[0.08] bg-[#0B0B0F] will-change-transform"
        >
          <img
            src="/logo.png"
            alt="Soundway"
            loading="eager"
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </motion.div>

        <motion.div
          initial={
            prefersReducedMotion
              ? { opacity: 1, y: 0 }
              : { opacity: 0, y: 8 }
          }
          animate={
            isExiting
              ? { opacity: 0, y: -4 }
              : { opacity: 1, y: 0 }
          }
          transition={{ duration: 0.22, ease: STUDIO_EASE }}
          className="mt-4 text-center will-change-transform"
        >
          <span className="font-display text-[26px] sm:text-3xl font-semibold tracking-[-0.025em] text-[#F4F4F5] whitespace-nowrap">
            Soundway
          </span>
        </motion.div>
      </div>
    </motion.div>
  );
}
