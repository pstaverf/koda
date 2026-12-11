import { create } from "zustand";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export type InstallOutcome = "accepted" | "dismissed" | "unavailable";

type PwaState = {
  supported: boolean;
  installed: boolean;
  installAvailable: boolean;
  updateReady: boolean;
  offline: boolean;
  init: () => void;
  install: () => Promise<InstallOutcome>;
  applyUpdate: () => void;
  dismissUpdate: () => void;
};

let deferredPrompt: InstallPromptEvent | null = null;
let registration: ServiceWorkerRegistration | null = null;
let initialized = false;
let reloading = false;

const isStandalone = (): boolean =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

const registerWorker = async (): Promise<void> => {
  try {
    registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch {
    return;
  }

  if (registration.waiting !== null && navigator.serviceWorker.controller !== null) {
    usePwaStore.setState({ updateReady: true });
  }

  registration.addEventListener("updatefound", () => {
    const worker = registration?.installing;
    if (worker === null || worker === undefined) {
      return;
    }
    worker.addEventListener("statechange", () => {
      if (worker.state === "installed" && navigator.serviceWorker.controller !== null) {
        usePwaStore.setState({ updateReady: true });
      }
    });
  });

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloading) {
      window.location.reload();
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void registration?.update();
    }
  });
};

export const usePwaStore = create<PwaState>()((set) => ({
  supported: false,
  installed: false,
  installAvailable: false,
  updateReady: false,
  offline: false,
  init: () => {
    if (initialized || typeof window === "undefined") {
      return;
    }
    initialized = true;

    const canRegister = "serviceWorker" in navigator && import.meta.hot === undefined;
    set({ supported: canRegister, installed: isStandalone(), offline: !navigator.onLine });

    window.addEventListener("online", () => set({ offline: false }));
    window.addEventListener("offline", () => set({ offline: true }));

    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredPrompt = event as InstallPromptEvent;
      set({ installAvailable: true });
    });

    window.addEventListener("appinstalled", () => {
      deferredPrompt = null;
      set({ installed: true, installAvailable: false });
    });

    if (!canRegister) {
      return;
    }
    void registerWorker();
  },
  install: async () => {
    if (deferredPrompt === null) {
      return "unavailable";
    }
    const prompt = deferredPrompt;
    await prompt.prompt();
    const choice = await prompt.userChoice;
    deferredPrompt = null;
    set({ installAvailable: false });
    return choice.outcome;
  },
  applyUpdate: () => {
    const waiting = registration?.waiting;
    if (waiting === null || waiting === undefined) {
      window.location.reload();
      return;
    }
    reloading = true;
    set({ updateReady: false });
    waiting.postMessage({ type: "SKIP_WAITING" });
  },
  dismissUpdate: () => set({ updateReady: false })
}));
