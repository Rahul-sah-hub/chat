import React, { useEffect, useState } from 'react';
import { Check, Copy, QrCode, ScanLine, X } from 'lucide-react';
import { generateSafeId } from '../crypto/e2ee';
import type { PeerConnectionManager } from '../p2p/webrtcManager';
import { QRDisplay } from './QRDisplay';
import { QRScanner } from './QRScanner';

interface PairingModalProps {
  webrtc: PeerConnectionManager;
  onClose: () => void;
  onPaired: (peer: {
    peerId: string;
    peerName: string;
    peerPublicKey: string;
    safetyCode: string;
  }) => void;
}

export const PairingModal: React.FC<PairingModalProps> = ({ webrtc, onClose, onPaired }) => {
  const [tab, setTab] = useState<'create' | 'join'>('create');

  // Create Invite state
  const [tempSessionId] = useState(() => `manual-${generateSafeId()}`);
  const [offerCode, setOfferCode] = useState('');
  const [generatingOffer, setGeneratingOffer] = useState(false);
  const [answerInput, setAnswerInput] = useState('');
  const [scanAnswerOpen, setScanAnswerOpen] = useState(false);

  // Join Device state
  const [inviteInput, setInviteInput] = useState('');
  const [scanInviteOpen, setScanInviteOpen] = useState(false);
  const [generatedAnswer, setGeneratedAnswer] = useState('');
  const [joinedPeer, setJoinedPeer] = useState<{
    peerId: string;
    peerName: string;
    peerPublicKey: string;
    safetyCode: string;
  } | null>(null);

  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    if (tab === 'create' && !offerCode) {
      setGeneratingOffer(true);
      setError('');
      webrtc
        .createManualOfferCode(tempSessionId)
        .then((code) => {
          if (active) setOfferCode(code);
        })
        .catch((err) => {
          if (active) setError(err instanceof Error ? err.message : 'Failed to create invite.');
        })
        .finally(() => {
          if (active) setGeneratingOffer(false);
        });
    }
    return () => {
      active = false;
    };
  }, [tab, offerCode, tempSessionId, webrtc]);

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Clipboard unavailable — select and copy the code manually.');
    }
  };

  const handleCompleteHost = async (rawAnswer: string) => {
    setError('');
    setBusy(true);
    try {
      const peer = await webrtc.completeManualAnswerCode(tempSessionId, rawAnswer);
      onPaired(peer);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete pairing.');
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptInvite = async (rawOffer: string) => {
    setError('');
    setBusy(true);
    try {
      const result = await webrtc.acceptManualOfferCode(rawOffer);
      setGeneratedAnswer(result.answerCode);
      setJoinedPeer({
        peerId: result.peerId,
        peerName: result.peerName,
        peerPublicKey: result.peerPublicKey,
        safetyCode: result.safetyCode,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid invite code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pairing-modal-title"
    >
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 sm:p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="pairing-modal-title" className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
              Pair Offline via QR or Code
            </h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Works offline on Wi-Fi or mobile hotspot, or across cities over the internet via STUN P2P.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pairing dialog"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-zinc-100 dark:bg-zinc-800 p-1">
          <button
            type="button"
            onClick={() => {
              setTab('create');
              setError('');
            }}
            className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'create'
                ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            1. Create Invite
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('join');
              setError('');
            }}
            className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'join'
                ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            2. Join Device
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {tab === 'create' ? (
          <div className="mt-5 space-y-5">
            <div>
              <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Step A: Share this QR or Invite Code with the nearby device
              </p>
              <div className="mt-3 flex flex-col items-center">
                {generatingOffer ? (
                  <div className="h-[220px] w-[220px] rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-xs text-zinc-500">
                    Gathering local candidates...
                  </div>
                ) : (
                  offerCode && <QRDisplay value={offerCode} label="Pairing invite QR code" />
                )}
              </div>

              {offerCode && (
                <div className="mt-3 flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={offerCode}
                    aria-label="Invite pairing code"
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                    className="flex-1 min-h-[40px] rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 font-mono text-xs text-zinc-700 dark:text-zinc-300"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopy(offerCode)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 shrink-0"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-teal-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Step B: Enter their Response Code to connect
                </p>
                <button
                  type="button"
                  onClick={() => setScanAnswerOpen((v) => !v)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                >
                  <ScanLine className="h-3.5 w-3.5" />
                  {scanAnswerOpen ? 'Hide Scanner' : 'Scan QR'}
                </button>
              </div>

              {scanAnswerOpen && (
                <QRScanner
                  onScan={(val) => {
                    setScanAnswerOpen(false);
                    setAnswerInput(val);
                    handleCompleteHost(val);
                  }}
                  onCancel={() => setScanAnswerOpen(false)}
                />
              )}

              <textarea
                rows={2}
                value={answerInput}
                onChange={(e) => setAnswerInput(e.target.value)}
                placeholder="Paste NC1:... response code here"
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-teal-700 focus:outline-none"
              />

              <button
                type="button"
                disabled={busy || !answerInput.trim()}
                onClick={() => handleCompleteHost(answerInput)}
                className="w-full min-h-[44px] rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
              >
                {busy ? 'Connecting...' : 'Connect Direct P2P'}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            {!generatedAnswer ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Scan the host&apos;s QR or paste their Invite Code
                  </p>
                  <button
                    type="button"
                    onClick={() => setScanInviteOpen((v) => !v)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    {scanInviteOpen ? 'Hide Camera' : 'Scan QR'}
                  </button>
                </div>

                {scanInviteOpen && (
                  <QRScanner
                    onScan={(val) => {
                      setScanInviteOpen(false);
                      setInviteInput(val);
                      handleAcceptInvite(val);
                    }}
                    onCancel={() => setScanInviteOpen(false)}
                  />
                )}

                <textarea
                  rows={3}
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value)}
                  placeholder="Paste NC1:... invite code here"
                  className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-teal-700 focus:outline-none"
                />

                <button
                  type="button"
                  disabled={busy || !inviteInput.trim()}
                  onClick={() => handleAcceptInvite(inviteInput)}
                  className="w-full min-h-[44px] rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
                >
                  {busy ? 'Creating Response...' : 'Generate Response Code'}
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Show this Response QR or send the code back to{' '}
                  <strong className="text-zinc-900 dark:text-zinc-100">
                    {joinedPeer?.peerName}
                  </strong>
                  :
                </p>

                <div className="flex justify-center">
                  <QRDisplay value={generatedAnswer} label="Pairing response QR code" />
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={generatedAnswer}
                    aria-label="Response pairing code"
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                    className="flex-1 min-h-[40px] rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 font-mono text-xs text-zinc-700 dark:text-zinc-300"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopy(generatedAnswer)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 shrink-0"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-teal-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>

                {joinedPeer && (
                  <button
                    type="button"
                    onClick={() => onPaired(joinedPeer)}
                    className="w-full min-h-[44px] rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 transition-colors"
                  >
                    Open Chat with {joinedPeer.peerName}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
