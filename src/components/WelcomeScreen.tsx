import React, { useState } from 'react';
import { MessageSquare, Moon, ShieldCheck, Sun, Wifi } from 'lucide-react';
import type { ThemeMode } from '../types/chat';
import { PWAInstallButton } from './PWAInstallButton';

interface WelcomeScreenProps {
  initialTheme: ThemeMode;
  pendingInviteCode?: string | null;
  onToggleTheme: () => void;
  onComplete: (displayName: string) => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  initialTheme,
  pendingInviteCode,
  onToggleTheme,
  onComplete,
}) => {
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim();
    if (cleaned.length < 2) {
      setError('Enter a display name (at least 2 characters).');
      return;
    }
    onComplete(cleaned.slice(0, 32));
  };

  return (
    <div className="min-h-dvh flex flex-col bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
      <header className="flex items-center justify-between gap-4 px-5 py-4 border-b border-zinc-200/80 dark:border-zinc-800/80 bg-white/80 dark:bg-zinc-950/80 backdrop-blur-md">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white">
            <MessageSquare className="h-4 w-4" aria-hidden="true" />
          </div>
          <span className="text-base font-bold tracking-tight whitespace-nowrap">NearChat</span>
        </div>

        <div className="flex items-center gap-2">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={initialTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            {initialTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-5 sm:p-8">
        <div className="w-full max-w-lg rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 sm:p-8 shadow-xs">
          {pendingInviteCode && (
            <div className="mb-4 rounded-xl border border-teal-700/25 bg-teal-50 dark:bg-teal-950/40 px-3.5 py-2.5 text-xs text-teal-900 dark:text-teal-200">
              Invited to Private Room <span className="font-mono font-semibold">#{pendingInviteCode}</span>. Enter your display name to continue to the room password.
            </div>
          )}
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 text-balance">
            Private messaging without internet.
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
            Message nearby devices over the same Wi-Fi network, mobile hotspot QR codes, or password-protected private rooms. Everything stays on your device.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="display-name"
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Your display name
              </label>
              <input
                id="display-name"
                type="text"
                autoFocus
                maxLength={32}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError('');
                }}
                placeholder="e.g. Alex"
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-base text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-teal-700 dark:focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
              />
              {error && (
                <p className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                  {error}
                </p>
              )}
            </div>

            <button
              type="submit"
              className="w-full min-h-[48px] rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-800 active:scale-[0.99] transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
            >
              Continue to Chats
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-zinc-600 dark:text-zinc-400">
            <div className="flex items-start gap-2.5">
              <Wifi className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-medium text-zinc-900 dark:text-zinc-200">Local Wi-Fi &amp; Hotspot P2P</p>
                <p className="mt-0.5 leading-relaxed">Auto-discovers peers on the same Wi-Fi, or pairs directly via QR code with zero servers.</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-medium text-zinc-900 dark:text-zinc-200">No Account, Local Only</p>
                <p className="mt-0.5 leading-relaxed">No email, phone number, or cloud database. History is stored in IndexedDB on this device.</p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
