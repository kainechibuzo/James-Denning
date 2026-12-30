#!/usr/bin/env node
// Generate JD_SECRETS_JSON bundle with random secrets.
// Output: JSON object to stdout — do not commit to git.
import { randomBytes } from 'crypto';

function randomSecret(minLength = 32) {
  return randomBytes(Math.ceil(minLength / 2)).toString('hex').slice(0, minLength);
}

function base64Secret(bytes = 32) {
  return randomBytes(bytes).toString('base64');
}

const bundle = {
  JD_WORKER_SECRET: randomSecret(48),
  JD_BUSINESS_MONITOR_WORKER_SECRET: randomSecret(48),
  JD_DOCUMENT_WORKER_SECRET: randomSecret(48),
  JD_BUSINESS_OPS_WORKER_SECRET: randomSecret(48),
  JD_OAUTH_ENCRYPTION_KEY: base64Secret(32),
};

console.log(JSON.stringify(bundle, null, 2));
