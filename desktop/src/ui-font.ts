/**
 * UI font preference (renderer-only, localStorage).
 * Both options use fonts shipped with Windows; no font files are bundled.
 */

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export type UiFontId = "system" | "yahei";

export interface UiFontOption {
  id: UiFontId;
  /** i18n key for the option label */
  labelKey: string;
}

export const UI_FONT_OPTIONS: readonly UiFontOption[] = [
  { id: "system", labelKey: "settings.font.system" },
  { id: "yahei", labelKey: "settings.font.yahei" },
] as const;

const DEFAULT_FONT: UiFontId = "system";

/** Map removed options and unknown values to the system font. */
export function normalizeUiFontId(value: unknown): UiFontId {
  return value === "yahei" ? "yahei" : DEFAULT_FONT;
}

interface UiFontState {
  fontId: UiFontId;
  setFontId: (id: UiFontId) => void;
}

export function isUiFontId(value: unknown): value is UiFontId {
  return value === "system" || value === "yahei";
}

/** Apply the active font to <html data-ui-font="..."> for CSS variable stacks. */
export function applyUiFont(fontId: UiFontId): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.uiFont = fontId;
}

export const useUiFontStore = create<UiFontState>()(
  persist(
    (set) => ({
      fontId: DEFAULT_FONT,
      setFontId: (fontId) => {
        set({ fontId });
        applyUiFont(fontId);
      },
    }),
    {
      name: "ui-font-storage",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ fontId: s.fontId }),
      merge: (persisted, current) => ({
        ...current,
        fontId: normalizeUiFontId((persisted as { fontId?: unknown } | undefined)?.fontId),
      }),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        // Write the normalized choice back so removed option IDs do not linger in storage.
        state.setFontId(normalizeUiFontId(state.fontId));
      },
    },
  ),
);

/** Call once at startup before first paint when possible. */
export function initUiFont(): void {
  const stored = useUiFontStore.getState().fontId;
  applyUiFont(normalizeUiFontId(stored));
}
