import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { collection, collectionGroup, getDocs, onSnapshot, query, where } from 'firebase/firestore';
import { ArrowLeftRight, Calendar, ExternalLink, Trophy, Users } from 'lucide-react';
import { db, handleFirestoreError, isOfflineFirestoreError, OperationType } from '../../lib/firebase';
import { Match, MatchEvent, Player, Team, Tournament } from '../../types';
import { renderPlayerAvatar, renderTeamLogo } from '../../utils/avatarUtils';
import { getRoundSortOrder, getTeamShortName } from '../../utils/football';

interface TeamHeadToHeadViewProps {
  tournament: Tournament;
  currentTeam: Team;
  currentTeamPlayers: Player[];
  teams: Team[];
  matches: Match[];
  events: MatchEvent[];
  onSelectMatch?: (match: Match) => void;
  onSelectTeam?: (team: Team) => void;
  onSelectPlayer?: (player: Player) => void;
}

interface StandingMetrics {
  teamId: string;
  rank: number | null;
  groupLabel: string | null;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  points: number;
  winRate: number;
  goalsPerMatch: number;
  concededPerMatch: number;
  cleanSheets: number;
}

interface PlayerCareerAggregate {
  player: Player;
  goals: number;
  assists: number;
  matchesPlayed: number;
  yellowCards: number;
  redCards: number;
  contributions: number;
}

interface SquadCareerAverages {
  squadCount: number;
  avgGoals: number;
  avgAssists: number;
  avgContributions: number;
  avgMatchesPlayed: number;
  avgCards: number;
  avgAge: number | null;
  topScorer: PlayerCareerAggregate | null;
  topAssister: PlayerCareerAggregate | null;
}

const getMatchResultForTeam = (match: Match, teamId: string): 'W' | 'D' | 'L' => {
  const isA = match.teamAId === teamId;
  const ownScore = isA ? (match.scoreA || 0) : (match.scoreB || 0);
  const oppScore = isA ? (match.scoreB || 0) : (match.scoreA || 0);
  const ownPens = isA ? (match.pensA || 0) : (match.pensB || 0);
  const oppPens = isA ? (match.pensB || 0) : (match.pensA || 0);

  if (ownScore > oppScore || (ownScore === oppScore && ownPens > oppPens)) return 'W';
  if (ownScore < oppScore || (ownScore === oppScore && ownPens < oppPens)) return 'L';
  return 'D';
};

const H2HBarTooltip: React.FC<{
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; color?: string }>;
  label?: string;
}> = ({ active, payload, label }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 shadow-lg text-left min-w-[160px]">
      <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">
        {label}
      </p>
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4 text-xs">
            <span className="font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[140px]">
              {entry.name}
            </span>
            <span
              className="font-mono font-bold tabular-nums"
              style={{ color: entry.color }}
            >
              {typeof entry.value === 'number' ? entry.value.toFixed(2) : entry.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const TeamHeadToHeadView: React.FC<TeamHeadToHeadViewProps> = ({
  tournament,
  currentTeam,
  currentTeamPlayers,
  teams,
  matches,
  events,
  onSelectMatch,
  onSelectTeam,
  onSelectPlayer,
}) => {
  // Compute a sensible initial rival team: upcoming opponent -> recent opponent -> top rival in standings
  const defaultOpponentId = useMemo(() => {
    const others = teams.filter((t) => t.id !== currentTeam.id);
    if (others.length === 0) return '';

    const upcomingVs = matches.find(
      (m) =>
        m.status !== 'finished' &&
        ((m.teamAId === currentTeam.id && m.teamBId && m.teamBId !== currentTeam.id) ||
          (m.teamBId === currentTeam.id && m.teamAId && m.teamAId !== currentTeam.id))
    );
    if (upcomingVs) {
      return upcomingVs.teamAId === currentTeam.id ? upcomingVs.teamBId : upcomingVs.teamAId;
    }

    const recentVs = matches
      .filter(
        (m) =>
          m.status === 'finished' &&
          ((m.teamAId === currentTeam.id && m.teamBId) || (m.teamBId === currentTeam.id && m.teamAId))
      )
      .sort((a, b) => getRoundSortOrder(b.round) - getRoundSortOrder(a.round))[0];
    if (recentVs) {
      return recentVs.teamAId === currentTeam.id ? recentVs.teamBId : recentVs.teamAId;
    }

    const sameGroup = currentTeam.group
      ? others.find((t) => t.group === currentTeam.group)
      : undefined;
    return sameGroup?.id || others[0].id;
  }, [teams, matches, currentTeam.id, currentTeam.group]);

  const [teamAId, setTeamAId] = useState<string>(currentTeam.id);
  const [teamBId, setTeamBId] = useState<string>(defaultOpponentId);

  // Keep selections valid when switching teams or if teams change
  useEffect(() => {
    setTeamAId(currentTeam.id);
  }, [currentTeam.id]);

  useEffect(() => {
    if (!teamBId || teamBId === teamAId || !teams.some((t) => t.id === teamBId)) {
      const fallback = teams.find((t) => t.id !== teamAId);
      setTeamBId(defaultOpponentId && defaultOpponentId !== teamAId ? defaultOpponentId : fallback?.id || '');
    }
  }, [teams, teamAId, teamBId, defaultOpponentId]);

  const teamA = teams.find((t) => t.id === teamAId) || currentTeam;
  const teamB = teams.find((t) => t.id === teamBId) || teams.find((t) => t.id !== teamA.id);

  // Squad rosters from Firestore
  const [fetchedTeamAPlayers, setFetchedTeamAPlayers] = useState<Player[]>([]);
  const [fetchedTeamBPlayers, setFetchedTeamBPlayers] = useState<Player[]>([]);
  const [loadingRosterA, setLoadingRosterA] = useState(false);
  const [loadingRosterB, setLoadingRosterB] = useState(false);

  // Optional cross-tournament career metrics lookup for claimed players (userId)
  const [crossTourneyStatsByUserId, setCrossTourneyStatsByUserId] = useState<
    Record<string, { goals: number; assists: number; matchesPlayed: number; yellowCards: number; redCards: number }>
  >({});

  useEffect(() => {
    if (!teamA?.id || teamA.id === currentTeam.id) {
      setFetchedTeamAPlayers([]);
      setLoadingRosterA(false);
      return;
    }
    setLoadingRosterA(true);
    const path = `tournaments/${tournament.id}/teams/${teamA.id}/players`;
    const unsub = onSnapshot(
      query(collection(db, path)),
      (snap) => {
        setFetchedTeamAPlayers(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Player)));
        setLoadingRosterA(false);
      },
      (err) => {
        setLoadingRosterA(false);
        if (!isOfflineFirestoreError(err)) {
          handleFirestoreError(err, OperationType.LIST, path);
        }
      }
    );
    return unsub;
  }, [tournament.id, teamA?.id, currentTeam.id]);

  useEffect(() => {
    if (!teamB?.id) {
      setFetchedTeamBPlayers([]);
      setLoadingRosterB(false);
      return;
    }
    if (teamB.id === currentTeam.id) {
      setFetchedTeamBPlayers([]);
      setLoadingRosterB(false);
      return;
    }
    setLoadingRosterB(true);
    const path = `tournaments/${tournament.id}/teams/${teamB.id}/players`;
    const unsub = onSnapshot(
      query(collection(db, path)),
      (snap) => {
        setFetchedTeamBPlayers(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Player)));
        setLoadingRosterB(false);
      },
      (err) => {
        setLoadingRosterB(false);
        if (!isOfflineFirestoreError(err)) {
          handleFirestoreError(err, OperationType.LIST, path);
        }
      }
    );
    return unsub;
  }, [tournament.id, teamB?.id, currentTeam.id]);

  const teamAPlayers = teamA.id === currentTeam.id ? currentTeamPlayers : fetchedTeamAPlayers;
  const teamBPlayers = teamB ? (teamB.id === currentTeam.id ? currentTeamPlayers : fetchedTeamBPlayers) : [];

  // Enrich career stats across other tournaments for players linked to registered user accounts
  useEffect(() => {
    const claimedIds = Array.from(
      new Set(
        [...teamAPlayers, ...teamBPlayers]
          .map((p) => p.userId)
          .filter((uid): uid is string => typeof uid === 'string' && uid.length > 0)
      )
    );

    if (claimedIds.length === 0) {
      setCrossTourneyStatsByUserId({});
      return;
    }

    let cancelled = false;

    const loadCareerTotals = async () => {
      const aggregated: Record<
        string,
        { goals: number; assists: number; matchesPlayed: number; yellowCards: number; redCards: number }
      > = {};

      // Query in chunks of 10 for Firestore `in` operator
      const chunks: string[][] = [];
      for (let i = 0; i < claimedIds.length; i += 10) {
        chunks.push(claimedIds.slice(i, i + 10));
      }

      try {
        await Promise.all(
          chunks.map(async (chunk) => {
            const snap = await getDocs(query(collectionGroup(db, 'players'), where('userId', 'in', chunk)));
            snap.forEach((docSnap) => {
              const pathParts = docSnap.ref.path.split('/');
              const tId = pathParts[0] === 'tournaments' ? pathParts[1] : undefined;
              // Skip current tournament so we don't double-count against live current-tournament computation
              if (tId === tournament.id) return;
              const data = docSnap.data() as Player;
              if (!data.userId) return;
              if (!aggregated[data.userId]) {
                aggregated[data.userId] = {
                  goals: 0,
                  assists: 0,
                  matchesPlayed: 0,
                  yellowCards: 0,
                  redCards: 0,
                };
              }
              aggregated[data.userId].goals += data.goals || 0;
              aggregated[data.userId].assists += data.assists || 0;
              aggregated[data.userId].matchesPlayed += data.matchesPlayed || 0;
              aggregated[data.userId].yellowCards += data.yellowCards || 0;
              aggregated[data.userId].redCards += data.redCards || 0;
            });
          })
        );
        if (!cancelled) {
          setCrossTourneyStatsByUserId(aggregated);
        }
      } catch {
        // Gracefully fall back to current-tournament + stored player document career metrics
      }
    };

    loadCareerTotals();
    return () => {
      cancelled = true;
    };
  }, [teamAPlayers, teamBPlayers, tournament.id]);

  // Compute tournament standings consistently with PointTableModule
  const standingsByTeamId = useMemo(() => {
    const map: Record<string, StandingMetrics> = {};
    const hasGroupMatches = matches.some(
      (m) => m.group !== 'Playoffs' && (m.status === 'finished' || m.status === 'live')
    );

    const groups: (string | undefined)[] =
      tournament.type === 'league_playoff' && (tournament.numberOfGroups || 0) > 0
        ? Array.from({ length: tournament.numberOfGroups || 0 }).map(
            (_, i) => `Group ${String.fromCharCode(65 + i)}`
          )
        : [undefined];

    groups.forEach((groupName) => {
      let groupTeams = groupName ? teams.filter((t) => t.group === groupName) : teams;
      if (groupTeams.length === 0 && !groupName) {
        groupTeams = teams;
      }

      const rows = groupTeams
        .map((t) => {
          const relevantMatches = matches.filter(
            (m) =>
              (m.status === 'finished' || m.status === 'live') &&
              (tournament.type === 'knockout'
                ? true
                : hasGroupMatches
                  ? m.group !== 'Playoffs'
                  : true) &&
              (m.teamAId === t.id || m.teamBId === t.id)
          );

          let won = 0;
          let drawn = 0;
          let lost = 0;
          let gf = 0;
          let ga = 0;
          let cleanSheets = 0;

          relevantMatches.forEach((m) => {
            const isA = m.teamAId === t.id;
            const s = isA ? (m.scoreA || 0) : (m.scoreB || 0);
            const o = isA ? (m.scoreB || 0) : (m.scoreA || 0);
            gf += s;
            ga += o;
            if (m.status === 'finished' && o === 0) cleanSheets += 1;

            if (tournament.type === 'knockout') {
              const res = getMatchResultForTeam(m, t.id);
              if (res === 'W') won += 1;
              else if (res === 'L') lost += 1;
              else drawn += 1;
            } else {
              if (s > o) won += 1;
              else if (s < o) lost += 1;
              else drawn += 1;
            }
          });

          const played = relevantMatches.length;
          const gd = gf - ga;
          const points = won * 3 + drawn;

          return {
            teamId: t.id,
            rank: null as number | null,
            groupLabel: groupName || t.group || null,
            played,
            won,
            drawn,
            lost,
            gf,
            ga,
            gd,
            points,
            winRate: played > 0 ? Math.round((won / played) * 100) : 0,
            goalsPerMatch: played > 0 ? gf / played : 0,
            concededPerMatch: played > 0 ? ga / played : 0,
            cleanSheets,
          };
        })
        .sort((a, b) => b.points - a.points || b.gd - a.gd || b.gf - a.gf);

      rows.forEach((row, index) => {
        map[row.teamId] = {
          ...row,
          rank: tournament.type === 'knockout' ? null : index + 1,
        };
      });
    });

    return map;
  }, [matches, teams, tournament.type, tournament.numberOfGroups]);

  // Compute overall tournament form (last 5 finished matches) per team
  const getRecentForm = (targetTeamId: string) => {
    return matches
      .filter((m) => m.status === 'finished' && (m.teamAId === targetTeamId || m.teamBId === targetTeamId))
      .sort((a, b) => {
        const orderDiff = getRoundSortOrder(b.round) - getRoundSortOrder(a.round);
        if (orderDiff !== 0) return orderDiff;
        const timeA = a.kickoff?.seconds || a.createdAt?.seconds || 0;
        const timeB = b.kickoff?.seconds || b.createdAt?.seconds || 0;
        return timeB - timeA;
      })
      .slice(0, 5)
      .reverse();
  };

  // Compute player career metrics for a squad
  const computeSquadAverages = (squadPlayers: Player[]): SquadCareerAverages => {
    if (squadPlayers.length === 0) {
      return {
        squadCount: 0,
        avgGoals: 0,
        avgAssists: 0,
        avgContributions: 0,
        avgMatchesPlayed: 0,
        avgCards: 0,
        avgAge: null,
        topScorer: null,
        topAssister: null,
      };
    }

    const aggregates: PlayerCareerAggregate[] = squadPlayers.map((p) => {
      const tourneyGoals = events.filter(
        (e) => e.type === 'goal' && e.playerId === p.id && e.goalType !== 'own_goal' && !e.isPenaltyShootout
      ).length;
      const tourneyAssists = events.filter(
        (e) => e.type === 'goal' && e.assistantId === p.id && !e.isPenaltyShootout
      ).length;
      const tourneyYellows = events.filter(
        (e) => e.type === 'yellow_card' && e.playerId === p.id
      ).length;
      const tourneyReds = events.filter(
        (e) => e.type === 'red_card' && e.playerId === p.id
      ).length;

      const tourneyMatches = matches.filter((m) => {
        if (m.status !== 'finished' && m.status !== 'live') return false;
        const isA = m.teamAId === p.teamId;
        const isB = m.teamBId === p.teamId;
        if (!isA && !isB) return false;
        if (isA && (m.lineupA?.includes(p.id) || m.subsA?.includes(p.id))) return true;
        if (isB && (m.lineupB?.includes(p.id) || m.subsB?.includes(p.id))) return true;
        if (events.some((e) => e.matchId === m.id && (e.playerId === p.id || e.assistantId === p.id))) return true;
        const teamHasSheets =
          (isA && m.lineupA && m.lineupA.length > 0) ||
          (isB && m.lineupB && m.lineupB.length > 0);
        return !teamHasSheets;
      }).length;

      const extra = p.userId ? crossTourneyStatsByUserId[p.userId] : undefined;

      const goals = Math.max(tourneyGoals, p.goals || 0) + (extra?.goals || 0);
      const assists = Math.max(tourneyAssists, p.assists || 0) + (extra?.assists || 0);
      const matchesPlayed = Math.max(tourneyMatches, p.matchesPlayed || 0) + (extra?.matchesPlayed || 0);
      const yellowCards = Math.max(tourneyYellows, p.yellowCards || 0) + (extra?.yellowCards || 0);
      const redCards = Math.max(tourneyReds, p.redCards || 0) + (extra?.redCards || 0);

      return {
        player: p,
        goals,
        assists,
        matchesPlayed,
        yellowCards,
        redCards,
        contributions: goals + assists,
      };
    });

    const n = aggregates.length;
    const sumGoals = aggregates.reduce((acc, a) => acc + a.goals, 0);
    const sumAssists = aggregates.reduce((acc, a) => acc + a.assists, 0);
    const sumMatches = aggregates.reduce((acc, a) => acc + a.matchesPlayed, 0);
    const sumCards = aggregates.reduce((acc, a) => acc + a.yellowCards + a.redCards, 0);

    const agedPlayers = squadPlayers.filter((p) => typeof p.age === 'number' && p.age > 0);
    const avgAge =
      agedPlayers.length > 0
        ? agedPlayers.reduce((acc, p) => acc + (p.age || 0), 0) / agedPlayers.length
        : null;

    const topScorer = [...aggregates].sort((a, b) => b.goals - a.goals || b.assists - a.assists)[0] || null;
    const topAssister = [...aggregates].sort((a, b) => b.assists - a.assists || b.goals - a.goals)[0] || null;

    return {
      squadCount: n,
      avgGoals: sumGoals / n,
      avgAssists: sumAssists / n,
      avgContributions: (sumGoals + sumAssists) / n,
      avgMatchesPlayed: sumMatches / n,
      avgCards: sumCards / n,
      avgAge,
      topScorer,
      topAssister,
    };
  };

  if (teams.length < 2 || !teamB) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-10 text-center space-y-2">
        <Users className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Head-to-Head Unavailable
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
          Add at least two teams to this tournament to compare match history, standings, and average player career metrics.
        </p>
      </div>
    );
  }

  // Direct Head-to-Head fixtures between teamA and teamB
  const directMatches = matches
    .filter(
      (m) =>
        (m.teamAId === teamA.id && m.teamBId === teamB.id) ||
        (m.teamAId === teamB.id && m.teamBId === teamA.id)
    )
    .sort((a, b) => {
      const orderDiff = getRoundSortOrder(b.round) - getRoundSortOrder(a.round);
      if (orderDiff !== 0) return orderDiff;
      const timeA = a.kickoff?.seconds || a.createdAt?.seconds || 0;
      const timeB = b.kickoff?.seconds || b.createdAt?.seconds || 0;
      return timeB - timeA;
    });

  const finishedDirectMatches = directMatches.filter((m) => m.status === 'finished');
  const upcomingDirectMatches = directMatches.filter((m) => m.status !== 'finished');

  let h2hWinsA = 0;
  let h2hDraws = 0;
  let h2hWinsB = 0;
  let h2hGoalsA = 0;
  let h2hGoalsB = 0;

  finishedDirectMatches.forEach((m) => {
    const isTeamAOnLeft = m.teamAId === teamA.id;
    const scoreAVal = isTeamAOnLeft ? (m.scoreA || 0) : (m.scoreB || 0);
    const scoreBVal = isTeamAOnLeft ? (m.scoreB || 0) : (m.scoreA || 0);
    h2hGoalsA += scoreAVal;
    h2hGoalsB += scoreBVal;

    const resA = getMatchResultForTeam(m, teamA.id);
    if (resA === 'W') h2hWinsA += 1;
    else if (resA === 'L') h2hWinsB += 1;
    else h2hDraws += 1;
  });

  const totalH2HFinished = finishedDirectMatches.length;
  const pctA = totalH2HFinished > 0 ? Math.round((h2hWinsA / totalH2HFinished) * 100) : 0;
  const pctDraw = totalH2HFinished > 0 ? Math.round((h2hDraws / totalH2HFinished) * 100) : 0;
  const pctB = totalH2HFinished > 0 ? Math.max(0, 100 - pctA - pctDraw) : 0;

  const statsA = standingsByTeamId[teamA.id] || {
    teamId: teamA.id,
    rank: null,
    groupLabel: teamA.group || null,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    gf: 0,
    ga: 0,
    gd: 0,
    points: 0,
    winRate: 0,
    goalsPerMatch: 0,
    concededPerMatch: 0,
    cleanSheets: 0,
  };

  const statsB = standingsByTeamId[teamB.id] || {
    teamId: teamB.id,
    rank: null,
    groupLabel: teamB.group || null,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    gf: 0,
    ga: 0,
    gd: 0,
    points: 0,
    winRate: 0,
    goalsPerMatch: 0,
    concededPerMatch: 0,
    cleanSheets: 0,
  };

  const formA = getRecentForm(teamA.id);
  const formB = getRecentForm(teamB.id);

  const squadAvgA = computeSquadAverages(teamAPlayers);
  const squadAvgB = computeSquadAverages(teamBPlayers);
  const rostersLoading = loadingRosterA || loadingRosterB;
  const hasAnySquadData = squadAvgA.squadCount > 0 || squadAvgB.squadCount > 0;

  const careerChartData = [
    {
      metric: 'Avg Matches',
      [teamA.name]: Number(squadAvgA.avgMatchesPlayed.toFixed(2)),
      [teamB.name]: Number(squadAvgB.avgMatchesPlayed.toFixed(2)),
    },
    {
      metric: 'Avg Goals',
      [teamA.name]: Number(squadAvgA.avgGoals.toFixed(2)),
      [teamB.name]: Number(squadAvgB.avgGoals.toFixed(2)),
    },
    {
      metric: 'Avg Assists',
      [teamA.name]: Number(squadAvgA.avgAssists.toFixed(2)),
      [teamB.name]: Number(squadAvgB.avgAssists.toFixed(2)),
    },
    {
      metric: 'Avg G+A',
      [teamA.name]: Number(squadAvgA.avgContributions.toFixed(2)),
      [teamB.name]: Number(squadAvgB.avgContributions.toFixed(2)),
    },
  ];

  const handleSwapTeams = () => {
    const prevA = teamA.id;
    const prevB = teamB.id;
    setTeamAId(prevB);
    setTeamBId(prevA);
  };

  const standingComparisonRows: {
    label: string;
    valA: string | number;
    valB: string | number;
    numA: number;
    numB: number;
    lowerIsBetter?: boolean;
  }[] = [
    ...(tournament.type !== 'knockout'
      ? [
          {
            label: 'League Rank',
            valA: statsA.rank ? `#${statsA.rank}` : '-',
            valB: statsB.rank ? `#${statsB.rank}` : '-',
            numA: statsA.rank ? 100 - statsA.rank : 0,
            numB: statsB.rank ? 100 - statsB.rank : 0,
          },
          {
            label: 'Points',
            valA: statsA.points,
            valB: statsB.points,
            numA: statsA.points,
            numB: statsB.points,
          },
        ]
      : []),
    {
      label: 'Matches Played',
      valA: statsA.played,
      valB: statsB.played,
      numA: statsA.played,
      numB: statsB.played,
    },
    {
      label: 'Wins',
      valA: statsA.won,
      valB: statsB.won,
      numA: statsA.won,
      numB: statsB.won,
    },
    {
      label: 'Win Rate',
      valA: `${statsA.winRate}%`,
      valB: `${statsB.winRate}%`,
      numA: statsA.winRate,
      numB: statsB.winRate,
    },
    {
      label: 'Goals For',
      valA: statsA.gf,
      valB: statsB.gf,
      numA: statsA.gf,
      numB: statsB.gf,
    },
    {
      label: 'Goals Against',
      valA: statsA.ga,
      valB: statsB.ga,
      numA: statsA.ga,
      numB: statsB.ga,
      lowerIsBetter: true,
    },
    {
      label: 'Goal Difference',
      valA: statsA.gd > 0 ? `+${statsA.gd}` : statsA.gd,
      valB: statsB.gd > 0 ? `+${statsB.gd}` : statsB.gd,
      numA: Math.max(0, statsA.gd + 50),
      numB: Math.max(0, statsB.gd + 50),
    },
    {
      label: 'Goals / Match',
      valA: statsA.goalsPerMatch.toFixed(2),
      valB: statsB.goalsPerMatch.toFixed(2),
      numA: statsA.goalsPerMatch,
      numB: statsB.goalsPerMatch,
    },
    {
      label: 'Clean Sheets',
      valA: statsA.cleanSheets,
      valB: statsB.cleanSheets,
      numA: statsA.cleanSheets,
      numB: statsB.cleanSheets,
    },
  ];

  const careerComparisonRows: {
    label: string;
    valA: string | number;
    valB: string | number;
    numA: number;
    numB: number;
    lowerIsBetter?: boolean;
  }[] = [
    {
      label: 'Registered Squad',
      valA: squadAvgA.squadCount,
      valB: squadAvgB.squadCount,
      numA: squadAvgA.squadCount,
      numB: squadAvgB.squadCount,
    },
    {
      label: 'Avg. Career Goals',
      valA: squadAvgA.avgGoals.toFixed(2),
      valB: squadAvgB.avgGoals.toFixed(2),
      numA: squadAvgA.avgGoals,
      numB: squadAvgB.avgGoals,
    },
    {
      label: 'Avg. Career Assists',
      valA: squadAvgA.avgAssists.toFixed(2),
      valB: squadAvgB.avgAssists.toFixed(2),
      numA: squadAvgA.avgAssists,
      numB: squadAvgB.avgAssists,
    },
    {
      label: 'Avg. Goal Contributions',
      valA: squadAvgA.avgContributions.toFixed(2),
      valB: squadAvgB.avgContributions.toFixed(2),
      numA: squadAvgA.avgContributions,
      numB: squadAvgB.avgContributions,
    },
    {
      label: 'Avg. Matches Played',
      valA: squadAvgA.avgMatchesPlayed.toFixed(1),
      valB: squadAvgB.avgMatchesPlayed.toFixed(1),
      numA: squadAvgA.avgMatchesPlayed,
      numB: squadAvgB.avgMatchesPlayed,
    },
    {
      label: 'Avg. Cards / Player',
      valA: squadAvgA.avgCards.toFixed(2),
      valB: squadAvgB.avgCards.toFixed(2),
      numA: squadAvgA.avgCards,
      numB: squadAvgB.avgCards,
      lowerIsBetter: true,
    },
    ...(squadAvgA.avgAge !== null || squadAvgB.avgAge !== null
      ? [
          {
            label: 'Avg. Squad Age',
            valA: squadAvgA.avgAge !== null ? `${squadAvgA.avgAge.toFixed(1)} yrs` : '-',
            valB: squadAvgB.avgAge !== null ? `${squadAvgB.avgAge.toFixed(1)} yrs` : '-',
            numA: squadAvgA.avgAge || 0,
            numB: squadAvgB.avgAge || 0,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      {/* Team Selector Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-2xs">
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-4">
          {/* Team A */}
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="shrink-0">
              {renderTeamLogo(teamA.logoURL, teamA.name, 'w-12 h-12 sm:w-14 sm:h-14')}
            </div>
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                  Team A
                </span>
                {onSelectTeam && teamA.id !== currentTeam.id && (
                  <button
                    type="button"
                    onClick={() => onSelectTeam(teamA)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-emerald-600 dark:text-slate-400 dark:hover:text-emerald-400 whitespace-nowrap"
                  >
                    Open <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>
              <select
                aria-label="Select Team A"
                value={teamA.id}
                onChange={(e) => {
                  const nextA = e.target.value;
                  if (nextA === teamB.id) {
                    setTeamBId(teamA.id);
                  }
                  setTeamAId(nextA);
                }}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500 truncate"
              >
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {statsA.rank && <span>Rank #{statsA.rank}</span>}
                {statsA.rank && statsA.groupLabel && <span aria-hidden="true">·</span>}
                {statsA.groupLabel && <span>{statsA.groupLabel}</span>}
                {(statsA.rank || statsA.groupLabel) && <span aria-hidden="true">·</span>}
                <span>
                  {statsA.won}W-{statsA.drawn}D-{statsA.lost}L
                </span>
              </div>
            </div>
          </div>

          {/* Center Swap Button */}
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={handleSwapTeams}
              title="Swap compared teams"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500 hover:text-white text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>VS</span>
            </button>
          </div>

          {/* Team B */}
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="shrink-0">
              {renderTeamLogo(teamB.logoURL, teamB.name, 'w-12 h-12 sm:w-14 sm:h-14')}
            </div>
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                  Team B
                </span>
                {onSelectTeam && teamB.id !== currentTeam.id && (
                  <button
                    type="button"
                    onClick={() => onSelectTeam(teamB)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-sky-600 dark:text-slate-400 dark:hover:text-sky-400 whitespace-nowrap"
                  >
                    Open <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>
              <select
                aria-label="Select Team B"
                value={teamB.id}
                onChange={(e) => {
                  const nextB = e.target.value;
                  if (nextB === teamA.id) {
                    setTeamAId(teamB.id);
                  }
                  setTeamBId(nextB);
                }}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500 truncate"
              >
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {statsB.rank && <span>Rank #{statsB.rank}</span>}
                {statsB.rank && statsB.groupLabel && <span aria-hidden="true">·</span>}
                {statsB.groupLabel && <span>{statsB.groupLabel}</span>}
                {(statsB.rank || statsB.groupLabel) && <span aria-hidden="true">·</span>}
                <span>
                  {statsB.won}W-{statsB.drawn}D-{statsB.lost}L
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Section 1: Match History & Direct Head-to-Head */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white text-sm sm:text-base">
                Match History
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Direct meetings in {tournament.name} ({totalH2HFinished} played)
              </p>
            </div>
            <div className="text-xs font-mono font-bold tabular-nums text-slate-600 dark:text-slate-300">
              Goals: {h2hGoalsA} - {h2hGoalsB}
            </div>
          </div>

          {/* H2H Tally Bar */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 text-center gap-2">
              <div className="p-2.5 rounded-xl bg-emerald-500/8 border border-emerald-500/20">
                <span className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 truncate">
                  {getTeamShortName(teamA)} Wins
                </span>
                <span className="text-xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {h2hWinsA}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-amber-500/8 border border-amber-500/20">
                <span className="block text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  Draws
                </span>
                <span className="text-xl font-black text-amber-600 dark:text-amber-400 tabular-nums">
                  {h2hDraws}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-sky-500/8 border border-sky-500/20">
                <span className="block text-[11px] font-semibold text-sky-700 dark:text-sky-300 truncate">
                  {getTeamShortName(teamB)} Wins
                </span>
                <span className="text-xl font-black text-sky-600 dark:text-sky-400 tabular-nums">
                  {h2hWinsB}
                </span>
              </div>
            </div>

            {totalH2HFinished > 0 && (
              <div className="space-y-1">
                <div className="h-2.5 w-full rounded-full overflow-hidden bg-slate-100 dark:bg-slate-800 flex">
                  {h2hWinsA > 0 && (
                    <div
                      className="h-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${pctA}%` }}
                    />
                  )}
                  {h2hDraws > 0 && (
                    <div
                      className="h-full bg-amber-500 transition-all duration-300"
                      style={{ width: `${pctDraw}%` }}
                    />
                  )}
                  {h2hWinsB > 0 && (
                    <div
                      className="h-full bg-sky-500 transition-all duration-300"
                      style={{ width: `${pctB}%` }}
                    />
                  )}
                </div>
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                  <span>{pctA}% {getTeamShortName(teamA)}</span>
                  <span>{pctDraw}% Draw</span>
                  <span>{pctB}% {getTeamShortName(teamB)}</span>
                </div>
              </div>
            )}
          </div>

          {/* Direct Fixture List */}
          {directMatches.length === 0 ? (
            <div className="py-8 px-4 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-100 dark:border-slate-800/80 text-center space-y-1">
              <Calendar className="w-6 h-6 text-slate-300 dark:text-slate-600 mx-auto mb-1.5" />
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                No direct fixtures between {teamA.name} and {teamB.name} yet
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Compare their overall tournament form and standings alongside this panel.
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
              {directMatches.map((m) => {
                const isTeamALeftInMatch = m.teamAId === teamA.id;
                const leftScore = isTeamALeftInMatch ? (m.scoreA || 0) : (m.scoreB || 0);
                const rightScore = isTeamALeftInMatch ? (m.scoreB || 0) : (m.scoreA || 0);
                const leftPens = isTeamALeftInMatch ? (m.pensA || 0) : (m.pensB || 0);
                const rightPens = isTeamALeftInMatch ? (m.pensB || 0) : (m.pensA || 0);
                const hasPens = leftPens > 0 || rightPens > 0;
                const displayLeft = hasPens ? leftScore + leftPens : leftScore;
                const displayRight = hasPens ? rightScore + rightPens : rightScore;
                const isFinished = m.status === 'finished';
                const resA = isFinished ? getMatchResultForTeam(m, teamA.id) : null;

                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectMatch?.(m)}
                    className="w-full text-left flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-100 dark:border-slate-800 hover:border-emerald-400 transition-colors cursor-pointer"
                  >
                    <div className="min-w-[68px] shrink-0">
                      <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 truncate">
                        {m.round || 'Fixture'}
                      </span>
                      <span className="text-[10px] font-semibold text-slate-400 uppercase">
                        {m.status === 'finished' ? 'FT' : m.status === 'live' ? 'Live' : 'Scheduled'}
                      </span>
                    </div>

                    <div className="flex-1 grid grid-cols-[1fr_auto_1fr] items-center gap-2 min-w-0">
                      <span
                        className={`text-xs font-bold text-right truncate ${
                          resA === 'W'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {teamA.name}
                      </span>

                      <div className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center min-w-[58px]">
                        {m.status === 'scheduled' ? (
                          <span className="text-[11px] font-bold text-slate-400">VS</span>
                        ) : (
                          <>
                            <span className="text-xs font-black font-mono tabular-nums text-slate-900 dark:text-white">
                              {displayLeft} - {displayRight}
                            </span>
                            {hasPens && (
                              <span className="block text-[9px] font-bold text-slate-400 tabular-nums">
                                PEN {leftPens}-{rightPens}
                              </span>
                            )}
                          </>
                        )}
                      </div>

                      <span
                        className={`text-xs font-bold text-left truncate ${
                          resA === 'L'
                            ? 'text-sky-600 dark:text-sky-400'
                            : 'text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {teamB.name}
                      </span>
                    </div>
                  </button>
                );
              })}
              {upcomingDirectMatches.length > 0 && finishedDirectMatches.length === 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center pt-1">
                  First meeting between these clubs is currently scheduled.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Last 5 Form Comparison */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="font-bold text-slate-900 dark:text-white text-sm sm:text-base">
              Recent Form (Last 5)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Chronological matchday momentum (oldest to latest)
            </p>
          </div>

          <div className="space-y-4">
            {[
              { teamObj: teamA, formList: formA, statsObj: statsA, accent: 'text-emerald-600 dark:text-emerald-400' },
              { teamObj: teamB, formList: formB, statsObj: statsB, accent: 'text-sky-600 dark:text-sky-400' },
            ].map(({ teamObj, formList, statsObj, accent }) => (
              <div
                key={teamObj.id}
                className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-100 dark:border-slate-800 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-xs font-bold truncate ${accent}`}>
                    {teamObj.name}
                  </span>
                  <span className="text-xs font-mono font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                    {statsObj.won}W · {statsObj.drawn}D · {statsObj.lost}L
                  </span>
                </div>

                {formList.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">No completed matches yet</p>
                ) : (
                  <div className="flex items-center gap-2 flex-wrap">
                    {formList.map((m) => {
                      const res = getMatchResultForTeam(m, teamObj.id);
                      const isA = m.teamAId === teamObj.id;
                      const oppId = isA ? m.teamBId : m.teamAId;
                      const oppTeam = teams.find((t) => t.id === oppId);
                      const badgeCls =
                        res === 'W'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                          : res === 'D'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                            : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30';
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onSelectMatch?.(m)}
                          title={`${m.round || 'Match'} vs ${oppTeam?.name || 'Opponent'} (${m.scoreA}-${m.scoreB})`}
                          className={`w-8 h-8 rounded-lg border text-xs font-bold tabular-nums flex items-center justify-center cursor-pointer transition-colors ${badgeCls}`}
                        >
                          {res}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Section 2: Current Tournament Standings Comparison */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h3 className="font-bold text-slate-900 dark:text-white text-sm sm:text-base">
              Tournament Standings Comparison
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {tournament.type === 'knockout'
                ? 'Tournament match performance metrics'
                : 'Current standings table metrics side-by-side'}
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs font-semibold">
            <span className="text-emerald-600 dark:text-emerald-400 truncate max-w-[140px]">
              {teamA.name}
            </span>
            <span className="text-slate-400">vs</span>
            <span className="text-sky-600 dark:text-sky-400 truncate max-w-[140px]">
              {teamB.name}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3.5">
          {standingComparisonRows.map((row) => {
            const total = row.numA + row.numB;
            const shareA = total > 0 ? (row.numA / total) * 100 : 50;
            const shareB = total > 0 ? (row.numB / total) * 100 : 50;
            const aLeads = row.lowerIsBetter ? row.numA < row.numB : row.numA > row.numB;
            const bLeads = row.lowerIsBetter ? row.numB < row.numA : row.numB > row.numA;

            return (
              <div key={row.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span
                    className={`font-mono tabular-nums min-w-[44px] ${
                      aLeads
                        ? 'font-black text-emerald-600 dark:text-emerald-400'
                        : 'font-semibold text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {row.valA}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {row.label}
                  </span>
                  <span
                    className={`font-mono tabular-nums text-right min-w-[44px] ${
                      bLeads
                        ? 'font-black text-sky-600 dark:text-sky-400'
                        : 'font-semibold text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {row.valB}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex gap-0.5">
                  <div
                    className={`h-full transition-all duration-300 rounded-l-full ${
                      aLeads ? 'bg-emerald-500' : 'bg-emerald-500/45'
                    }`}
                    style={{ width: `${shareA}%` }}
                  />
                  <div
                    className={`h-full transition-all duration-300 rounded-r-full ${
                      bLeads ? 'bg-sky-500' : 'bg-sky-500/45'
                    }`}
                    style={{ width: `${shareB}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Section 3: Average Player Career Metrics */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-2xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h3 className="font-bold text-slate-900 dark:text-white text-sm sm:text-base">
              Average Player Career Metrics
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Per-player averages across squad rosters ({squadAvgA.squadCount} vs {squadAvgB.squadCount} players)
            </p>
          </div>
          {rostersLoading && (
            <span className="text-xs font-medium text-slate-400">Loading squad data...</span>
          )}
        </div>

        {rostersLoading && !hasAnySquadData ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="h-52 rounded-xl bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
            <div className="h-52 rounded-xl bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
          </div>
        ) : !hasAnySquadData ? (
          <div className="py-10 px-4 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-100 dark:border-slate-800/80 text-center space-y-1.5">
            <Users className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              No player rosters registered for {teamA.name} or {teamB.name}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Player career averages appear automatically once squad players and match stats are recorded.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Grouped BarChart */}
            <div className="lg:col-span-6 w-full h-64 text-slate-500 dark:text-slate-400">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={careerChartData}
                  margin={{ top: 10, right: 12, left: -8, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="rgba(148, 163, 184, 0.22)"
                  />
                  <XAxis
                    dataKey="metric"
                    tick={{ fill: 'currentColor', fontSize: 11, fontWeight: 600 }}
                    axisLine={{ stroke: 'rgba(148, 163, 184, 0.25)' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: 'currentColor', fontSize: 11, fontWeight: 600 }}
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={true}
                  />
                  <Tooltip content={<H2HBarTooltip />} />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                  <Bar
                    dataKey={teamA.name}
                    fill="#10b981"
                    radius={[6, 6, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey={teamB.name}
                    fill="#0ea5e9"
                    radius={[6, 6, 0, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Tabular Career Metric Comparison */}
            <div className="lg:col-span-6 space-y-3">
              {careerComparisonRows.map((row) => {
                const total = row.numA + row.numB;
                const shareA = total > 0 ? (row.numA / total) * 100 : 50;
                const shareB = total > 0 ? (row.numB / total) * 100 : 50;
                const aLeads = row.lowerIsBetter ? row.numA < row.numB : row.numA > row.numB;
                const bLeads = row.lowerIsBetter ? row.numB < row.numA : row.numB > row.numA;

                return (
                  <div key={row.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className={`font-mono tabular-nums min-w-[54px] ${
                          aLeads
                            ? 'font-black text-emerald-600 dark:text-emerald-400'
                            : 'font-semibold text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {row.valA}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {row.label}
                      </span>
                      <span
                        className={`font-mono tabular-nums text-right min-w-[54px] ${
                          bLeads
                            ? 'font-black text-sky-600 dark:text-sky-400'
                            : 'font-semibold text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {row.valB}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex gap-0.5">
                      <div
                        className={`h-full rounded-l-full ${aLeads ? 'bg-emerald-500' : 'bg-emerald-500/45'}`}
                        style={{ width: `${shareA}%` }}
                      />
                      <div
                        className={`h-full rounded-r-full ${bLeads ? 'bg-sky-500' : 'bg-sky-500/45'}`}
                        style={{ width: `${shareB}%` }}
                      />
                    </div>
                  </div>
                );
              })}

              {/* Top Performer Spotlight */}
              {(squadAvgA.topScorer || squadAvgB.topScorer) && (
                <div className="pt-3 mt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    {
                      label: `${getTeamShortName(teamA)} Top Scorer`,
                      agg: squadAvgA.topScorer,
                      accent: 'text-emerald-600 dark:text-emerald-400',
                    },
                    {
                      label: `${getTeamShortName(teamB)} Top Scorer`,
                      agg: squadAvgB.topScorer,
                      accent: 'text-sky-600 dark:text-sky-400',
                    },
                  ].map(({ label, agg, accent }) => (
                    <div
                      key={label}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-100 dark:border-slate-800"
                    >
                      <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                        {label}
                      </span>
                      {agg ? (
                        <button
                          type="button"
                          onClick={() => onSelectPlayer?.(agg.player)}
                          className="w-full flex items-center gap-2.5 text-left hover:opacity-85 transition-opacity cursor-pointer"
                        >
                          {renderPlayerAvatar(agg.player.photoURL, agg.player.name, 'w-8 h-8 rounded-lg shrink-0')}
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {agg.player.name}
                            </p>
                            <p className={`text-[11px] font-mono font-semibold tabular-nums ${accent}`}>
                              {agg.goals}G · {agg.assists}A · {agg.matchesPlayed} MP
                            </p>
                          </div>
                        </button>
                      ) : (
                        <p className="text-xs text-slate-400 italic">No players registered</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
