import type { CallIceConfig } from "@koda/shared/calls";
import { http } from "./http.js";

export const fetchCallIceConfig = (): Promise<CallIceConfig> => http.get<CallIceConfig>("/calls/ice");
