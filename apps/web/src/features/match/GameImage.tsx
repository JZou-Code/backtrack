import { useState, type ReactElement } from 'react';

// "Shadow Fiend" as SF, "Lion" as Li, "Black King Bar" as BKB.
export function initials(name: string): string {
  // An id the constants do not know is named "item 1234"; its letters say nothing.
  if (/^(item|hero) \d+$/.test(name)) return '?';
  const words = name.split(/[\s'-]+/).filter((word) => word !== '' && word !== 'of');
  if (words.length === 1) return (words[0] ?? '').slice(0, 2);
  return words
    .slice(0, 3)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');
}

export interface GameImageProps {
  src: string | undefined;
  alt: string;
  width: number;
  height: number;
  // Shown in place of the image when there is none or it fails to load.
  fallback: string;
  className?: string;
  title?: string;
}

// Valve's hero and item images, with a fixed box so nothing moves while they load.
export function GameImage({
  src,
  alt,
  width,
  height,
  fallback,
  className,
  title,
}: GameImageProps): ReactElement {
  const [failed, setFailed] = useState<string | null>(null);
  const classes = className === undefined ? 'game-img' : `game-img ${className}`;
  if (src === undefined || failed === src) {
    return (
      <span
        className={`${classes} img-fallback`}
        style={{ width, height }}
        role="img"
        aria-label={alt}
        title={title}
      >
        <span aria-hidden="true">{fallback}</span>
      </span>
    );
  }
  return (
    <img
      className={classes}
      src={src}
      alt={alt}
      title={title}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(src)}
    />
  );
}
