import React from 'react';
import { WifiOff, Wifi } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const { isOnline, justReconnected } = useOnlineStatus();

  if (isOnline && !justReconnected) return null;

  if (!isOnline) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-20 md:bottom-4 left-4 z-[95] flex items-center gap-2 rounded-2xl bg-amber-500/95 dark:bg-amber-600/95 backdrop-blur-md px-3.5 py-2 text-xs font-bold text-white shadow-lg border border-amber-400/40"
      >
        <WifiOff className="w-3.5 h-3.5 shrink-0" />
        <span>Offline Mode &mdash; Viewing cached fixtures &amp; tournament data</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-4 left-4 z-[95] flex items-center gap-2 rounded-2xl bg-emerald-500/95 backdrop-blur-md px-3.5 py-2 text-xs font-bold text-white shadow-lg border border-emerald-400/40"
    >
      <Wifi className="w-3.5 h-3.5 shrink-0" />
      <span>Back Online &mdash; Syncing live updates</span>
    </div>
  );
};
