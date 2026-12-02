export interface IdentityKeyBundle {
  publicKeyB64: string;
  privateKeyJwk?: JsonWebKey;
  privateKey?: CryptoKey;
  supportsSubtleCrypto: boolean;
}

export interface EncryptedEnvelope {
  iv: string;
  ct: string;
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function generateSafeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function isSubtleCryptoAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.crypto !== 'undefined' && Boolean(window.crypto.subtle);
}

export async function generateIdentityKeys(): Promise<IdentityKeyBundle> {
  if (!isSubtleCryptoAvailable()) {
    return {
      publicKeyB64: `dtls-${generateSafeId().slice(0, 16)}`,
      supportsSubtleCrypto: false,
    };
  }

  const keyPair = await window.crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey'],
  );

  const rawPublic = await window.crypto.subtle.exportKey('raw', keyPair.publicKey);
  const privateKeyJwk = await window.crypto.subtle.exportKey('jwk', keyPair.privateKey);

  return {
    publicKeyB64: bytesToBase64(new Uint8Array(rawPublic)),
    privateKeyJwk,
    privateKey: keyPair.privateKey,
    supportsSubtleCrypto: true,
  };
}

export async function importPrivateKey(jwk?: JsonWebKey): Promise<CryptoKey | null> {
  if (!jwk || !isSubtleCryptoAvailable()) return null;
  try {
    return await window.crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveKey'],
    );
  } catch {
    return null;
  }
}

export async function deriveSharedAesKey(
  localPrivateKey: CryptoKey | null | undefined,
  remotePublicKeyB64: string,
): Promise<CryptoKey | null> {
  if (!localPrivateKey || !remotePublicKeyB64 || remotePublicKeyB64.startsWith('dtls-') || !isSubtleCryptoAvailable()) {
    return null;
  }

  try {
    const rawBytes = base64ToBytes(remotePublicKeyB64);
    const remoteKey = await window.crypto.subtle.importKey(
      'raw',
      rawBytes.buffer as ArrayBuffer,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    );

    return await window.crypto.subtle.deriveKey(
      { name: 'ECDH', public: remoteKey },
      localPrivateKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } catch {
    return null;
  }
}

export async function deriveRoomAesKey(
  roomCode: string,
  password: string,
): Promise<CryptoKey | null> {
  if (!roomCode || !password || !isSubtleCryptoAvailable()) {
    return null;
  }
  try {
    const enc = new TextEncoder();
    const baseKey = await window.crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      'PBKDF2',
      false,
      ['deriveKey'],
    );
    return await window.crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: enc.encode(`nearchat-room:${roomCode.toUpperCase()}`),
        iterations: 100000,
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } catch {
    return null;
  }
}

export async function encryptMessageText(
  aesKey: CryptoKey | null,
  plaintext: string,
): Promise<{ encrypted: boolean; payload: EncryptedEnvelope | string }> {
  if (!aesKey || !isSubtleCryptoAvailable()) {
    return { encrypted: false, payload: plaintext };
  }

  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    encoded,
  );

  return {
    encrypted: true,
    payload: {
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(cipherBuffer)),
    },
  };
}

export async function decryptMessageText(
  aesKey: CryptoKey | null,
  encrypted: boolean,
  payload: EncryptedEnvelope | string,
): Promise<string> {
  if (!encrypted || typeof payload === 'string') {
    return typeof payload === 'string' ? payload : '[Unsupported message payload]';
  }
  if (!aesKey || !isSubtleCryptoAvailable()) {
    return '[Encrypted message — key mismatch]';
  }

  try {
    const iv = base64ToBytes(payload.iv);
    const ct = base64ToBytes(payload.ct);
    const plainBuffer = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
      aesKey,
      ct.buffer as ArrayBuffer,
    );
    return new TextDecoder().decode(plainBuffer);
  } catch {
    return '[Unable to decrypt message]';
  }
}

export async function encryptBinaryData(
  aesKey: CryptoKey | null,
  plainBytes: Uint8Array,
): Promise<{ encrypted: boolean; iv?: string; bytes: Uint8Array }> {
  if (!aesKey || !isSubtleCryptoAvailable()) {
    return { encrypted: false, bytes: plainBytes };
  }

  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const cipherBuffer = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    plainBytes.buffer as ArrayBuffer,
  );

  return {
    encrypted: true,
    iv: bytesToBase64(iv),
    bytes: new Uint8Array(cipherBuffer),
  };
}

export async function decryptBinaryData(
  aesKey: CryptoKey | null,
  encrypted: boolean,
  ivB64: string | undefined,
  bytes: Uint8Array,
): Promise<Uint8Array> {
  if (!encrypted) {
    return bytes;
  }
  if (!aesKey || !ivB64 || !isSubtleCryptoAvailable()) {
    throw new Error('Missing key or IV to decrypt media attachment.');
  }

  const iv = base64ToBytes(ivB64);
  const plainBuffer = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    aesKey,
    bytes.buffer as ArrayBuffer,
  );
  return new Uint8Array(plainBuffer);
}

export function computeSafetyCode(keyA: string, keyB: string): string {
  if (!keyA || !keyB) return 'DTLS-ONLY';
  const sorted = [keyA, keyB].sort().join(':');
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < sorted.length; i++) {
    const ch = sorted.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ ch, 0x85ebca6b);
  }
  const part1 = ((h1 >>> 0) % 10000).toString().padStart(4, '0');
  const part2 = ((h2 >>> 0) % 10000).toString().padStart(4, '0');
  return `${part1} ${part2}`;
}
