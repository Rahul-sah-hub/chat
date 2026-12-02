import { deflate, inflate } from 'pako';

export interface PairingSignalPacket {
  v: 1;
  kind: 'offer' | 'answer';
  peerId: string;
  name: string;
  publicKey: string;
  sdp: string;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodePairingPacket(packet: PairingSignalPacket): string {
  const json = JSON.stringify(packet);
  const compressed = deflate(json, { level: 9 });
  return `NC1:${toBase64Url(compressed)}`;
}

export function decodePairingPacket(rawCode: string): PairingSignalPacket {
  const trimmed = rawCode.trim();
  if (!trimmed.startsWith('NC1:')) {
    throw new Error('Invalid pairing code. Expected a NearChat NC1 code.');
  }
  const payload = trimmed.slice(4);
  const bytes = fromBase64Url(payload);
  const inflated = inflate(bytes);
  const json = new TextDecoder().decode(inflated);
  const parsed = JSON.parse(json) as PairingSignalPacket;
  if (
    parsed.v !== 1 ||
    (parsed.kind !== 'offer' && parsed.kind !== 'answer') ||
    typeof parsed.peerId !== 'string' ||
    typeof parsed.name !== 'string' ||
    typeof parsed.sdp !== 'string'
  ) {
    throw new Error('Corrupted or incomplete pairing code.');
  }
  return parsed;
}
