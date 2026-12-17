interface AmbientMeshGlowProps {
  glowColor?: string;
  isPlaying?: boolean;
  isLoading?: boolean;
  variant?: 'hero' | 'fullscreen';
}

export function AmbientMeshGlow({ variant = 'hero' }: AmbientMeshGlowProps) {
  if (variant === 'fullscreen') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[#000000]"
      />
    );
  }

  return null;
}
