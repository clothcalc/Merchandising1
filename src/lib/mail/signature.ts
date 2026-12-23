import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

/**
 * Pure-JavaScript SHA-256 helpers shared by webhook signature verification
 * (mail inbound and payment gateways). @noble/hashes runs unchanged on Node.js
 * and the Cloudflare Workers runtime, so no new dependency is required.
 */

export function sha256Hex(value: string): string {
  return bytesToHex(sha256(utf8ToBytes(value)));
}

export function hmacSha256Hex(secret: string, payload: string): string {
  return bytesToHex(hmac(sha256, utf8ToBytes(secret), utf8ToBytes(payload)));
}

export function hmacSha256Base64(secret: string, payload: string): string {
  const bytes = hmac(sha256, utf8ToBytes(secret), utf8ToBytes(payload));
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return Buffer.from(binary, 'binary').toString('base64');
}

export function safeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return mismatch === 0;
}
