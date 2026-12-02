import { useCallback, useEffect, useRef, useState } from 'react';
import {
  computeSafetyCode,
  decryptMessageText,
  deriveRoomAesKey,
  encryptMessageText,
  generateIdentityKeys,
  generateSafeId,
  importPrivateKey,
  type EncryptedEnvelope,
} from './crypto/e2ee';
import {
  getDeviceHint,
  LocalDiscoveryService,
} from './discovery/lanDiscovery';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { PeerConnectionManager } from './p2p/webrtcManager';
import {
  deleteConversation,
  deleteMessage,
  getConversations,
  getMessages,
  getProfile,
  getQueuedMessages,
  saveConversation,
  saveMessage,
  saveProfile,
  updateMessageStatus,
} from './storage/db';
import {
  getNotificationPermission,
  playReceivedSound,
  playSentSound,
  requestNotificationPermission,
  showIncomingNotification,
  unlockAudio,
} from './utils/notifications';
import type {
  ActivePrivateRoom,
  BluetoothDeviceSummary,
  ChatMessage,
  ConnectionState,
  Conversation,
  MediaAttachment,
  PeerInfo,
  ThemeMode,
  UserProfile,
} from './types/chat';
import { ChatListSidebar } from './components/ChatListSidebar';
import { ChatWindow } from './components/ChatWindow';
import { ConnectionGuideModal } from './components/ConnectionGuideModal';
import { PairingModal } from './components/PairingModal';
import { PrivateRoomModal, type PrivateRoomModalMode } from './components/PrivateRoomModal';
import { WelcomeScreen } from './components/WelcomeScreen';

const ROOM_ID = 'room:local-wifi';

function readInitialInviteRoomCode(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('room');
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase();
  return /^[A-Z0-9]{6,12}$/.test(cleaned) ? cleaned : null;
}

export default function App() {
  const isOnline = useOnlineStatus();

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  });

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [peerStates, setPeerStates] = useState<Record<string, ConnectionState>>({});
  const [lanConnected, setLanConnected] = useState(false);

  const [bluetoothDevices, setBluetoothDevices] = useState<BluetoothDeviceSummary[]>([]);
  const [bluetoothError, setBluetoothError] = useState<string | null>(null);
  const [transferProgress, setTransferProgress] = useState<Record<string, number>>({});
  const [keepAwake, setKeepAwake] = useState(false);
  const [notifPermission, setNotifPermission] = useState(() => getNotificationPermission());

  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(() =>
    readInitialInviteRoomCode(),
  );
  const [activePrivateRoom, setActivePrivateRoom] = useState<ActivePrivateRoom | null>(null);
  const [unlockedRooms, setUnlockedRooms] = useState<Record<string, ActivePrivateRoom>>({});
  const [privateRoomModal, setPrivateRoomModal] = useState<{
    open: boolean;
    mode: PrivateRoomModalMode;
    roomCode?: string;
  }>({ open: false, mode: 'create' });

  const [pairingOpen, setPairingOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const discoveryRef = useRef<LocalDiscoveryService | null>(null);
  const webrtcRef = useRef<PeerConnectionManager | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const activeConvRef = useRef<string | null>(null);
  const peersRef = useRef<PeerInfo[]>([]);
  const profileRef = useRef<UserProfile | null>(null);
  const unlockedRoomsRef = useRef<Record<string, ActivePrivateRoom>>({});
  const activePrivateRoomRef = useRef<ActivePrivateRoom | null>(null);
  const roomKeysRef = useRef<Map<string, CryptoKey>>(new Map());

  useEffect(() => {
    activeConvRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    peersRef.current = peers;
  }, [peers]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    unlockedRoomsRef.current = unlockedRooms;
  }, [unlockedRooms]);

  useEffect(() => {
    activePrivateRoomRef.current = activePrivateRoom;
  }, [activePrivateRoom]);

  // Apply Tailwind dark class to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const refreshConversations = useCallback(async () => {
    const list = await getConversations();
    setConversations(list);
  }, []);

  const refreshActiveMessages = useCallback(async (convId: string | null) => {
    if (!convId) {
      setMessages([]);
      return;
    }
    const items = await getMessages(convId);
    setMessages(items);
  }, []);

  // Load saved IndexedDB profile & chats on boot
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const savedProfile = await getProfile();
        const savedConversations = await getConversations();
        if (!active) return;

        if (savedProfile) {
          setProfile(savedProfile);
          setTheme(savedProfile.theme);
        }
        setConversations(savedConversations);
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  // Automatically open password prompt when user opens a private room invite link (?room=CODE)
  useEffect(() => {
    if (loading || !profile || !pendingInviteCode) return;
    setPrivateRoomModal({
      open: true,
      mode: 'join',
      roomCode: pendingInviteCode,
    });
    setPendingInviteCode(null);
    if (typeof window !== 'undefined' && window.location.search.includes('room=')) {
      const nextUrl = `${window.location.pathname}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, [loading, profile, pendingInviteCode]);

  // Load messages whenever active conversation changes
  useEffect(() => {
    refreshActiveMessages(activeConversationId);
    if (activeConversationId) {
      getConversations().then(async (list) => {
        const current = list.find((c) => c.id === activeConversationId);
        if (current && current.unreadCount > 0) {
          await saveConversation({ ...current, unreadCount: 0 });
          refreshConversations();
        }
      });
    }
  }, [activeConversationId, refreshActiveMessages, refreshConversations]);

  // Manage optional Screen Wake Lock so mobile stays awake while chatting if requested
  useEffect(() => {
    let released = false;
    async function syncWakeLock() {
      const nav = navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      if (!keepAwake) {
        if (wakeLockRef.current) {
          await wakeLockRef.current.release().catch(() => {});
          wakeLockRef.current = null;
        }
        return;
      }
      if (nav.wakeLock && document.visibilityState === 'visible') {
        try {
          const sentinel = await nav.wakeLock.request('screen');
          if (!released) {
            wakeLockRef.current = sentinel;
          } else {
            sentinel.release().catch(() => {});
          }
        } catch {
          setKeepAwake(false);
        }
      }
    }

    syncWakeLock();
    const onVis = () => {
      if (keepAwake && document.visibilityState === 'visible') {
        syncWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      released = true;
      document.removeEventListener('visibilitychange', onVis);
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [keepAwake]);

  // Initialize Discovery + WebRTC Managers once user profile exists
  useEffect(() => {
    if (!profile) return;
    let active = true;

    const discovery = new LocalDiscoveryService(
      profile.peerId,
      profile.displayName,
      profile.publicKeyB64,
    );
    discoveryRef.current = discovery;

    (async () => {
      const privateKey = await importPrivateKey(profile.privateKeyJwk);
      if (!active) return;

      const webrtc = new PeerConnectionManager(
        profile.peerId,
        profile.displayName,
        profile.publicKeyB64,
        privateKey,
        discovery,
      );
      webrtcRef.current = webrtc;

      const persistIncomingMessage = async (incoming: {
        id: string;
        peerId: string;
        senderId: string;
        senderName: string;
        text: string;
        timestamp: number;
        encrypted: boolean;
        transport: Conversation['transport'];
        peerPublicKey: string;
        safetyCode: string;
        media?: MediaAttachment;
        conversationId?: string;
        conversationTitle?: string;
        conversationType?: 'direct' | 'room';
      }) => {
        const convId = incoming.conversationId || `peer:${incoming.peerId}`;
        const existingList = await getConversations();
        const existing = existingList.find((c) => c.id === convId);
        const isCurrentlyOpen = activeConvRef.current === convId;
        const previewText =
          incoming.text ||
          (incoming.media ? (incoming.media.kind === 'image' ? 'Photo' : 'Video') : '');

        const isPrivateConv = convId.startsWith('private-room:');
        const derivedRoomCode = isPrivateConv ? convId.replace(/^private-room:/, '') : existing?.roomCode;

        const conv: Conversation = {
          id: convId,
          type: incoming.conversationType || 'direct',
          peerId: incoming.peerId,
          title: incoming.conversationTitle || existing?.title || incoming.senderName,
          peerPublicKey: incoming.peerPublicKey || existing?.peerPublicKey || '',
          safetyCode: incoming.safetyCode || existing?.safetyCode || '',
          transport: incoming.transport,
          lastMessageText: previewText,
          lastMessageAt: incoming.timestamp,
          unreadCount: isCurrentlyOpen ? 0 : (existing?.unreadCount || 0) + 1,
          ...(isPrivateConv || existing?.isPrivateRoom
            ? { isPrivateRoom: true, roomCode: derivedRoomCode }
            : {}),
        };
        await saveConversation(conv);

        const chatMsg: ChatMessage = {
          id: incoming.id,
          conversationId: convId,
          senderId: incoming.senderId,
          senderName: incoming.senderName,
          text: incoming.text,
          timestamp: incoming.timestamp,
          status: 'delivered',
          isOwn: false,
          encrypted: incoming.encrypted,
          transport: incoming.transport,
          media: incoming.media,
        };
        await saveMessage(chatMsg);
        await refreshConversations();
        if (isCurrentlyOpen) {
          await refreshActiveMessages(convId);
        }

        // Play receive sound & show PWA/system notification
        const currentProfile = profileRef.current;
        if (currentProfile?.soundEnabled !== false) {
          playReceivedSound();
        }
        const isPageHidden =
          typeof document !== 'undefined' && document.visibilityState !== 'visible';
        if (
          currentProfile?.notificationsEnabled !== false &&
          (isPageHidden || !isCurrentlyOpen)
        ) {
          showIncomingNotification({
            title: incoming.conversationType === 'room'
              ? `${incoming.senderName} · ${conv.title}`
              : incoming.senderName,
            body: previewText || 'New message',
            tag: convId,
          });
        }
      };

      const flushQueuedOutbox = async (targetPeerId?: string) => {
        const webrtcInst = webrtcRef.current;
        const discoveryInst = discoveryRef.current;
        if (!webrtcInst || !discoveryInst) return;

        const queued = await getQueuedMessages();
        if (queued.length === 0) return;
        const allConvs = await getConversations();

        for (const msg of queued) {
          const conv = allConvs.find((c) => c.id === msg.conversationId);
          if (!conv) continue;
          if (targetPeerId && conv.peerId !== targetPeerId) continue;

          if (conv.type === 'room') {
            if (!discoveryInst.isLanConnected()) continue;

            if (conv.isPrivateRoom && conv.roomCode) {
              if (discoveryInst.getPrivateRoomCode() !== conv.roomCode) continue;
              const roomKey = roomKeysRef.current.get(conv.roomCode) ?? null;

              if (msg.media) {
                const res = await webrtcInst.sendMediaAttachment({
                  peerId: conv.peerId,
                  peerName: conv.title,
                  peerPublicKey: '',
                  messageId: msg.id,
                  caption: msg.text,
                  media: msg.media,
                  isRoom: true,
                  roomId: conv.id,
                  roomAesKey: roomKey,
                });
                if (res.sent) {
                  await updateMessageStatus(msg.id, 'sent', res.encrypted);
                }
              } else {
                const enc = await encryptMessageText(roomKey, msg.text);
                const ok = discoveryInst.sendRoomBroadcast(conv.id, {
                  id: msg.id,
                  senderName: msg.senderName,
                  encrypted: enc.encrypted,
                  payload: enc.payload,
                  text: enc.encrypted ? undefined : msg.text,
                  timestamp: msg.timestamp,
                });
                if (ok) {
                  await updateMessageStatus(msg.id, 'sent', enc.encrypted);
                }
              }
              continue;
            }

            // Public Same Wi-Fi Group Room
            if (discoveryInst.getPrivateRoomCode() !== null) continue;
            if (msg.media) {
              const res = await webrtcInst.sendMediaAttachment({
                peerId: conv.peerId,
                peerName: conv.title,
                peerPublicKey: '',
                messageId: msg.id,
                caption: msg.text,
                media: msg.media,
                isRoom: true,
                roomId: ROOM_ID,
              });
              if (res.sent) {
                await updateMessageStatus(msg.id, 'sent', res.encrypted);
              }
            } else {
              const ok = discoveryInst.sendRoomBroadcast(ROOM_ID, {
                id: msg.id,
                senderName: msg.senderName,
                text: msg.text,
                timestamp: msg.timestamp,
              });
              if (ok) {
                await updateMessageStatus(msg.id, 'sent');
              }
            }
            continue;
          }

          if (conv.transport === 'bluetooth') continue;

          const livePeer = peersRef.current.find((p) => p.peerId === conv.peerId);
          const isReachable =
            webrtcInst.isWebRtcOpen(conv.peerId) ||
            livePeer?.source === 'broadcast' ||
            (discoveryInst.isLanConnected() && Boolean(livePeer));

          if (!isReachable) continue;

          const res = msg.media
            ? await webrtcInst.sendMediaAttachment({
                peerId: conv.peerId,
                peerName: conv.title,
                peerPublicKey: conv.peerPublicKey,
                messageId: msg.id,
                caption: msg.text,
                media: msg.media,
                preferredSource: livePeer?.source,
              })
            : await webrtcInst.sendDirectMessage(
                conv.peerId,
                conv.title,
                conv.peerPublicKey,
                msg.id,
                msg.text,
                livePeer?.source,
              );

          if (res.sent) {
            await updateMessageStatus(msg.id, 'sent', res.encrypted);
          }
        }

        if (activeConvRef.current) {
          await refreshActiveMessages(activeConvRef.current);
        }
      };

      discovery.onLanStatusChanged = (connected) => {
        setLanConnected(connected);
        if (connected) {
          flushQueuedOutbox();
        }
      };

      discovery.onRoomAuthError = (failedCode) => {
        const normalized = failedCode.toUpperCase();
        if (normalized) {
          roomKeysRef.current.delete(normalized);
          setUnlockedRooms((prev) => {
            const next = { ...prev };
            delete next[normalized];
            unlockedRoomsRef.current = next;
            return next;
          });
          if (activePrivateRoomRef.current?.roomCode === normalized) {
            activePrivateRoomRef.current = null;
            setActivePrivateRoom(null);
          }
          if (activeConvRef.current === `private-room:${normalized}`) {
            setPrivateRoomModal({ open: true, mode: 'join', roomCode: normalized });
          }
        }
      };

      discovery.onWake = () => {
        const currentConvId = activeConvRef.current;
        if (currentConvId && currentConvId.startsWith('peer:')) {
          const targetId = currentConvId.replace(/^peer:/, '');
          const peer = peersRef.current.find((p) => p.peerId === targetId);
          if (peer && peer.source === 'lan' && peer.lanPresence !== 'away' && !webrtc.isWebRtcOpen(targetId)) {
            webrtc.connectViaLan(peer.peerId, peer.name, peer.publicKey).catch(() => {});
          }
        }
        flushQueuedOutbox();
      };

      discovery.onPeersChanged = (discovered) => {
        setPeers((prev) =>
          discovered.map((p) => {
            const existing = prev.find((old) => old.peerId === p.peerId);
            const rtcState = webrtc.getPeerState(p.peerId);
            return {
              ...p,
              connectionState:
                rtcState !== 'disconnected'
                  ? rtcState
                  : p.source === 'broadcast'
                  ? 'connected'
                  : existing?.connectionState || 'disconnected',
            };
          }),
        );
        for (const p of discovered) {
          if (p.lanPresence !== 'away') {
            flushQueuedOutbox(p.peerId);
          }
        }
      };

      discovery.onSignalReceived = (from, payload) => {
        webrtc.handleLanSignal(from, payload);
      };

      discovery.onRelayMessage = (from, payload) => {
        const peer = peersRef.current.find((p) => p.peerId === from);
        webrtc.handleIncomingRelay(from, payload, 'lan-ws', peer?.name, peer?.publicKey);
      };

      discovery.onRelayAck = async (_from, payload) => {
        const ack = payload as { id?: string };
        if (ack?.id) {
          await updateMessageStatus(ack.id, 'delivered');
          if (activeConvRef.current) await refreshActiveMessages(activeConvRef.current);
        }
      };

      discovery.onRoomBroadcast = async (from, roomId, payload) => {
        const packet = payload as {
          kind?: string;
          id?: string;
          senderName?: string;
          text?: string;
          encrypted?: boolean;
          payload?: EncryptedEnvelope | string;
          timestamp?: number;
        };
        const isPrivate = roomId.startsWith('private-room:');
        const roomCode = isPrivate ? roomId.replace(/^private-room:/, '') : null;
        const roomKey = roomCode ? roomKeysRef.current.get(roomCode) ?? null : null;
        const savedTitle = roomCode
          ? unlockedRoomsRef.current[roomCode]?.title || `Private Room #${roomCode}`
          : 'Same Wi-Fi Group Room';

        if (packet?.kind && packet.kind.startsWith('media-')) {
          const peer = peersRef.current.find((p) => p.peerId === from);
          await webrtc.handleIncomingRelay(from, payload, 'lan-ws', peer?.name, peer?.publicKey, {
            conversationId: roomId,
            conversationTitle: savedTitle,
            roomAesKey: roomKey,
          });
          return;
        }

        let resolvedText = packet?.text || '';
        let wasEncrypted = false;
        if (packet?.encrypted && packet.payload && roomKey) {
          resolvedText = await decryptMessageText(roomKey, true, packet.payload);
          wasEncrypted = true;
        } else if (!resolvedText && typeof packet?.payload === 'string') {
          resolvedText = packet.payload;
        }
        if (!resolvedText) return;

        await persistIncomingMessage({
          id: packet.id || generateSafeId(),
          peerId: roomId,
          senderId: from,
          senderName: packet.senderName || (isPrivate ? 'Room Member' : 'Wi-Fi User'),
          text: resolvedText,
          timestamp: packet.timestamp || Date.now(),
          encrypted: wasEncrypted,
          transport: 'lan-ws',
          peerPublicKey: '',
          safetyCode: roomCode ? `E2EE #${roomCode}` : '',
          conversationId: roomId,
          conversationTitle: savedTitle,
          conversationType: 'room',
        });
      };

      discovery.onBroadcastChat = (from, name, publicKey, payload) => {
        webrtc.handleIncomingRelay(from, payload, 'broadcast', name, publicKey);
      };

      discovery.onBroadcastAck = async (_from, payload) => {
        const ack = payload as { id?: string };
        if (ack?.id) {
          await updateMessageStatus(ack.id, 'delivered');
          if (activeConvRef.current) await refreshActiveMessages(activeConvRef.current);
        }
      };

      discovery.onBluetoothDevicesChanged = (devices) => {
        setBluetoothDevices(devices);
      };

      discovery.onBluetoothMessage = async (deviceId, deviceName, text) => {
        await persistIncomingMessage({
          id: generateSafeId(),
          peerId: `bt:${deviceId}`,
          senderId: deviceId,
          senderName: deviceName,
          text,
          timestamp: Date.now(),
          encrypted: false,
          transport: 'bluetooth',
          peerPublicKey: '',
          safetyCode: 'BLE GATT',
          conversationId: `bt:${deviceId}`,
          conversationTitle: deviceName,
          conversationType: 'direct',
        });
      };

      webrtc.onPeerStateChanged = async (peerId, state, transport, meta) => {
        setPeerStates((prev) => ({ ...prev, [peerId]: state }));
        setPeers((prev) =>
          prev.map((p) =>
            p.peerId === peerId ? { ...p, connectionState: state, transport } : p,
          ),
        );

        if (state === 'connected') {
          if (meta?.name && profileRef.current) {
            const convId = `peer:${peerId}`;
            const list = await getConversations();
            const existing = list.find((c) => c.id === convId);
            if (!existing) {
              await saveConversation({
                id: convId,
                type: 'direct',
                peerId,
                title: meta.name,
                peerPublicKey: meta.publicKey || '',
                safetyCode:
                  meta.safetyCode ||
                  computeSafetyCode(profileRef.current.publicKeyB64, meta.publicKey || ''),
                transport: 'webrtc',
                lastMessageText: '',
                lastMessageAt: Date.now(),
                unreadCount: 0,
              });
              await refreshConversations();
            }
          }
          flushQueuedOutbox(peerId);
        }
      };

      webrtc.onMessageReceived = async (incoming) => {
        await persistIncomingMessage(incoming);
      };

      webrtc.onAckReceived = async (_peerId, messageId) => {
        await updateMessageStatus(messageId, 'delivered');
        if (activeConvRef.current) {
          await refreshActiveMessages(activeConvRef.current);
        }
      };

      webrtc.onTransferProgress = (messageId, percent) => {
        setTransferProgress((prev) => {
          if (percent >= 100) {
            const next = { ...prev };
            delete next[messageId];
            return next;
          }
          return { ...prev, [messageId]: percent };
        });
      };

      discovery.start();
    })();

    return () => {
      active = false;
      discovery.stop();
      discoveryRef.current = null;
      webrtcRef.current = null;
    };
  }, [profile?.peerId]);

  const handleCompleteWelcome = async (displayName: string) => {
    unlockAudio();
    const keys = await generateIdentityKeys();
    const newProfile: UserProfile = {
      id: 'local-user',
      peerId: generateSafeId(),
      displayName,
      theme,
      publicKeyB64: keys.publicKeyB64,
      privateKeyJwk: keys.privateKeyJwk,
      soundEnabled: true,
      notificationsEnabled: true,
      createdAt: Date.now(),
    };
    await saveProfile(newProfile);
    setProfile(newProfile);
  };

  const handleToggleTheme = async () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (profile) {
      const updated = { ...profile, theme: next };
      setProfile(updated);
      await saveProfile(updated);
    }
  };

  const handleToggleSound = async () => {
    if (!profile) return;
    unlockAudio();
    const next = profile.soundEnabled === false;
    const updated = { ...profile, soundEnabled: next };
    setProfile(updated);
    await saveProfile(updated);
    if (next) {
      playSentSound();
    }
  };

  const handleToggleNotifications = async () => {
    if (!profile) return;
    unlockAudio();
    const perm = await requestNotificationPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      const next = profile.notificationsEnabled === false ? true : !profile.notificationsEnabled;
      const updated = { ...profile, notificationsEnabled: next };
      setProfile(updated);
      await saveProfile(updated);
      if (next) {
        showIncomingNotification({
          title: 'NearChat Notifications Active',
          body: 'You will receive alerts for incoming offline messages.',
          tag: 'nearchat-test',
        });
      }
    }
  };

  const handleUpdateName = async (newName: string) => {
    if (!profile) return;
    const updated = { ...profile, displayName: newName };
    setProfile(updated);
    await saveProfile(updated);
    discoveryRef.current?.updateIdentity(newName, profile.publicKeyB64);
    webrtcRef.current?.updateSelf(newName, profile.publicKeyB64, await importPrivateKey(profile.privateKeyJwk));
  };

  const handleOpenWifiRoom = async () => {
    if (activePrivateRoomRef.current) {
      activePrivateRoomRef.current = null;
      setActivePrivateRoom(null);
      discoveryRef.current?.setPrivateRoom(null);
    }
    const existing = conversations.find((c) => c.id === ROOM_ID);
    if (!existing) {
      await saveConversation({
        id: ROOM_ID,
        type: 'room',
        peerId: ROOM_ID,
        title: 'Same Wi-Fi Group Room',
        peerPublicKey: '',
        safetyCode: '',
        transport: 'lan-ws',
        lastMessageText: '',
        lastMessageAt: Date.now(),
        unreadCount: 0,
      });
      await refreshConversations();
    }
    setActiveConversationId(ROOM_ID);
  };

  const handleRoomEntered = async (params: {
    roomCode: string;
    title: string;
    roomToken: string;
    password: string;
    isNew: boolean;
  }) => {
    const code = params.roomCode.toUpperCase();
    const roomKey = await deriveRoomAesKey(code, params.password);
    if (roomKey) {
      roomKeysRef.current.set(code, roomKey);
    }

    const roomObj: ActivePrivateRoom = {
      roomCode: code,
      title: params.title,
      roomToken: params.roomToken,
      createdAt: Date.now(),
    };
    const nextUnlocked = { ...unlockedRoomsRef.current, [code]: roomObj };
    unlockedRoomsRef.current = nextUnlocked;
    setUnlockedRooms(nextUnlocked);
    activePrivateRoomRef.current = roomObj;
    setActivePrivateRoom(roomObj);

    discoveryRef.current?.setPrivateRoom({ roomCode: code, roomToken: params.roomToken });

    const convId = `private-room:${code}`;
    const existing = (await getConversations()).find((c) => c.id === convId);
    await saveConversation({
      id: convId,
      type: 'room',
      peerId: convId,
      title: params.title,
      peerPublicKey: '',
      safetyCode: `E2EE #${code}`,
      transport: 'lan-ws',
      lastMessageText: existing?.lastMessageText || '',
      lastMessageAt: existing?.lastMessageAt || Date.now(),
      unreadCount: 0,
      roomCode: code,
      isPrivateRoom: true,
    });
    await refreshConversations();
    setActiveConversationId(convId);
  };

  const handleLeavePrivateRoom = () => {
    const current = activePrivateRoomRef.current;
    if (current) {
      roomKeysRef.current.delete(current.roomCode);
      setUnlockedRooms((prev) => {
        const next = { ...prev };
        delete next[current.roomCode];
        unlockedRoomsRef.current = next;
        return next;
      });
    }
    activePrivateRoomRef.current = null;
    setActivePrivateRoom(null);
    discoveryRef.current?.setPrivateRoom(null);
  };

  const handleSelectConversation = (convId: string) => {
    unlockAudio();
    const conv = conversations.find((c) => c.id === convId);
    if (conv?.isPrivateRoom && conv.roomCode) {
      const unlocked = unlockedRoomsRef.current[conv.roomCode];
      if (unlocked) {
        activePrivateRoomRef.current = unlocked;
        setActivePrivateRoom(unlocked);
        discoveryRef.current?.setPrivateRoom({
          roomCode: unlocked.roomCode,
          roomToken: unlocked.roomToken,
        });
      }
    } else if (convId === ROOM_ID && activePrivateRoomRef.current) {
      activePrivateRoomRef.current = null;
      setActivePrivateRoom(null);
      discoveryRef.current?.setPrivateRoom(null);
    }
    setActiveConversationId(convId);
  };

  const handleConnectPeer = async (peer: PeerInfo) => {
    if (!profile) return;
    const convId = `peer:${peer.peerId}`;
    const existing = conversations.find((c) => c.id === convId);
    if (!existing) {
      await saveConversation({
        id: convId,
        type: 'direct',
        peerId: peer.peerId,
        title: peer.name,
        peerPublicKey: peer.publicKey,
        safetyCode: computeSafetyCode(profile.publicKeyB64, peer.publicKey),
        transport: peer.source === 'broadcast' ? 'broadcast' : 'webrtc',
        lastMessageText: '',
        lastMessageAt: Date.now(),
        unreadCount: 0,
      });
      await refreshConversations();
    }
    setActiveConversationId(convId);

    if (peer.source === 'lan' && webrtcRef.current && !webrtcRef.current.isWebRtcOpen(peer.peerId)) {
      webrtcRef.current.connectViaLan(peer.peerId, peer.name, peer.publicKey).catch(() => {
        // LAN WS relay fallback remains active if WebRTC host candidates are restricted
      });
    }
  };

  const handlePairedFromModal = async (peer: {
    peerId: string;
    peerName: string;
    peerPublicKey: string;
    safetyCode: string;
  }) => {
    const convId = `peer:${peer.peerId}`;
    const existing = conversations.find((c) => c.id === convId);
    await saveConversation({
      id: convId,
      type: 'direct',
      peerId: peer.peerId,
      title: peer.peerName,
      peerPublicKey: peer.peerPublicKey,
      safetyCode: peer.safetyCode,
      transport: 'webrtc',
      lastMessageText: existing?.lastMessageText || '',
      lastMessageAt: Date.now(),
      unreadCount: 0,
    });
    await refreshConversations();
    setPairingOpen(false);
    setActiveConversationId(convId);
  };

  const handleScanBluetooth = async () => {
    setBluetoothError(null);
    try {
      const summary = await discoveryRef.current?.scanAndConnectBluetooth();
      if (summary?.hasUartService) {
        await handleOpenBluetoothChat(summary);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Bluetooth scan cancelled.';
      if (!/cancel/i.test(message)) {
        setBluetoothError(message);
      }
    }
  };

  const handleOpenBluetoothChat = async (device: BluetoothDeviceSummary) => {
    const convId = `bt:${device.id}`;
    const existing = conversations.find((c) => c.id === convId);
    if (!existing) {
      await saveConversation({
        id: convId,
        type: 'direct',
        peerId: convId,
        title: device.name,
        peerPublicKey: '',
        safetyCode: 'BLE GATT',
        transport: 'bluetooth',
        lastMessageText: '',
        lastMessageAt: Date.now(),
        unreadCount: 0,
      });
      await refreshConversations();
    }
    setActiveConversationId(convId);
  };

  const handleSendMessage = async (text: string, media?: MediaAttachment) => {
    if (!profile || !activeConversationId) return;
    const conv = conversations.find((c) => c.id === activeConversationId);
    if (!conv) return;

    unlockAudio();

    const msgId = generateSafeId();
    const now = Date.now();
    const previewText = text || (media ? (media.kind === 'image' ? 'Photo' : 'Video') : '');

    const optimistic: ChatMessage = {
      id: msgId,
      conversationId: conv.id,
      senderId: profile.peerId,
      senderName: profile.displayName,
      text,
      timestamp: now,
      status: 'sending',
      isOwn: true,
      encrypted: false,
      transport: conv.transport,
      media,
    };

    await saveMessage(optimistic);
    await saveConversation({
      ...conv,
      lastMessageText: previewText,
      lastMessageAt: now,
      unreadCount: 0,
    });
    await refreshConversations();
    await refreshActiveMessages(conv.id);

    if (profile.soundEnabled !== false) {
      playSentSound();
    }

    let sent = false;
    let encrypted = false;

    if (media && webrtcRef.current) {
      const livePeer = peers.find((p) => p.peerId === conv.peerId);
      const roomKey =
        conv.isPrivateRoom && conv.roomCode
          ? roomKeysRef.current.get(conv.roomCode) ?? null
          : null;
      const canBroadcastRoom =
        conv.type === 'room' &&
        (conv.isPrivateRoom
          ? Boolean(conv.roomCode && discoveryRef.current?.getPrivateRoomCode() === conv.roomCode)
          : discoveryRef.current?.getPrivateRoomCode() === null);

      if (conv.type === 'room' && !canBroadcastRoom) {
        await updateMessageStatus(msgId, 'queued');
      } else {
        const res = await webrtcRef.current.sendMediaAttachment({
          peerId: conv.peerId,
          peerName: conv.title,
          peerPublicKey: conv.peerPublicKey,
          messageId: msgId,
          caption: text,
          media,
          isRoom: conv.type === 'room',
          roomId: conv.type === 'room' ? conv.id : undefined,
          roomAesKey: roomKey,
          preferredSource: livePeer?.source,
        });
        sent = res.sent;
        encrypted = res.encrypted;
        await updateMessageStatus(msgId, sent ? 'sent' : 'queued', encrypted);
      }
    } else if (conv.type === 'room') {
      if (conv.isPrivateRoom && conv.roomCode) {
        const unlocked = unlockedRoomsRef.current[conv.roomCode];
        if (!unlocked) {
          await updateMessageStatus(msgId, 'queued');
          setPrivateRoomModal({ open: true, mode: 'join', roomCode: conv.roomCode });
        } else {
          if (discoveryRef.current?.getPrivateRoomCode() !== conv.roomCode) {
            discoveryRef.current?.setPrivateRoom({
              roomCode: unlocked.roomCode,
              roomToken: unlocked.roomToken,
            });
          }
          const roomKey = roomKeysRef.current.get(conv.roomCode) ?? null;
          const enc = await encryptMessageText(roomKey, text);
          sent = Boolean(
            discoveryRef.current?.sendRoomBroadcast(conv.id, {
              id: msgId,
              senderName: profile.displayName,
              encrypted: enc.encrypted,
              payload: enc.payload,
              text: enc.encrypted ? undefined : text,
              timestamp: now,
            }),
          );
          await updateMessageStatus(msgId, sent ? 'sent' : 'queued', enc.encrypted);
        }
      } else if (discoveryRef.current?.getPrivateRoomCode() !== null) {
        await updateMessageStatus(msgId, 'queued');
      } else {
        sent = Boolean(
          discoveryRef.current?.sendRoomBroadcast(ROOM_ID, {
            id: msgId,
            senderName: profile.displayName,
            text,
            timestamp: now,
          }),
        );
        await updateMessageStatus(msgId, sent ? 'sent' : 'queued');
      }
    } else if (conv.transport === 'bluetooth') {
      const deviceId = conv.id.replace(/^bt:/, '');
      try {
        await discoveryRef.current?.sendBluetoothText(deviceId, `${profile.displayName}: ${text}\n`);
        sent = true;
        await updateMessageStatus(msgId, 'sent');
      } catch {
        await updateMessageStatus(msgId, 'failed');
      }
    } else if (webrtcRef.current) {
      const livePeer = peers.find((p) => p.peerId === conv.peerId);
      const res = await webrtcRef.current.sendDirectMessage(
        conv.peerId,
        conv.title,
        conv.peerPublicKey,
        msgId,
        text,
        livePeer?.source,
      );
      sent = res.sent;
      encrypted = res.encrypted;
      await updateMessageStatus(msgId, sent ? 'sent' : 'queued', encrypted);
    }

    await refreshActiveMessages(conv.id);
  };

  const handleDeleteMessage = async (messageId: string) => {
    await deleteMessage(messageId);
    if (activeConversationId) {
      const remaining = await getMessages(activeConversationId);
      setMessages(remaining);
      const conv = conversations.find((c) => c.id === activeConversationId);
      if (conv) {
        const last = remaining[remaining.length - 1];
        const lastPreview = last
          ? last.text || (last.media ? (last.media.kind === 'image' ? 'Photo' : 'Video') : '')
          : '';
        await saveConversation({
          ...conv,
          lastMessageText: lastPreview,
          lastMessageAt: last ? last.timestamp : conv.lastMessageAt,
        });
        await refreshConversations();
      }
    }
  };

  const handleDeleteConversation = async (conversationId: string) => {
    await deleteConversation(conversationId);
    if (activeConversationId === conversationId) {
      setActiveConversationId(null);
      setMessages([]);
    }
    await refreshConversations();
  };

  if (loading) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-white dark:bg-zinc-950 text-sm text-zinc-500">
        Loading local storage...
      </div>
    );
  }

  if (!profile) {
    return (
      <WelcomeScreen
        initialTheme={theme}
        pendingInviteCode={pendingInviteCode}
        onToggleTheme={handleToggleTheme}
        onComplete={handleCompleteWelcome}
      />
    );
  }

  const activeConversation = conversations.find((c) => c.id === activeConversationId) || null;
  const activePeer = activeConversation
    ? peers.find((p) => p.peerId === activeConversation.peerId)
    : undefined;

  const activeConnectionState: ConnectionState = activeConversation
    ? activeConversation.transport === 'bluetooth'
      ? bluetoothDevices.find((d) => `bt:${d.id}` === activeConversation.id)?.connected
        ? 'connected'
        : 'disconnected'
      : peerStates[activeConversation.peerId] ||
        activePeer?.connectionState ||
        'disconnected'
    : 'disconnected';

  const unlockedRoomCodes = Object.keys(unlockedRooms);
  const isActivePrivateRoomUnlocked = Boolean(
    activeConversation?.isPrivateRoom &&
      activeConversation.roomCode &&
      unlockedRooms[activeConversation.roomCode],
  );

  return (
    <div className="h-dvh w-full overflow-hidden flex bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
      {/* Left Sidebar: full-width on mobile when no chat selected; persistent sidebar on md+ */}
      <div
        className={`${
          activeConversation ? 'hidden md:flex' : 'flex'
        } h-full w-full md:w-auto shrink-0`}
      >
        <ChatListSidebar
          profile={profile}
          theme={theme}
          isOnline={isOnline}
          lanConnected={lanConnected}
          notifPermission={notifPermission}
          keepAwake={keepAwake}
          activePrivateRoom={activePrivateRoom}
          unlockedRoomCodes={unlockedRoomCodes}
          conversations={conversations}
          activeConversationId={activeConversationId}
          peers={peers}
          bluetoothDevices={bluetoothDevices}
          bluetoothError={bluetoothError}
          onToggleTheme={handleToggleTheme}
          onToggleSound={handleToggleSound}
          onToggleNotifications={handleToggleNotifications}
          onToggleKeepAwake={() => setKeepAwake((v) => !v)}
          onUpdateName={handleUpdateName}
          onSelectConversation={handleSelectConversation}
          onDeleteConversation={handleDeleteConversation}
          onConnectPeer={(peer) => {
            unlockAudio();
            handleConnectPeer(peer);
          }}
          onOpenWifiRoom={() => {
            unlockAudio();
            handleOpenWifiRoom();
          }}
          onOpenCreateRoom={() => setPrivateRoomModal({ open: true, mode: 'create' })}
          onOpenJoinRoom={() => setPrivateRoomModal({ open: true, mode: 'join' })}
          onSharePrivateRoom={() => setPrivateRoomModal({ open: true, mode: 'share' })}
          onLeavePrivateRoom={handleLeavePrivateRoom}
          onOpenPairing={() => setPairingOpen(true)}
          onOpenGuide={() => setGuideOpen(true)}
          onScanBluetooth={handleScanBluetooth}
          onOpenBluetoothChat={handleOpenBluetoothChat}
          onDisconnectBluetooth={(id) => discoveryRef.current?.disconnectBluetooth(id)}
        />
      </div>

      {/* Right Pane: Conversation View */}
      <div
        className={`${
          activeConversation ? 'flex' : 'hidden md:flex'
        } h-full flex-1 min-w-0`}
      >
        <ChatWindow
          conversation={activeConversation}
          messages={messages}
          connectionState={activeConnectionState}
          peerLanPresence={activePeer?.lanPresence}
          lanConnected={lanConnected}
          activePrivateRoom={activePrivateRoom}
          isPrivateRoomUnlocked={isActivePrivateRoomUnlocked}
          transferProgress={transferProgress}
          onBack={() => setActiveConversationId(null)}
          onSendMessage={handleSendMessage}
          onDeleteMessage={handleDeleteMessage}
          onDeleteConversation={handleDeleteConversation}
          onReconnectPeer={() => {
            if (activeConversation && webrtcRef.current) {
              webrtcRef.current.connectViaLan(
                activeConversation.peerId,
                activeConversation.title,
                activeConversation.peerPublicKey,
              );
            }
          }}
          onOpenPairing={() => setPairingOpen(true)}
          onOpenPrivateRoomModal={() => setPrivateRoomModal({ open: true, mode: 'create' })}
          onUnlockPrivateRoom={(roomCode) =>
            setPrivateRoomModal({ open: true, mode: 'join', roomCode })
          }
          onSharePrivateRoom={() => setPrivateRoomModal({ open: true, mode: 'share' })}
        />
      </div>

      {privateRoomModal.open && (
        <PrivateRoomModal
          initialMode={privateRoomModal.mode}
          initialRoomCode={privateRoomModal.roomCode}
          activeRoom={activePrivateRoom}
          onClose={() => setPrivateRoomModal((prev) => ({ ...prev, open: false }))}
          onRoomEntered={handleRoomEntered}
          onLeaveRoom={handleLeavePrivateRoom}
        />
      )}

      {pairingOpen && webrtcRef.current && (
        <PairingModal
          webrtc={webrtcRef.current}
          onClose={() => setPairingOpen(false)}
          onPaired={handlePairedFromModal}
        />
      )}

      {guideOpen && (
        <ConnectionGuideModal
          lanConnected={lanConnected}
          onClose={() => setGuideOpen(false)}
        />
      )}

      {/* Subtle device hint accessible for screen readers */}
      <span className="sr-only">{getDeviceHint()}</span>
    </div>
  );
}
