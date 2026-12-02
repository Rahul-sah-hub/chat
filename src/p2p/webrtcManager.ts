import {
  base64ToBytes,
  bytesToBase64,
  computeSafetyCode,
  decryptBinaryData,
  decryptMessageText,
  deriveSharedAesKey,
  encryptBinaryData,
  encryptMessageText,
  generateSafeId,
  type EncryptedEnvelope,
} from '../crypto/e2ee';
import { decodePairingPacket, encodePairingPacket, type PairingSignalPacket } from './codec';
import type { LocalDiscoveryService } from '../discovery/lanDiscovery';
import type { ConnectionState, MediaAttachment, TransportKind } from '../types/chat';

const MEDIA_CHUNK_SIZE = 32 * 1024; // 32 KB: safe under iOS Safari & Android Chrome WebRTC SCTP limits
const MAX_BUFFERED_AMOUNT = 256 * 1024; // 256 KB DataChannel backpressure ceiling

export interface ChatWireMessage {
  kind: 'chat' | 'ack';
  id: string;
  senderId: string;
  senderName: string;
  timestamp: number;
  encrypted: boolean;
  payload: EncryptedEnvelope | string;
}

export interface MediaStartWireMessage {
  kind: 'media-start';
  id: string;
  transferId: string;
  senderId: string;
  senderName: string;
  senderPublicKey?: string;
  timestamp: number;
  caption: string;
  mediaKind: 'image' | 'video';
  fileName: string;
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
  totalChunks: number;
  encrypted: boolean;
  iv?: string;
}

export interface MediaChunkWireMessage {
  kind: 'media-chunk';
  transferId: string;
  index: number;
  dataB64: string;
}

export interface MediaEndWireMessage {
  kind: 'media-end';
  transferId: string;
  id: string;
}

export type AnyWireMessage =
  | ChatWireMessage
  | MediaStartWireMessage
  | MediaChunkWireMessage
  | MediaEndWireMessage;

export interface IncomingDecryptedMessage {
  id: string;
  peerId: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  encrypted: boolean;
  transport: TransportKind;
  peerPublicKey: string;
  safetyCode: string;
  media?: MediaAttachment;
  conversationId?: string;
  conversationTitle?: string;
  conversationType?: 'direct' | 'room';
}

interface PeerSession {
  peerId: string;
  name: string;
  publicKey: string;
  pc: RTCPeerConnection | null;
  dc: RTCDataChannel | null;
  state: ConnectionState;
  aesKey: CryptoKey | null;
  pendingIce: RTCIceCandidateInit[];
}

interface IncomingTransferBuffer {
  meta: MediaStartWireMessage;
  fromPeerId: string;
  transport: TransportKind;
  chunks: Array<Uint8Array | undefined>;
  receivedCount: number;
  conversationId?: string;
  conversationTitle?: string;
  conversationType?: 'direct' | 'room';
  roomAesKey?: CryptoKey | null;
}

export class PeerConnectionManager {
  private sessions = new Map<string, PeerSession>();
  private incomingTransfers = new Map<string, IncomingTransferBuffer>();
  private selfPeerId: string;
  private selfName: string;
  private selfPublicKey: string;
  private selfPrivateKey: CryptoKey | null;
  private discovery: LocalDiscoveryService;

  public onPeerStateChanged: (
    peerId: string,
    state: ConnectionState,
    transport: TransportKind,
    meta?: { name?: string; publicKey?: string; safetyCode?: string },
  ) => void = () => {};
  public onMessageReceived: (msg: IncomingDecryptedMessage) => void = () => {};
  public onAckReceived: (peerId: string, messageId: string) => void = () => {};
  public onTransferProgress: (messageId: string, percent: number) => void = () => {};

  constructor(
    selfPeerId: string,
    selfName: string,
    selfPublicKey: string,
    selfPrivateKey: CryptoKey | null,
    discovery: LocalDiscoveryService,
  ) {
    this.selfPeerId = selfPeerId;
    this.selfName = selfName;
    this.selfPublicKey = selfPublicKey;
    this.selfPrivateKey = selfPrivateKey;
    this.discovery = discovery;
  }

  public updateSelf(name: string, publicKey: string, privateKey: CryptoKey | null) {
    this.selfName = name;
    this.selfPublicKey = publicKey;
    this.selfPrivateKey = privateKey;
  }

  public getPeerState(peerId: string): ConnectionState {
    return this.sessions.get(peerId)?.state ?? 'disconnected';
  }

  public isWebRtcOpen(peerId: string): boolean {
    const session = this.sessions.get(peerId);
    return Boolean(session?.dc && session.dc.readyState === 'open');
  }

  private async getOrCreateSession(
    peerId: string,
    name: string,
    publicKey: string,
  ): Promise<PeerSession> {
    let session = this.sessions.get(peerId);
    if (!session) {
      session = {
        peerId,
        name,
        publicKey,
        pc: null,
        dc: null,
        state: 'disconnected',
        aesKey: await deriveSharedAesKey(this.selfPrivateKey, publicKey),
        pendingIce: [],
      };
      this.sessions.set(peerId, session);
    } else {
      if (name) session.name = name;
      if (publicKey && publicKey !== session.publicKey) {
        session.publicKey = publicKey;
        session.aesKey = await deriveSharedAesKey(this.selfPrivateKey, publicKey);
      }
    }
    return session;
  }

  private createPeerConnection(session: PeerSession, useLanSignaling: boolean): RTCPeerConnection {
    if (session.pc) {
      session.pc.close();
    }

    const allowStun = typeof navigator !== 'undefined' && navigator.onLine;
    const pc = new RTCPeerConnection({
      iceServers: allowStun
        ? [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
          ]
        : [],
    });
    session.pc = pc;
    session.state = 'connecting';
    this.onPeerStateChanged(session.peerId, 'connecting', 'webrtc', {
      name: session.name,
      publicKey: session.publicKey,
      safetyCode: computeSafetyCode(this.selfPublicKey, session.publicKey),
    });

    if (useLanSignaling) {
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          this.discovery.sendSignal(session.peerId, {
            kind: 'ice',
            candidate: event.candidate.toJSON(),
            name: this.selfName,
            publicKey: this.selfPublicKey,
          });
        }
      };
    }

    pc.onconnectionstatechange = () => {
      if (
        pc.connectionState === 'failed' ||
        pc.connectionState === 'closed' ||
        pc.connectionState === 'disconnected'
      ) {
        if (session.dc?.readyState !== 'open') {
          session.state = 'disconnected';
          this.onPeerStateChanged(session.peerId, 'disconnected', 'webrtc');
        }
      }
    };

    pc.ondatachannel = (event) => {
      this.attachDataChannel(session, event.channel);
    };

    return pc;
  }

  private attachDataChannel(session: PeerSession, dc: RTCDataChannel) {
    session.dc = dc;
    dc.bufferedAmountLowThreshold = 64 * 1024;

    dc.onopen = () => {
      session.state = 'connected';
      this.onPeerStateChanged(session.peerId, 'connected', 'webrtc', {
        name: session.name,
        publicKey: session.publicKey,
        safetyCode: computeSafetyCode(this.selfPublicKey, session.publicKey),
      });
    };

    dc.onclose = () => {
      session.state = 'disconnected';
      this.onPeerStateChanged(session.peerId, 'disconnected', 'webrtc');
    };

    dc.onmessage = async (event) => {
      try {
        const packet = JSON.parse(event.data as string) as AnyWireMessage;
        await this.handleWirePacket(session.peerId, session.name, session.publicKey, packet, 'webrtc');
      } catch {
        // Ignore malformed packet
      }
    };
  }

  public async connectViaLan(peerId: string, name: string, publicKey: string): Promise<void> {
    const session = await this.getOrCreateSession(peerId, name, publicKey);
    const pc = this.createPeerConnection(session, true);
    const dc = pc.createDataChannel('nearchat', { ordered: true });
    this.attachDataChannel(session, dc);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    this.discovery.sendSignal(peerId, {
      kind: 'offer',
      sdp: offer,
      name: this.selfName,
      publicKey: this.selfPublicKey,
    });
  }

  public async handleLanSignal(fromPeerId: string, rawPayload: unknown): Promise<void> {
    const payload = rawPayload as {
      kind?: string;
      sdp?: RTCSessionDescriptionInit;
      candidate?: RTCIceCandidateInit;
      name?: string;
      publicKey?: string;
    };
    if (!payload || !payload.kind) return;

    const session = await this.getOrCreateSession(
      fromPeerId,
      payload.name || 'Nearby Peer',
      payload.publicKey || '',
    );

    if (payload.kind === 'offer' && payload.sdp) {
      const pc = this.createPeerConnection(session, true);
      await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      for (const ice of session.pendingIce) {
        await pc.addIceCandidate(new RTCIceCandidate(ice));
      }
      session.pendingIce = [];

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.discovery.sendSignal(fromPeerId, {
        kind: 'answer',
        sdp: answer,
        name: this.selfName,
        publicKey: this.selfPublicKey,
      });
    } else if (payload.kind === 'answer' && payload.sdp && session.pc) {
      await session.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      for (const ice of session.pendingIce) {
        await session.pc.addIceCandidate(new RTCIceCandidate(ice));
      }
      session.pendingIce = [];
    } else if (payload.kind === 'ice' && payload.candidate) {
      if (session.pc && session.pc.remoteDescription) {
        await session.pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
      } else {
        session.pendingIce.push(payload.candidate);
      }
    }
  }

  public async createManualOfferCode(manualSessionId: string): Promise<string> {
    const session = await this.getOrCreateSession(manualSessionId, 'Peer', '');
    const pc = this.createPeerConnection(session, false);
    const dc = pc.createDataChannel('nearchat', { ordered: true });
    this.attachDataChannel(session, dc);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceGathering(pc);

    const packet: PairingSignalPacket = {
      v: 1,
      kind: 'offer',
      peerId: this.selfPeerId,
      name: this.selfName,
      publicKey: this.selfPublicKey,
      sdp: pc.localDescription?.sdp || offer.sdp || '',
    };

    return encodePairingPacket(packet);
  }

  public async acceptManualOfferCode(offerCode: string): Promise<{
    answerCode: string;
    peerId: string;
    peerName: string;
    peerPublicKey: string;
    safetyCode: string;
  }> {
    const offerPacket = decodePairingPacket(offerCode);
    if (offerPacket.kind !== 'offer') {
      throw new Error('Expected an Invite (Offer) code, but received an Answer code.');
    }

    const session = await this.getOrCreateSession(
      offerPacket.peerId,
      offerPacket.name,
      offerPacket.publicKey,
    );
    const pc = this.createPeerConnection(session, false);

    await pc.setRemoteDescription({ type: 'offer', sdp: offerPacket.sdp });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitForIceGathering(pc);

    const answerPacket: PairingSignalPacket = {
      v: 1,
      kind: 'answer',
      peerId: this.selfPeerId,
      name: this.selfName,
      publicKey: this.selfPublicKey,
      sdp: pc.localDescription?.sdp || answer.sdp || '',
    };

    return {
      answerCode: encodePairingPacket(answerPacket),
      peerId: offerPacket.peerId,
      peerName: offerPacket.name,
      peerPublicKey: offerPacket.publicKey,
      safetyCode: computeSafetyCode(this.selfPublicKey, offerPacket.publicKey),
    };
  }

  public async completeManualAnswerCode(
    tempSessionId: string,
    answerCode: string,
  ): Promise<{
    peerId: string;
    peerName: string;
    peerPublicKey: string;
    safetyCode: string;
  }> {
    const answerPacket = decodePairingPacket(answerCode);
    if (answerPacket.kind !== 'answer') {
      throw new Error('Expected a Response (Answer) code.');
    }

    const existing = this.sessions.get(tempSessionId);
    if (!existing || !existing.pc) {
      throw new Error('No pending pairing invite found. Generate a fresh invite first.');
    }

    this.sessions.delete(tempSessionId);
    existing.peerId = answerPacket.peerId;
    existing.name = answerPacket.name;
    existing.publicKey = answerPacket.publicKey;
    existing.aesKey = await deriveSharedAesKey(this.selfPrivateKey, answerPacket.publicKey);
    this.sessions.set(answerPacket.peerId, existing);

    await existing.pc.setRemoteDescription({ type: 'answer', sdp: answerPacket.sdp });

    return {
      peerId: answerPacket.peerId,
      peerName: answerPacket.name,
      peerPublicKey: answerPacket.publicKey,
      safetyCode: computeSafetyCode(this.selfPublicKey, answerPacket.publicKey),
    };
  }

  public async sendDirectMessage(
    peerId: string,
    peerName: string,
    peerPublicKey: string,
    messageId: string,
    text: string,
    preferredSource?: 'lan' | 'broadcast' | 'manual' | 'bluetooth',
  ): Promise<{ transport: TransportKind; encrypted: boolean; sent: boolean }> {
    const session = await this.getOrCreateSession(peerId, peerName, peerPublicKey);
    const { encrypted, payload } = await encryptMessageText(session.aesKey, text);

    const wirePacket: ChatWireMessage = {
      kind: 'chat',
      id: messageId,
      senderId: this.selfPeerId,
      senderName: this.selfName,
      timestamp: Date.now(),
      encrypted,
      payload,
    };

    if (session.dc && session.dc.readyState === 'open') {
      session.dc.send(JSON.stringify(wirePacket));
      return { transport: 'webrtc', encrypted, sent: true };
    }

    if (preferredSource === 'broadcast') {
      this.discovery.sendBroadcastChat(peerId, wirePacket);
      return { transport: 'broadcast', encrypted, sent: true };
    }

    if (this.discovery.isLanConnected()) {
      const relayed = this.discovery.sendLanRelay(peerId, {
        ...wirePacket,
        senderPublicKey: this.selfPublicKey,
      });
      if (relayed) {
        return { transport: 'lan-ws', encrypted, sent: true };
      }
    }

    return { transport: 'webrtc', encrypted, sent: false };
  }

  public async sendMediaAttachment(options: {
    peerId: string;
    peerName: string;
    peerPublicKey: string;
    messageId: string;
    caption: string;
    media: MediaAttachment;
    isRoom?: boolean;
    roomId?: string;
    roomAesKey?: CryptoKey | null;
    preferredSource?: 'lan' | 'broadcast' | 'manual' | 'bluetooth';
  }): Promise<{ transport: TransportKind; encrypted: boolean; sent: boolean }> {
    const {
      peerId,
      peerName,
      peerPublicKey,
      messageId,
      caption,
      media,
      isRoom,
      roomId,
      roomAesKey,
      preferredSource,
    } = options;

    const rawBuffer = await media.blob.arrayBuffer();
    const rawBytes = new Uint8Array(rawBuffer);

    let transport: TransportKind = 'webrtc';
    let session: PeerSession | null = null;

    if (isRoom) {
      if (!this.discovery.isLanConnected()) {
        return { transport: 'lan-ws', encrypted: false, sent: false };
      }
      transport = 'lan-ws';
    } else {
      session = await this.getOrCreateSession(peerId, peerName, peerPublicKey);
      if (session.dc && session.dc.readyState === 'open') {
        transport = 'webrtc';
      } else if (preferredSource === 'broadcast') {
        transport = 'broadcast';
      } else if (this.discovery.isLanConnected()) {
        transport = 'lan-ws';
      } else {
        return { transport: 'webrtc', encrypted: false, sent: false };
      }
    }

    const encResult = isRoom
      ? roomAesKey
        ? await encryptBinaryData(roomAesKey, rawBytes)
        : { encrypted: false, iv: undefined, bytes: rawBytes }
      : await encryptBinaryData(session?.aesKey ?? null, rawBytes);

    const payloadBytes = encResult.bytes;
    const totalChunks = Math.max(1, Math.ceil(payloadBytes.length / MEDIA_CHUNK_SIZE));
    const transferId = generateSafeId();

    const startPacket: MediaStartWireMessage = {
      kind: 'media-start',
      id: messageId,
      transferId,
      senderId: this.selfPeerId,
      senderName: this.selfName,
      senderPublicKey: this.selfPublicKey,
      timestamp: Date.now(),
      caption,
      mediaKind: media.kind,
      fileName: media.fileName,
      mimeType: media.mimeType,
      size: media.size,
      width: media.width,
      height: media.height,
      totalChunks,
      encrypted: encResult.encrypted,
      iv: encResult.iv,
    };

    const sendFrame = async (packet: AnyWireMessage) => {
      if (isRoom && roomId) {
        this.discovery.sendRoomBroadcast(roomId, packet);
        return;
      }
      if (transport === 'webrtc' && session?.dc) {
        if (session.dc.readyState !== 'open') {
          throw new Error('DataChannel closed during transfer');
        }
        if (session.dc.bufferedAmount > MAX_BUFFERED_AMOUNT) {
          await waitForDataChannelDrain(session.dc);
        }
        session.dc.send(JSON.stringify(packet));
      } else if (transport === 'broadcast') {
        this.discovery.sendBroadcastChat(peerId, packet);
      } else {
        this.discovery.sendLanRelay(peerId, packet);
      }
    };

    try {
      this.onTransferProgress(messageId, 1);
      await sendFrame(startPacket);

      for (let i = 0; i < totalChunks; i++) {
        const start = i * MEDIA_CHUNK_SIZE;
        const end = Math.min(payloadBytes.length, start + MEDIA_CHUNK_SIZE);
        const slice = payloadBytes.subarray(start, end);
        await sendFrame({
          kind: 'media-chunk',
          transferId,
          index: i,
          dataB64: bytesToBase64(slice),
        });

        const pct = Math.min(99, Math.round(((i + 1) / totalChunks) * 100));
        this.onTransferProgress(messageId, pct);

        // Yield occasionally so UI remains responsive on mobile during multi-MB video sends
        if (i % 8 === 7) {
          await new Promise((r) => window.setTimeout(r, 0));
        }
      }

      await sendFrame({
        kind: 'media-end',
        transferId,
        id: messageId,
      });

      this.onTransferProgress(messageId, 100);
      return { transport, encrypted: encResult.encrypted, sent: true };
    } catch {
      return { transport, encrypted: encResult.encrypted, sent: false };
    }
  }

  public async handleIncomingRelay(
    fromPeerId: string,
    rawPayload: unknown,
    transport: TransportKind,
    fallbackName = 'Nearby Peer',
    fallbackPublicKey = '',
    roomMeta?: { conversationId: string; conversationTitle: string; roomAesKey?: CryptoKey | null },
  ): Promise<void> {
    const packet = rawPayload as AnyWireMessage & { senderPublicKey?: string };
    if (!packet || !packet.kind) return;

    const pubKey = packet.senderPublicKey || fallbackPublicKey;
    const senderName =
      'senderName' in packet && packet.senderName ? packet.senderName : fallbackName;
    const session = await this.getOrCreateSession(fromPeerId, senderName, pubKey);
    await this.handleWirePacket(fromPeerId, session.name, session.publicKey, packet, transport, roomMeta);
  }

  private async handleWirePacket(
    fromPeerId: string,
    peerName: string,
    peerPublicKey: string,
    packet: AnyWireMessage,
    transport: TransportKind,
    roomMeta?: { conversationId: string; conversationTitle: string; roomAesKey?: CryptoKey | null },
  ) {
    if (packet.kind === 'ack') {
      this.onAckReceived(fromPeerId, packet.id);
      return;
    }

    if (packet.kind === 'media-start') {
      this.incomingTransfers.set(packet.transferId, {
        meta: packet,
        fromPeerId,
        transport,
        chunks: new Array<Uint8Array | undefined>(packet.totalChunks),
        receivedCount: 0,
        conversationId: roomMeta?.conversationId,
        conversationTitle: roomMeta?.conversationTitle,
        conversationType: roomMeta ? 'room' : 'direct',
        roomAesKey: roomMeta?.roomAesKey,
      });
      return;
    }

    if (packet.kind === 'media-chunk') {
      const buf = this.incomingTransfers.get(packet.transferId);
      if (!buf) return;
      if (packet.index >= 0 && packet.index < buf.chunks.length && !buf.chunks[packet.index]) {
        buf.chunks[packet.index] = base64ToBytes(packet.dataB64);
        buf.receivedCount += 1;
      }
      return;
    }

    if (packet.kind === 'media-end') {
      const buf = this.incomingTransfers.get(packet.transferId);
      if (!buf) return;
      this.incomingTransfers.delete(packet.transferId);

      // Verify all chunks arrived
      let totalLength = 0;
      for (let i = 0; i < buf.chunks.length; i++) {
        const chunk = buf.chunks[i];
        if (!chunk) return;
        totalLength += chunk.length;
      }

      const combined = new Uint8Array(totalLength);
      let offset = 0;
      for (let i = 0; i < buf.chunks.length; i++) {
        const chunk = buf.chunks[i]!;
        combined.set(chunk, offset);
        offset += chunk.length;
      }

      const meta = buf.meta;
      const pubKey = meta.senderPublicKey || peerPublicKey;
      const session = await this.getOrCreateSession(
        buf.fromPeerId,
        meta.senderName || peerName,
        pubKey,
      );

      let plainBytes: Uint8Array = combined;
      if (meta.encrypted) {
        try {
          plainBytes = await decryptBinaryData(
            buf.roomAesKey ?? session.aesKey,
            true,
            meta.iv,
            combined,
          );
        } catch {
          return;
        }
      }

      const blob = new Blob([plainBytes.buffer as ArrayBuffer], { type: meta.mimeType });
      const safetyCode = buf.conversationType === 'room'
        ? ''
        : computeSafetyCode(this.selfPublicKey, session.publicKey);

      this.onMessageReceived({
        id: meta.id,
        peerId: buf.fromPeerId,
        senderId: meta.senderId,
        senderName: meta.senderName || session.name,
        text: meta.caption || '',
        timestamp: meta.timestamp,
        encrypted: meta.encrypted,
        transport: buf.transport,
        peerPublicKey: session.publicKey,
        safetyCode,
        conversationId: buf.conversationId,
        conversationTitle: buf.conversationTitle,
        conversationType: buf.conversationType,
        media: {
          kind: meta.mediaKind,
          fileName: meta.fileName,
          mimeType: meta.mimeType,
          size: blob.size,
          blob,
          width: meta.width,
          height: meta.height,
        },
      });

      this.sendAckPacket(session, buf.fromPeerId, meta.id, buf.transport);
      return;
    }

    // Standard text chat message
    const session = await this.getOrCreateSession(
      fromPeerId,
      packet.senderName || peerName,
      peerPublicKey,
    );
    const plaintext = await decryptMessageText(session.aesKey, packet.encrypted, packet.payload);
    const safetyCode = computeSafetyCode(this.selfPublicKey, session.publicKey);

    this.onMessageReceived({
      id: packet.id,
      peerId: fromPeerId,
      senderId: packet.senderId,
      senderName: packet.senderName || session.name,
      text: plaintext,
      timestamp: packet.timestamp,
      encrypted: packet.encrypted,
      transport,
      peerPublicKey: session.publicKey,
      safetyCode,
    });

    this.sendAckPacket(session, fromPeerId, packet.id, transport);
  }

  private sendAckPacket(
    session: PeerSession,
    fromPeerId: string,
    messageId: string,
    transport: TransportKind,
  ) {
    const ackPacket: ChatWireMessage = {
      kind: 'ack',
      id: messageId,
      senderId: this.selfPeerId,
      senderName: this.selfName,
      timestamp: Date.now(),
      encrypted: false,
      payload: '',
    };

    if (transport === 'webrtc' && session.dc && session.dc.readyState === 'open') {
      session.dc.send(JSON.stringify(ackPacket));
    } else if (transport === 'broadcast') {
      this.discovery.sendBroadcastAck(fromPeerId, { id: messageId });
    } else if (transport === 'lan-ws') {
      this.discovery.sendLanAck(fromPeerId, { id: messageId });
    }
  }

  public disconnectPeer(peerId: string) {
    const session = this.sessions.get(peerId);
    if (session) {
      session.dc?.close();
      session.pc?.close();
      this.sessions.delete(peerId);
      this.onPeerStateChanged(peerId, 'disconnected', 'webrtc');
    }
  }
}

function waitForIceGathering(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') {
    return Promise.resolve();
  }
  const waitMs = typeof navigator !== 'undefined' && navigator.onLine ? 2500 : 1200;
  return new Promise((resolve) => {
    const timeout = window.setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onStateChange);
      resolve();
    }, waitMs);

    function onStateChange() {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timeout);
        pc.removeEventListener('icegatheringstatechange', onStateChange);
        resolve();
      }
    }

    pc.addEventListener('icegatheringstatechange', onStateChange);
  });
}

function waitForDataChannelDrain(dc: RTCDataChannel): Promise<void> {
  return new Promise((resolve) => {
    if (dc.bufferedAmount <= 64 * 1024 || dc.readyState !== 'open') {
      resolve();
      return;
    }
    const onLow = () => {
      cleanup();
      resolve();
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resolve();
    }, 500);

    function cleanup() {
      dc.removeEventListener('bufferedamountlow', onLow);
      window.clearTimeout(timer);
    }

    dc.addEventListener('bufferedamountlow', onLow);
  });
}
