import React, { useEffect, useState } from 'react';
import { Check, Copy, Eye, EyeOff, KeyRound, Lock, Plus, Share2, X } from 'lucide-react';
import type { ActivePrivateRoom } from '../types/chat';

export type PrivateRoomModalMode = 'create' | 'join' | 'share';

interface PrivateRoomModalProps {
  initialMode: PrivateRoomModalMode;
  initialRoomCode?: string;
  activeRoom: ActivePrivateRoom | null;
  onClose: () => void;
  onRoomEntered: (params: {
    roomCode: string;
    title: string;
    roomToken: string;
    password: string;
    isNew: boolean;
  }) => void;
  onLeaveRoom?: () => void;
}

export function buildRoomInviteLink(roomCode: string): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.origin}/?room=${encodeURIComponent(roomCode.toUpperCase())}`;
}

export const PrivateRoomModal: React.FC<PrivateRoomModalProps> = ({
  initialMode,
  initialRoomCode = '',
  activeRoom,
  onClose,
  onRoomEntered,
  onLeaveRoom,
}) => {
  const [mode, setMode] = useState<PrivateRoomModalMode>(initialMode);

  // Create form state
  const [roomTitle, setRoomTitle] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [showCreatePw, setShowCreatePw] = useState(false);

  // Join form state
  const [joinCode, setJoinCode] = useState(initialRoomCode.toUpperCase());
  const [joinPassword, setJoinPassword] = useState('');
  const [showJoinPw, setShowJoinPw] = useState(false);
  const [roomPreview, setRoomPreview] = useState<{
    checked: boolean;
    exists: boolean;
    title?: string;
  }>({ checked: false, exists: true });

  // Share state
  const [shareRoom, setShareRoom] = useState<ActivePrivateRoom | null>(activeRoom);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
    if (initialRoomCode) {
      setJoinCode(initialRoomCode.toUpperCase());
    }
    setShareRoom(activeRoom);
    setError(null);
  }, [initialMode, initialRoomCode, activeRoom]);

  // Look up room existence & title safely when in Join mode
  useEffect(() => {
    if (mode !== 'join') return;
    const cleaned = joinCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6,12}$/.test(cleaned)) {
      setRoomPreview({ checked: false, exists: true });
      return;
    }

    let cancelled = false;
    fetch(`/api/rooms/${encodeURIComponent(cleaned)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { exists?: boolean; title?: string } | null) => {
        if (!cancelled && data) {
          setRoomPreview({
            checked: true,
            exists: Boolean(data.exists),
            title: data.title,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRoomPreview({ checked: false, exists: true });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [mode, joinCode]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (createPassword.trim().length < 4) {
      setError('Set a password with at least 4 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: roomTitle.trim(),
          password: createPassword,
        }),
      });
      const data = (await res.json()) as {
        roomCode?: string;
        title?: string;
        roomToken?: string;
        error?: string;
      };
      if (!res.ok || !data.roomCode || !data.roomToken) {
        setError(data.error || 'Could not create private room.');
        return;
      }

      const created: ActivePrivateRoom = {
        roomCode: data.roomCode,
        title: data.title || 'Private Room',
        roomToken: data.roomToken,
        createdAt: Date.now(),
      };
      setShareRoom(created);
      onRoomEntered({
        roomCode: created.roomCode,
        title: created.title,
        roomToken: created.roomToken,
        password: createPassword,
        isNew: true,
      });
      setMode('share');
    } catch {
      setError('Unable to reach server. Creating cross-city private rooms requires an active connection.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanedCode = joinCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6,12}$/.test(cleanedCode)) {
      setError('Enter a valid 6–12 character room code.');
      return;
    }
    if (!joinPassword) {
      setError('Enter the password set by the room creator.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/rooms/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomCode: cleanedCode,
          password: joinPassword,
        }),
      });
      const data = (await res.json()) as {
        roomCode?: string;
        title?: string;
        roomToken?: string;
        error?: string;
      };
      if (!res.ok || !data.roomCode || !data.roomToken) {
        setError(data.error || 'Could not join private room.');
        return;
      }

      onRoomEntered({
        roomCode: data.roomCode,
        title: data.title || 'Private Room',
        roomToken: data.roomToken,
        password: joinPassword,
        isNew: false,
      });
      onClose();
    } catch {
      setError('Unable to reach server. Joining a private room requires an active connection.');
    } finally {
      setSubmitting(false);
    }
  };

  const inviteLink = shareRoom ? buildRoomInviteLink(shareRoom.roomCode) : '';

  const handleCopyLink = async () => {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const handleCopyCode = async () => {
    if (!shareRoom) return;
    try {
      await navigator.clipboard.writeText(shareRoom.roomCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const handleNativeShare = async () => {
    if (!shareRoom || !inviteLink || typeof navigator.share !== 'function') return;
    try {
      await navigator.share({
        title: `Join "${shareRoom.title}" on NearChat`,
        text: `Open this private NearChat link and enter the room password to join "${shareRoom.title}".`,
        url: inviteLink,
      });
    } catch {
      // User dismissed native share sheet
    }
  };

  const isInvitePrompt = Boolean(initialRoomCode) && mode === 'join';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="private-room-modal-title"
    >
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 sm:p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-700/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-400">
              <Lock className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="private-room-modal-title"
                className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-zinc-100"
              >
                {mode === 'share'
                  ? 'Private Room Ready'
                  : isInvitePrompt
                  ? 'Enter Room Password'
                  : 'Private Room'}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {mode === 'share'
                  ? 'Only people with this link and your password can enter.'
                  : 'Password-protected & end-to-end encrypted across any distance.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close private room dialog"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {mode !== 'share' && (
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('create');
                setError(null);
              }}
              className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                mode === 'create'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Create Room
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('join');
                setError(null);
              }}
              className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                mode === 'join'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Join with Password
            </button>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {mode === 'create' && (
          <form onSubmit={handleCreateSubmit} className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="room-name-input"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Room Name (optional)
              </label>
              <input
                id="room-name-input"
                type="text"
                maxLength={40}
                value={roomTitle}
                onChange={(e) => setRoomTitle(e.target.value)}
                placeholder="e.g. Rahul & Friends"
                className="mt-1.5 w-full min-h-[42px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="create-room-password"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Set Room Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="create-room-password"
                  type={showCreatePw ? 'text' : 'password'}
                  autoFocus
                  maxLength={128}
                  value={createPassword}
                  onChange={(e) => {
                    setCreatePassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="At least 4 characters"
                  className="w-full min-h-[42px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 pl-3.5 pr-11 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-teal-700 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowCreatePw((v) => !v)}
                  aria-label={showCreatePw ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                >
                  {showCreatePw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                The password is never included in the invite link—people opening your link must enter this password to join.
              </p>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>{submitting ? 'Creating Room...' : 'Create Private Room & Get Link'}</span>
            </button>
          </form>
        )}

        {mode === 'join' && (
          <form onSubmit={handleJoinSubmit} className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="join-room-code"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Room Code
              </label>
              <input
                id="join-room-code"
                type="text"
                maxLength={12}
                value={joinCode}
                onChange={(e) => {
                  setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                  if (error) setError(null);
                }}
                placeholder="e.g. A7K9M2P4"
                className="mt-1.5 w-full min-h-[42px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3.5 py-2 font-mono text-sm tracking-wider uppercase text-zinc-900 dark:text-zinc-100 focus:border-teal-700 focus:outline-none"
              />
              {roomPreview.checked && (
                <p
                  className={`mt-1.5 text-xs ${
                    roomPreview.exists
                      ? 'text-teal-700 dark:text-teal-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {roomPreview.exists
                    ? `Room found: "${roomPreview.title || 'Private Room'}"`
                    : 'Room not found or expired. Ask the host for a fresh invite link.'}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="join-room-password"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="join-room-password"
                  type={showJoinPw ? 'text' : 'password'}
                  autoFocus={Boolean(initialRoomCode)}
                  maxLength={128}
                  value={joinPassword}
                  onChange={(e) => {
                    setJoinPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Enter password set by host"
                  className="w-full min-h-[42px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 pl-3.5 pr-11 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-teal-700 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowJoinPw((v) => !v)}
                  aria-label={showJoinPw ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                >
                  {showJoinPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || (roomPreview.checked && !roomPreview.exists)}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
            >
              <KeyRound className="h-4 w-4" />
              <span>{submitting ? 'Verifying...' : 'Unlock & Join Room'}</span>
            </button>
          </form>
        )}

        {mode === 'share' && shareRoom && (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Room</span>
                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                  {shareRoom.title}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Code</span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-1.5 font-mono text-sm font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                >
                  <span>{shareRoom.roomCode}</span>
                  {copiedCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Invite Link (Password Protected)
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={inviteLink}
                  onFocus={(e) => e.target.select()}
                  className="flex-1 min-h-[40px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-800 dark:text-zinc-200 select-all focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800 shrink-0"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedLink ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                Send this link to anyone, even in another city (with internet). When they open it, they will be prompted to enter your password.
              </p>
              {typeof window !== 'undefined' && window.location.hostname.startsWith('ais-dev-') && (
                <p className="mt-1.5 rounded-lg border border-amber-300/60 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-900 dark:text-amber-200">
                  You are currently on the private preview URL. For someone in another city to open your room link, open and create the room from the app&apos;s public Shared URL instead.
                </p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 px-3.5 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                >
                  <Share2 className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                  <span>Share Link</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[42px] inline-flex items-center justify-center rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                Open Room Chat
              </button>
            </div>

            {onLeaveRoom && (
              <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Only room members can see you right now.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onLeaveRoom();
                    onClose();
                  }}
                  className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline shrink-0"
                >
                  Leave Room
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
