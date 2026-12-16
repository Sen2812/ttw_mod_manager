import { create } from "zustand";
import { persist } from "zustand/middleware";

export const UI_THEMES = ["obsidian", "mist", "forest"] as const;
type ThemeId = (typeof UI_THEMES)[number];

interface ThemeState {
  theme: ThemeId;
  setTheme: (theme: ThemeId) => void;
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({ theme: "obsidian", setTheme: (theme) => set({ theme }) }),
    {
      name: "ui-theme-storage",
      merge: (saved, current) => {
        const value = (saved as Partial<ThemeState> | null)?.theme;
        return { ...current, theme: UI_THEMES.find((id) => id === value) ?? current.theme };
      },
    },
  ),
);

export function initUiTheme() {
  const apply = ({ theme }: ThemeState) => {
    document.documentElement.dataset.theme = theme;
  };
  apply(useThemeStore.getState());
  useThemeStore.subscribe(apply);
}
