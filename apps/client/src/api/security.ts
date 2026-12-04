import type { TwoFactorSetup } from "@koda/shared/auth";
import { http } from "./http.js";

export const fetchTwoFactorState = (): Promise<{ enabled: boolean }> => http.get<{ enabled: boolean }>("/auth/2fa");

export const startTwoFactorSetup = (): Promise<TwoFactorSetup> => http.post<TwoFactorSetup>("/auth/2fa/setup");

export const enableTwoFactor = (code: string): Promise<{ enabled: boolean }> =>
  http.post<{ enabled: boolean }>("/auth/2fa/enable", { code });

export const disableTwoFactor = (code: string): Promise<{ enabled: boolean }> =>
  http.post<{ enabled: boolean }>("/auth/2fa/disable", { code });
