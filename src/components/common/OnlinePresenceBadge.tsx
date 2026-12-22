import React from 'react';

interface OnlinePresenceBadgeProps {
  onlineCount: number;
  isLoading?: boolean;
}

export const OnlinePresenceBadge: React.FC<OnlinePresenceBadgeProps> = ({
  onlineCount
}) => {
  return (
    <div
      aria-label={`${onlineCount} ${onlineCount === 1 ? 'person' : 'people'} online`}
      title={`${onlineCount} ${onlineCount === 1 ? 'person' : 'people'} online`}
      className="flex items-center gap-1 sm:gap-1.5 h-9 md:h-10 px-2 sm:px-2.5 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 shadow-2xs select-none shrink-0"
    >
      <span className="relative flex h-1.5 w-1.5 sm:h-2 sm:w-2 shrink-0">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
        <span className="relative inline-flex rounded-full h-1.5 w-1.5 sm:h-2 sm:w-2 bg-emerald-500"></span>
      </span>
      <span className="font-black text-xs tabular-nums leading-none">
        {onlineCount}
      </span>
      <span className="hidden sm:inline text-[10px] font-black uppercase tracking-wider text-emerald-800/80 dark:text-emerald-300/80">
        Online
      </span>
    </div>
  );
};
