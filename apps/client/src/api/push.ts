import type { PushConfig, PushSubscriptionInput } from "@koda/shared/push";
import { http } from "./http.js";

export const fetchPushConfig = (): Promise<PushConfig> => http.get<PushConfig>("/push/config");

export const savePushSubscription = (input: PushSubscriptionInput): Promise<null> =>
  http.post<null>("/push/subscribe", input);

export const removePushSubscription = (endpoint: string): Promise<null> =>
  http.post<null>("/push/unsubscribe", { endpoint });
