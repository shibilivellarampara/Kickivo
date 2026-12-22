import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Calendar, ChevronRight, Zap, CheckCircle2, Clock, Trophy, MessageSquare, Pencil } from 'lucide-react';
import { Tournament, Match, Team } from '../../types';
import { renderTeamLogo } from '../../utils/avatarUtils';
import { getRoundSortOrder, getPossibleTeamsForMatchSlot, formatPossibleOpponentsLabel } from '../../utils/football';
import { EditRoundDateModal } from './EditRoundDateModal';

interface MatchesModuleProps {
  tournament: Tournament;
  matches: Match[];
  teams: Team[];
  onSelectMatch: (match: Match) => void;
  onSelectTeam?: (team: Team) => void;
  canChatMatch?: (match: Match) => boolean;
  onOpenMatchChat?: (match: Match) => void;
  canManage?: boolean;
  notify?: (msg: string) => void;
}

type MatchFilter = 'all' | 'ongoing' | 'upcoming' | 'completed';

export const MatchesModule: React.FC<MatchesModuleProps> = ({
  tournament,
  matches,
  teams,
  onSelectMatch,
  onSelectTeam,
  canChatMatch,
  onOpenMatchChat,
  canManage = false,
  notify,
}) => {
  const [filter, setFilter] = useState<MatchFilter>('all');
  const [editingRoundKey, setEditingRoundKey] = useState<string | null | undefined>(undefined);

  // Identify live / ongoing matches
  const liveMatches = useMemo(() => {
    return matches.filter(m => m.status === 'live');
  }, [matches]);

  // Identify today's / active matches
  const todayMatches = useMemo(() => {
    const todayStr = new Date().toDateString();
    return matches.filter(m => {
      if (m.status === 'live') return true;
      if (m.kickoff) {
        return m.kickoff.toDate().toDateString() === todayStr;
      }
      return false;
    });
  }, [matches]);

  // Grouping helper by Round / Day (supports 'asc' for upcoming and 'desc' for last completed round first)
  const groupAndSortMatches = (matchList: Match[], order: 'asc' | 'desc' = 'asc') => {
    const grouped = matchList.reduce((acc, m) => {
      const baseRound = m.round || m.group || (m.kickoff 
        ? m.kickoff.toDate().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
        : 'Matchday');

      if (!acc[baseRound]) {
        acc[baseRound] = {
          round: baseRound,
          matches: [],
          sortOrder: getRoundSortOrder(m.round || baseRound),
          firstKickoff: m.kickoff?.seconds || (m.createdAt?.seconds || 0),
          lastKickoff: m.kickoff?.seconds || (m.createdAt?.seconds || 0),
        };
      }
      acc[baseRound].matches.push(m);
      const kTime = m.kickoff?.seconds || (m.createdAt?.seconds || 0);
      if (kTime && (!acc[baseRound].firstKickoff || kTime < acc[baseRound].firstKickoff)) {
        acc[baseRound].firstKickoff = kTime;
      }
      if (kTime && kTime > acc[baseRound].lastKickoff) {
        acc[baseRound].lastKickoff = kTime;
      }
      return acc;
    }, {} as Record<string, { round: string; matches: Match[]; sortOrder: number; firstKickoff: number; lastKickoff: number }>);

    // Sort rounds deterministically
    return Object.values(grouped).sort((a, b) => {
      if (order === 'desc') {
        if (a.sortOrder !== b.sortOrder) {
          return b.sortOrder - a.sortOrder;
        }
        return (b.lastKickoff || b.firstKickoff) - (a.lastKickoff || a.firstKickoff);
      }
      if (a.sortOrder !== b.sortOrder) {
        return a.sortOrder - b.sortOrder;
      }
      return a.firstKickoff - b.firstKickoff;
    });
  };

  const completedMatches = useMemo(() => {
    return matches.filter(m => m.status === 'finished');
  }, [matches]);

  const upcomingMatches = useMemo(() => {
    return matches.filter(m => m.status === 'scheduled');
  }, [matches]);

  // Active / Ongoing round computation for All tab
  const activeRoundInfo = useMemo(() => {
    const liveMatch = matches.find(m => m.status === 'live');
    let roundName = liveMatch?.round || liveMatch?.group;

    if (!roundName) {
      const sortedScheduled = [...matches.filter(m => m.status === 'scheduled')]
        .sort((a, b) => getRoundSortOrder(a.round) - getRoundSortOrder(b.round) || (a.kickoff?.seconds || 0) - (b.kickoff?.seconds || 0));
      if (sortedScheduled.length > 0) {
        roundName = sortedScheduled[0].round || sortedScheduled[0].group;
      }
    }

    if (!roundName) return null;

    const roundMatches = matches.filter(m => (m.round || m.group) === roundName);
    const roundLive = roundMatches.filter(m => m.status === 'live');
    const roundScheduled = roundMatches.filter(m => m.status === 'scheduled');
    const roundFinished = roundMatches.filter(m => m.status === 'finished');

    const firstKickoff = roundMatches.reduce((min, m) => {
      if (m.kickoff?.seconds) return Math.min(min, m.kickoff.seconds);
      return min;
    }, Infinity);

    const dateStr = firstKickoff !== Infinity
      ? new Date(firstKickoff * 1000).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
      : null;

    return {
      roundName,
      dateStr,
      matches: roundMatches,
      live: roundLive,
      scheduled: roundScheduled,
      finished: roundFinished,
    };
  }, [matches]);

  const ongoingOrTodayMatches = useMemo(() => {
    if (liveMatches.length > 0) return liveMatches;
    if (todayMatches.length > 0) return todayMatches;
    // Fallback: earliest upcoming round
    const sortedUpcoming = [...upcomingMatches].sort((a, b) => getRoundSortOrder(a.round) - getRoundSortOrder(b.round));
    if (sortedUpcoming.length > 0) {
      const activeRound = sortedUpcoming[0].round;
      return sortedUpcoming.filter(m => m.round === activeRound);
    }
    return [];
  }, [liveMatches, todayMatches, upcomingMatches]);

  const renderMatchCard = (m: Match) => {
    const tA = teams.find(t => t.id === m.teamAId);
    const tB = teams.find(t => t.id === m.teamBId);
    const isF = m.status === 'finished';
    const isLive = m.status === 'live';
    const winA = isF && (m.scoreA > m.scoreB || (m.scoreA === m.scoreB && (m.pensA || 0) > (m.pensB || 0)));
    const winB = isF && (m.scoreB > m.scoreA || (m.scoreA === m.scoreB && (m.pensB || 0) > (m.pensA || 0)));
    const isBye = m.placeholderA === 'BYE' || m.placeholderB === 'BYE';
    const hasPens = (m.pensA || 0) > 0 || (m.pensB || 0) > 0;
    const displayScoreA = hasPens ? (m.scoreA || 0) + (m.pensA || 0) : (m.scoreA || 0);
    const displayScoreB = hasPens ? (m.scoreB || 0) + (m.pensB || 0) : (m.scoreB || 0);

    const possibleA = !tA ? getPossibleTeamsForMatchSlot(m, matches, teams, 'A') : [];
    const possibleB = !tB ? getPossibleTeamsForMatchSlot(m, matches, teams, 'B') : [];
    const possibleALabel = possibleA.length > 0 ? formatPossibleOpponentsLabel(possibleA) : null;
    const possibleBLabel = possibleB.length > 0 ? formatPossibleOpponentsLabel(possibleB) : null;

    const isFinal = m.round === 'Final';

    return (
      <div 
        key={m.id} 
        onClick={() => onSelectMatch(m)} 
        className={`px-3.5 py-2.5 sm:px-4 sm:py-3 rounded-2xl border transition-all shadow-xs cursor-pointer flex items-center group ${
          isFinal
            ? isLive
              ? 'bg-amber-500/10 dark:bg-amber-950/25 border-amber-500 ring-2 ring-amber-400/30 shadow-amber-500/15'
              : 'bg-amber-500/10 dark:bg-amber-950/20 border-amber-400/75 dark:border-amber-500/50 hover:border-amber-500 shadow-amber-500/10 hover:shadow-sm'
            : isLive 
              ? 'bg-white dark:bg-slate-900 border-emerald-500/80 shadow-emerald-500/10 ring-2 ring-emerald-500/20' 
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800/80 hover:border-emerald-400 hover:shadow-sm'
        }`}
      >
        <div className="w-14 md:w-18 text-center border-r border-slate-100 dark:border-slate-800 pr-3 mr-3 flex flex-col items-center justify-center shrink-0">
          <span className={`text-[10px] font-black uppercase tracking-wider ${
            isLive 
              ? 'text-emerald-500 animate-pulse font-black flex items-center gap-1' 
              : isF 
              ? 'text-slate-400' 
              : 'text-slate-400 dark:text-slate-500'
          }`}>
            {isBye ? 'BYE' : isLive ? 'LIVE' : isF ? 'FT' : 'vs'}
          </span>
          {m.status === 'scheduled' && m.kickoff && !isBye && (
            <span className="text-[8px] font-bold text-slate-400 dark:text-slate-500 mt-0.5">
              {m.kickoff.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
        </div>
        
        <div className="flex-1 grid grid-cols-[1fr_auto_1fr] items-center gap-2 md:gap-4 min-w-0">
          {/* Team A */}
          <div className="flex items-center justify-end gap-2 md:gap-3 min-w-0">
            <span 
              onClick={tA && onSelectTeam ? (e) => {
                e.stopPropagation();
                onSelectTeam(tA);
              } : undefined}
              title={possibleALabel ? `Possible: ${possibleALabel.full}` : undefined}
              className={`font-bold truncate text-xs md:text-sm lg:text-base text-right ${
                winA 
                  ? 'text-emerald-500 font-extrabold' 
                  : m.placeholderA === 'BYE' 
                  ? 'text-slate-300 dark:text-slate-600 italic' 
                  : possibleALabel
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-800 dark:text-slate-200'
              } ${tA && onSelectTeam ? 'hover:text-emerald-500 hover:underline cursor-pointer' : ''}`}
            >
              {tA?.name || possibleALabel?.compact || m.placeholderA || 'TBD'}
            </span>
            {tA ? (
              renderTeamLogo(tA.logoURL, tA.name, "w-6 h-6 md:w-8 md:h-8 hover:scale-105 transition-transform shrink-0")
            ) : possibleALabel ? (
              <div className="w-6 h-6 md:w-8 md:h-8 rounded-full bg-amber-500/10 border border-amber-400/40 text-amber-600 dark:text-amber-400 flex items-center justify-center text-[10px] font-black shrink-0">
                ⚔
              </div>
            ) : (
              renderTeamLogo(undefined, m.placeholderA || '', "w-6 h-6 md:w-8 md:h-8 shrink-0")
            )}
          </div>

          {/* Score Box */}
          <div
            title={hasPens ? `Full Time: ${m.scoreA}-${m.scoreB} | Penalties: ${m.pensA || 0}-${m.pensB || 0}` : undefined}
            className={`px-2.5 md:px-4 py-1.5 rounded-xl border flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950/60 border-slate-100 dark:border-slate-800 ${
              isBye ? 'min-w-[120px] md:min-w-[170px]' : 'min-w-[60px] md:min-w-[90px]'
            }`}
          >
            {isBye ? (
              <span className="text-[9px] md:text-[10px] font-black text-amber-500 uppercase tracking-wider">Advances as BYE</span>
            ) : m.status === 'scheduled' ? (
              <span className="text-[10px] font-bold text-slate-300 dark:text-slate-600">VS</span>
            ) : (
              <>
                <div className="flex items-center justify-center gap-1.5 whitespace-nowrap">
                  <span className={`font-black text-sm md:text-base tabular-nums ${
                    winA ? 'text-emerald-500' : 'text-slate-800 dark:text-slate-200'
                  }`}>{displayScoreA}</span>
                  <span className="text-slate-300 dark:text-slate-700 font-medium">-</span>
                  <span className={`font-black text-sm md:text-base tabular-nums ${
                    winB ? 'text-emerald-500' : 'text-slate-800 dark:text-slate-200'
                  }`}>{displayScoreB}</span>
                </div>
                {hasPens && (
                  <span className="text-[8px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-none mt-0.5 whitespace-nowrap">
                    PEN {m.pensA || 0}-{m.pensB || 0}
                  </span>
                )}
              </>
            )}
          </div>

          {/* Team B */}
          <div className="flex items-center justify-start gap-2 md:gap-3 min-w-0">
            {tB ? (
              renderTeamLogo(tB.logoURL, tB.name, "w-6 h-6 md:w-8 md:h-8 hover:scale-105 transition-transform shrink-0")
            ) : possibleBLabel ? (
              <div className="w-6 h-6 md:w-8 md:h-8 rounded-full bg-amber-500/10 border border-amber-400/40 text-amber-600 dark:text-amber-400 flex items-center justify-center text-[10px] font-black shrink-0">
                ⚔
              </div>
            ) : (
              renderTeamLogo(undefined, m.placeholderB || '', "w-6 h-6 md:w-8 md:h-8 shrink-0")
            )}
            <span 
              onClick={tB && onSelectTeam ? (e) => {
                e.stopPropagation();
                onSelectTeam(tB);
              } : undefined}
              title={possibleBLabel ? `Possible: ${possibleBLabel.full}` : undefined}
              className={`font-bold truncate text-xs md:text-sm lg:text-base text-left ${
                winB 
                  ? 'text-emerald-500 font-extrabold' 
                  : m.placeholderB === 'BYE' 
                  ? 'text-slate-300 dark:text-slate-600 italic' 
                  : possibleBLabel
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-800 dark:text-slate-200'
              } ${tB && onSelectTeam ? 'hover:text-emerald-500 hover:underline cursor-pointer' : ''}`}
            >
              {tB?.name || possibleBLabel?.compact || m.placeholderB || 'TBD'}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-1 ml-2 shrink-0">
          {tA && tB && canChatMatch?.(m) && onOpenMatchChat && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenMatchChat(m);
              }}
              title="Chat with opponent"
              aria-label="Chat with opponent"
              className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
            </button>
          )}
          <ChevronRight className="w-4 h-4 text-slate-200 dark:text-slate-700 group-hover:text-emerald-500 transition-colors" />
        </div>
      </div>
    );
  };

  const renderGroupSection = (groupData: { round: string; matches: Match[]; firstKickoff?: number }, isDesc: boolean = false) => {
    let dateStr = '';
    const matchWithKickoff = groupData.matches.find(m => m.kickoff?.toDate());
    if (matchWithKickoff?.kickoff) {
      dateStr = matchWithKickoff.kickoff.toDate().toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });
    }

    const title = dateStr ? `${groupData.round} · ${dateStr}` : groupData.round;

    const sortedMatches = [...groupData.matches].sort((a, b) => {
      const timeA = a.kickoff?.seconds || (a.createdAt?.seconds || 0);
      const timeB = b.kickoff?.seconds || (b.createdAt?.seconds || 0);
      return isDesc ? timeB - timeA : timeA - timeB;
    });

    const isFinalRound = groupData.round === 'Final';
    const hasScheduledInRound = groupData.matches.some(m => m.status === 'scheduled');

    return (
      <div key={groupData.round} className="space-y-2.5">
        <div className="flex items-center gap-2 sm:gap-3 px-2 min-w-0">
          <div className={`h-[2px] flex-1 min-w-[12px] ${isFinalRound ? 'bg-amber-400/40 dark:bg-amber-500/30' : 'bg-slate-200/60 dark:bg-slate-800/60'}`} />
          <h3 className={`text-[10px] md:text-[11px] font-black uppercase tracking-[0.12em] sm:tracking-[0.15em] flex items-center gap-1.5 sm:gap-2 select-none min-w-0 truncate ${
            isFinalRound ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'
          }`}>
            {isFinalRound ? (
              <Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            ) : (
              <Calendar className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            )}
            <span className="truncate">{title}</span>
          </h3>
          {canManage && hasScheduledInRound && (
            <button
              type="button"
              onClick={() => setEditingRoundKey(groupData.round)}
              title={`Edit date for ${groupData.round}`}
              aria-label={`Edit date for ${groupData.round}`}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 text-[9.5px] font-black uppercase tracking-wider transition cursor-pointer shrink-0 shadow-2xs"
            >
              <Pencil className="w-2.5 h-2.5" />
              <span className="hidden sm:inline">Edit Date</span>
            </button>
          )}
          <div className={`h-[2px] flex-1 min-w-[12px] ${isFinalRound ? 'bg-amber-400/40 dark:bg-amber-500/30' : 'bg-slate-200/60 dark:bg-slate-800/60'}`} />
        </div>
        
        <div className="space-y-2">
          {sortedMatches.map(m => renderMatchCard(m))}
        </div>
      </div>
    );
  };

  if (matches.length === 0) {
    return (
      <div className="py-12 text-center font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800/80 italic select-none">
        No matches scheduled yet
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-4 animate-fade-in">
      {/* Filter Tabs Header */}
      <div className="flex items-center justify-center flex-wrap gap-2 w-full">
        <div className="flex bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200/60 dark:border-slate-800/80">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3 py-1 rounded-lg text-[10px] md:text-[11px] font-bold uppercase tracking-wider transition-all cursor-pointer ${
              filter === 'all'
                ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setFilter('ongoing')}
            className={`px-3 py-1 rounded-lg text-[10px] md:text-[11px] font-bold uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer ${
              filter === 'ongoing'
                ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Zap className={`w-3 h-3 ${liveMatches.length > 0 ? 'text-emerald-500 animate-pulse fill-emerald-500' : 'text-slate-400'}`} />
            Ongoing
          </button>
          <button
            type="button"
            onClick={() => setFilter('upcoming')}
            className={`px-3 py-1 rounded-lg text-[10px] md:text-[11px] font-bold uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer ${
              filter === 'upcoming'
                ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Clock className="w-3 h-3" />
            Upcoming
          </button>
          <button
            type="button"
            onClick={() => setFilter('completed')}
            className={`px-3 py-1 rounded-lg text-[10px] md:text-[11px] font-bold uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer ${
              filter === 'completed'
                ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <CheckCircle2 className="w-3 h-3 text-emerald-500" />
            Results
          </button>
        </div>

        {canManage && upcomingMatches.length > 0 && (
          <button
            type="button"
            onClick={() => setEditingRoundKey(null)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 text-[10px] md:text-[11px] font-black uppercase tracking-wider shadow-2xs transition cursor-pointer"
          >
            <Calendar className="w-3.5 h-3.5 text-emerald-500" />
            <span>Edit Dates</span>
          </button>
        )}
      </div>

      {/* FILTER VIEW: ALL MATCHES */}
      {filter === 'all' && (
        <div className="space-y-4 sm:space-y-5">
          {/* Ongoing Round with Ongoing fixtures AND Results of the ongoing round */}
          {activeRoundInfo && (
            <div className="bg-slate-50/90 dark:bg-slate-900/60 rounded-2xl p-3.5 sm:p-4 border border-emerald-500/30 dark:border-emerald-500/20 shadow-xs space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2 pb-2.5 border-b border-slate-200/60 dark:border-slate-800/60">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-2.5 w-2.5 relative">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                  </span>
                  <div>
                    <div className="text-[9px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      Ongoing Round
                    </div>
                    <h3 className="text-xs md:text-sm font-black uppercase text-slate-800 dark:text-white flex items-center gap-1.5">
                      {activeRoundInfo.roundName} {activeRoundInfo.dateStr ? `· ${activeRoundInfo.dateStr}` : ''}
                    </h3>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {canManage && activeRoundInfo.scheduled.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setEditingRoundKey(activeRoundInfo.roundName)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 text-[10px] font-black uppercase tracking-wider transition cursor-pointer shadow-2xs"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit Date</span>
                    </button>
                  )}
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/60">
                    {activeRoundInfo.finished.length} / {activeRoundInfo.matches.length} Completed
                  </span>
                </div>
              </div>

              {/* Ongoing / Live fixtures of this round */}
              {activeRoundInfo.live.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 px-1">
                    <Zap className="w-3.5 h-3.5 fill-emerald-500 text-emerald-500 animate-pulse" /> Live Ongoing
                  </div>
                  <div className="space-y-2">
                    {activeRoundInfo.live.map(m => renderMatchCard(m))}
                  </div>
                </div>
              )}

              {/* Upcoming fixtures in this active round */}
              {activeRoundInfo.scheduled.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5 px-1">
                    <Clock className="w-3.5 h-3.5" /> Upcoming
                  </div>
                  <div className="space-y-2">
                    {activeRoundInfo.scheduled.map(m => renderMatchCard(m))}
                  </div>
                </div>
              )}

              {/* Results of this ongoing round */}
              {activeRoundInfo.finished.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-slate-200/50 dark:border-slate-800/50">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5 px-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> Results
                  </div>
                  <div className="space-y-2">
                    {[...activeRoundInfo.finished]
                      .sort((a, b) => (b.kickoff?.seconds || (b.createdAt?.seconds || 0)) - (a.kickoff?.seconds || (a.createdAt?.seconds || 0)))
                      .map(m => renderMatchCard(m))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Remaining upcoming rounds */}
          {upcomingMatches.filter(m => (m.round || m.group) !== activeRoundInfo?.roundName).length > 0 && (
            <div className="space-y-3.5 sm:space-y-4">
              {groupAndSortMatches(
                upcomingMatches.filter(m => (m.round || m.group) !== activeRoundInfo?.roundName)
              ).map(group => renderGroupSection(group))}
            </div>
          )}

          {/* Completed matches from other rounds (Last completed round first) */}
          {completedMatches.filter(m => (m.round || m.group) !== activeRoundInfo?.roundName).length > 0 && (
            <div className="space-y-3.5 sm:space-y-4 pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 px-1">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Results
                </h3>
              </div>
              {groupAndSortMatches(
                completedMatches.filter(m => (m.round || m.group) !== activeRoundInfo?.roundName),
                'desc'
              ).map(group => renderGroupSection(group, true))}
            </div>
          )}
        </div>
      )}

      {/* FILTER VIEW: ONGOING / TODAY */}
      {filter === 'ongoing' && (
        <div className="space-y-3">
          {ongoingOrTodayMatches.length === 0 ? (
            <div className="py-12 text-center text-slate-400 font-bold bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 italic">
              No live or ongoing matches scheduled for today.
            </div>
          ) : (
            <div className="space-y-2">
              {ongoingOrTodayMatches.map(m => renderMatchCard(m))}
            </div>
          )}
        </div>
      )}

      {/* FILTER VIEW: UPCOMING (Sorted strictly by rounds) */}
      {filter === 'upcoming' && (
        <div className="space-y-4">
          {upcomingMatches.length === 0 ? (
            <div className="py-12 text-center text-slate-400 font-bold bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 italic">
              All scheduled fixtures have concluded!
            </div>
          ) : (
            groupAndSortMatches(upcomingMatches).map(group => renderGroupSection(group))
          )}
        </div>
      )}

      {/* FILTER VIEW: COMPLETED (Sorted with last completed round first) */}
      {filter === 'completed' && (
        <div className="space-y-4">
          {completedMatches.length === 0 ? (
            <div className="py-12 text-center text-slate-400 font-bold bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 italic">
              No matches have finished yet.
            </div>
          ) : (
            groupAndSortMatches(completedMatches, 'desc').map(group => renderGroupSection(group, true))
          )}
        </div>
      )}

      <AnimatePresence>
        {canManage && editingRoundKey !== undefined && (
          <EditRoundDateModal
            tournament={tournament}
            allMatches={matches}
            initialRoundKey={editingRoundKey}
            onClose={() => setEditingRoundKey(undefined)}
            notify={notify || (() => {})}
          />
        )}
      </AnimatePresence>
    </motion.div>
  );
};
