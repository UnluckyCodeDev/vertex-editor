import crypto from 'node:crypto';

const webhookUrl = process.env.WEBHOOK_URL || process.argv[2] || '';
const passphrase =
  process.env.WEBHOOK_PASSPHRASE ||
  process.argv[3] ||
  'vertex-client-webhook-key-v1';

if (!webhookUrl) {
  console.error(
    'Usage: node scripts/encrypt-webhook.mjs "<webhook-url>" "<passphrase>"'
  );
  process.exit(1);
}

const salt = crypto.randomBytes(16);
const iv = crypto.randomBytes(12);
const iterations = 100_000;

const key = crypto.pbkdf2Sync(passphrase, salt, iterations, 32, 'sha256');
const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
const ciphertext = Buffer.concat([
  cipher.update(webhookUrl, 'utf8'),
  cipher.final(),
]);
const tag = cipher.getAuthTag();

const payload = [
  'v1',
  salt.toString('base64'),
  iv.toString('base64'),
  Buffer.concat([ciphertext, tag]).toString('base64'),
].join('.');

console.log(payload);