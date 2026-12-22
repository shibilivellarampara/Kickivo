import React, { useMemo } from 'react';
import { Trophy, Calendar, CheckCircle2 } from 'lucide-react';
import { Tournament, Match, Team } from '../../types';
import { renderTeamLogo } from '../../utils/avatarUtils';
import { getRoundSortOrder } from '../../utils/football';

interface TeamMatchDetailsStatsProps {
  teamA?: Team;
  teamB?: Team;
  currentMatch: Match;
  allMatches: Match[];
  allTeams: Team[];
  tournament: Tournament;
  onSelectMatch?: (m: Match) => void;
  onSelectTeam?: (t: Team) => void;
}

interface TeamStanding {
  teamId: string;
  name: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  points: number;
  rank: number;
}

const formatShortDate = (m?: Match): string | null => {
  if (!m?.kickoff) return null;
  try {
    return m.kickoff.toDate().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return null;
  }
};

export const TeamMatchDetailsStats: React.FC<TeamMatchDetailsStatsProps> = ({
  teamA,
  teamB,
  currentMatch,
  allMatches,
  allTeams,
  onSelectMatch,
  onSelectTeam,
}) => {
  // 1. Calculate standings positions for both teams
  const standingsMap = useMemo(() => {
    const table: Record<string, Omit<TeamStanding, 'rank'>> = {};

    allTeams.forEach(t => {
      table[t.id] = {
        teamId: t.id,
        name: t.name,
        played: 0,
        won: 0,
        drawn: 0,
        lost: 0,
        gf: 0,
        ga: 0,
        gd: 0,
        points: 0,
      };
    });

    allMatches
      .filter(m => m.status === 'finished')
      .forEach(m => {
        if (!table[m.teamAId]) {
          table[m.teamAId] = {
            teamId: m.teamAId,
            name: allTeams.find(t => t.id === m.teamAId)?.name || 'Team A',
            played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, gd: 0, points: 0
          };
        }
        if (!table[m.teamBId]) {
          table[m.teamBId] = {
            teamId: m.teamBId,
            name: allTeams.find(t => t.id === m.teamBId)?.name || 'Team B',
            played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, gd: 0, points: 0
          };
        }

        const sA = m.scoreA;
        const sB = m.scoreB;

        table[m.teamAId].played += 1;
        table[m.teamBId].played += 1;
        table[m.teamAId].gf += sA;
        table[m.teamAId].ga += sB;
        table[m.teamBId].gf += sB;
        table[m.teamBId].ga += sA;
        table[m.teamAId].gd = table[m.teamAId].gf - table[m.teamAId].ga;
        table[m.teamBId].gd = table[m.teamBId].gf - table[m.teamBId].ga;

        if (sA > sB) {
          table[m.teamAId].won += 1;
          table[m.teamAId].points += 3;
          table[m.teamBId].lost += 1;
        } else if (sB > sA) {
          table[m.teamBId].won += 1;
          table[m.teamBId].points += 3;
          table[m.teamAId].lost += 1;
        } else {
          table[m.teamAId].drawn += 1;
          table[m.teamAId].points += 1;
          table[m.teamBId].drawn += 1;
          table[m.teamBId].points += 1;
        }
      });

    const sorted = Object.values(table).sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.gd !== a.gd) return b.gd - a.gd;
      return b.gf - a.gf;
    });

    const rankMap: Record<string, TeamStanding> = {};
    sorted.forEach((item, index) => {
      rankMap[item.teamId] = {
        ...item,
        rank: index + 1,
      };
    });

    return rankMap;
  }, [allMatches, allTeams]);

  // 2. Compute last 5 completed matches for a given team
  const getLast5Matches = (teamId?: string) => {
    if (!teamId) return [];
    return allMatches
      .filter(m => m.id !== currentMatch.id && m.status === 'finished' && (m.teamAId === teamId || m.teamBId === teamId))
      .sort((a, b) => {
        const orderA = getRoundSortOrder(a.round);
        const orderB = getRoundSortOrder(b.round);
        if (orderA !== orderB) return orderB - orderA;
        const timeA = a.kickoff?.seconds || (a.createdAt?.seconds || 0);
        const timeB = b.kickoff?.seconds || (b.createdAt?.seconds || 0);
        return timeB - timeA;
      })
      .slice(0, 5);
  };

  // 3. Compute next 5 upcoming matches for a given team
  const getUpcoming5Matches = (teamId?: string) => {
    if (!teamId) return [];
    return allMatches
      .filter(m => m.id !== currentMatch.id && m.status === 'scheduled' && (m.teamAId === teamId || m.teamBId === teamId))
      .sort((a, b) => {
        const roundA = getRoundSortOrder(a.round);
        const roundB = getRoundSortOrder(b.round);
        if (roundA !== roundB) return roundA - roundB;
        const timeA = a.kickoff?.seconds || 0;
        const timeB = b.kickoff?.seconds || 0;
        return timeA - timeB;
      })
      .slice(0, 5);
  };

  const teamAName = teamA?.name || currentMatch.placeholderA || 'Team A';
  const teamBName = teamB?.name || currentMatch.placeholderB || 'Team B';

  const standingA = teamA ? standingsMap[teamA.id] : undefined;
  const standingB = teamB ? standingsMap[teamB.id] : undefined;

  const last5A = getLast5Matches(teamA?.id);
  const last5B = getLast5Matches(teamB?.id);

  const upcoming5A = getUpcoming5Matches(teamA?.id);
  const upcoming5B = getUpcoming5Matches(teamB?.id);

  const renderResultItem = (m?: Match, teamId?: string, align: 'left' | 'right' = 'left') => {
    if (!m || !teamId) {
      return (
        <div className="min-h-[54px] rounded-xl bg-slate-50/60 dark:bg-slate-950/30 border border-dashed border-slate-200/80 dark:border-slate-800 flex items-center justify-center px-2">
          <span className="text-[11px] text-slate-400 dark:text-slate-500 font-medium">
            No matches yet
          </span>
        </div>
      );
    }

    const isTeamA = m.teamAId === teamId;
    const teamScore = isTeamA ? m.scoreA : m.scoreB;
    const oppScore = isTeamA ? m.scoreB : m.scoreA;
    const oppId = isTeamA ? m.teamBId : m.teamAId;
    const oppTeam = allTeams.find(t => t.id === oppId);
    const oppName = oppTeam?.name || (isTeamA ? m.placeholderB : m.placeholderA) || 'Opponent';

    const isWin = teamScore > oppScore;
    const isLoss = teamScore < oppScore;
    const outcomeLetter = isWin ? 'W' : isLoss ? 'L' : 'D';

    const badgeClass = isWin
      ? 'bg-emerald-500 text-white'
      : isLoss
      ? 'bg-rose-500 text-white'
      : 'bg-slate-400 dark:bg-slate-600 text-white';

    const scoreClass = isWin
      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60'
      : isLoss
      ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/60'
      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700';

    const isRight = align === 'right';

    return (
      <button
        type="button"
        key={m.id}
        onClick={() => onSelectMatch?.(m)}
        className={`w-full min-h-[54px] flex flex-col justify-center gap-1.5 p-2 sm:p-2.5 bg-slate-50/80 dark:bg-slate-950/60 rounded-xl border border-slate-200/70 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer group min-w-0 ${
          isRight ? 'items-end text-right' : 'items-start text-left'
        }`}
      >
        <div className={`flex items-center gap-1.5 w-full min-w-0 ${isRight ? 'flex-row-reverse' : ''}`}>
          {renderTeamLogo(oppTeam?.logoURL, oppName, 'w-4 h-4 sm:w-5 sm:h-5 shrink-0')}
          <span className="text-[11px] sm:text-xs font-bold text-slate-800 dark:text-slate-100 leading-tight line-clamp-1 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
            {oppName}
          </span>
        </div>

        <div className={`flex items-center gap-1.5 ${isRight ? 'flex-row-reverse' : ''}`}>
          <span
            aria-label={isWin ? 'Win' : isLoss ? 'Loss' : 'Draw'}
            className={`w-4 h-4 rounded flex items-center justify-center text-[9.5px] font-black leading-none shrink-0 ${badgeClass}`}
          >
            {outcomeLetter}
          </span>
          <span className={`text-[11px] font-black tabular-nums px-1.5 py-0.5 rounded-md border whitespace-nowrap leading-none ${scoreClass}`}>
            {teamScore} - {oppScore}
          </span>
          {m.round && (
            <span className="hidden sm:inline text-[9.5px] font-semibold text-slate-400 dark:text-slate-500 whitespace-nowrap">
              {m.round}
            </span>
          )}
        </div>
      </button>
    );
  };

  const renderUpcomingSide = (
    m: Match | undefined,
    teamId: string | undefined,
    align: 'left' | 'right',
    showDateUnderTeam: boolean
  ) => {
    if (!m || !teamId) {
      return (
        <div className={`min-h-[48px] flex items-center ${align === 'right' ? 'justify-end' : 'justify-start'} px-1`}>
          <span className="text-[11px] text-slate-400 dark:text-slate-500 font-medium">
            No match
          </span>
        </div>
      );
    }

    const isTeamA = m.teamAId === teamId;
    const oppId = isTeamA ? m.teamBId : m.teamAId;
    const oppTeam = allTeams.find(t => t.id === oppId);
    const oppName = oppTeam?.name || (isTeamA ? m.placeholderB : m.placeholderA) || 'TBD';
    const dateLabel = formatShortDate(m);
    const isRight = align === 'right';

    return (
      <button
        type="button"
        onClick={() => onSelectMatch?.(m)}
        className={`w-full min-h-[48px] flex items-center gap-2 py-1.5 px-1.5 rounded-xl hover:bg-slate-100/80 dark:hover:bg-slate-800/60 transition-colors cursor-pointer group min-w-0 ${
          isRight ? 'flex-row-reverse text-right' : 'text-left'
        }`}
      >
        {renderTeamLogo(oppTeam?.logoURL, oppName, 'w-6 h-6 sm:w-7 sm:h-7 shrink-0')}
        <div className="min-w-0 flex flex-col">
          <span className="text-[11.5px] sm:text-xs font-bold text-slate-800 dark:text-slate-100 leading-tight break-words line-clamp-2 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
            {oppName}
          </span>
          {showDateUnderTeam && dateLabel && (
            <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 mt-0.5 leading-none whitespace-nowrap">
              {dateLabel}
            </span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="w-full space-y-4 my-1 text-left">
      {/* Standings & Points Comparison Card */}
      {(() => {
        const ptsA = standingA?.points ?? 0;
        const ptsB = standingB?.points ?? 0;
        const totalPts = ptsA + ptsB;
        const pointsShareA = totalPts > 0 ? Math.round((ptsA / totalPts) * 100) : 50;
        const pointsShareB = totalPts > 0 ? 100 - pointsShareA : 50;
        const gdA = standingA?.gd ?? 0;
        const gdB = standingB?.gd ?? 0;

        return (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800/90 shadow-2xs overflow-hidden">
            {/* Section Title Bar */}
            <div className="px-3.5 py-2 bg-slate-50/80 dark:bg-slate-950/50 border-b border-slate-100 dark:border-slate-800/70 flex items-center justify-center gap-1.5">
              <Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                Standings &amp; Points
              </span>
            </div>

            {/* Teams Header Row with Actual Names, Shield Icons & Rank Badges */}
            <div className="px-3.5 pt-3 pb-2.5 grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-b border-slate-100/90 dark:border-slate-800/60">
              <button
                type="button"
                onClick={() => teamA && onSelectTeam?.(teamA)}
                className={`flex items-center gap-2 min-w-0 text-left ${teamA && onSelectTeam ? 'cursor-pointer hover:opacity-80 transition-opacity' : 'cursor-default'}`}
              >
                {renderTeamLogo(teamA?.logoURL, teamAName, 'w-7 h-7 sm:w-8 sm:h-8 shrink-0')}
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white leading-tight break-words line-clamp-2">
                    {teamAName}
                  </p>
                  <span className="inline-block mt-0.5 px-1.5 py-0.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300 text-[9.5px] font-black rounded-md leading-none whitespace-nowrap">
                    {standingA ? `Rank #${standingA.rank}` : 'Unranked'}
                  </span>
                </div>
              </button>

              <span className="text-[10px] font-black uppercase text-slate-300 dark:text-slate-600 select-none px-0.5">
                vs
              </span>

              <button
                type="button"
                onClick={() => teamB && onSelectTeam?.(teamB)}
                className={`flex items-center gap-2 min-w-0 flex-row-reverse text-right ${teamB && onSelectTeam ? 'cursor-pointer hover:opacity-80 transition-opacity' : 'cursor-default'}`}
              >
                {renderTeamLogo(teamB?.logoURL, teamBName, 'w-7 h-7 sm:w-8 sm:h-8 shrink-0')}
                <div className="min-w-0 flex flex-col items-end">
                  <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white leading-tight break-words line-clamp-2">
                    {teamBName}
                  </p>
                  <span className="inline-block mt-0.5 px-1.5 py-0.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-800/60 text-blue-700 dark:text-blue-300 text-[9.5px] font-black rounded-md leading-none whitespace-nowrap">
                    {standingB ? `Rank #${standingB.rank}` : 'Unranked'}
                  </span>
                </div>
              </button>
            </div>

            {/* Main Content Body */}
            <div className="p-3.5 space-y-3">
              {/* Points Comparative Row with Dual-Colored Meter Bar */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                    <span className="text-base sm:text-lg font-black text-emerald-600 dark:text-emerald-400 tabular-nums leading-none">
                      {ptsA}
                    </span>
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">PTS</span>
                  </div>

                  <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500 whitespace-nowrap">
                    Points Comparison
                  </span>

                  <div className="flex items-center gap-1.5 flex-row-reverse">
                    <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                    <span className="text-base sm:text-lg font-black text-blue-600 dark:text-blue-400 tabular-nums leading-none">
                      {ptsB}
                    </span>
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">PTS</span>
                  </div>
                </div>

                {/* Dual-colored progress bar */}
                <div className="h-2.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full flex gap-0.5 overflow-hidden">
                  {totalPts === 0 ? (
                    <>
                      <div className="w-1/2 h-full bg-emerald-500/35 rounded-l-full" />
                      <div className="w-1/2 h-full bg-blue-500/35 rounded-r-full" />
                    </>
                  ) : (
                    <>
                      <div
                        style={{ width: `${pointsShareA}%` }}
                        className={`h-full transition-all duration-500 rounded-l-full ${
                          ptsA > 0 ? 'bg-emerald-500' : 'bg-emerald-500/25 min-w-[10%]'
                        }`}
                        title={`${teamAName}: ${ptsA} pts (${pointsShareA}%)`}
                      />
                      <div
                        style={{ width: `${pointsShareB}%` }}
                        className={`h-full transition-all duration-500 rounded-r-full ${
                          ptsB > 0 ? 'bg-blue-500' : 'bg-blue-500/25 min-w-[10%]'
                        }`}
                        title={`${teamBName}: ${ptsB} pts (${pointsShareB}%)`}
                      />
                    </>
                  )}
                </div>
              </div>

              {/* 3 Clear Metric Comparison Boxes (wider middle column prevents Record wrapping) */}
              <div className="grid grid-cols-[0.78fr_1.44fr_0.78fr] gap-2 text-center pt-0.5">
                {/* Matches Played */}
                <div className="bg-slate-50/80 dark:bg-slate-950/50 py-2 px-1.5 rounded-xl border border-slate-100 dark:border-slate-800/80">
                  <span className="text-[8.5px] font-black uppercase text-slate-400 dark:text-slate-500 block tracking-wider whitespace-nowrap">
                    Played
                  </span>
                  <div className="flex items-center justify-center gap-1 mt-1 font-black text-xs text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap">
                    <span className="text-emerald-600 dark:text-emerald-400">{standingA?.played ?? 0}</span>
                    <span className="text-slate-300 dark:text-slate-700 font-medium">:</span>
                    <span className="text-blue-600 dark:text-blue-400">{standingB?.played ?? 0}</span>
                  </div>
                </div>

                {/* Record (W-D-L) — guaranteed single line */}
                <div className="bg-slate-50/80 dark:bg-slate-950/50 py-2 px-2 rounded-xl border border-slate-100 dark:border-slate-800/80">
                  <span className="text-[8.5px] font-black uppercase text-slate-400 dark:text-slate-500 block tracking-wider whitespace-nowrap">
                    Record (W-D-L)
                  </span>
                  <div className="flex items-center justify-center gap-1.5 mt-1 font-black text-[11px] sm:text-xs tabular-nums whitespace-nowrap">
                    <span className="text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                      {standingA ? `${standingA.won}-${standingA.drawn}-${standingA.lost}` : '0-0-0'}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700 text-[10px] font-semibold">·</span>
                    <span className="text-blue-600 dark:text-blue-400 whitespace-nowrap">
                      {standingB ? `${standingB.won}-${standingB.drawn}-${standingB.lost}` : '0-0-0'}
                    </span>
                  </div>
                </div>

                {/* Goal Difference */}
                <div className="bg-slate-50/80 dark:bg-slate-950/50 py-2 px-1.5 rounded-xl border border-slate-100 dark:border-slate-800/80">
                  <span className="text-[8.5px] font-black uppercase text-slate-400 dark:text-slate-500 block tracking-wider whitespace-nowrap">
                    Goal Diff
                  </span>
                  <div className="flex items-center justify-center gap-1 mt-1 font-black text-xs tabular-nums whitespace-nowrap">
                    <span className={gdA > 0 ? 'text-emerald-600 dark:text-emerald-400' : gdA < 0 ? 'text-rose-500' : 'text-slate-500'}>
                      {gdA > 0 ? `+${gdA}` : gdA}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700 font-medium">:</span>
                    <span className={gdB > 0 ? 'text-blue-600 dark:text-blue-400' : gdB < 0 ? 'text-rose-500' : 'text-slate-500'}>
                      {gdB > 0 ? `+${gdB}` : gdB}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Last 5 Completed Matches Section */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 px-0.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
            Last 5 Completed Matches
          </h4>
        </div>

        <div className="p-3 sm:p-3.5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800/90 space-y-2.5 shadow-2xs">
          {/* Team Column Labels */}
          <div className="grid grid-cols-2 gap-2 px-0.5 pb-1.5 border-b border-slate-100 dark:border-slate-800/80">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
              <span className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300 truncate">{teamAName}</span>
            </div>
            <div className="flex items-center justify-end gap-1.5 min-w-0">
              <span className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300 truncate">{teamBName}</span>
              <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
            </div>
          </div>

          {Math.max(last5A.length, last5B.length) === 0 ? (
            <p className="text-xs text-slate-400 dark:text-slate-500 py-3 text-center">
              No matches yet
            </p>
          ) : (
            <div className="space-y-2">
              {Array.from({ length: Math.max(last5A.length, last5B.length) }).map((_, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_1px_1fr] items-stretch gap-2 sm:gap-3">
                  {renderResultItem(last5A[idx], teamA?.id, 'left')}
                  <div className="bg-slate-100 dark:bg-slate-800 my-1" />
                  {renderResultItem(last5B[idx], teamB?.id, 'right')}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Upcoming 5 Matches Section */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 px-0.5">
          <Calendar className="w-3.5 h-3.5 text-blue-500 shrink-0" />
          <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
            Upcoming 5 Matches
          </h4>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800/90 overflow-hidden shadow-2xs">
          {/* Team Column Labels */}
          <div className="px-3.5 py-2 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-100 dark:border-slate-800/70 grid grid-cols-2 gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
              <span className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300 truncate">{teamAName}</span>
            </div>
            <div className="flex items-center justify-end gap-1.5 min-w-0">
              <span className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300 truncate">{teamBName}</span>
              <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
            </div>
          </div>

          {Math.max(upcoming5A.length, upcoming5B.length) === 0 ? (
            <p className="text-xs text-slate-400 dark:text-slate-500 py-5 text-center">
              No upcoming scheduled matches
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {Array.from({ length: Math.max(upcoming5A.length, upcoming5B.length) }).map((_, idx) => {
                const mA = upcoming5A[idx];
                const mB = upcoming5B[idx];
                const roundText = mA?.round || mB?.round || 'Fixture';
                const dateA = formatShortDate(mA);
                const dateB = formatShortDate(mB);
                const datesDiffer = Boolean(dateA && dateB && dateA !== dateB);
                const centerDate = datesDiffer ? null : (dateA || dateB);

                return (
                  <div
                    key={idx}
                    className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 sm:gap-3 px-2.5 sm:px-3.5 py-2"
                  >
                    {renderUpcomingSide(mA, teamA?.id, 'left', datesDiffer)}

                    <div className="flex flex-col items-center justify-center shrink-0 px-1 text-center">
                      <span className="text-[9.5px] sm:text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-full border border-emerald-200/70 dark:border-emerald-800/60 whitespace-nowrap leading-tight">
                        {roundText}
                      </span>
                      {centerDate && (
                        <span className="text-[9.5px] font-medium text-slate-400 dark:text-slate-500 mt-1 leading-none whitespace-nowrap">
                          {centerDate}
                        </span>
                      )}
                    </div>

                    {renderUpcomingSide(mB, teamB?.id, 'right', datesDiffer)}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
