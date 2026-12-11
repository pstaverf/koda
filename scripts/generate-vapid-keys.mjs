import { createECDH } from "node:crypto";

const encode = (value) => Buffer.from(value).toString("base64url");

const ecdh = createECDH("prime256v1");
ecdh.generateKeys();

const rawPrivate = ecdh.getPrivateKey();
const paddedPrivate = Buffer.alloc(32);
rawPrivate.copy(paddedPrivate, 32 - rawPrivate.length);

const publicKey = encode(ecdh.getPublicKey());
const privateKey = encode(paddedPrivate);

process.stdout.write(
  [
    "# Добавьте эти строки в .env и перезапустите сервер:",
    `VAPID_PUBLIC_KEY=${publicKey}`,
    `VAPID_PRIVATE_KEY=${privateKey}`,
    "VAPID_SUBJECT=mailto:admin@koda.local",
    "",
    "# Переключатель уведомлений включится, когда API вернёт публичный ключ.",
    "# Приватный ключ не публикуйте: он даёт право слать push от имени сайта.",
    "# Push работает только по HTTPS. После смены ключей старые подписки"
      + " перестанут работать, их нужно оформить заново.",
    ""
  ].join("\n")
);
