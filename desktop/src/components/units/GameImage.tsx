import { useEffect, useState, type ReactNode } from "react";
import { useGameImage } from "../../hooks/useGameImage";

interface GameImageProps {
  /** Image session: `mod:<name>` for the mod preview, `encyclopedia` for the encyclopedia. */
  scope: string;
  /** Path inside the game's ui packs, e.g. `ui/units/icons/x.png`. */
  path: string;
  alt?: string;
  className?: string;
  /** Request only when scrolled into view. */
  lazy?: boolean;
  /** Shown while loading or when the art does not exist / fails to decode. */
  fallback?: ReactNode;
}

/** An image served out of the game's ui packs through the main process. */
export default function GameImage({ scope, path, alt = "", className, lazy, fallback = null }: GameImageProps) {
  const { src, ref } = useGameImage(scope, path, lazy);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src, path]);
  if (!src || failed) {
    return <span ref={ref as React.RefObject<HTMLSpanElement>} className={className}>{fallback}</span>;
  }
  return (
    <img
      src={src}
      alt={alt}
      className={className}
      draggable={false}
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}
