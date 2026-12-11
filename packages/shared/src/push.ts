import { z } from "zod";

export const pushSubscriptionInput = z.object({
  endpoint: z
    .url()
    .max(2048)
    .refine((value) => value.startsWith("https://"), { error: "VALIDATION_FAILED" }),
  p256dh: z.string().min(1).max(256),
  auth: z.string().min(1).max(256)
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionInput>;

export const pushUnsubscribeInput = z.object({
  endpoint: z.url().max(2048)
});
export type PushUnsubscribeInput = z.infer<typeof pushUnsubscribeInput>;

export type PushConfig = {
  enabled: boolean;
  publicKey: string | null;
};
