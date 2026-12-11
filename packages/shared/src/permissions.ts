export const Permission = {
  VIEW_CHANNEL: 1n << 0n,
  SEND_MESSAGES: 1n << 1n,
  MANAGE_MESSAGES: 1n << 2n,
  ATTACH_FILES: 1n << 3n,
  ADD_REACTIONS: 1n << 4n,
  CONNECT_VOICE: 1n << 5n,
  SPEAK: 1n << 6n,
  MUTE_MEMBERS: 1n << 7n,
  DEAFEN_MEMBERS: 1n << 8n,
  MOVE_MEMBERS: 1n << 9n,
  MANAGE_CHANNELS: 1n << 10n,
  MANAGE_ROLES: 1n << 11n,
  MANAGE_SPACE: 1n << 12n,
  KICK_MEMBERS: 1n << 13n,
  BAN_MEMBERS: 1n << 14n,
  CREATE_INVITE: 1n << 15n,
  CHANGE_NICKNAME: 1n << 16n,
  MANAGE_NICKNAMES: 1n << 17n,
  VIEW_AUDIT_LOG: 1n << 18n,
  ADMINISTRATOR: 1n << 63n
} as const;

export type PermissionFlag = (typeof Permission)[keyof typeof Permission];

export const DEFAULT_MEMBER_PERMISSIONS =
  Permission.VIEW_CHANNEL |
  Permission.SEND_MESSAGES |
  Permission.ATTACH_FILES |
  Permission.ADD_REACTIONS |
  Permission.CONNECT_VOICE |
  Permission.SPEAK |
  Permission.CREATE_INVITE |
  Permission.CHANGE_NICKNAME;

export const DEFAULT_EVERYONE_PERMISSIONS = DEFAULT_MEMBER_PERMISSIONS;

export const hasPermission = (permissions: bigint, flag: bigint): boolean =>
  (permissions & Permission.ADMINISTRATOR) === Permission.ADMINISTRATOR || (permissions & flag) === flag;