import React, { useState } from 'react';
import {
  Bell,
  BellOff,
  Bluetooth,
  Check,
  HelpCircle,
  KeyRound,
  Lock,
  Moon,
  Pencil,
  Plus,
  QrCode,
  Radio,
  Share2,
  Sun,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import { getBluetoothCapabilities } from '../discovery/lanDiscovery';
import type {
  ActivePrivateRoom,
  BluetoothDeviceSummary,
  Conversation,
  PeerInfo,
  ThemeMode,
  UserProfile,
} from '../types/chat';
import type { NotificationPermissionState } from '../utils/notifications';
import { PWAInstallButton } from './PWAInstallButton';

interface ChatListSidebarProps {
  profile: UserProfile;
  theme: ThemeMode;
  isOnline: boolean;
  lanConnected: boolean;
  notifPermission: NotificationPermissionState;
  keepAwake: boolean;
  activePrivateRoom: ActivePrivateRoom | null;
  unlockedRoomCodes: string[];
  conversations: Conversation[];
  activeConversationId: string | null;
  peers: PeerInfo[];
  bluetoothDevices: BluetoothDeviceSummary[];
  bluetoothError: string | null;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onToggleNotifications: () => void;
  onToggleKeepAwake: () => void;
  onUpdateName: (name: string) => void;
  onSelectConversation: (conversationId: string) => void;
  onDeleteConversation: (conversationId: string) => void;
  onConnectPeer: (peer: PeerInfo) => void;
  onOpenWifiRoom: () => void;
  onOpenCreateRoom: () => void;
  onOpenJoinRoom: () => void;
  onSharePrivateRoom: () => void;
  onLeavePrivateRoom: () => void;
  onOpenPairing: () => void;
  onOpenGuide: () => void;
  onScanBluetooth: () => void;
  onOpenBluetoothChat: (device: BluetoothDeviceSummary) => void;
  onDisconnectBluetooth: (deviceId: string) => void;
}

function formatShortTime(ts: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function transportLabel(t: Conversation['transport']): string {
  if (t === 'webrtc') return 'WebRTC P2P';
  if (t === 'lan-ws') return 'Same Wi-Fi';
  if (t === 'bluetooth') return 'Bluetooth';
  return 'Local Tab';
}

export const ChatListSidebar: React.FC<ChatListSidebarProps> = ({
  profile,
  theme,
  isOnline,
  lanConnected,
  notifPermission,
  keepAwake,
  activePrivateRoom,
  unlockedRoomCodes,
  conversations,
  activeConversationId,
  peers,
  bluetoothDevices,
  bluetoothError,
  onToggleTheme,
  onToggleSound,
  onToggleNotifications,
  onToggleKeepAwake,
  onUpdateName,
  onSelectConversation,
  onDeleteConversation,
  onConnectPeer,
  onOpenWifiRoom,
  onOpenCreateRoom,
  onOpenJoinRoom,
  onSharePrivateRoom,
  onLeavePrivateRoom,
  onOpenPairing,
  onOpenGuide,
  onScanBluetooth,
  onOpenBluetoothChat,
  onDisconnectBluetooth,
}) => {
  const [tab, setTab] = useState<'chats' | 'nearby'>('chats');
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(profile.displayName);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const btCaps = getBluetoothCapabilities();
  const soundOn = profile.soundEnabled !== false;
  const alertsOn = notifPermission === 'granted' && profile.notificationsEnabled !== false;
  const supportsWakeLock = typeof navigator !== 'undefined' && 'wakeLock' in navigator;

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftName.trim();
    if (cleaned.length >= 2) {
      onUpdateName(cleaned.slice(0, 32));
      setEditingName(false);
    }
  };

  return (
    <aside className="flex h-full w-full md:w-[340px] lg:w-[360px] shrink-0 flex-col border-r border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-zinc-200 dark:border-zinc-800">
        <span className="text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50 whitespace-nowrap shrink-0">
          NearChat
        </span>

        <div className="flex items-center gap-1.5 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onOpenPairing}
            aria-label="Pair via QR code"
            title="Pair via QR or Pairing Code"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-teal-700 px-3 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
          >
            <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Pair</span>
          </button>
          <button
            type="button"
            onClick={onOpenGuide}
            aria-label="Offline connection guide"
            title="How offline connections work"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <HelpCircle className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Local Identity & Connectivity Strip */}
      <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50">
        {editingName ? (
          <form onSubmit={handleSaveName} className="flex items-center gap-2">
            <input
              type="text"
              value={draftName}
              maxLength={32}
              autoFocus
              onChange={(e) => setDraftName(e.target.value)}
              className="flex-1 min-h-[38px] rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1 text-sm text-zinc-900 dark:text-zinc-100 focus:border-teal-700 focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Save name"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-teal-700 text-white hover:bg-teal-800"
            >
              <Check className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setDraftName(profile.displayName);
                setEditingName(false);
              }}
              aria-label="Cancel rename"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300"
            >
              <X className="h-4 w-4" />
            </button>
          </form>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    {profile.displayName}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftName(profile.displayName);
                      setEditingName(true);
                    }}
                    aria-label="Edit display name"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                  {activePrivateRoom
                    ? `Private Room #${activePrivateRoom.roomCode} · ${lanConnected ? 'Connected' : 'Reconnecting...'}`
                    : lanConnected && isOnline
                    ? 'Connected · Wi-Fi & Internet Relay'
                    : lanConnected
                    ? 'Same Wi-Fi LAN connected'
                    : isOnline
                    ? 'Standalone P2P mode'
                    : 'Offline mode · Local cache'}
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-zinc-400 dark:text-zinc-500 shrink-0">
                #{profile.peerId.slice(0, 6)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleSound}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  soundOn
                    ? 'border-teal-700/30 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300'
                    : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {soundOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                <span>{soundOn ? 'Sound On' : 'Muted'}</span>
              </button>

              {notifPermission !== 'unsupported' && (
                <button
                  type="button"
                  onClick={onToggleNotifications}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    alertsOn
                      ? 'border-teal-700/30 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300'
                      : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {alertsOn ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
                  <span>
                    {notifPermission === 'denied'
                      ? 'Alerts Blocked'
                      : alertsOn
                      ? 'Alerts On'
                      : 'Enable Alerts'}
                  </span>
                </button>
              )}

              {supportsWakeLock && (
                <button
                  type="button"
                  onClick={onToggleKeepAwake}
                  title="Keep screen awake so mobile doesn't sleep while on Wi-Fi"
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    keepAwake
                      ? 'border-teal-700/30 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300'
                      : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Zap className="h-3.5 w-3.5" />
                  <span>{keepAwake ? 'Awake On' : 'Keep Awake'}</span>
                </button>
              )}
            </div>
            {activePrivateRoom && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-teal-700/25 bg-teal-50/90 dark:bg-teal-950/40 px-3 py-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-teal-900 dark:text-teal-200 truncate flex items-center gap-1.5">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{activePrivateRoom.title}</span>
                  </p>
                  <p className="text-[11px] font-mono text-teal-700 dark:text-teal-400">
                    Code #{activePrivateRoom.roomCode} · Hidden from public
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={onSharePrivateRoom}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-teal-700 px-2.5 text-[11px] font-semibold text-white hover:bg-teal-800"
                  >
                    <Share2 className="h-3 w-3" />
                    <span>Invite</span>
                  </button>
                  <button
                    type="button"
                    onClick={onLeavePrivateRoom}
                    className="inline-flex min-h-[32px] items-center rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  >
                    Leave
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Segmented Switch: Chats vs Nearby */}
      <div className="p-3 border-b border-zinc-200 dark:border-zinc-800">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 p-1">
          <button
            type="button"
            onClick={() => setTab('chats')}
            className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'chats'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            Chats ({conversations.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('nearby')}
            className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'nearby'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            Nearby ({peers.length + bluetoothDevices.length})
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto">
        {tab === 'chats' ? (
          <div>
            {/* Private Room Create / Join quick bar */}
            <div className="grid grid-cols-2 gap-2 px-4 py-3 border-b border-zinc-100 dark:border-zinc-900 bg-zinc-50/50 dark:bg-zinc-900/30">
              <button
                type="button"
                onClick={onOpenCreateRoom}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span>Private Room</span>
              </button>
              <button
                type="button"
                onClick={onOpenJoinRoom}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-teal-400" />
                <span>Join with Code</span>
              </button>
            </div>

            {/* Multi-user Same Wi-Fi Room shortcut */}
            <button
              type="button"
              onClick={onOpenWifiRoom}
              className={`w-full flex items-center gap-3 px-4 py-3.5 text-left border-b border-zinc-100 dark:border-zinc-900 transition-colors ${
                activeConversationId === 'room:local-wifi'
                  ? 'bg-teal-50/70 dark:bg-teal-950/30'
                  : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/60'
              }`}
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-teal-700/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-400">
                <Users className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    Same Wi-Fi Group Room
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400 shrink-0">
                    {!activePrivateRoom && lanConnected ? 'Live' : 'Public'}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 truncate">
                  Open group chat for everyone on the same Wi-Fi
                </p>
              </div>
            </button>

            {conversations.filter((c) => c.id !== 'room:local-wifi').length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
                  No private conversations yet
                </p>
                <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  Check the Nearby tab to connect with devices on your Wi-Fi, or pair directly using a QR code.
                </p>
                <div className="pt-1 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTab('nearby')}
                    className="min-h-[40px] rounded-lg border border-zinc-200 dark:border-zinc-700 px-3.5 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    View Nearby Devices
                  </button>
                  <button
                    type="button"
                    onClick={onOpenPairing}
                    className="min-h-[40px] rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800"
                  >
                    Pair via QR
                  </button>
                </div>
              </div>
            ) : (
              <ul>
                {conversations
                  .filter((c) => c.id !== 'room:local-wifi')
                  .map((conv) => {
                    const isActive = conv.id === activeConversationId;
                    const livePeer = peers.find((p) => p.peerId === conv.peerId);
                    const isConnected = livePeer?.connectionState === 'connected' || livePeer?.source === 'lan';
                    const isUnlockedRoom =
                      conv.isPrivateRoom && conv.roomCode
                        ? unlockedRoomCodes.includes(conv.roomCode)
                        : false;

                    return (
                      <li
                        key={conv.id}
                        className={`group relative border-b border-zinc-100 dark:border-zinc-900 ${
                          isActive
                            ? 'bg-teal-50/70 dark:bg-teal-950/30'
                            : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/60'
                        }`}
                      >
                        <div className="flex items-center gap-3 px-4 py-3.5">
                          <button
                            type="button"
                            onClick={() => onSelectConversation(conv.id)}
                            className="flex flex-1 min-w-0 items-center gap-3 text-left"
                          >
                            <div
                              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                                conv.isPrivateRoom
                                  ? 'bg-teal-700/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-400'
                                  : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200'
                              }`}
                            >
                              {conv.isPrivateRoom ? (
                                <Lock className="h-4 w-4" />
                              ) : (
                                conv.title.slice(0, 1).toUpperCase()
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                  {conv.title}
                                </span>
                                <span className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
                                  {formatShortTime(conv.lastMessageAt)}
                                </span>
                              </div>
                              <div className="mt-0.5 flex items-center justify-between gap-2">
                                <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                                  {conv.isPrivateRoom
                                    ? conv.lastMessageText ||
                                      `Private #${conv.roomCode} · ${
                                        isUnlockedRoom ? 'Unlocked' : 'Password needed'
                                      }`
                                    : conv.lastMessageText ||
                                      `${transportLabel(conv.transport)} · ${
                                        isConnected ? 'Ready' : 'Offline'
                                      }`}
                                </p>
                                {conv.unreadCount > 0 && (
                                  <span className="text-xs font-semibold tabular-nums text-teal-700 dark:text-teal-400 shrink-0">
                                    {conv.unreadCount} new
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>

                          {confirmDeleteId === conv.id ? (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteConversation(conv.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="min-h-[34px] rounded-md bg-red-600 px-2.5 text-xs font-medium text-white hover:bg-red-700"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="min-h-[34px] rounded-md border border-zinc-200 dark:border-zinc-700 px-2 text-xs text-zinc-600 dark:text-zinc-300"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(conv.id)}
                              aria-label={`Delete chat with ${conv.title}`}
                              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 opacity-100 md:opacity-0 md:group-hover:opacity-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 hover:text-red-600 transition-opacity"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
              </ul>
            )}
          </div>
        ) : (
          <div className="p-4 space-y-5">
            {/* Section A: Same Wi-Fi / Room Members & Local Tabs */}
            <section>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  {activePrivateRoom ? (
                    <Lock className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                  ) : (
                    <Wifi className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                  )}
                  <span>
                    {activePrivateRoom
                      ? `Room Members (#${activePrivateRoom.roomCode})`
                      : 'Same Wi-Fi & Local Tabs'}
                  </span>
                </h2>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  {lanConnected
                    ? activePrivateRoom
                      ? 'Private scope'
                      : 'Discovery active'
                    : 'Local tabs only'}
                </span>
              </div>

              {peers.length === 0 ? (
                <p className="mt-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 p-3.5 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  {activePrivateRoom
                    ? 'Waiting for others to open your invite link and enter the room password. People outside this room cannot see you.'
                    : 'No other devices detected right now. Open NearChat on another device on the same Wi-Fi, create a Private Room for cross-city chat, or pair via QR code below.'}
                </p>
              ) : (
                <ul className="mt-2.5 divide-y divide-zinc-100 dark:divide-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                  {peers.map((peer) => (
                    <li key={peer.peerId}>
                      <button
                        type="button"
                        onClick={() => onConnectPeer(peer)}
                        className="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                            {peer.name}
                          </p>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                            {peer.deviceHint} ·{' '}
                            {peer.source === 'broadcast'
                              ? 'Same device'
                              : peer.lanPresence === 'away'
                              ? 'Screen locked · Buffered'
                              : 'Same Wi-Fi'}
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                          {peer.connectionState === 'connected'
                            ? 'Connected'
                            : peer.lanPresence === 'away'
                            ? 'Away'
                            : peer.connectionState === 'connecting'
                            ? 'Connecting...'
                            : 'Chat'}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Section B: Direct P2P QR / Pairing Code */}
            <section className="pt-4 border-t border-zinc-200 dark:border-zinc-800">
              <h2 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                <Radio className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                <span>Direct Peer-to-Peer (Zero Server)</span>
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                Connect directly over Wi-Fi or a phone&apos;s Mobile Hotspot with no internet and no discovery server.
              </p>
              <button
                type="button"
                onClick={onOpenPairing}
                className="mt-3 w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
              >
                <QrCode className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                Pair with QR or Pairing Code
              </button>
            </section>

            {/* Section C: Web Bluetooth */}
            <section className="pt-4 border-t border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <Bluetooth className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                  <span>Bluetooth (Web Bluetooth GATT)</span>
                </h2>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  {btCaps.supported ? 'Client ready' : 'Unavailable'}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                {btCaps.reason}
              </p>

              {bluetoothError && (
                <p className="mt-2 text-xs text-red-600 dark:text-red-400">{bluetoothError}</p>
              )}

              <button
                type="button"
                disabled={!btCaps.supported}
                onClick={onScanBluetooth}
                className="mt-3 w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <Bluetooth className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                Scan Bluetooth Devices
              </button>

              {bluetoothDevices.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {bluetoothDevices.map((dev) => (
                    <li
                      key={dev.id}
                      className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 text-xs space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {dev.name}
                        </span>
                        <span className="text-zinc-500 dark:text-zinc-400 shrink-0">
                          {dev.connected ? 'Connected' : 'Disconnected'}
                        </span>
                      </div>
                      <p className="text-zinc-500 dark:text-zinc-400 leading-relaxed">{dev.note}</p>
                      <div className="flex items-center gap-2 pt-1">
                        {dev.hasUartService && (
                          <button
                            type="button"
                            onClick={() => onOpenBluetoothChat(dev)}
                            className="min-h-[36px] rounded-lg bg-teal-700 px-3 text-xs font-medium text-white hover:bg-teal-800"
                          >
                            Open Chat
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDisconnectBluetooth(dev.id)}
                          className="min-h-[36px] rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 text-xs text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                        >
                          Disconnect
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </aside>
  );
};
