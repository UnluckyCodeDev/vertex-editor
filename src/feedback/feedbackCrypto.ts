const DEFAULT_PASSPHRASE = 'vertex-client-webhook-key-v1';
const PBKDF2_ITERATIONS = 100_000;

export const ENCRYPTED_WEBHOOK_STORAGE_KEY = 'vertex.feedbackEncryptedWebhook';

export const DEFAULT_ENCRYPTED_WEBHOOK_PAYLOAD =
  'v1.AAAAAAAAAAAAAAAAAAAAAA==.AAAAAAAAAAAAAAA=.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export type DecryptFailureReason =
  | 'missing'
  | 'malformed'
  | 'decrypt_failed'
  | 'invalid_scheme'
  | 'no_subtle_crypto';

export interface DecryptWebhookResult {
  url: string | null;
  reason?: DecryptFailureReason;
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function getPassphrase(): string {
  if (typeof import.meta !== 'undefined') {
    const env = (import.meta as unknown as { env?: Record<string, string> }).env;
    if (env?.VITE_WEBHOOK_PASSPHRASE && env.VITE_WEBHOOK_PASSPHRASE.trim()) {
      return env.VITE_WEBHOOK_PASSPHRASE.trim();
    }
  }
  return DEFAULT_PASSPHRASE;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array
): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptWebhookUrl(
  plainUrl: string,
  passphrase: string = getPassphrase()
): Promise<string> {
  const trimmed = plainUrl.trim();
  if (!trimmed) {
    throw new Error('Webhook URL cannot be empty.');
  }
  if (!crypto?.subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is unavailable.');
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const encoded = new TextEncoder().encode(trimmed);

  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    encoded
  );

  return [
    'v1',
    bytesToBase64(salt),
    bytesToBase64(iv),
    bytesToBase64(new Uint8Array(cipherBuffer)),
  ].join('.');
}

export async function decryptWebhookUrlWithDetails(
  encryptedPayload: string,
  passphrase: string = getPassphrase()
): Promise<DecryptWebhookResult> {
  const trimmed = encryptedPayload.trim();
  if (!trimmed) return { url: null, reason: 'missing' };
  if (!crypto?.subtle) return { url: null, reason: 'no_subtle_crypto' };

  const parts = trimmed.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    return { url: null, reason: 'malformed' };
  }

  try {
    const salt = base64ToBytes(parts[1]);
    const iv = base64ToBytes(parts[2]);
    const ciphertext = base64ToBytes(parts[3]);
    if (salt.length === 0 || iv.length === 0 || ciphertext.length < 16) {
      return { url: null, reason: 'malformed' };
    }

    const key = await deriveAesKey(passphrase, salt);
    const plainBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      ciphertext as unknown as BufferSource
    );

    const decoded = new TextDecoder().decode(plainBuffer).trim();
    if (
      !decoded ||
      (!decoded.startsWith('https://') && !decoded.startsWith('http://'))
    ) {
      return { url: null, reason: 'invalid_scheme' };
    }
    return { url: decoded };
  } catch {
    return { url: null, reason: 'decrypt_failed' };
  }
}

export async function decryptWebhookUrl(
  encryptedPayload: string,
  passphrase: string = getPassphrase()
): Promise<string | null> {
  const res = await decryptWebhookUrlWithDetails(encryptedPayload, passphrase);
  return res.url;
}

export function getConfiguredEncryptedWebhook(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const override = localStorage.getItem(ENCRYPTED_WEBHOOK_STORAGE_KEY);
      if (override && override.trim()) {
        return override.trim();
      }
    }
  } catch {
    // Ignore storage read issues
  }

  if (typeof import.meta !== 'undefined') {
    const env = (import.meta as unknown as { env?: Record<string, string> }).env;
    if (
      env?.VITE_ENCRYPTED_WEBHOOK_URL &&
      env.VITE_ENCRYPTED_WEBHOOK_URL.trim()
    ) {
      return env.VITE_ENCRYPTED_WEBHOOK_URL.trim();
    }
  }

  return DEFAULT_ENCRYPTED_WEBHOOK_PAYLOAD;
}