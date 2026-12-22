import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Trophy, ChevronRight, Activity, Search, X, Heart, Lock, Coins, Database } from 'lucide-react';
import { Tournament } from '../../types';
import { AnimatePresence } from 'motion/react';
import { User as FirebaseUser } from 'firebase/auth';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { getCachedTournamentIds } from '../../utils/offlineCache';

interface HomeViewProps {
  tournaments: Tournament[];
  onSelectTournament: (t: Tournament) => void;
  user: FirebaseUser | null;
  followedIds: string[];
  searchQuery?: string;
  onlineCount?: number;
}

export const HomeView: React.FC<HomeViewProps> = ({ 
  tournaments, 
  onSelectTournament,
  user,
  followedIds,
  searchQuery = '',
  onlineCount
}) => {
  const [internalSearchQuery, setInternalSearchQuery] = useState('');
  const [isSearchExpanded, setIsSearchExpanded] = useState(false);
  const [filter, setFilter] = useState<'all' | 'followed'>('all');
  const { isOnline } = useOnlineStatus();
  const cachedTournamentIds = useMemo(() => new Set(getCachedTournamentIds()), [tournaments]);

  const effectiveSearch = (searchQuery || internalSearchQuery).trim().toLowerCase();

  const filteredTournaments = tournaments
    .filter(t => {
      // If tournament is private/unlisted (isPublic === false), only show if creator, editor, or following
      if (t.isPublic === false) {
        const canView = (user && t.creatorId === user.uid) ||
                        (user && t.editors?.includes(user.uid)) ||
                        followedIds.includes(t.id);
        if (!canView) return false;
      }
      if (filter === 'followed') {
        return followedIds.includes(t.id);
      }
      return true;
    })
    .filter(t => 
      !effectiveSearch ||
      t.name.toLowerCase().includes(effectiveSearch) ||
      (t.description && t.description.toLowerCase().includes(effectiveSearch))
    );

  return (
    <motion.div 
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6 sm:space-y-8"
    >
      <header className="space-y-3 sm:space-y-4">
        <div className="space-y-2">
          <h1 className="text-3xl md:text-5xl font-black tracking-tighter text-slate-900 dark:text-white leading-none">
            LOCAL HEROES,<br/>
            <span className="text-emerald-500 italic">KICKIVO STYLE.</span>
          </h1>
          <p className="text-sm md:text-base text-slate-500 dark:text-slate-400 max-w-xl">
            Track live scores, build your player card, and join the most competitive community in amateur football.
          </p>
          {typeof onlineCount === 'number' && (
            <div className="flex items-center gap-2 pt-1">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shadow-2xs">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                <span>
                  {onlineCount === 1 
                    ? '1 person online now' 
                    : `${onlineCount} people online in arena`}
                </span>
              </span>
            </div>
          )}
        </div>
      </header>

      <section className="space-y-6">
        <motion.div layout className="flex flex-wrap items-center justify-between gap-4 min-h-[48px]">
          <motion.div layout className="flex items-center gap-3">
            <Activity className="w-6 h-6 text-emerald-500 shrink-0" />
            <AnimatePresence mode="wait">
              {!isSearchExpanded && (
                <motion.h2
                  layout
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -10 }}
                  transition={{ duration: 0.15 }}
                  className="text-xl font-bold text-slate-900 dark:text-white"
                >
                  Active Tournaments
                </motion.h2>
              )}
            </AnimatePresence>
          </motion.div>

          <motion.div layout className="flex items-center gap-3 ml-auto">
            <AnimatePresence mode="wait">
              {!isSearchExpanded && (
                <motion.div
                  layout
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  transition={{ duration: 0.15 }}
                  className="flex bg-slate-150/60 dark:bg-slate-900 p-1 rounded-xl border border-slate-200/60 dark:border-slate-800/80"
                >
                  <button
                    type="button"
                    onClick={() => setFilter('all')}
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                      filter === 'all'
                        ? 'bg-white dark:bg-slate-800 text-emerald-500 shadow-sm'
                        : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300'
                    }`}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!user) {
                        if ((window as any).triggerLogin) {
                          (window as any).triggerLogin();
                        }
                      } else {
                        setFilter('followed');
                      }
                    }}
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1 cursor-pointer ${
                      filter === 'followed'
                        ? 'bg-white dark:bg-slate-800 text-emerald-500 shadow-sm'
                        : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300'
                    }`}
                  >
                    <Heart className={`w-3 h-3 ${filter === 'followed' ? 'text-rose-500 fill-rose-500' : 'text-slate-400 dark:text-slate-500'}`} />
                    Followed
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {isSearchExpanded && (
                <motion.div
                  layout
                  initial={{ width: 0, opacity: 0, x: 20 }}
                  animate={{ width: '240px', opacity: 1, x: 0 }}
                  exit={{ width: 0, opacity: 0, x: 20 }}
                  transition={{ duration: 0.22, ease: "easeOut" }}
                  className="relative overflow-hidden"
                >
                  <input 
                    autoFocus
                    type="text"
                    placeholder="Search tournaments..."
                    value={internalSearchQuery}
                    onChange={(e) => setInternalSearchQuery(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 pl-4 pr-10 py-2 rounded-xl text-base md:text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/25 focus:border-emerald-500 transition-all font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 shadow-sm"
                  />
                  {internalSearchQuery && (
                    <button 
                      onClick={() => setInternalSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
            
            <motion.button 
              layout
              onClick={() => {
                setIsSearchExpanded(!isSearchExpanded);
                if (isSearchExpanded) setInternalSearchQuery('');
              }}
              className={`p-2.5 rounded-xl transition-all shadow-sm flex items-center justify-center cursor-pointer ${isSearchExpanded ? 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:scale-105' : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 hover:scale-105'}`}
            >
              {isSearchExpanded ? <X className="w-4 h-4" /> : <Search className="w-4 h-4" />}
            </motion.button>
          </motion.div>
        </motion.div>
        
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
          {filteredTournaments.length === 0 ? (
            <div className="col-span-full py-12 text-center bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-800 rounded-2xl text-slate-400">
              <div className="w-12 h-12 bg-slate-50 dark:bg-slate-950 rounded-full flex items-center justify-center mx-auto mb-3">
                {filter === 'followed' ? (
                  <Heart className="w-6 h-6 text-rose-400 fill-rose-400/25 animate-pulse" />
                ) : (
                  <Search className="w-6 h-6 text-slate-200 dark:text-slate-700" />
                )}
              </div>
              <p className="font-bold text-slate-700 dark:text-slate-300 text-sm">
                {filter === 'followed' 
                  ? "You aren't following any matching tournaments yet."
                  : "No tournaments match your search."}
              </p>
              <p className="text-xs mt-1 text-slate-400 dark:text-slate-500">
                {filter === 'followed'
                  ? "Follow tournaments by viewing them and tapping the heart icon to keep tabs on their schedules!"
                  : "Try a different keyword or create your own!"}
              </p>
            </div>
          ) : (
            filteredTournaments.map(t => (
              <motion.div 
                key={t.id}
                whileHover={{ y: -3 }}
                onClick={() => onSelectTournament(t)}
                className="group bg-white dark:bg-[#0f172a] p-3.5 sm:p-4 rounded-2xl border-2 border-slate-200 dark:border-slate-700/80 shadow-xs hover:shadow-md hover:border-emerald-500 dark:hover:border-emerald-500 transition-all cursor-pointer relative overflow-hidden"
              >
                <div className="absolute top-0 right-0 p-3 flex items-center gap-1.5">
                  {!isOnline && cachedTournamentIds.has(t.id) && (
                    <div className="px-2 py-0.5 rounded-full text-[8.5px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 flex items-center gap-1">
                      <Database className="w-2.5 h-2.5" />
                      <span>Cached</span>
                    </div>
                  )}
                  {t.isPublic === false && (
                    <div className="px-2 py-0.5 rounded-full text-[8.5px] font-bold uppercase tracking-wider bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 flex items-center gap-1">
                      <Lock className="w-2.5 h-2.5" />
                      <span>Link Only</span>
                    </div>
                  )}
                  <div className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${
                    t.status === 'live' ? 'bg-emerald-500 text-white animate-pulse' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}>
                    {t.status}
                  </div>
                </div>
                <div className="space-y-3">
                  <div className="w-10 h-10 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl flex items-center justify-center group-hover:bg-emerald-500 transition-colors">
                    <Trophy className="w-5 h-5 text-emerald-500 group-hover:text-white" />
                  </div>
                  <div>
                    <h3 className="font-bold text-base leading-tight text-slate-900 dark:text-slate-100">{t.name}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-1">{t.description}</p>
                  </div>
                  <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">{t.type}</span>
                      {(t.seasonNumber || t.seasonYear) && (
                        <span className="text-[8.5px] font-black uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-1.5 py-0.5 rounded">
                          S{t.seasonNumber || 1}{t.seasonYear ? ` · ${t.seasonYear}` : ''}
                        </span>
                      )}
                      {(t.category === 'efootball' || t.isEfootball) && (
                        <span className="text-[8.5px] font-black uppercase tracking-wider bg-indigo-50 dark:bg-indigo-950/40 text-indigo-500 dark:text-indigo-400 px-1.5 py-0.5 rounded border border-indigo-200/40 dark:border-indigo-800/40">
                          eFootball
                        </span>
                      )}
                      {(t.category === 'efootball' || t.isEfootball) && t.entryFee && (
                        <span className="text-[8.5px] font-black uppercase tracking-wider bg-amber-500/10 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded inline-flex items-center gap-0.5">
                          <Coins className="w-2.5 h-2.5" />
                          {t.entryFee}
                        </span>
                      )}
                      {(t.category === 'efootball' || t.isEfootball) && t.prizeMoney && (
                        <span className="text-[8.5px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 rounded inline-flex items-center gap-0.5">
                          <Trophy className="w-2.5 h-2.5" />
                          {t.prizeMoney}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {followedIds.includes(t.id) && (
                        <motion.div 
                          initial={{ scale: 0 }}
                          animate={{ scale: 1 }}
                          className="text-rose-500 flex items-center justify-center shrink-0"
                        >
                          <Heart className="w-3 h-3 text-rose-500 fill-rose-500" />
                        </motion.div>
                      )}
                      <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-emerald-500 dark:text-slate-600" />
                    </div>
                  </div>
                </div>
              </motion.div>
            ))
          )}
        </div>
      </section>
    </motion.div>
  );
};
