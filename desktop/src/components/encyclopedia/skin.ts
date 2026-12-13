import { createContext, useContext } from "react";
import { useGameImage } from "../../hooks/useGameImage";
import type { EncyclopediaSkinArt } from "../../types";

/** Image session of the encyclopedia in the main process. */
export const ENCYCLOPEDIA_SCOPE = "encyclopedia";

/**
 * Which worker image session GameImage / SkinIcon should use.
 * Encyclopedia keeps the default; mod unit preview provides `mod:<pack>`.
 */
export const ImageScopeContext = createContext(ENCYCLOPEDIA_SCOPE);

export function useImageScope(): string {
  return useContext(ImageScopeContext);
}

/** Resolved ui paths of the vanilla skin art (`ui/skins/default/*.png`), "" when missing. */
export const SkinArtContext = createContext<Partial<Record<EncyclopediaSkinArt, string>>>({});

export function useSkinPath(name: EncyclopediaSkinArt): string {
  return useContext(SkinArtContext)[name] ?? "";
}

/** Skin art as a data URL for CSS backgrounds; null until loaded or when missing. */
export function useSkinUrl(name: EncyclopediaSkinArt): string | null {
  return useGameImage(useImageScope(), useSkinPath(name)).src;
}
