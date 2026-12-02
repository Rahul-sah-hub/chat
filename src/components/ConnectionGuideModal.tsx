import React, { useEffect, useState } from 'react';
import { Bluetooth, Globe, Laptop, QrCode, Wifi, X } from 'lucide-react';
import { getBluetoothCapabilities } from '../discovery/lanDiscovery';
import { QRDisplay } from './QRDisplay';

interface ConnectionGuideModalProps {
  lanConnected: boolean;
  onClose: () => void;
}

interface LanInfo {
  port: number;
  addresses: string[];
  connectedCount: number;
}

export const ConnectionGuideModal: React.FC<ConnectionGuideModalProps> = ({
  lanConnected,
  onClose,
}) => {
  const [lanInfo, setLanInfo] = useState<LanInfo | null>(null);
  const btCaps = getBluetoothCapabilities();

  useEffect(() => {
    let active = true;
    fetch('/api/lan-info')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: LanInfo | null) => {
        if (active && data) setLanInfo(data);
      })
      .catch(() => {
        // Offline / static cache mode
      });
    return () => {
      active = false;
    };
  }, []);

  const primaryLanUrl =
    lanInfo && lanInfo.addresses.length > 0
      ? `http://${lanInfo.addresses[0]}:${lanInfo.port}`
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guide-modal-title"
    >
      <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 sm:p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="guide-modal-title" className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
              How Offline Connections Work
            </h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Honest browser capabilities and practical ways to chat without internet.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close connection guide"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4 text-sm">
          <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
            <div className="flex items-center gap-2 font-semibold text-zinc-900 dark:text-zinc-100">
              <Wifi className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <span>1. Same Wi-Fi Network</span>
              <span className="ml-auto text-xs font-normal text-zinc-500 dark:text-zinc-400">
                {lanConnected ? 'Local LAN active' : 'Standby / Offline cache'}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
              Browsers block raw multicast (mDNS) discovery on their own. When NearChat is hosted on a device on your Wi-Fi (even with zero internet), devices opening that local IP discover each other automatically and establish direct WebRTC DataChannels.
            </p>
            {primaryLanUrl && (
              <div className="mt-3 pt-3 border-t border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row items-center gap-4">
                <QRDisplay value={primaryLanUrl} size={130} label="Same Wi-Fi address QR" />
                <div className="text-xs text-zinc-600 dark:text-zinc-300 space-y-1">
                  <p className="font-medium text-zinc-900 dark:text-zinc-100">Open on another phone on this Wi-Fi:</p>
                  {lanInfo?.addresses.map((ip) => (
                    <p key={ip} className="font-mono text-teal-700 dark:text-teal-400 select-all">
                      http://{ip}:{lanInfo.port}
                    </p>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
            <div className="flex items-center gap-2 font-semibold text-zinc-900 dark:text-zinc-100">
              <QrCode className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <span>2. Direct Peer-to-Peer (QR / Mobile Hotspot)</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
              Browsers do not expose native OS Wi-Fi Direct APIs, so the closest standard is serverless{' '}
              <strong>WebRTC DataChannels</strong> over local host ICE candidates. Turn on one phone&apos;s Mobile Hotspot (no cellular data needed), connect the second phone, and exchange the QR or Pairing Code to chat directly device-to-device.
            </p>
          </section>

          <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
            <div className="flex items-center gap-2 font-semibold text-zinc-900 dark:text-zinc-100">
              <Bluetooth className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <span>3. Bluetooth (Web Bluetooth API)</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
              {btCaps.reason}
            </p>
          </section>

          <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
            <div className="flex items-center gap-2 font-semibold text-zinc-900 dark:text-zinc-100">
              <Laptop className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <span>4. Same-Device Tabs (BroadcastChannel)</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
              Open NearChat in a second browser window or tab on the same device to test offline discovery, end-to-end encryption, and real-time message delivery even in airplane mode.
            </p>
          </section>

          <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
            <div className="font-semibold text-zinc-900 dark:text-zinc-100">
              5. Mobile Screen Lock &amp; Sleep Limitations
            </div>
            <p className="mt-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
              When a phone screen locks for more than ~15–30 seconds, iOS and Android pause background browser WebRTC/WebSocket connections to save battery. True background wake-up push notifications require Apple APNs or Google FCM (which need internet). Without internet, NearChat keeps encrypted messages queued locally and on your Same Wi-Fi host so they deliver with a sound and notification as soon as the phone wakes—or tap <strong>Keep Awake</strong> in the sidebar to prevent the screen from sleeping while chatting.
            </p>
          </section>

          <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
            <div className="flex items-center gap-2 font-semibold text-zinc-900 dark:text-zinc-100">
              <Globe className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <span>6. Different Cities (With Internet)</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
              To message someone in another city, both people need an internet connection and should open the app&apos;s <strong>Shared App URL</strong>. Create a password-protected <strong>Private Room</strong> and send them the invite link—they enter your password to join an isolated, end-to-end encrypted room with STUN direct P2P and encrypted relay fallback for text, photos, and videos.
            </p>
          </section>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full min-h-[44px] rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 transition-colors"
        >
          Close
        </button>
      </div>
    </div>
  );
};
