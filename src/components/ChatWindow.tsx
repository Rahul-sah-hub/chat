import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  Download,
  Film,
  ImagePlus,
  KeyRound,
  Lock,
  QrCode,
  RefreshCw,
  Send,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  ActivePrivateRoom,
  ChatMessage,
  ConnectionState,
  Conversation,
  MediaAttachment,
} from '../types/chat';
import { formatBytes, prepareMediaForSending } from '../utils/media';

interface ChatWindowProps {
  conversation: Conversation | null;
  messages: ChatMessage[];
  connectionState: ConnectionState;
  peerLanPresence?: 'online' | 'away';
  lanConnected: boolean;
  activePrivateRoom: ActivePrivateRoom | null;
  isPrivateRoomUnlocked: boolean;
  transferProgress: Record<string, number>;
  onBack: () => void;
  onSendMessage: (text: string, media?: MediaAttachment) => Promise<void>;
  onDeleteMessage: (messageId: string) => void;
  onDeleteConversation: (conversationId: string) => void;
  onReconnectPeer: () => void;
  onOpenPairing: () => void;
  onOpenPrivateRoomModal: () => void;
  onUnlockPrivateRoom: (roomCode: string) => void;
  onSharePrivateRoom: () => void;
}

function formatMessageTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

interface MediaMessageViewProps {
  media: MediaAttachment;
  isOwn: boolean;
  onPreviewImage: (url: string, fileName: string) => void;
}

const MediaMessageView: React.FC<MediaMessageViewProps> = ({
  media,
  isOwn,
  onPreviewImage,
}) => {
  const [objectUrl, setObjectUrl] = useState<string>('');
  const [mediaLoadError, setMediaLoadError] = useState(false);

  useEffect(() => {
    const url = URL.createObjectURL(media.blob);
    setObjectUrl(url);
    setMediaLoadError(false);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [media.blob]);

  if (!objectUrl) return null;

  return (
    <div className="mb-1.5 space-y-1.5">
      {media.kind === 'image' ? (
        mediaLoadError ? (
          <div
            className={`rounded-xl border p-3 text-xs ${
              isOwn
                ? 'border-teal-600 bg-teal-800/40 text-teal-50'
                : 'border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            <p className="font-medium truncate">{media.fileName}</p>
            <p className="mt-0.5 opacity-80">Preview unavailable in this browser ({media.mimeType})</p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onPreviewImage(objectUrl, media.fileName)}
            className="block w-full overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-500"
          >
            <img
              src={objectUrl}
              alt={media.fileName}
              onError={() => setMediaLoadError(true)}
              className="max-h-72 w-full rounded-xl object-cover bg-black/5"
            />
          </button>
        )
      ) : (
        <div className="overflow-hidden rounded-xl bg-black">
          <video
            src={objectUrl}
            controls
            playsInline
            preload="metadata"
            onError={() => setMediaLoadError(true)}
            className="max-h-72 w-full rounded-xl"
          />
          {mediaLoadError && (
            <p className="px-3 py-2 text-xs text-zinc-300">
              Video codec not supported inline on this browser. Tap Save below to open it directly.
            </p>
          )}
        </div>
      )}

      <div
        className={`flex items-center justify-between gap-3 text-[11px] ${
          isOwn ? 'text-teal-100/90' : 'text-zinc-500 dark:text-zinc-400'
        }`}
      >
        <span className="truncate">{media.fileName} · {formatBytes(media.size)}</span>
        <a
          href={objectUrl}
          download={media.fileName}
          className={`inline-flex items-center gap-1 font-medium underline underline-offset-2 shrink-0 ${
            isOwn ? 'text-white hover:text-teal-100' : 'text-teal-700 dark:text-teal-400'
          }`}
        >
          <Download className="h-3 w-3" />
          Save
        </a>
      </div>
    </div>
  );
};

export const ChatWindow: React.FC<ChatWindowProps> = ({
  conversation,
  messages,
  connectionState,
  peerLanPresence,
  lanConnected,
  activePrivateRoom,
  isPrivateRoomUnlocked,
  transferProgress,
  onBack,
  onSendMessage,
  onDeleteMessage,
  onDeleteConversation,
  onReconnectPeer,
  onOpenPairing,
  onOpenPrivateRoomModal,
  onUnlockPrivateRoom,
  onSharePrivateRoom,
}) => {
  const [draft, setDraft] = useState('');
  const [pendingMedia, setPendingMedia] = useState<MediaAttachment | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string>('');
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [preparingMedia, setPreparingMedia] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [lightbox, setLightbox] = useState<{ url: string; fileName: string } | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [messages.length, conversation?.id]);

  useEffect(() => {
    setConfirmClear(false);
    setPendingMedia(null);
    setMediaError(null);
  }, [conversation?.id]);

  useEffect(() => {
    if (!pendingMedia) {
      setPendingPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(pendingMedia.blob);
    setPendingPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [pendingMedia]);

  if (!conversation) {
    return (
      <main className="hidden md:flex flex-1 flex-col items-center justify-center bg-zinc-50 dark:bg-zinc-900/40 p-8 text-center">
        <div className="max-w-sm space-y-3">
          <h2 className="text-xl font-semibold text-zinc-900 dark:text-zinc-100">
            Select a conversation
          </h2>
          <p className="text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">
            Choose a chat from the sidebar, create a password-protected Private Room for any city, or pair directly with a nearby phone via QR code.
          </p>
          <div className="pt-2 flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={onOpenPrivateRoomModal}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 transition-colors"
            >
              <Lock className="h-4 w-4" />
              Create Private Room
            </button>
            <button
              type="button"
              onClick={onOpenPairing}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 py-2 text-sm font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
            >
              <QrCode className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              Pair via QR Code
            </button>
          </div>
        </div>
      </main>
    );
  }

  const isRoom = conversation.type === 'room';
  const isPrivateRoom = Boolean(conversation.isPrivateRoom);
  const isBluetooth = conversation.transport === 'bluetooth';
  const isBroadcast = conversation.transport === 'broadcast';
  const isThisPrivateRoomActive =
    isPrivateRoom && activePrivateRoom?.roomCode === conversation.roomCode;
  const canSend =
    (isRoom && (!isPrivateRoom || isPrivateRoomUnlocked)) ||
    isBroadcast ||
    isBluetooth ||
    connectionState === 'connected' ||
    lanConnected;

  const statusText = isPrivateRoom
    ? !isPrivateRoomUnlocked
      ? 'Locked · Enter room password to reconnect'
      : isThisPrivateRoomActive && lanConnected
      ? `Private Room #${conversation.roomCode} · Live`
      : `Private Room #${conversation.roomCode} · Reconnecting...`
    : isRoom
    ? lanConnected && !activePrivateRoom
      ? 'Same Wi-Fi connected'
      : activePrivateRoom
      ? 'Paused while in Private Room'
      : 'Offline · Messages queue until Wi-Fi connects'
    : connectionState === 'connected'
    ? 'Connected · Direct P2P'
    : isBroadcast
    ? 'Same-device tab channel'
    : peerLanPresence === 'away' && lanConnected
    ? 'Screen locked · Buffered on Wi-Fi'
    : lanConnected && conversation.transport !== 'bluetooth'
    ? 'Same Wi-Fi ready'
    : 'Standby · Messages queue until connected';

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setMediaError(null);
    setPreparingMedia(true);
    try {
      const prepared = await prepareMediaForSending(file);
      setPendingMedia(prepared);
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Could not attach file.');
    } finally {
      setPreparingMedia(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if ((!text && !pendingMedia) || sending) return;

    const mediaToSend = pendingMedia || undefined;
    setSending(true);
    setDraft('');
    setPendingMedia(null);
    setMediaError(null);
    try {
      await onSendMessage(text, mediaToSend);
    } finally {
      setSending(false);
    }
  };

  return (
    <main className="flex flex-1 flex-col h-full min-w-0 bg-zinc-50 dark:bg-zinc-900/30">
      {/* Chat Header */}
      <header className="flex items-center justify-between gap-3 px-3 sm:px-5 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to chats"
            className="md:hidden inline-flex h-11 w-11 items-center justify-center rounded-xl text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 shrink-0"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-700/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-400 font-semibold text-sm">
            {isPrivateRoom ? (
              <Lock className="h-4 w-4" />
            ) : isRoom ? (
              <Users className="h-5 w-5" />
            ) : (
              conversation.title.slice(0, 1).toUpperCase()
            )}
          </div>

          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              {conversation.title}
            </h1>
            <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 truncate">
              <span>{statusText}</span>
              {(!isRoom || isPrivateRoom) && conversation.safetyCode && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    {conversation.safetyCode}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isPrivateRoom && isPrivateRoomUnlocked && (
            <button
              type="button"
              onClick={onSharePrivateRoom}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Invite Link</span>
            </button>
          )}
          {isPrivateRoom && !isPrivateRoomUnlocked && conversation.roomCode && (
            <button
              type="button"
              onClick={() => onUnlockPrivateRoom(conversation.roomCode!)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Unlock</span>
            </button>
          )}
          {!isRoom && !isBluetooth && connectionState !== 'connected' && lanConnected && (
            <button
              type="button"
              onClick={onReconnectPeer}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Connect P2P</span>
            </button>
          )}

          {confirmClear ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onDeleteConversation(conversation.id)}
                className="min-h-[38px] rounded-lg bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700"
              >
                Delete Chat
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="min-h-[38px] rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 text-xs text-zinc-600 dark:text-zinc-300"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              aria-label="Delete conversation"
              title="Delete conversation"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800 hover:text-red-600"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* Message List */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              No messages yet
            </p>
            <p className="mt-1 max-w-xs text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              Send text, photos, or videos directly without internet. Everything is stored locally on your device.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const pct = transferProgress[msg.id];
            return (
              <div
                key={msg.id}
                className={`group flex flex-col ${msg.isOwn ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`flex items-end gap-1.5 max-w-[85%] sm:max-w-[70%] ${
                    msg.isOwn ? 'flex-row-reverse' : 'flex-row'
                  }`}
                >
                  <div
                    className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-2xs ${
                      msg.isOwn
                        ? 'bg-teal-700 text-white rounded-br-xs'
                        : 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 border border-zinc-200/80 dark:border-zinc-700/80 rounded-bl-xs'
                    }`}
                  >
                    {!msg.isOwn && (
                      <p className="mb-1 text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                        {msg.senderName}
                      </p>
                    )}

                    {msg.media && (
                      <MediaMessageView
                        media={msg.media}
                        isOwn={msg.isOwn}
                        onPreviewImage={(url, fileName) => setLightbox({ url, fileName })}
                      />
                    )}

                    {msg.text && (
                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    )}

                    <div
                      className={`mt-1 flex items-center justify-end gap-1.5 text-[11px] tabular-nums ${
                        msg.isOwn ? 'text-teal-100/90' : 'text-zinc-400 dark:text-zinc-500'
                      }`}
                    >
                      <span>{formatMessageTime(msg.timestamp)}</span>
                      {msg.isOwn && (
                        <span className="inline-flex items-center" title={`Status: ${msg.status}`}>
                          {msg.status === 'delivered' && (
                            <CheckCheck className="h-3.5 w-3.5" aria-label="Delivered" />
                          )}
                          {msg.status === 'sent' && <Check className="h-3.5 w-3.5" aria-label="Sent" />}
                          {msg.status === 'queued' && (
                            <span className="inline-flex items-center gap-1" title="Queued until peer wakes or reconnects">
                              <Clock className="h-3 w-3" aria-hidden="true" />
                              Queued
                            </span>
                          )}
                          {msg.status === 'sending' && (
                            <span>{typeof pct === 'number' && pct > 0 && pct < 100 ? `Sending ${pct}%` : 'Sending'}</span>
                          )}
                          {msg.status === 'failed' && (
                            <span className="inline-flex items-center gap-0.5 text-red-200">
                              <AlertCircle className="h-3 w-3" />
                              Failed
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onDeleteMessage(msg.id)}
                    aria-label="Delete message"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 hover:text-red-600 transition-opacity"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Sleep / Locked / Queued Hint */}
      {isPrivateRoom && !isPrivateRoomUnlocked && conversation.roomCode ? (
        <div className="mx-4 mb-2 rounded-xl border border-teal-700/30 bg-teal-50 dark:bg-teal-950/40 px-3.5 py-2.5 text-xs text-teal-900 dark:text-teal-200 flex items-center justify-between gap-3">
          <span>
            This private room is locked in this session. Enter the password to unlock and send/receive messages.
          </span>
          <button
            type="button"
            onClick={() => onUnlockPrivateRoom(conversation.roomCode!)}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 shrink-0"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>Enter Password</span>
          </button>
        </div>
      ) : peerLanPresence === 'away' && lanConnected && !isRoom ? (
        <div className="mx-4 mb-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 py-2 text-xs text-zinc-600 dark:text-zinc-300">
          Peer&apos;s phone screen appears locked. Messages are buffered on your local Wi-Fi and delivered as soon as it wakes.
        </div>
      ) : !canSend ? (
        <div className="mx-4 mb-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 py-2 text-xs text-zinc-600 dark:text-zinc-300 flex items-center justify-between gap-2">
          <span>Waiting for device. Messages queue locally and send automatically when reconnected.</span>
          {!isRoom && (
            <button
              type="button"
              onClick={onOpenPairing}
              className="font-semibold text-teal-700 dark:text-teal-400 underline underline-offset-2 shrink-0"
            >
              Pair QR
            </button>
          )}
        </div>
      ) : null}

      {/* Media Preparation / Validation Error */}
      {mediaError && (
        <div className="mx-4 mb-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
          <span>{mediaError}</span>
          <button
            type="button"
            onClick={() => setMediaError(null)}
            aria-label="Dismiss error"
            className="p-1"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Selected Photo / Video Preview Bar */}
      {pendingMedia && (
        <div className="mx-3 sm:mx-4 mb-2 flex items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2.5">
          <div className="flex items-center gap-3 min-w-0">
            {pendingMedia.kind === 'image' && pendingPreviewUrl ? (
              <img
                src={pendingPreviewUrl}
                alt={pendingMedia.fileName}
                className="h-12 w-12 rounded-lg object-cover shrink-0 border border-zinc-200 dark:border-zinc-700"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-teal-700/10 text-teal-700 dark:text-teal-400 shrink-0">
                <Film className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                {pendingMedia.fileName}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                {pendingMedia.kind === 'image' ? 'Photo' : 'Video'} · {formatBytes(pendingMedia.size)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setPendingMedia(null)}
            aria-label="Remove attachment"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 px-3 sm:px-4 py-3 pb-safe border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shrink-0"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          onChange={handleFileChange}
          className="hidden"
          aria-hidden="true"
        />

        <button
          type="button"
          disabled={isBluetooth || preparingMedia || sending}
          onClick={() => fileInputRef.current?.click()}
          aria-label="Attach photo or video"
          title={
            isBluetooth
              ? 'Photos and videos require Wi-Fi or WebRTC P2P'
              : 'Share photo or video (iPhone & Android)'
          }
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors shrink-0"
        >
          <ImagePlus className="h-5 w-5" />
        </button>

        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            preparingMedia
              ? 'Preparing photo/video...'
              : pendingMedia
              ? 'Add a caption (optional)...'
              : 'Message...'
          }
          aria-label="Message text"
          className="flex-1 min-h-[44px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3.5 py-2 text-base text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-teal-700 dark:focus:border-teal-500 focus:bg-white dark:focus:bg-zinc-950 focus:outline-none"
        />
        <button
          type="submit"
          disabled={(!draft.trim() && !pendingMedia) || sending || preparingMedia}
          aria-label="Send message"
          className="inline-flex h-11 w-11 sm:w-auto sm:px-4 items-center justify-center gap-1.5 rounded-xl bg-teal-700 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-45 transition-colors shrink-0"
        >
          <Send className="h-4 w-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>

      {/* Fullscreen Image Lightbox */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-black/90 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
        >
          <div className="flex items-center justify-between gap-4 pb-3 text-white">
            <span className="text-sm font-medium truncate">{lightbox.fileName}</span>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={lightbox.url}
                download={lightbox.fileName}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/25"
              >
                <Download className="h-4 w-4" />
                Save
              </a>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                aria-label="Close preview"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-white/15 text-white hover:bg-white/25"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div
            className="flex-1 flex items-center justify-center overflow-hidden"
            onClick={() => setLightbox(null)}
          >
            <img
              src={lightbox.url}
              alt={lightbox.fileName}
              onClick={(e) => e.stopPropagation()}
              className="max-h-full max-w-full object-contain rounded-lg"
            />
          </div>
        </div>
      )}
    </main>
  );
};
