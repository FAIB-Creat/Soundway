import { useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';
import { optimizeArtworkUrl } from '../services/audioResolver';
import { resolveCoverDisplayUrl } from '../services/musicCatalog';

interface TrackArtworkProps {
  src?: string;
  alt: string;
  className?: string;
  iconSize?: number;
  sizePx?: number;
}

export function TrackArtwork({
  src,
  alt,
  className = '',
  iconSize = 24,
  sizePx,
}: TrackArtworkProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const cachedOrRaw = src ? resolveCoverDisplayUrl(src) : '';
  const resolvedSrc = cachedOrRaw
    ? sizePx && !cachedOrRaw.startsWith('blob:') && !cachedOrRaw.startsWith('data:')
      ? optimizeArtworkUrl(cachedOrRaw, sizePx) || cachedOrRaw
      : cachedOrRaw
    : '';

  if (!resolvedSrc || failed) {
    return (
      <div
        className={`bg-[#141418] flex items-center justify-center text-[#71717A] ${className}`}
        aria-label={alt}
      >
        <Disc3 size={iconSize} strokeWidth={1.5} className="opacity-70" />
      </div>
    );
  }

  return (
    <img
      key={src}
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`object-cover bg-[#141418] ${className}`}
    />
  );
}

const DEFAULT_ACCENT_HEX = '#F3EFE6';
const accentExtractionCache = new Map<string, string>();

export function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [243, 239, 230];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return [243, 239, 230];
  }
  return [r, g, b];
}

export function applyRootAccentTokens(hex: string): void {
  if (typeof document === 'undefined') return;
  const [r, g, b] = hexToRgbTuple(hex);
  const root = document.documentElement.style;
  root.setProperty('--accent', hex);
  root.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, 0.14)`);
  root.setProperty('--accent-border', `rgba(${r}, ${g}, ${b}, 0.28)`);
}

export function useAdaptiveGlowColor(
  artworkUrl?: string,
  fallbackColor = DEFAULT_ACCENT_HEX,
  trackKey?: string
): string {
  const safeFallback = /^#[0-9a-fA-F]{6}$/.test(fallbackColor)
    ? fallbackColor
    : DEFAULT_ACCENT_HEX;
  const cacheKey = trackKey || artworkUrl || '';
  const [glowColor, setGlowColor] = useState<string>(() => {
    if (cacheKey && accentExtractionCache.has(cacheKey)) {
      return accentExtractionCache.get(cacheKey)!;
    }
    return safeFallback;
  });

  useEffect(() => {
    if (!artworkUrl || typeof window === 'undefined') {
      setGlowColor(safeFallback);
      return;
    }
    if (cacheKey && accentExtractionCache.has(cacheKey)) {
      setGlowColor(accentExtractionCache.get(cacheKey)!);
      return;
    }

    setGlowColor(safeFallback);
    const resolvedSrc = resolveCoverDisplayUrl(artworkUrl) || artworkUrl;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';

    img.onload = () => {
      if (cancelled) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, 16, 16);
        const data = ctx.getImageData(0, 0, 16, 16).data;
        let r = 0;
        let g = 0;
        let b = 0;
        let weightSum = 0;
        for (let i = 0; i < data.length; i += 4) {
          const pr = data[i];
          const pg = data[i + 1];
          const pb = data[i + 2];
          const lum = pr + pg + pb;
          if (lum > 50 && lum < 685) {
            const maxC = Math.max(pr, pg, pb);
            const minC = Math.min(pr, pg, pb);
            const satWeight = 1 + ((maxC - minC) / 255) * 3;
            r += pr * satWeight;
            g += pg * satWeight;
            b += pb * satWeight;
            weightSum += satWeight;
          }
        }
        if (weightSum > 0) {
          const avgR = r / weightSum;
          const avgG = g / weightSum;
          const avgB = b / weightSum;
          const softR = avgR * 0.72 + 243 * 0.28;
          const softG = avgG * 0.72 + 239 * 0.28;
          const softB = avgB * 0.72 + 230 * 0.28;
          const toHex = (n: number) =>
            Math.min(238, Math.max(122, Math.round(n))).toString(16).padStart(2, '0');
          const hex = `#${toHex(softR)}${toHex(softG)}${toHex(softB)}`;
          if (cacheKey) {
            if (accentExtractionCache.size > 40) {
              const oldest = accentExtractionCache.keys().next().value;
              if (oldest !== undefined) accentExtractionCache.delete(oldest);
            }
            accentExtractionCache.set(cacheKey, hex);
          }
          setGlowColor(hex);
        }
      } catch {
        // Ignore CORS-tainted canvas and keep fallback
      }
    };

    img.src = resolvedSrc;
    return () => {
      cancelled = true;
    };
  }, [cacheKey, artworkUrl, safeFallback]);

  return glowColor;
}
