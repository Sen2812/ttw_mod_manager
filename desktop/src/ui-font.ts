/**
 * UI font preference (renderer-only, localStorage).
 * Bundled option: LXGW WenKai Lite. Others use OS fonts so the app stays offline-friendly.
 */

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export type UiFontId = "wenkai" | "system" | "yahei";

export interface UiFontOption {
  id: UiFontId;
  /** i18n key for the option label */
  labelKey: string;
  bundled?: boolean;
}

export const UI_FONT_OPTIONS: readonly UiFontOption[] = [
  { id: "system", labelKey: "settings.font.system" },
  { id: "wenkai", labelKey: "settings.font.wenkai", bundled: true },
  { id: "yahei", labelKey: "settings.font.yahei" },
] as const;

const DEFAULT_FONT: UiFontId = "system";

interface UiFontState {
  fontId: UiFontId;
  setFontId: (id: UiFontId) => void;
}

export function isUiFontId(value: unknown): value is UiFontId {
  return value === "wenkai" || value === "system" || value === "yahei";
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
      onRehydrateStorage: () => (state) => {
        const id = state?.fontId && isUiFontId(state.fontId) ? state.fontId : DEFAULT_FONT;
        applyUiFont(id);
      },
    },
  ),
);

/** Call once at startup before first paint when possible. */
export function initUiFont(): void {
  const stored = useUiFontStore.getState().fontId;
  applyUiFont(isUiFontId(stored) ? stored : DEFAULT_FONT);
}
