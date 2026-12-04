import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export type AppearancePreference = "system" | "on" | "off";
export type ThemePreference = "system" | "dark" | "light";
export type TextScalePreference = "normal" | "large";

type AppearanceState = {
  theme: ThemePreference;
  transparency: AppearancePreference;
  motion: AppearancePreference;
  textScale: TextScalePreference;
  setTheme: (value: ThemePreference) => void;
  setTransparency: (value: AppearancePreference) => void;
  setMotion: (value: AppearancePreference) => void;
  setTextScale: (value: TextScalePreference) => void;
};

export const useAppearanceStore = create<AppearanceState>()(
  persist(
    (set) => ({
      theme: "system",
      transparency: "system",
      motion: "system",
      textScale: "normal",
      setTheme: (theme) => set({ theme }),
      setTransparency: (transparency) => set({ transparency }),
      setMotion: (motion) => set({ motion }),
      setTextScale: (textScale) => set({ textScale })
    }),
    {
      name: "koda-appearance",
      version: 2,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        theme: state.theme,
        transparency: state.transparency,
        motion: state.motion,
        textScale: state.textScale
      })
    }
  )
);

const mediaMatches = (query: string): boolean =>
  typeof window.matchMedia === "function" && window.matchMedia(query).matches;

export const isReducedTransparency = (transparency: AppearancePreference): boolean =>
  transparency === "on" || (transparency === "system" && mediaMatches("(prefers-reduced-transparency: reduce)"));

export const isReducedMotion = (motion: AppearancePreference): boolean =>
  motion === "on" || (motion === "system" && mediaMatches("(prefers-reduced-motion: reduce)"));

export const resolvedTheme = (theme: ThemePreference): "dark" | "light" =>
  theme === "system" ? (mediaMatches("(prefers-color-scheme: light)") ? "light" : "dark") : theme;

export const applyAppearance = (
  theme: ThemePreference,
  transparency: AppearancePreference,
  motion: AppearancePreference,
  textScale: TextScalePreference
): void => {
  const root = document.documentElement;
  root.dataset["theme"] = resolvedTheme(theme);
  root.dataset["reducedTransparency"] = isReducedTransparency(transparency) ? "true" : "false";
  root.dataset["reducedMotion"] = isReducedMotion(motion) ? "true" : "false";
  root.dataset["textScale"] = textScale;
};
