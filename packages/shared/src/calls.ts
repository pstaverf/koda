import { z } from "zod";

export const iceServerSchema = z.object({
  urls: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
  username: z.string().min(1).optional(),
  credential: z.string().min(1).optional()
});
export type IceServer = z.infer<typeof iceServerSchema>;

export const callIceConfigSchema = z.object({
  iceServers: z.array(iceServerSchema).min(1)
});
export type CallIceConfig = z.infer<typeof callIceConfigSchema>;
