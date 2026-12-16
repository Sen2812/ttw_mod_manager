import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useT } from "../../i18n";
import UnitMonogram from "../units/UnitMonogram";
import GameImage from "../units/GameImage";
import { useGameImage } from "../../hooks/useGameImage";

interface UnitPortraitProps {
  scope: string;
  /**
   * Unit-card art (`ui/units/icons/…`). Preferred for the tall detail frame.
   */
  icon: string;
  /**
   * Info art (`ui/units/infopics/…`). Preferred for the enlarge lightbox when present.
   */
  portrait: string;
  /**
   * Lord/hero campaign portrait (`ui/portraits/…`). Used when `icon` is empty;
   * shown in a square frame. Never mixed into the unit-card slot upstream.
   */
  characterArt?: string;
  categoryIcon?: string;
  tierIcon?: string;
  alt: string;
}

/**
 * Detail art + enlarge lightbox.
 *
 * Explicit slots:
 * - Tall panel: `icon` when present.
 * - Square panel: `characterArt` when there is no unit card.
 * - Lightbox: `portrait` → `icon` → `characterArt`.
 */
export default function UnitPortrait({
  scope,
  icon,
  portrait,
  characterArt = "",
  categoryIcon = "",
  tierIcon = "",
  alt,
}: UnitPortraitProps) {
  const t = useT();
  const panelPath = icon || characterArt;
  const characterOnly = !icon && !!characterArt;
  const enlargePath = portrait || icon || characterArt;
  const [lightbox, setLightbox] = useState(false);
  const { src: enlargeSrc } = useGameImage(scope, enlargePath);

  useEffect(() => {
    setLightbox(false);
  }, [panelPath, enlargePath]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setLightbox(false);
    };
    // Capture so parent modals (e.g. ModUnitsModal) do not also close on Escape.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [lightbox]);

  if (!panelPath) return null;

  return (
    <>
      <div className="wh-enc-portrait">
        <button
          type="button"
          className={characterOnly ? "wh-enc-portrait-frame wh-enc-portrait-frame--character" : "wh-enc-portrait-frame"}
          onClick={() => { if (enlargeSrc) setLightbox(true); }}
          disabled={!enlargeSrc}
          title={enlargeSrc ? t("encyclopedia.portraitEnlarge") : undefined}
          aria-label={enlargeSrc ? t("encyclopedia.portraitEnlarge") : alt}
        >
          <GameImage
            scope={scope}
            path={panelPath}
            alt={alt}
            className={characterOnly ? "wh-enc-portrait-img wh-enc-portrait-img--character" : "wh-enc-portrait-img"}
            fallback={<UnitMonogram name={alt} />}
          />
          {categoryIcon ? (
            <GameImage
              scope={scope}
              path={categoryIcon}
              alt=""
              className="wh-enc-portrait-badge wh-enc-portrait-badge-left"
            />
          ) : null}
          {tierIcon ? (
            <GameImage
              scope={scope}
              path={tierIcon}
              alt=""
              className="wh-enc-portrait-badge wh-enc-portrait-badge-right"
            />
          ) : null}
        </button>
      </div>

      {lightbox && enlargeSrc && createPortal(
        <div className="wh-enc-portrait-lightbox" role="dialog" aria-modal="true" aria-label={alt}>
          <button
            type="button"
            className="wh-enc-portrait-lightbox-scrim"
            aria-label={t("encyclopedia.portraitClose")}
            onClick={() => setLightbox(false)}
          />
          <div className="wh-enc-portrait-lightbox-stage">
            <img
              src={enlargeSrc}
              alt={alt}
              className="wh-enc-portrait-lightbox-img"
              draggable={false}
              decoding="async"
            />
            <button
              type="button"
              className="wh-modal-close"
              onClick={() => setLightbox(false)}
              aria-label={t("encyclopedia.portraitClose")}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
