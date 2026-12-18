import crypto from 'node:crypto';

/**
 * Encrypts a webhook URL using AES-256-GCM with a PBKDF2-SHA256 derived key
 * so the raw URL does not appear in plain text inside source or client bundles.
 *
 * SECURITY CAVEAT:
 * Client-side encryption/obfuscation only raises the bar against casual
 * inspection. Because the passphrase and decryption logic ship in the browser
 * bundle, any determined user or attacker can extract the decrypted URL at
 * runtime. For genuine secret protection, send feedback through a server-side
 * proxy endpoint instead of a direct browser webhook.
 *
 * Usage:
 *   WEBHOOK_URL="https://example.com/webhook" WEBHOOK_PASSPHRASE="my-passphrase" node scripts/encrypt-webhook.mjs
 *   or:
 *   node scripts/encrypt-webhook.mjs "https://example.com/webhook" "my-passphrase"
 */

const webhookUrl = process.env.WEBHOOK_URL || process.argv[2] || '';
const passphrase =
  process.env.WEBHOOK_PASSPHRASE ||
  process.argv[3] ||
  'vertex-client-webhook-key-v1';

if (!webhookUrl) {
  console.error('Provide a webhook URL via WEBHOOK_URL env var or first CLI argument.');
  process.exit(1);
}

const salt = crypto.randomBytes(16);
const iv = crypto.randomBytes(12);
const iterations = 100_000;

const key = crypto.pbkdf2Sync(passphrase, salt, iterations, 32, 'sha256');
const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
const ciphertext = Buffer.concat([cipher.update(webhookUrl, 'utf8'), cipher.final()]);
const tag = cipher.getAuthTag();

// Format: v1.<salt_b64>.<iv_b64>.<ciphertext+tag_b64>
const payload = [
  'v1',
  salt.toString('base64'),
  iv.toString('base64'),
  Buffer.concat([ciphertext, tag]).toString('base64'),
].join('.');

console.log(payload);
