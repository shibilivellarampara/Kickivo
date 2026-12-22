import React from 'react';
import { motion } from 'motion/react';
import { Star } from 'lucide-react';
import { Tournament, Match, Team } from '../../types';
import { renderTeamLogo } from '../../utils/avatarUtils';
import { getRoundSortOrder } from '../../utils/football';

interface PointTableModuleProps {
  tournament: Tournament;
  teams: Team[];
  matches: Match[];
  onSelectTeam: (team: Team) => void;
}

export const PointTableModule: React.FC<PointTableModuleProps> = ({
  tournament,
  teams,
  matches,
  onSelectTeam,
}) => {
  
  const getStandingsForGroup = (group?: string) => {
    let ts = group ? teams.filter(t => t.group === group) : teams;
    if (ts.length === 0 && teams.length > 0) {
      ts = teams;
    }
    const hasGroupMatches = matches.some(m => m.group !== 'Playoffs' && (m.status === 'finished' || m.status === 'live'));
    return ts.map(t => {
      const ms = matches.filter(m => 
        (m.status === 'finished' || m.status === 'live') && 
        (hasGroupMatches ? m.group !== 'Playoffs' : true) && 
        (m.teamAId === t.id || m.teamBId === t.id)
      );
      let w = 0, d = 0, l = 0, gf = 0, ga = 0;
      ms.forEach(m => {
        const isA = m.teamAId === t.id;
        const s = isA ? (m.scoreA || 0) : (m.scoreB || 0);
        const o = isA ? (m.scoreB || 0) : (m.scoreA || 0);
        gf += s; ga += o;
        if (s > o) w++; else if (s < o) l++; else d++;
      });
      return { 
        ...t, 
        played: ms.length, 
        won: w, 
        drawn: d, 
        lost: l, 
        gf, 
        ga, 
        gd: gf - ga, 
        points: (w * 3) + d 
      };
    }).sort((a, b) => b.points - a.points || b.gd - a.gd || b.gf - a.gf);
  };

  const getTeamRecentForm = (teamId: string) => {
    return matches
      .filter(m => m.status === 'finished' && (m.teamAId === teamId || m.teamBId === teamId) && m.group !== 'Playoffs')
      .sort((a, b) => {
        const orderA = getRoundSortOrder(a.round);
        const orderB = getRoundSortOrder(b.round);
        if (orderA !== orderB) return orderB - orderA; // Last completed match first
        const timeA = a.kickoff?.seconds || (a.createdAt?.seconds || 0);
        const timeB = b.kickoff?.seconds || (b.createdAt?.seconds || 0);
        return timeB - timeA;
      })
      .slice(0, 5);
  };

  const groups = tournament.type === 'league_playoff' 
    ? Array.from({ length: tournament.numberOfGroups || 0 }).map((_, i) => `Group ${String.fromCharCode(65 + i)}`) 
    : [undefined];

  const advancingCount = tournament.advancingPerGroup ?? (tournament.type === 'league_playoff' ? 2 : 0);
  const isTop12Mode = advancingCount === 12;
  const isTop6Mode = advancingCount === 6;
  const isTop8LadderMode = advancingCount === 8 && tournament.advancementType === 'ladder';
  const isQualifierMode = tournament.advancementType === 'qualifier' && advancingCount === 3;
  const isEfootball = tournament.category === 'efootball' || tournament.isEfootball;

  const [tableMode, setTableMode] = React.useState<'short' | 'full' | 'form'>('full');

  const playoffTeamIds = React.useMemo(() => {
    const ids = new Set<string>();
    matches.forEach(m => {
      if (m.group === 'Playoffs') {
        if (m.teamAId) ids.add(m.teamAId);
        if (m.teamBId) ids.add(m.teamBId);
      }
    });
    return ids;
  }, [matches]);

  const getConfirmedPlayoffIds = (standingsList: ReturnType<typeof getStandingsForGroup>) => {
    const confirmed = new Set<string>();
    const totalTeams = standingsList.length;
    if (totalTeams === 0) return confirmed;

    // Any team already placed into an official Playoffs fixture is confirmed
    standingsList.forEach(t => {
      if (playoffTeamIds.has(t.id)) {
        confirmed.add(t.id);
      }
    });

    if (advancingCount <= 0) return confirmed;

    const groupTeamIds = new Set(standingsList.map(t => t.id));
    const groupMatches = matches.filter(
      m =>
        m.group !== 'Playoffs' &&
        m.teamAId &&
        m.teamBId &&
        groupTeamIds.has(m.teamAId) &&
        groupTeamIds.has(m.teamBId)
    );

    const hasAnyFinished = groupMatches.some(m => m.status === 'finished');
    if (!hasAnyFinished) return confirmed;

    const legs = tournament.homeAwayGroup ? 2 : 1;
    const expectedPerTeam = totalTeams > 1 ? (totalTeams - 1) * legs : 0;

    const finishedStats = new Map<string, { pts: number; finishedCount: number; pendingCount: number }>();
    standingsList.forEach(t => {
      let pts = 0;
      let finishedCount = 0;
      let pendingCount = 0;
      groupMatches.forEach(m => {
        if (m.teamAId !== t.id && m.teamBId !== t.id) return;
        if (m.status === 'finished') {
          finishedCount++;
          const isA = m.teamAId === t.id;
          const s = isA ? (m.scoreA || 0) : (m.scoreB || 0);
          const o = isA ? (m.scoreB || 0) : (m.scoreA || 0);
          if (s > o) pts += 3;
          else if (s === o) pts += 1;
        } else {
          pendingCount++;
        }
      });
      finishedStats.set(t.id, { pts, finishedCount, pendingCount });
    });

    const allGroupMatchesCompleted =
      groupMatches.every(m => m.status === 'finished') &&
      (standingsList.every(t => (finishedStats.get(t.id)?.finishedCount || 0) >= expectedPerTeam) ||
        tournament.status === 'completed');

    if (allGroupMatchesCompleted || totalTeams <= advancingCount) {
      standingsList.slice(0, advancingCount).forEach(t => confirmed.add(t.id));
      return confirmed;
    }

    const maxPossiblePts = new Map<string, number>();
    standingsList.forEach(t => {
      const st = finishedStats.get(t.id) || { pts: 0, finishedCount: 0, pendingCount: 0 };
      const remaining = Math.max(expectedPerTeam - st.finishedCount, st.pendingCount);
      maxPossiblePts.set(t.id, st.pts + remaining * 3);
    });

    standingsList.forEach(t => {
      const myLockedPts = finishedStats.get(t.id)?.pts || 0;
      let canReachOrPassCount = 0;
      standingsList.forEach(other => {
        if (other.id === t.id) return;
        if ((maxPossiblePts.get(other.id) || 0) >= myLockedPts) {
          canReachOrPassCount++;
        }
      });
      if (canReachOrPassCount < advancingCount) {
        confirmed.add(t.id);
      }
    });

    return confirmed;
  };

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-4 sm:space-y-5 animate-fade-in">
      {groups.map(g => {
        const standingsList = getStandingsForGroup(g);
        const confirmedPlayoffIds = getConfirmedPlayoffIds(standingsList);
        const hasGroupLiveMatch = matches.some(m => 
          m.status === 'live' && 
          m.group !== 'Playoffs' && 
          (g ? (m.group === g || (m.teamAId && teams.find(team => team.id === m.teamAId)?.group === g)) : true)
        );
        
        return (
          <div key={g || 'All'} className="space-y-4">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              {g ? (
                <h3 className="text-xl font-black italic text-slate-800 dark:text-slate-100">{g}</h3>
              ) : (
                <div />
              )}
              {/* Short / Full / Form Table View Toggle Button */}
              <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200/70 dark:border-slate-700/70 text-[10px] font-bold shadow-2xs">
                <button
                  type="button"
                  onClick={() => setTableMode('short')}
                  className={`px-3 py-1 rounded-lg transition-all cursor-pointer uppercase tracking-wider ${
                    tableMode === 'short'
                      ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs font-black'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Short
                </button>
                <button
                  type="button"
                  onClick={() => setTableMode('full')}
                  className={`px-3 py-1 rounded-lg transition-all cursor-pointer uppercase tracking-wider ${
                    tableMode === 'full'
                      ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs font-black'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Full
                </button>
                <button
                  type="button"
                  onClick={() => setTableMode('form')}
                  className={`px-3 py-1 rounded-lg transition-all cursor-pointer uppercase tracking-wider ${
                    tableMode === 'form'
                      ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs font-black'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Form
                </button>
              </div>
            </div>
            {/* Table that fits nicely in Short view, provides full W/D/L/GF/GA in Full view, and recent form dots in Form view */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl md:rounded-[32px] border border-slate-100 dark:border-slate-800 overflow-x-auto shadow-sm">
              <table className="w-full table-fixed md:table-auto md:min-w-full text-left">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/40 border-b border-slate-100 dark:border-slate-800">
                    <th className="pl-2 pr-0 md:px-5 py-2 md:py-3.5 text-[9.5px] md:text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 tracking-wide md:tracking-wider w-6 md:w-14">#</th>
                    <th className="pl-1 pr-0 md:px-5 py-2 md:py-3.5 text-[9.5px] md:text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 tracking-wide md:tracking-wider">Team</th>
                    <th className="px-0.5 md:px-3 py-2 md:py-3.5 text-[9.5px] md:text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 tracking-wide md:tracking-wider text-center w-7 md:w-14">MP</th>
                    {tableMode === 'full' ? (
                      <>
                        <th className="px-0.5 md:px-3 py-2 md:py-3.5 text-[9.5px] md:text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400 tracking-wide md:tracking-wider text-center w-6 md:w-12">W</th>
                        <th className="px-0.5 md:px-3 py-2 md:py-3.5 text-[9.5px] md:text-[10px] font-bold uppercase text-amber-500 tracking-wide md:tracking-wider text-center w-6 md:w-12">D</th>
                        <th className="px-0.5 md:px-3 py-2 md:py-3.5 text-[9.5px] md:text-[10px] font-bold uppercase text-rose-500 tracking-wide md:tracking-wider text-center w-6 md:w-12">L</th>
                        <th className="px-0.5 md:px-3 py-2 md:py-3.5 text-[9.5px] md:text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 tracking-wide md:tracking-wider text-center w-6 md:w-12">GF</th>
                        <th className="px-0.5 md:px-3 py-2 md:py-3.5 text-[9.5px] md:text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 tracking-wide md:tracking-wider text-center w-6 md:w-12">GA</th>
                        <th className="px-0.5 md:px-3 py-2 md:py-3.5 text-[9.5px] md:text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 tracking-wide md:tracking-wider text-center w-7 md:w-14">GD</th>
                        <th className="px-1 md:px-4 py-2 md:py-3.5 text-[9.5px] md:text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 tracking-wide md:tracking-wider text-center w-8 md:w-16">PTS</th>
                      </>
                    ) : tableMode === 'form' ? (
                      <>
                        <th className="px-1 md:px-3 py-2 md:py-3.5 text-[9.5px] md:text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 tracking-wide md:tracking-wider text-center w-28 md:w-40">Form</th>
                        <th className="px-1 md:px-4 py-2 md:py-3.5 text-[9.5px] md:text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 tracking-wide md:tracking-wider text-center w-8 md:w-16">PTS</th>
                      </>
                    ) : (
                      <>
                        <th className="px-1 md:px-4 py-2 md:py-3.5 text-[9.5px] md:text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 tracking-wide md:tracking-wider text-center w-9 md:w-18">GD</th>
                        <th className="px-1 md:px-4 py-2 md:py-3.5 text-[9.5px] md:text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 tracking-wide md:tracking-wider text-center w-9 md:w-18">PTS</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {standingsList.map((t, idx) => {
                    const isQualifying = advancingCount > 0 && idx < advancingCount;
                    const isConfirmedPlayoff = confirmedPlayoffIds.has(t.id);

                    let sideBarColor = '';
                    let dotColor = '';
                    let rankTextColor = '';
                    let rowBg = '';
                    let qualifyTag = '';

                    if (isQualifying) {
                      if (isTop12Mode) {
                        if (idx < 4) {
                          sideBarColor = 'bg-blue-500';
                          dotColor = 'bg-blue-500';
                          rankTextColor = 'text-blue-600 dark:text-blue-400 font-black';
                          rowBg = 'bg-blue-50/20 dark:bg-blue-950/15 hover:bg-blue-50/40 dark:hover:bg-blue-950/30';
                          qualifyTag = 'Direct QF';
                        } else {
                          sideBarColor = 'bg-emerald-500';
                          dotColor = 'bg-emerald-500';
                          rankTextColor = 'text-emerald-600 dark:text-emerald-400 font-black';
                          rowBg = 'bg-emerald-50/20 dark:bg-emerald-950/15 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30';
                          qualifyTag = 'Play-in';
                        }
                      } else if (isTop8LadderMode) {
                        if (idx < 2) {
                          sideBarColor = 'bg-blue-500';
                          dotColor = 'bg-blue-500';
                          rankTextColor = 'text-blue-600 dark:text-blue-400 font-black';
                          rowBg = 'bg-blue-50/20 dark:bg-blue-950/15 hover:bg-blue-50/40 dark:hover:bg-blue-950/30';
                          qualifyTag = 'Direct Semi';
                        } else if (idx < 4) {
                          sideBarColor = 'bg-emerald-500';
                          dotColor = 'bg-emerald-500';
                          rankTextColor = 'text-emerald-600 dark:text-emerald-400 font-black';
                          rowBg = 'bg-emerald-50/20 dark:bg-emerald-950/15 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30';
                          qualifyTag = 'Direct QF';
                        } else {
                          sideBarColor = 'bg-amber-500';
                          dotColor = 'bg-amber-500';
                          rankTextColor = 'text-amber-600 dark:text-amber-400 font-black';
                          rowBg = 'bg-amber-50/20 dark:bg-amber-950/15 hover:bg-amber-50/40 dark:hover:bg-amber-950/30';
                          qualifyTag = 'Play-in';
                        }
                      } else if (isTop6Mode) {
                        if (idx < 2) {
                          sideBarColor = 'bg-blue-500';
                          dotColor = 'bg-blue-500';
                          rankTextColor = 'text-blue-600 dark:text-blue-400 font-black';
                          rowBg = 'bg-blue-50/20 dark:bg-blue-950/15 hover:bg-blue-50/40 dark:hover:bg-blue-950/30';
                          qualifyTag = 'Direct Semi';
                        } else {
                          sideBarColor = 'bg-emerald-500';
                          dotColor = 'bg-emerald-500';
                          rankTextColor = 'text-emerald-600 dark:text-emerald-400 font-black';
                          rowBg = 'bg-emerald-50/20 dark:bg-emerald-950/15 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30';
                          qualifyTag = 'Playoff';
                        }
                      } else if (isQualifierMode) {
                        if (idx === 0) {
                          sideBarColor = 'bg-emerald-500';
                          dotColor = 'bg-emerald-500';
                          rankTextColor = 'text-emerald-600 dark:text-emerald-400 font-black';
                          rowBg = 'bg-emerald-50/20 dark:bg-emerald-950/15 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30';
                          qualifyTag = 'Final';
                        } else {
                          sideBarColor = 'bg-amber-500';
                          dotColor = 'bg-amber-500';
                          rankTextColor = 'text-amber-600 dark:text-amber-400 font-black';
                          rowBg = 'bg-amber-50/20 dark:bg-amber-950/15 hover:bg-amber-50/40 dark:hover:bg-amber-950/30';
                          qualifyTag = 'Qualifier';
                        }
                      } else {
                        sideBarColor = isEfootball ? 'bg-indigo-500' : 'bg-emerald-500';
                        dotColor = isEfootball ? 'bg-indigo-500' : 'bg-emerald-500';
                        rankTextColor = isEfootball 
                          ? 'text-indigo-600 dark:text-indigo-400 font-black' 
                          : 'text-emerald-600 dark:text-emerald-400 font-black';
                        rowBg = isEfootball 
                          ? 'bg-indigo-50/20 dark:bg-indigo-950/15 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/30' 
                          : 'bg-emerald-50/20 dark:bg-emerald-950/15 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30';
                        qualifyTag = advancingCount === 2 ? 'Final' : advancingCount === 4 ? 'Semi-final' : advancingCount === 8 ? 'Quarter-final' : 'Playoffs';
                      }
                    }

                    const liveMatchForTeam = matches.find(m => 
                      m.status === 'live' && 
                      m.group !== 'Playoffs' && 
                      (m.teamAId === t.id || m.teamBId === t.id)
                    );
                    let liveStatus: 'winning' | 'losing' | 'drawing' | null = null;
                    let oppName = '';
                    if (liveMatchForTeam) {
                      const isA = liveMatchForTeam.teamAId === t.id;
                      const sScore = isA ? (liveMatchForTeam.scoreA || 0) : (liveMatchForTeam.scoreB || 0);
                      const oScore = isA ? (liveMatchForTeam.scoreB || 0) : (liveMatchForTeam.scoreA || 0);
                      const oppId = isA ? liveMatchForTeam.teamBId : liveMatchForTeam.teamAId;
                      oppName = teams.find(team => team.id === oppId)?.name || 'Opponent';
                      if (sScore > oScore) liveStatus = 'winning';
                      else if (sScore < oScore) liveStatus = 'losing';
                      else liveStatus = 'drawing';
                    }
                    return (
                      <tr 
                        key={t.id} 
                        className={`transition-colors cursor-pointer group relative ${
                          isQualifying ? rowBg : 'hover:bg-slate-50 dark:hover:bg-slate-950/40'
                        }`} 
                        onClick={() => onSelectTeam(t)}
                      >
                        <td className="relative pl-2 pr-0 md:px-5 py-1.5 md:py-3.5 font-bold text-[11.5px] md:text-xs">
                          {/* Sleek left vertical indicator bar with reduced width */}
                          {isQualifying && (
                            <div 
                              className={`absolute left-0 top-0 bottom-0 w-[3px] ${sideBarColor} rounded-r-full shadow-sm`} 
                              title={`Position ${idx + 1}: ${qualifyTag || 'Playoffs'}`}
                            />
                          )}
                          <span className={isQualifying ? rankTextColor : 'text-slate-400 dark:text-slate-500'}>
                            {idx + 1}
                          </span>
                        </td>
                        <td className="pl-1 pr-0.5 md:px-5 py-1.5 md:py-3.5 font-semibold overflow-hidden">
                          <div className="flex items-center justify-between gap-1.5 md:gap-3">
                            <div className="flex items-center gap-1.5 md:gap-2 min-w-0">
                              {renderTeamLogo(t.logoURL, t.name, "w-[22px] h-[22px] md:w-8 md:h-8 shrink-0")}
                              <span className="text-[12.5px] md:text-sm group-hover:text-emerald-600 transition-colors truncate text-slate-800 dark:text-slate-200">
                                {t.name}
                              </span>
                              {isConfirmedPlayoff && (
                                <span
                                  className="inline-flex items-center shrink-0"
                                  title="Confirmed for Playoffs"
                                  aria-label="Confirmed for Playoffs"
                                >
                                  <Star
                                    strokeWidth={1.75}
                                    className="w-3 h-3 md:w-3.5 md:h-3.5 text-amber-400/85 fill-amber-200/40 dark:text-amber-300/75 dark:fill-amber-300/15"
                                  />
                                </span>
                              )}
                            </div>
                            {liveStatus && (
                              <div
                                className="flex items-center justify-center shrink-0 w-3 h-3 md:w-4 md:h-4 select-none"
                                title={`Live match vs ${oppName} (${liveMatchForTeam?.scoreA} - ${liveMatchForTeam?.scoreB})`}
                              >
                                <span className="relative flex h-2 w-2">
                                  <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                                    liveStatus === 'winning' ? 'bg-emerald-400' : liveStatus === 'losing' ? 'bg-rose-400' : 'bg-slate-400'
                                  }`} />
                                  <span className={`relative inline-flex rounded-full h-2 w-2 ${
                                    liveStatus === 'winning' ? 'bg-emerald-500' : liveStatus === 'losing' ? 'bg-rose-500' : 'bg-slate-500'
                                  }`} />
                                </span>
                              </div>
                            )}
                          </div>
                        </td>
                        {tableMode === 'full' ? (
                          <>
                            <td className="px-0.5 md:px-3 py-1.5 md:py-3.5 text-center font-semibold text-slate-400 dark:text-slate-500 text-xs md:text-sm">{t.played}</td>
                            <td className="px-0.5 md:px-3 py-1.5 md:py-3.5 text-center font-bold text-emerald-600 dark:text-emerald-400 text-xs md:text-sm">{t.won}</td>
                            <td className="px-0.5 md:px-3 py-1.5 md:py-3.5 text-center font-bold text-amber-500 text-xs md:text-sm">{t.drawn}</td>
                            <td className="px-0.5 md:px-3 py-1.5 md:py-3.5 text-center font-bold text-rose-500 text-xs md:text-sm">{t.lost}</td>
                            <td className="px-0.5 md:px-3 py-1.5 md:py-3.5 text-center font-medium text-slate-400 dark:text-slate-500 text-xs">{t.gf}</td>
                            <td className="px-0.5 md:px-3 py-1.5 md:py-3.5 text-center font-medium text-slate-400 dark:text-slate-500 text-xs">{t.ga}</td>
                            <td className={`px-0.5 md:px-3 py-1.5 md:py-3.5 text-center font-semibold text-xs md:text-sm ${
                              t.gd > 0 ? 'text-emerald-500' : t.gd < 0 ? 'text-rose-500' : 'text-slate-400 dark:text-slate-500'
                            }`}>
                              {t.gd > 0 ? `+${t.gd}` : t.gd}
                            </td>
                            <td className="px-1 md:px-4 py-1.5 md:py-3.5 text-center">
                              <span className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 md:px-2.5 md:py-1 rounded-md md:rounded-lg font-black text-[11.5px] md:text-xs tracking-tight">
                                {t.points}
                              </span>
                            </td>
                          </>
                        ) : tableMode === 'form' ? (
                          <>
                            <td className="px-1 md:px-4 py-1.5 md:py-3.5 text-center font-semibold text-slate-400 dark:text-slate-500 text-xs md:text-sm">{t.played}</td>
                            <td className="px-1 md:px-3 py-1.5 md:py-3.5 text-center">
                              <div className="flex items-center justify-center gap-1">
                                {getTeamRecentForm(t.id).length === 0 ? (
                                  <span className="text-[10px] text-slate-400 font-medium">-</span>
                                ) : (
                                  getTeamRecentForm(t.id).map((m) => {
                                    const isTeamA = m.teamAId === t.id;
                                    const myScore = isTeamA ? (m.scoreA ?? 0) : (m.scoreB ?? 0);
                                    const oppScore = isTeamA ? (m.scoreB ?? 0) : (m.scoreA ?? 0);
                                    const oppId = isTeamA ? m.teamBId : m.teamAId;
                                    const oppName = teams.find(team => team.id === oppId)?.name || 'Opponent';
                                    const res = myScore > oppScore ? 'W' : myScore < oppScore ? 'L' : 'D';
                                    const badgeColor = res === 'W' 
                                      ? 'bg-emerald-500 text-white' 
                                      : res === 'D' 
                                        ? 'bg-slate-400 text-white' 
                                        : 'bg-rose-500 text-white';
                                    return (
                                      <span 
                                        key={m.id}
                                        title={`${m.round || 'Match'}: ${res === 'W' ? 'Won' : res === 'D' ? 'Draw' : 'Lost'} vs ${oppName} (${myScore}-${oppScore})`}
                                        className={`w-4 h-4 md:w-5 md:h-5 rounded-full flex items-center justify-center text-[8.5px] md:text-[9.5px] font-black uppercase shadow-2xs ${badgeColor}`}
                                      >
                                        {res}
                                      </span>
                                    );
                                  })
                                )}
                              </div>
                            </td>
                            <td className="px-1 md:px-4 py-1.5 md:py-3.5 text-center">
                              <span className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 md:px-2.5 md:py-1 rounded-md md:rounded-lg font-black text-[11.5px] md:text-xs tracking-tight">
                                {t.points}
                              </span>
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="px-1 md:px-4 py-1.5 md:py-3.5 text-center font-semibold text-slate-400 dark:text-slate-500 text-xs md:text-sm">{t.played}</td>
                            <td className={`px-1 md:px-4 py-1.5 md:py-3.5 text-center font-semibold text-xs md:text-sm ${
                              t.gd > 0 ? 'text-emerald-500' : t.gd < 0 ? 'text-rose-500' : 'text-slate-400 dark:text-slate-500'
                            }`}>
                              {t.gd > 0 ? `+${t.gd}` : t.gd}
                            </td>
                            <td className="px-1 md:px-4 py-1.5 md:py-3.5 text-center">
                              <span className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 md:px-2.5 md:py-1 rounded-md md:rounded-lg font-black text-[11.5px] md:text-xs tracking-tight">
                                {t.points}
                              </span>
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Standings Legend & Key */}
            <div className="mt-3 md:mt-4 px-3 py-2.5 md:px-4 md:py-3.5 bg-slate-50/70 dark:bg-slate-900/70 rounded-2xl border border-slate-100/80 dark:border-slate-800/80 md:max-w-sm select-none text-[9px] uppercase tracking-wider shadow-sm">
              <div className="flex flex-col gap-2 text-slate-500 dark:text-slate-400 font-bold">
                {/* Qualification Rules */}
                {advancingCount > 0 && (
                  <div className="pb-2.5 border-b border-slate-200/60 dark:border-slate-800/80 space-y-1.5">
                    <div className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                      Playoff Qualification
                    </div>
                    {isTop12Mode ? (
                      <>
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-[3px] bg-blue-500 shrink-0 shadow-sm" />
                          <span className="font-black text-slate-800 dark:text-slate-200">1st–4th:</span>
                          <span className="text-slate-600 dark:text-slate-400 font-semibold">Direct to Quarter-finals</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-[3px] bg-emerald-500 shrink-0 shadow-sm" />
                          <span className="font-black text-slate-800 dark:text-slate-200">5th–12th:</span>
                          <span className="text-slate-600 dark:text-slate-400 font-semibold">Play-in (5v12, 6v11, 7v10, 8v9 → QFs)</span>
                        </div>
                      </>
                    ) : isTop8LadderMode ? (
                      <>
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-[3px] bg-blue-500 shrink-0 shadow-sm" />
                          <span className="font-black text-slate-800 dark:text-slate-200">1st &amp; 2nd:</span>
                          <span className="text-slate-600 dark:text-slate-400 font-semibold">Direct to Semi-finals</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-[3px] bg-emerald-500 shrink-0 shadow-sm" />
                          <span className="font-black text-slate-800 dark:text-slate-200">3rd &amp; 4th:</span>
                          <span className="text-slate-600 dark:text-slate-400 font-semibold">Direct to Quarter-finals</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-[3px] bg-amber-500 shrink-0 shadow-sm" />
                          <span className="font-black text-slate-800 dark:text-slate-200">5th–8th:</span>
                          <span className="text-slate-600 dark:text-slate-400 font-semibold">Play-in (5v8, 6v7 → QFs)</span>
                        </div>
                      </>
                    ) : isTop6Mode ? (
                      <>
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-[3px] bg-blue-500 shrink-0 shadow-sm" />
                          <span className="font-black text-slate-800 dark:text-slate-200">1st & 2nd:</span>
                          <span className="text-slate-600 dark:text-slate-400 font-semibold">Direct to Semi-finals</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-[3px] bg-emerald-500 shrink-0 shadow-sm" />
                          <span className="font-black text-slate-800 dark:text-slate-200">3rd–6th:</span>
                          <span className="text-slate-600 dark:text-slate-400 font-semibold">Playoffs (3v6, 4v5 → Semis)</span>
                        </div>
                      </>
                    ) : isQualifierMode ? (
                      <>
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-[3px] bg-emerald-500 shrink-0 shadow-sm" />
                          <span className="font-black text-slate-800 dark:text-slate-200">1st:</span>
                          <span className="text-slate-600 dark:text-slate-400 font-semibold">Direct to Grand Final</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-[3px] bg-amber-500 shrink-0 shadow-sm" />
                          <span className="font-black text-slate-800 dark:text-slate-200">2nd & 3rd:</span>
                          <span className="text-slate-600 dark:text-slate-400 font-semibold">Qualifier for Final spot</span>
                        </div>
                      </>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-[3px] ${isEfootball ? 'bg-indigo-500' : 'bg-emerald-500'} shrink-0 shadow-sm`} />
                        <span className="font-black text-slate-800 dark:text-slate-200">Top {advancingCount}:</span>
                        <span className="text-slate-600 dark:text-slate-400 font-semibold">
                          Qualify for {advancingCount === 2 ? 'Grand Final' : advancingCount === 4 ? 'Semi-finals' : advancingCount === 8 ? 'Quarter-finals' : 'Playoffs'}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center gap-2 pt-0.5">
                      <Star
                        strokeWidth={1.75}
                        className="w-3 h-3 text-amber-400/85 fill-amber-200/40 dark:text-amber-300/75 dark:fill-amber-300/15 shrink-0"
                      />
                      <span className="font-black text-slate-800 dark:text-slate-200">Confirmed:</span>
                      <span className="text-slate-600 dark:text-slate-400 font-semibold">Playoff spot secured</span>
                    </div>
                  </div>
                )}

                {hasGroupLiveMatch && (
                  <>
                    <div className="flex items-center gap-1.5">
                      <div className="w-6 shrink-0 flex items-center justify-start pl-0.5">
                        <span className="relative flex h-1.5 w-1.5">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
                        </span>
                      </div>
                      <span className="text-slate-300 dark:text-slate-700 font-normal">:</span>
                      <span>Winning (Live Match)</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="w-6 shrink-0 flex items-center justify-start pl-0.5">
                        <span className="relative flex h-1.5 w-1.5">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-rose-500" />
                        </span>
                      </div>
                      <span className="text-slate-300 dark:text-slate-700 font-normal">:</span>
                      <span>Losing (Live Match)</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="w-6 shrink-0 flex items-center justify-start pl-0.5">
                        <span className="relative flex h-1.5 w-1.5">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-slate-400 opacity-75" />
                          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-slate-500" />
                        </span>
                      </div>
                      <span className="text-slate-300 dark:text-slate-700 font-normal">:</span>
                      <span>Drawing (Live Match)</span>
                    </div>
                  </>
                )}
                
                {/* Column key: one wrapped line on mobile, stacked list on md+ */}
                <div className="flex flex-wrap gap-x-3 gap-y-1.5 md:flex-col md:gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400 dark:text-slate-500 font-semibold w-6 shrink-0">MP</span>
                  <span className="text-slate-300 dark:text-slate-700 font-normal">:</span>
                  <span>Matches Played</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400 dark:text-slate-500 font-semibold w-6 shrink-0">PTS</span>
                  <span className="text-slate-300 dark:text-slate-700 font-normal">:</span>
                  <span>Points</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400 dark:text-slate-500 font-semibold w-6 shrink-0">GF</span>
                  <span className="text-slate-300 dark:text-slate-700 font-normal">:</span>
                  <span>Goals For</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400 dark:text-slate-500 font-semibold w-6 shrink-0">GA</span>
                  <span className="text-slate-300 dark:text-slate-700 font-normal">:</span>
                  <span>Goals Against</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400 dark:text-slate-500 font-semibold w-6 shrink-0">GD</span>
                  <span className="text-slate-300 dark:text-slate-700 font-normal">:</span>
                  <span>Goal Difference</span>
                </div>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </motion.div>
  );
};
