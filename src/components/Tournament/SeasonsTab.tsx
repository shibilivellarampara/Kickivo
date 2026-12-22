import React, { useState, useEffect, useMemo } from 'react';
import { motion } from 'motion/react';
import {
  collection,
  query,
  where,
  onSnapshot,
  getDocs,
} from 'firebase/firestore';
import {
  Trophy,
  Calendar,
  Users,
  CheckCircle2,
  ChevronRight,
  Sparkles,
  Award,
  Swords,
  Edit3,
} from 'lucide-react';
import { db, OperationType, handleFirestoreError } from '../../lib/firebase';
import { Tournament, Team, Match } from '../../types';
import { renderTeamLogo } from '../../utils/avatarUtils';

interface SeasonsTabProps {
  tournament: Tournament;
  currentTeams: Team[];
  currentMatches: Match[];
  isCreator: boolean;
  isTournamentCompleted: boolean;
  onSelectTournament?: (t: Tournament) => void;
  onOpenGenerateNextSeason: () => void;
  onOpenEditSeason?: () => void;
}

interface ComputedSeasonSummary {
  championTeamName?: string;
  championLogoURL?: string;
  runnerUpTeamName?: string;
  teamsCount?: number;
  matchesCount?: number;
}

function deriveSummaryFromMatches(
  t: Tournament,
  ts: Team[],
  ms: Match[]
): ComputedSeasonSummary {
  const summary: ComputedSeasonSummary = {
    teamsCount: ts.length,
    matchesCount: ms.length,
  };

  const finalMatch = ms.find((m) => m.round === 'Final' && m.status === 'finished');
  if (finalMatch) {
    const aWon =
      finalMatch.scoreA > finalMatch.scoreB ||
      (finalMatch.scoreA === finalMatch.scoreB &&
        (finalMatch.pensA || 0) > (finalMatch.pensB || 0));
    const champ = ts.find((tm) => tm.id === (aWon ? finalMatch.teamAId : finalMatch.teamBId));
    const runner = ts.find((tm) => tm.id === (aWon ? finalMatch.teamBId : finalMatch.teamAId));
    summary.championTeamName = champ?.name;
    summary.championLogoURL = champ?.logoURL;
    summary.runnerUpTeamName = runner?.name;
    return summary;
  }

  const allLeagueFinished =
    t.type === 'league' && ms.length > 0 && ms.every((m) => m.status === 'finished');
  if (allLeagueFinished && ts.length > 0) {
    const table = ts
      .map((tm) => {
        const tmMatches = ms.filter(
          (m) =>
            m.status === 'finished' &&
            m.group !== 'Playoffs' &&
            (m.teamAId === tm.id || m.teamBId === tm.id)
        );
        let w = 0,
          d = 0,
          gf = 0,
          ga = 0;
        tmMatches.forEach((m) => {
          const isA = m.teamAId === tm.id;
          const s = isA ? m.scoreA || 0 : m.scoreB || 0;
          const o = isA ? m.scoreB || 0 : m.scoreA || 0;
          gf += s;
          ga += o;
          if (s > o) w++;
          else if (s === o) d++;
        });
        return { team: tm, points: w * 3 + d, gd: gf - ga, gf };
      })
      .sort((a, b) => b.points - a.points || b.gd - a.gd || b.gf - a.gf);

    summary.championTeamName = table[0]?.team.name;
    summary.championLogoURL = table[0]?.team.logoURL;
    summary.runnerUpTeamName = table[1]?.team.name;
  }

  return summary;
}

export const SeasonsTab: React.FC<SeasonsTabProps> = ({
  tournament,
  currentTeams,
  currentMatches,
  isCreator,
  isTournamentCompleted,
  onSelectTournament,
  onOpenGenerateNextSeason,
  onOpenEditSeason,
}) => {
  const [seriesTournaments, setSeriesTournaments] = useState<Tournament[]>([tournament]);
  const [fallbackSummaries, setFallbackSummaries] = useState<
    Record<string, ComputedSeasonSummary>
  >({});

  useEffect(() => {
    if (!tournament.seriesId) {
      setSeriesTournaments([tournament]);
      return;
    }

    const q = query(
      collection(db, 'tournaments'),
      where('seriesId', '==', tournament.seriesId)
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Tournament));
        if (!docs.some((d) => d.id === tournament.id)) {
          docs.push(tournament);
        }
        setSeriesTournaments(docs);
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, 'tournaments');
      }
    );

    return () => unsubscribe();
  }, [tournament.seriesId, tournament]);

  const sortedSeasons = useMemo(() => {
    return [...seriesTournaments].sort(
      (a, b) => (a.seasonNumber || 1) - (b.seasonNumber || 1)
    );
  }, [seriesTournaments]);

  // Lazily fetch subcollections for other seasons missing cached winner/count metadata
  useEffect(() => {
    const missing = sortedSeasons.filter(
      (s) =>
        s.id !== tournament.id &&
        !fallbackSummaries[s.id] &&
        (!s.championTeamName || s.teamsCount === undefined || s.matchesCount === undefined)
    );
    if (missing.length === 0) return;

    let cancelled = false;
    (async () => {
      for (const s of missing) {
        try {
          const [tSnap, mSnap] = await Promise.all([
            getDocs(collection(db, `tournaments/${s.id}/teams`)),
            getDocs(collection(db, `tournaments/${s.id}/matches`)),
          ]);
          if (cancelled) return;
          const ts = tSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Team));
          const ms = mSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Match));
          const derived = deriveSummaryFromMatches(s, ts, ms);
          setFallbackSummaries((prev) => ({ ...prev, [s.id]: derived }));
        } catch (err) {
          console.warn('Could not load season summary:', s.id, err);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sortedSeasons, tournament.id, fallbackSummaries]);

  const currentLiveSummary = useMemo(
    () => deriveSummaryFromMatches(tournament, currentTeams, currentMatches),
    [tournament, currentTeams, currentMatches]
  );

  const highestSeasonNum = Math.max(
    ...sortedSeasons.map((s) => s.seasonNumber || 1),
    tournament.seasonNumber || 1
  );
  const nextSeasonNum = highestSeasonNum + 1;
  const hasLaterSeason = sortedSeasons.some(
    (s) => (s.seasonNumber || 1) > (tournament.seasonNumber || 1)
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      className="space-y-4"
    >
      {/* Header / Next Season CTA */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-emerald-500" />
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">
              Tournament Seasons ({sortedSeasons.length})
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Browse past champions, season stats, or continue the competition with a new season.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {isCreator && onOpenEditSeason && (
            <button
              type="button"
              onClick={onOpenEditSeason}
              className="px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition shrink-0"
            >
              <Edit3 className="w-3.5 h-3.5 text-emerald-500" />
              <span>Edit Season</span>
            </button>
          )}

          {isCreator && isTournamentCompleted && !hasLaterSeason && (
            <button
              type="button"
              onClick={onOpenGenerateNextSeason}
              className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black uppercase tracking-wider shadow-md shadow-emerald-500/20 flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Generate Season {nextSeasonNum}</span>
            </button>
          )}
        </div>
      </div>

      {/* Seasons List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sortedSeasons.map((s) => {
          const isCurrent = s.id === tournament.id;
          const liveFallback = isCurrent ? currentLiveSummary : fallbackSummaries[s.id];

          const championName = s.championTeamName || liveFallback?.championTeamName;
          const championLogo = s.championLogoURL || liveFallback?.championLogoURL;
          const runnerUpName = s.runnerUpTeamName || liveFallback?.runnerUpTeamName;
          const teamsCount = s.teamsCount ?? liveFallback?.teamsCount;
          const matchesCount = s.matchesCount ?? liveFallback?.matchesCount;
          const sNum = s.seasonNumber || 1;
          const isCompleted = s.status === 'completed' || (s.status as string) === 'finished' || Boolean(championName);

          return (
            <div
              key={s.id}
              onClick={() => {
                if (!isCurrent && onSelectTournament) {
                  onSelectTournament(s);
                }
              }}
              className={`rounded-2xl border p-4 sm:p-5 transition-all flex flex-col justify-between gap-4 ${
                isCurrent
                  ? 'bg-emerald-500/5 dark:bg-emerald-950/20 border-emerald-500/50 shadow-sm'
                  : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-emerald-400 cursor-pointer shadow-2xs group'
              }`}
            >
              {/* Top Row */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[10px] font-black uppercase tracking-wider">
                      Season {sNum}
                    </span>
                    {s.seasonYear && (
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold">
                        {s.seasonYear}
                      </span>
                    )}
                    {isCurrent && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-[9px] font-black uppercase tracking-wider">
                        Viewing
                      </span>
                    )}
                  </div>

                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${
                      s.status === 'live'
                        ? 'bg-emerald-500 text-white'
                        : isCompleted
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {isCompleted ? 'Completed' : s.status === 'live' ? 'Ongoing' : 'Upcoming'}
                  </span>
                </div>

                <div>
                  <h4 className="font-black text-base text-slate-900 dark:text-white tracking-tight">
                    {s.name}
                  </h4>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 uppercase font-bold tracking-wider mt-0.5">
                    {s.type?.replace('_', ' ')} · {s.category === 'efootball' || s.isEfootball ? 'eFootball' : 'Football'}
                  </p>
                </div>

                {/* Winner / Champion Box */}
                <div
                  className={`p-3 rounded-xl border flex items-center gap-3 ${
                    championName
                      ? 'bg-amber-500/10 border-amber-400/40 dark:border-amber-500/30'
                      : 'bg-slate-50 dark:bg-slate-950/50 border-slate-200/70 dark:border-slate-800'
                  }`}
                >
                  {championName ? (
                    <>
                      <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center shrink-0 shadow-sm overflow-hidden">
                        {renderTeamLogo(championLogo, championName, 'w-10 h-10')}
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-[9px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400 flex items-center gap-1">
                          <Trophy className="w-3 h-3" /> Season {sNum} Winner
                        </span>
                        <p className="text-sm font-black text-slate-900 dark:text-white truncate">
                          {championName}
                        </p>
                        {runnerUpName && (
                          <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate flex items-center gap-1">
                            <Award className="w-3 h-3 text-slate-400" />
                            Runner-up: {runnerUpName}
                          </p>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="w-9 h-9 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-slate-400 flex items-center justify-center shrink-0">
                        <Trophy className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">
                          Champion
                        </span>
                        <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                          {s.status === 'live' ? 'Season in progress' : 'To be decided'}
                        </p>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Season Metrics & Action */}
              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                <div className="flex items-center gap-4 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-emerald-500" />
                    {teamsCount !== undefined ? `${teamsCount} Teams` : 'Teams'}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Swords className="w-3.5 h-3.5 text-emerald-500" />
                    {matchesCount !== undefined ? `${matchesCount} Matches` : 'Matches'}
                  </span>
                </div>

                {!isCurrent && onSelectTournament ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400 group-hover:translate-x-0.5 transition-transform">
                    Open <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Active View
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </motion.div>
  );
};
