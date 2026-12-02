export type ThemeMode = 'light' | 'dark';

export type TransportKind = 'webrtc' | 'lan-ws' | 'broadcast' | 'bluetooth';

export type DeliveryStatus = 'sending' | 'queued' | 'sent' | 'delivered' | 'failed';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected';

export interface UserProfile {
  id: 'local-user';
  peerId: string;
  displayName: string;
  theme: ThemeMode;
  publicKeyB64: string;
  privateKeyJwk?: JsonWebKey;
  soundEnabled?: boolean;
  notificationsEnabled?: boolean;
  createdAt: number;
}

export interface PeerInfo {
  peerId: string;
  name: string;
  publicKey: string;
  deviceHint: string;
  source: 'lan' | 'broadcast' | 'manual' | 'bluetooth';
  connectionState: ConnectionState;
  lanPresence?: 'online' | 'away';
  transport?: TransportKind;
  lastSeen: number;
}

export interface Conversation {
  id: string;
  type: 'direct' | 'room';
  peerId: string;
  title: string;
  peerPublicKey: string;
  safetyCode: string;
  transport: TransportKind;
  lastMessageText: string;
  lastMessageAt: number;
  unreadCount: number;
  roomCode?: string;
  isPrivateRoom?: boolean;
}

export interface ActivePrivateRoom {
  roomCode: string;
  title: string;
  roomToken: string;
  createdAt: number;
}

export interface MediaAttachment {
  kind: 'image' | 'video';
  fileName: string;
  mimeType: string;
  size: number;
  blob: Blob;
  width?: number;
  height?: number;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  status: DeliveryStatus;
  isOwn: boolean;
  encrypted: boolean;
  transport: TransportKind;
  media?: MediaAttachment;
}

export interface BluetoothDeviceSummary {
  id: string;
  name: string;
  connected: boolean;
  hasUartService: boolean;
  note: string;
}
