/**
 * Client-side symmetric encryption/decryption helpers using Web Crypto API (AES-GCM + PBKDF2).
 *
 * SECURITY LIMITATIONS:
 * Client-side encryption/obfuscation only raises the bar against casual inspection
 * of static strings in the bundle. Because the passphrase and decryption code are
 * delivered to the browser, a determined attacker can inspect the bundle or
 * intercept runtime decryption to recover the webhook URL. For real protection
 * of webhook credentials or endpoints, route submissions through a server-side proxy.
 */

const DEFAULT_PASSPHRASE = 'vertex-client-webhook-key-v1';
const PBKDF2_ITERATIONS = 100_000;

export const ENCRYPTED_WEBHOOK_STORAGE_KEY = 'vertex.feedbackEncryptedWebhook';

/**
 * Placeholder encrypted payload generated with `scripts/encrypt-webhook.mjs`.
 * Replace this via VITE_ENCRYPTED_WEBHOOK_URL (or localStorage override) for real delivery.
 */
export const DEFAULT_ENCRYPTED_WEBHOOK_PAYLOAD = 'v1.uFai0u15NIQsBT9vo/Wa9g==.7Gu2wxq1AbyUo9P4.SCXOJ9I4JTAsIM/kyxvzZXax67DekyGFCUvIU79pKQ2aj1DC10r0m2fe7p0S9XBXN40aDx4wLCRsqtF5F/xp/WeGdKr0eZot2f4hNtdP42/mHzb0NZgPKkIivR66BXHMhH5NFp8fbiktWpdRK5pBMP7KJUL5UNRKrVmP1CWtlUT7RLlp4++0QZlp4gUUVo+5pALtKO5gsKeSEyBHns/FNWaoVhmuM0c26p5i8uAbtRzl0esL9ksihDdqaoMFZftxf7u0LJmjM42e4MRnjIakid40pP7+Y94DashO42AkZuE2gw78c7lqTii1UyG+caJAURxwiLzf/8qvHs77O2W8j2lbcYVv0w==';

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
    if (env?.VITE_WEBHOOK_PASSPHRASE) {
      return env.VITE_WEBHOOK_PASSPHRASE;
    }
  }
  return DEFAULT_PASSPHRASE;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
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

/**
 * Encrypts a plain-text webhook URL into a versioned `v1.<salt>.<iv>.<ciphertext+tag>` token.
 */
export async function encryptWebhookUrl(
  plainUrl: string,
  passphrase: string = getPassphrase()
): Promise<string> {
  const trimmed = plainUrl.trim();
  if (!trimmed) {
    throw new Error('Webhook URL cannot be empty.');
  }
  if (!crypto?.subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is unavailable in this environment.');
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

/**
 * Decrypts a `v1.<salt>.<iv>.<ciphertext+tag>` payload back to a webhook URL.
 * Returns null if empty, malformed, or decryption fails (e.g., placeholder token).
 */
export async function decryptWebhookUrl(
  encryptedPayload: string,
  passphrase: string = getPassphrase()
): Promise<string | null> {
  const trimmed = encryptedPayload.trim();
  if (!trimmed) return null;
  if (!crypto?.subtle) return null;

  const parts = trimmed.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    return null;
  }

  try {
    const salt = base64ToBytes(parts[1]);
    const iv = base64ToBytes(parts[2]);
    const ciphertext = base64ToBytes(parts[3]);
    if (salt.length === 0 || iv.length === 0 || ciphertext.length < 16) {
      return null;
    }

    const key = await deriveAesKey(passphrase, salt);
    const plainBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      ciphertext as unknown as BufferSource
    );

    const decoded = new TextDecoder().decode(plainBuffer).trim();
    if (!decoded || (!decoded.startsWith('https://') && !decoded.startsWith('http://'))) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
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
    if (env?.VITE_ENCRYPTED_WEBHOOK_URL && env.VITE_ENCRYPTED_WEBHOOK_URL.trim()) {
      return env.VITE_ENCRYPTED_WEBHOOK_URL.trim();
    }
  }

  return DEFAULT_ENCRYPTED_WEBHOOK_PAYLOAD;
}
