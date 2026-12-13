/**
 * UI scale preference (renderer-only, localStorage).
 * Applied with Chromium `zoom` so layout, icons and text scale together.
 */

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export type UiScaleId = "90" | "100" | "110" | "125";

export interface UiScaleOption {
  id: UiScaleId;
  /** Display label, e.g. "100%" */
  label: string;
  factor: number;
}

export const UI_SCALE_OPTIONS: readonly UiScaleOption[] = [
  { id: "90", label: "90%", factor: 0.9 },
  { id: "100", label: "100%", factor: 1 },
  { id: "110", label: "110%", factor: 1.1 },
  { id: "125", label: "125%", factor: 1.25 },
] as const;

const DEFAULT_SCALE: UiScaleId = "100";

const SCALE_BY_ID = Object.fromEntries(
  UI_SCALE_OPTIONS.map((o) => [o.id, o]),
) as Record<UiScaleId, UiScaleOption>;

interface UiScaleState {
  scaleId: UiScaleId;
  setScaleId: (id: UiScaleId) => void;
}

export function isUiScaleId(value: unknown): value is UiScaleId {
  return value === "90" || value === "100" || value === "110" || value === "125";
}

export function applyUiScale(scaleId: UiScaleId): void {
  if (typeof document === "undefined") return;
  const option = SCALE_BY_ID[scaleId] ?? SCALE_BY_ID[DEFAULT_SCALE];
  document.documentElement.dataset.uiScale = option.id;
  // zoom magnifies vw/vh-based sizes; --ui-scale lets modals compensate (size / scale).
  document.documentElement.style.setProperty("--ui-scale", String(option.factor));
  document.documentElement.style.zoom = String(option.factor);
}

export const useUiScaleStore = create<UiScaleState>()(
  persist(
    (set) => ({
      scaleId: DEFAULT_SCALE,
      setScaleId: (scaleId) => {
        set({ scaleId });
        applyUiScale(scaleId);
      },
    }),
    {
      name: "ui-scale-storage",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ scaleId: s.scaleId }),
      onRehydrateStorage: () => (state) => {
        const id = state?.scaleId && isUiScaleId(state.scaleId) ? state.scaleId : DEFAULT_SCALE;
        applyUiScale(id);
      },
    },
  ),
);

export function initUiScale(): void {
  const stored = useUiScaleStore.getState().scaleId;
  applyUiScale(isUiScaleId(stored) ? stored : DEFAULT_SCALE);
}
