import React, { useState, useMemo, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { 
  Trophy, 
  Award, 
  ZoomIn, 
  ZoomOut, 
  RotateCcw, 
  GitFork, 
  ArrowLeft,
  ArrowRight, 
  Clock, 
  CheckCircle2,
  Eye,
  MoreVertical,
  Maximize2,
  Minimize2
} from 'lucide-react';
import { Tournament, Match, Team } from '../../types';
import { formatTeamName, getTeamShortName, isKnockoutMatch } from '../../utils/football';
import { renderTeamLogo } from '../../utils/avatarUtils';

export interface BracketTie {
  id: string; // tieId or match.id
  round: string;
  matches: Match[];
  teamAId?: string;
  teamBId?: string;
  placeholderA?: string;
  placeholderB?: string;
  isFinished: boolean;
  isLive: boolean;
  scoreA: number;
  scoreB: number;
  aggA?: number;
  aggB?: number;
  pensA?: number;
  pensB?: number;
  winnerId: string | null;
  loserId: string | null;
  successorMatchId?: string;
  successorSide?: 'A' | 'B';
  loserSuccessorMatchId?: string;
  loserSuccessorSide?: 'A' | 'B';
  isTwoLegged: boolean;
}

interface TournamentBracketTreeViewProps {
  tournament: Tournament;
  matches: Match[];
  teams: Team[];
  onSelectMatch: (match: Match) => void;
  onSelectTeam?: (team: Team) => void;
  canManage?: boolean;
  onGenerateBrackets?: () => void;
  allLeagueMatchesFinished?: boolean;
  leagueRemainingMatchesCount?: number;
  leagueMatchesTotal?: number;
}

const KNOCKOUT_ROUND_ORDER = [
  'Round of 64',
  'Round of 32',
  'Round of 16',
  'Qualification',
  'Qualifier',
  'Playoff',
  'Play-in',
  'Quarter-final',
  'Semi-final',
  'Final'
];

const PROGRESSION_GREEN = '#10b981';

interface BracketConnectorPath {
  id: string;
  d: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string | null;
  isProgressed: boolean;
  isLive: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
}

export const TournamentBracketTreeView: React.FC<TournamentBracketTreeViewProps> = ({
  tournament,
  matches,
  teams,
  onSelectMatch,
  onSelectTeam,
  canManage,
  onGenerateBrackets,
  allLeagueMatchesFinished,
  leagueRemainingMatchesCount,
  leagueMatchesTotal
}) => {
  const [viewMode, setViewMode] = useState<'tree' | 'arena'>('tree');
  const [selectedTeamFilter, setSelectedTeamFilter] = useState<string>('all');
  const [showPossibleOpponents, setShowPossibleOpponents] = useState<boolean>(true);
  const [isOptionsMenuOpen, setIsOptionsMenuOpen] = useState<boolean>(false);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [arenaZoom, setArenaZoom] = useState<number>(1);
  const [isArenaFitMode, setIsArenaFitMode] = useState<boolean>(false);
  const [arenaActiveZone, setArenaActiveZone] = useState<'upper' | 'final' | 'lower'>('final');
  const [arenaOverflows, setArenaOverflows] = useState<boolean>(false);
  const [selectedRoundFilter, setSelectedRoundFilter] = useState<string>('all');
  const containerRef = useRef<HTMLDivElement>(null);
  const treeCanvasRef = useRef<HTMLDivElement>(null);
  const arenaScrollRef = useRef<HTMLDivElement>(null);
  const arenaCanvasRef = useRef<HTMLDivElement>(null);
  const finalHubRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const arenaCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [connectorPaths, setConnectorPaths] = useState<BracketConnectorPath[]>([]);
  const [svgBounds, setSvgBounds] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [arenaConnectorPaths, setArenaConnectorPaths] = useState<BracketConnectorPath[]>([]);
  const [arenaSvgBounds, setArenaSvgBounds] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  // Filter all knockout/playoff matches
  const knockoutMatches = useMemo(() => {
    return matches.filter(m => isKnockoutMatch(tournament, m));
  }, [matches, tournament]);

  // Group official knockout matches into ties (single match or 2-legged tie)
  const realTies = useMemo<BracketTie[]>(() => {
    if (knockoutMatches.length === 0) return [];

    const grouped: Record<string, Match[]> = {};
    knockoutMatches.forEach(m => {
      const key = (tournament.homeAwayKnockout && m.round !== 'Final' && m.round !== 'Losers Final')
        ? (m.tieId || m.id)
        : m.id;
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(m);
    });

    const result: BracketTie[] = Object.entries(grouped).map(([key, ms]) => {
      ms.sort((a, b) => (a.leg || 1) - (b.leg || 1));
      const first = ms[0];
      const isTwoLegged = ms.length > 1;
      const round = first.round || 'Knockout';

      let teamAId = first.teamAId;
      let teamBId = first.teamBId;
      const placeholderA = first.placeholderA;
      const placeholderB = first.placeholderB;

      const isFinished = ms.every(m => m.status === 'finished');
      const isLive = ms.some(m => m.status === 'live');

      let scoreA = 0;
      let scoreB = 0;
      let aggA: number | undefined;
      let aggB: number | undefined;
      let pensA: number | undefined;
      let pensB: number | undefined;
      let winnerId: string | null = null;
      let loserId: string | null = null;

      if (!isTwoLegged) {
        scoreA = first.scoreA || 0;
        scoreB = first.scoreB || 0;
        pensA = first.pensA;
        pensB = first.pensB;
        if (isFinished) {
          if (scoreA > scoreB) {
            winnerId = teamAId || null;
            loserId = teamBId || null;
          } else if (scoreB > scoreA) {
            winnerId = teamBId || null;
            loserId = teamAId || null;
          } else if (pensA !== undefined && pensB !== undefined) {
            if (pensA > pensB) {
              winnerId = teamAId || null;
              loserId = teamBId || null;
            } else if (pensB > pensA) {
              winnerId = teamBId || null;
              loserId = teamAId || null;
            }
          }
        }
      } else {
        const leg1 = ms[0];
        const leg2 = ms[1] || ms[0];
        const t1Id = leg1.teamAId;
        const t2Id = leg1.teamBId;
        teamAId = t1Id;
        teamBId = t2Id;

        const leg1ScoreA = leg1.scoreA || 0;
        const leg1ScoreB = leg1.scoreB || 0;
        const leg2ScoreA = leg2.teamAId === t1Id ? (leg2.scoreA || 0) : (leg2.scoreB || 0);
        const leg2ScoreB = leg2.teamAId === t2Id ? (leg2.scoreA || 0) : (leg2.scoreB || 0);

        aggA = leg1ScoreA + leg2ScoreA;
        aggB = leg1ScoreB + leg2ScoreB;
        scoreA = leg1ScoreA;
        scoreB = leg1ScoreB;
        pensA = leg2.pensA;
        pensB = leg2.pensB;

        if (isFinished) {
          if (aggA > aggB) {
            winnerId = t1Id || null;
            loserId = t2Id || null;
          } else if (aggB > aggA) {
            winnerId = t2Id || null;
            loserId = t1Id || null;
          } else if (pensA !== undefined && pensB !== undefined) {
            if (pensA > pensB) {
              winnerId = t1Id || null;
              loserId = t2Id || null;
            } else if (pensB > pensA) {
              winnerId = t2Id || null;
              loserId = t1Id || null;
            }
          }
        }
      }

      return {
        id: key,
        round,
        matches: ms,
        teamAId,
        teamBId,
        placeholderA,
        placeholderB,
        isFinished,
        isLive,
        scoreA,
        scoreB,
        aggA,
        aggB,
        pensA,
        pensB,
        winnerId,
        loserId,
        successorMatchId: first.successorMatchId,
        successorSide: first.successorSide,
        loserSuccessorMatchId: first.loserSuccessorMatchId,
        loserSuccessorSide: first.loserSuccessorSide,
        isTwoLegged
      };
    });

    return result;
  }, [knockoutMatches, tournament.homeAwayKnockout]);

  const isMixedLeague =
    tournament.type === 'league_playoff' ||
    (tournament.type === 'league' && (tournament.advancingPerGroup || 0) > 0);

  // Build live projected bracket automatically from current standings whenever official knockout matches haven't been drawn yet
  const provisionalTies = useMemo<BracketTie[]>(() => {
    if (realTies.length > 0 || teams.length < 2) return [];
    if (tournament.type !== 'knockout' && !isMixedLeague) return [];

    const makeProv = (
      id: string,
      round: string,
      opts: Partial<BracketTie> = {}
    ): BracketTie => ({
      id,
      round,
      matches: [],
      isFinished: false,
      isLive: false,
      scoreA: 0,
      scoreB: 0,
      winnerId: null,
      loserId: null,
      isTwoLegged: Boolean(tournament.homeAwayKnockout && round !== 'Final' && round !== 'Losers Final'),
      ...opts,
    });

    type SeedEntry = { team: Team; seedLabel?: string };

    const buildPowerOfTwoProv = (entries: SeedEntry[], wantsLosers: boolean): BracketTie[] => {
      const count = entries.length;
      if (count < 2) return [];
      if (count === 2) {
        return [
          makeProv('prov-final', 'Final', {
            teamAId: entries[0].team.id,
            teamBId: entries[1].team.id,
            placeholderA: entries[0].seedLabel,
            placeholderB: entries[1].seedLabel,
          }),
        ];
      }

      const getRoundName = (slots: number) => {
        if (slots === 2) return 'Final';
        if (slots === 4) return 'Semi-final';
        if (slots === 8) return 'Quarter-final';
        if (slots === 16) return count > 8 && count <= 13 ? 'Qualification' : 'Round of 16';
        if (slots === 32) return 'Round of 32';
        return `Round of ${slots}`;
      };

      const powerCount = Math.ceil(Math.log2(count));
      const totalSlots = Math.pow(2, powerCount);
      const prevPowerOf2 = Math.pow(2, powerCount - 1);
      const matchesInFirstRound = count - prevPowerOf2;
      const includeLosersFinal = wantsLosers && count >= 4;

      const list: BracketTie[] = [];
      const roundsGrid: BracketTie[][] = [];

      const finalTie = makeProv('prov-r0-m0', 'Final', {
        placeholderA: 'Winner SF1',
        placeholderB: 'Winner SF2',
      });
      roundsGrid[0] = [finalTie];
      list.push(finalTie);

      const lfId = includeLosersFinal ? 'prov-losers-final' : '';
      if (includeLosersFinal) {
        list.push(
          makeProv(lfId, 'Losers Final', {
            placeholderA: 'Loser SF1',
            placeholderB: 'Loser SF2',
          })
        );
      }

      for (let r = 1; r < powerCount - 1; r++) {
        const matchesInR = Math.pow(2, r);
        const rName = getRoundName(matchesInR * 2);
        const prevGrid = roundsGrid[r - 1];
        const row: BracketTie[] = [];
        for (let m = 0; m < matchesInR; m++) {
          const succ = prevGrid[Math.floor(m / 2)];
          const side: 'A' | 'B' = m % 2 === 0 ? 'A' : 'B';
          const t = makeProv(`prov-r${r}-m${m}`, rName, {
            successorMatchId: succ.id,
            successorSide: side,
            ...(rName === 'Semi-final' && lfId ? { loserSuccessorMatchId: lfId, loserSuccessorSide: side } : {}),
          });
          row.push(t);
          list.push(t);
        }
        roundsGrid[r] = row;
      }

      const powerOf2RoundIdx = powerCount - 2;
      const powerOf2Row = roundsGrid[powerOf2RoundIdx];
      const firstRoundName = getRoundName(totalSlots);
      const firstRoundEntries = entries.slice(0, matchesInFirstRound * 2);
      const byeEntries = entries.slice(matchesInFirstRound * 2);

      for (let i = 0; i < matchesInFirstRound; i++) {
        const eA = firstRoundEntries[i * 2];
        const eB = firstRoundEntries[i * 2 + 1];
        const succ = powerOf2Row[Math.floor(i / 2)];
        const side: 'A' | 'B' = i % 2 === 0 ? 'A' : 'B';
        list.push(
          makeProv(`prov-first-${i}`, firstRoundName, {
            teamAId: eA.team.id,
            teamBId: eB.team.id,
            placeholderA: eA.seedLabel,
            placeholderB: eB.seedLabel,
            successorMatchId: succ.id,
            successorSide: side,
            ...(firstRoundName === 'Semi-final' && lfId ? { loserSuccessorMatchId: lfId, loserSuccessorSide: side } : {}),
          })
        );
      }

      for (let i = 0; i < byeEntries.length; i++) {
        const entry = byeEntries[i];
        const pairIdx = matchesInFirstRound + i;
        const matchIdx = Math.floor(pairIdx / 2);
        const side: 'A' | 'B' = pairIdx % 2 === 0 ? 'A' : 'B';
        const target = powerOf2Row[matchIdx];
        if (target) {
          if (side === 'A') {
            target.teamAId = entry.team.id;
            target.placeholderA = entry.seedLabel;
          } else {
            target.teamBId = entry.team.id;
            target.placeholderB = entry.seedLabel;
          }
        }
      }

      return list;
    };

    if (tournament.type === 'knockout') {
      return buildPowerOfTwoProv(
        teams.map(t => ({ team: t })),
        Boolean(tournament.hasLosersFinal)
      );
    }

    // Mixed league: compute current live standings per group (finished + live group matches)
    const numGroups = tournament.type === 'league' ? 1 : (tournament.numberOfGroups || 1);
    const numAdvancing = tournament.advancingPerGroup ?? (tournament.type === 'league_playoff' ? 2 : 0);
    if (numAdvancing <= 0) return [];

    const hasAssignedGroups = numGroups > 1 && teams.some(t => Boolean(t.group));
    const getGroupStanding = (gIdx: number): Team[] => {
      const gName = numGroups === 1 ? undefined : `Group ${String.fromCharCode(65 + gIdx)}`;
      const ts = gName
        ? (hasAssignedGroups
            ? teams.filter(t => t.group === gName)
            : teams.filter((_, idx) => idx % numGroups === gIdx))
        : teams;

      return [...ts].sort((a, b) => {
        const statsOf = (t: Team) => {
          const ms = matches.filter(
            m =>
              (m.status === 'finished' || m.status === 'live') &&
              m.group !== 'Playoffs' &&
              (m.teamAId === t.id || m.teamBId === t.id)
          );
          let w = 0, d = 0, gf = 0, ga = 0;
          ms.forEach(m => {
            const isA = m.teamAId === t.id;
            const s = isA ? (m.scoreA || 0) : (m.scoreB || 0);
            const o = isA ? (m.scoreB || 0) : (m.scoreA || 0);
            gf += s;
            ga += o;
            if (s > o) w++;
            else if (s === o) d++;
          });
          return { points: w * 3 + d, gd: gf - ga, gf };
        };
        const sa = statsOf(a);
        const sb = statsOf(b);
        return sb.points - sa.points || sb.gd - sa.gd || sb.gf - sa.gf || a.name.localeCompare(b.name);
      });
    };

    if (numGroups === 1) {
      const ranked = getGroupStanding(0).slice(0, numAdvancing);
      if (ranked.length < 2) return [];

      if (numAdvancing === 2 || ranked.length === 2) {
        return [
          makeProv('prov-final', 'Final', {
            teamAId: ranked[0]?.id,
            teamBId: ranked[1]?.id,
            placeholderA: '#1',
            placeholderB: '#2',
          }),
        ];
      }
      if (numAdvancing === 3 && ranked.length >= 3) {
        return [
          makeProv('prov-qual', 'Qualifier', {
            teamAId: ranked[1].id,
            teamBId: ranked[2].id,
            placeholderA: '#2',
            placeholderB: '#3',
            successorMatchId: 'prov-final',
            successorSide: 'B',
          }),
          makeProv('prov-final', 'Final', {
            teamAId: ranked[0].id,
            placeholderA: '#1',
            placeholderB: 'Winner Qualifier',
          }),
        ];
      }
      if (numAdvancing === 4 && ranked.length >= 4) {
        return [
          makeProv('prov-sf1', 'Semi-final', {
            teamAId: ranked[0].id,
            teamBId: ranked[3].id,
            placeholderA: '#1',
            placeholderB: '#4',
            successorMatchId: 'prov-final',
            successorSide: 'A',
          }),
          makeProv('prov-sf2', 'Semi-final', {
            teamAId: ranked[1].id,
            teamBId: ranked[2].id,
            placeholderA: '#2',
            placeholderB: '#3',
            successorMatchId: 'prov-final',
            successorSide: 'B',
          }),
          makeProv('prov-final', 'Final', {
            placeholderA: 'Winner SF1',
            placeholderB: 'Winner SF2',
          }),
        ];
      }
      if (numAdvancing === 6 && ranked.length >= 6) {
        return [
          makeProv('prov-po1', 'Playoff', {
            teamAId: ranked[2].id,
            teamBId: ranked[5].id,
            placeholderA: '#3',
            placeholderB: '#6',
            successorMatchId: 'prov-sf1',
            successorSide: 'B',
          }),
          makeProv('prov-po2', 'Playoff', {
            teamAId: ranked[3].id,
            teamBId: ranked[4].id,
            placeholderA: '#4',
            placeholderB: '#5',
            successorMatchId: 'prov-sf2',
            successorSide: 'B',
          }),
          makeProv('prov-sf1', 'Semi-final', {
            teamAId: ranked[0].id,
            placeholderA: '#1',
            placeholderB: 'Winner Playoff 1',
            successorMatchId: 'prov-final',
            successorSide: 'A',
          }),
          makeProv('prov-sf2', 'Semi-final', {
            teamAId: ranked[1].id,
            placeholderA: '#2',
            placeholderB: 'Winner Playoff 2',
            successorMatchId: 'prov-final',
            successorSide: 'B',
          }),
          makeProv('prov-final', 'Final', {
            placeholderA: 'Winner SF1',
            placeholderB: 'Winner SF2',
          }),
        ];
      }
      if (numAdvancing === 8 && ranked.length >= 8 && tournament.advancementType === 'ladder') {
        const provList: BracketTie[] = [
          makeProv('prov-pi1', 'Play-in', {
            teamAId: ranked[4].id,
            teamBId: ranked[7].id,
            placeholderA: '#5',
            placeholderB: '#8',
            successorMatchId: 'prov-qf1',
            successorSide: 'B',
          }),
          makeProv('prov-pi2', 'Play-in', {
            teamAId: ranked[5].id,
            teamBId: ranked[6].id,
            placeholderA: '#6',
            placeholderB: '#7',
            successorMatchId: 'prov-qf2',
            successorSide: 'B',
          }),
          makeProv('prov-qf1', 'Quarter-final', {
            teamAId: ranked[3].id,
            placeholderA: '#4',
            placeholderB: 'Winner Play-in (5v8)',
            successorMatchId: 'prov-sf1',
            successorSide: 'B',
          }),
          makeProv('prov-qf2', 'Quarter-final', {
            teamAId: ranked[2].id,
            placeholderA: '#3',
            placeholderB: 'Winner Play-in (6v7)',
            successorMatchId: 'prov-sf2',
            successorSide: 'B',
          }),
          makeProv('prov-sf1', 'Semi-final', {
            teamAId: ranked[0].id,
            placeholderA: '#1',
            placeholderB: 'Winner QF1',
            successorMatchId: 'prov-final',
            successorSide: 'A',
          }),
          makeProv('prov-sf2', 'Semi-final', {
            teamAId: ranked[1].id,
            placeholderA: '#2',
            placeholderB: 'Winner QF2',
            successorMatchId: 'prov-final',
            successorSide: 'B',
          }),
          makeProv('prov-final', 'Final', {
            placeholderA: 'Winner SF1',
            placeholderB: 'Winner SF2',
          }),
        ];
        if (tournament.hasLosersFinal) {
          provList.push(makeProv('prov-lf', 'Losers Final', { placeholderA: 'Loser SF1', placeholderB: 'Loser SF2' }));
        }
        return provList;
      }
      if (numAdvancing === 8 && ranked.length >= 8) {
        const provList: BracketTie[] = [
          makeProv('prov-qf1', 'Quarter-final', {
            teamAId: ranked[0].id,
            teamBId: ranked[7].id,
            placeholderA: '#1',
            placeholderB: '#8',
            successorMatchId: 'prov-sf1',
            successorSide: 'A',
          }),
          makeProv('prov-qf2', 'Quarter-final', {
            teamAId: ranked[3].id,
            teamBId: ranked[4].id,
            placeholderA: '#4',
            placeholderB: '#5',
            successorMatchId: 'prov-sf1',
            successorSide: 'B',
          }),
          makeProv('prov-qf3', 'Quarter-final', {
            teamAId: ranked[1].id,
            teamBId: ranked[6].id,
            placeholderA: '#2',
            placeholderB: '#7',
            successorMatchId: 'prov-sf2',
            successorSide: 'A',
          }),
          makeProv('prov-qf4', 'Quarter-final', {
            teamAId: ranked[2].id,
            teamBId: ranked[5].id,
            placeholderA: '#3',
            placeholderB: '#6',
            successorMatchId: 'prov-sf2',
            successorSide: 'B',
          }),
          makeProv('prov-sf1', 'Semi-final', {
            placeholderA: 'Winner QF1',
            placeholderB: 'Winner QF2',
            successorMatchId: 'prov-final',
            successorSide: 'A',
          }),
          makeProv('prov-sf2', 'Semi-final', {
            placeholderA: 'Winner QF3',
            placeholderB: 'Winner QF4',
            successorMatchId: 'prov-final',
            successorSide: 'B',
          }),
          makeProv('prov-final', 'Final', {
            placeholderA: 'Winner SF1',
            placeholderB: 'Winner SF2',
          }),
        ];
        if (tournament.hasLosersFinal) {
          provList.push(makeProv('prov-lf', 'Losers Final', { placeholderA: 'Loser SF1', placeholderB: 'Loser SF2' }));
        }
        return provList;
      }
      if (numAdvancing === 12 && ranked.length >= 12) {
        const provList: BracketTie[] = [
          makeProv('prov-pi1', 'Play-in', {
            teamAId: ranked[7].id,
            teamBId: ranked[8].id,
            placeholderA: '#8',
            placeholderB: '#9',
            successorMatchId: 'prov-qf1',
            successorSide: 'B',
          }),
          makeProv('prov-pi2', 'Play-in', {
            teamAId: ranked[4].id,
            teamBId: ranked[11].id,
            placeholderA: '#5',
            placeholderB: '#12',
            successorMatchId: 'prov-qf2',
            successorSide: 'B',
          }),
          makeProv('prov-pi3', 'Play-in', {
            teamAId: ranked[6].id,
            teamBId: ranked[9].id,
            placeholderA: '#7',
            placeholderB: '#10',
            successorMatchId: 'prov-qf3',
            successorSide: 'B',
          }),
          makeProv('prov-pi4', 'Play-in', {
            teamAId: ranked[5].id,
            teamBId: ranked[10].id,
            placeholderA: '#6',
            placeholderB: '#11',
            successorMatchId: 'prov-qf4',
            successorSide: 'B',
          }),
          makeProv('prov-qf1', 'Quarter-final', {
            teamAId: ranked[0].id,
            placeholderA: '#1',
            placeholderB: 'Winner Play-in (8v9)',
            successorMatchId: 'prov-sf1',
            successorSide: 'A',
          }),
          makeProv('prov-qf2', 'Quarter-final', {
            teamAId: ranked[3].id,
            placeholderA: '#4',
            placeholderB: 'Winner Play-in (5v12)',
            successorMatchId: 'prov-sf1',
            successorSide: 'B',
          }),
          makeProv('prov-qf3', 'Quarter-final', {
            teamAId: ranked[1].id,
            placeholderA: '#2',
            placeholderB: 'Winner Play-in (7v10)',
            successorMatchId: 'prov-sf2',
            successorSide: 'A',
          }),
          makeProv('prov-qf4', 'Quarter-final', {
            teamAId: ranked[2].id,
            placeholderA: '#3',
            placeholderB: 'Winner Play-in (6v11)',
            successorMatchId: 'prov-sf2',
            successorSide: 'B',
          }),
          makeProv('prov-sf1', 'Semi-final', {
            placeholderA: 'Winner QF1',
            placeholderB: 'Winner QF2',
            successorMatchId: 'prov-final',
            successorSide: 'A',
          }),
          makeProv('prov-sf2', 'Semi-final', {
            placeholderA: 'Winner QF3',
            placeholderB: 'Winner QF4',
            successorMatchId: 'prov-final',
            successorSide: 'B',
          }),
          makeProv('prov-final', 'Final', {
            placeholderA: 'Winner SF1',
            placeholderB: 'Winner SF2',
          }),
        ];
        if (tournament.hasLosersFinal) {
          provList.push(makeProv('prov-lf', 'Losers Final', { placeholderA: 'Loser SF1', placeholderB: 'Loser SF2' }));
        }
        return provList;
      }
      return buildPowerOfTwoProv(
        ranked.map((t, i) => ({ team: t, seedLabel: `#${i + 1}` })),
        Boolean(tournament.hasLosersFinal)
      );
    }

    // Multi-group seeding: cross-pair adjacent groups so same-group opponents stay on opposite halves
    const groupLists = Array.from({ length: numGroups }, (_, gIdx) => ({
      letter: String.fromCharCode(65 + gIdx),
      ranked: getGroupStanding(gIdx).slice(0, numAdvancing),
    }));

    const seededEntries: SeedEntry[] = [];
    if (numGroups % 2 === 0 && numAdvancing === 2) {
      const leftHalf: SeedEntry[] = [];
      const rightHalf: SeedEntry[] = [];
      for (let g = 0; g < numGroups; g += 2) {
        const g1 = groupLists[g];
        const g2 = groupLists[g + 1];
        if (g1.ranked[0]) leftHalf.push({ team: g1.ranked[0], seedLabel: `#1 Group ${g1.letter}` });
        if (g2.ranked[1]) leftHalf.push({ team: g2.ranked[1], seedLabel: `#2 Group ${g2.letter}` });
        if (g2.ranked[0]) rightHalf.push({ team: g2.ranked[0], seedLabel: `#1 Group ${g2.letter}` });
        if (g1.ranked[1]) rightHalf.push({ team: g1.ranked[1], seedLabel: `#2 Group ${g1.letter}` });
      }
      seededEntries.push(...leftHalf, ...rightHalf);
    } else {
      for (let g = 0; g < numGroups; g += 2) {
        const g1 = groupLists[g];
        const g2 = groupLists[g + 1];
        if (g2) {
          const maxLen = Math.max(g1.ranked.length, g2.ranked.length);
          for (let r = 0; r < maxLen; r++) {
            const t1 = g1.ranked[r];
            const t2 = g2.ranked[maxLen - 1 - r];
            if (t1) seededEntries.push({ team: t1, seedLabel: `#${r + 1} Group ${g1.letter}` });
            if (t2) seededEntries.push({ team: t2, seedLabel: `#${maxLen - r} Group ${g2.letter}` });
          }
        } else {
          g1.ranked.forEach((t, r) =>
            seededEntries.push({ team: t, seedLabel: `#${r + 1} Group ${g1.letter}` })
          );
        }
      }
    }

    return buildPowerOfTwoProv(seededEntries, Boolean(tournament.hasLosersFinal));
  }, [realTies.length, teams, matches, tournament, isMixedLeague]);

  const usingProvisional = realTies.length === 0 && provisionalTies.length > 0;
  const ties = realTies.length > 0 ? realTies : provisionalTies;

  const qualifiedTeams = useMemo(() => {
    const qualifiedIds = new Set<string>();
    ties.forEach(tie => {
      if (tie.teamAId) qualifiedIds.add(tie.teamAId);
      if (tie.teamBId) qualifiedIds.add(tie.teamBId);
    });
    return teams.filter(t => qualifiedIds.has(t.id));
  }, [ties, teams]);

  useEffect(() => {
    if (selectedTeamFilter !== 'all' && !qualifiedTeams.some(t => t.id === selectedTeamFilter)) {
      setSelectedTeamFilter('all');
    }
  }, [selectedTeamFilter, qualifiedTeams]);

  // Extract distinct rounds in bracket order
  const orderedRounds = useMemo(() => {
    const roundsInTies = Array.from(new Set(ties.map(t => t.round))) as string[];
    const sorted = roundsInTies
      .filter(r => r !== 'Losers Final')
      .sort((a, b) => {
        let idxA = KNOCKOUT_ROUND_ORDER.indexOf(a);
        let idxB = KNOCKOUT_ROUND_ORDER.indexOf(b);
        if (a === 'Pre-quarter') idxA = KNOCKOUT_ROUND_ORDER.indexOf('Round of 16');
        if (b === 'Pre-quarter') idxB = KNOCKOUT_ROUND_ORDER.indexOf('Round of 16');
        if (idxA === -1) idxA = 99;
        if (idxB === -1) idxB = 99;
        return idxA - idxB;
      });
    return sorted;
  }, [ties]);



  // Group ties by round & sort in bracket tree order so feeders sit directly aligned with their successors
  const tiesByRound = useMemo(() => {
    const map: Record<string, BracketTie[]> = {};
    ties.forEach(t => {
      const r = t.round;
      if (!map[r]) map[r] = [];
      map[r].push(t);
    });

    // Baseline sort by kickoff / creation time
    Object.keys(map).forEach(r => {
      map[r].sort((a, b) => {
        const timeA = a.matches[0]?.kickoff?.seconds || a.matches[0]?.createdAt?.seconds || 0;
        const timeB = b.matches[0]?.kickoff?.seconds || b.matches[0]?.createdAt?.seconds || 0;
        return timeA - timeB;
      });
    });

    // Backward pass from Final towards earlier rounds so feeders match successor positions (no crossing lines)
    for (let r = orderedRounds.length - 2; r >= 0; r--) {
      const curRound = orderedRounds[r];
      const nextRound = orderedRounds[r + 1];
      const curTies = map[curRound];
      const nextTies = map[nextRound];
      if (!curTies || !nextTies || nextTies.length === 0) continue;

      const getOrderKey = (tie: BracketTie, originalIdx: number) => {
        if (tie.successorMatchId) {
          const succIds = tie.successorMatchId.split(',').filter(Boolean);
          const succIdx = nextTies.findIndex(nt =>
            succIds.includes(nt.id) || nt.matches.some(m => succIds.includes(m.id))
          );
          if (succIdx !== -1) {
            const sideOrder = tie.successorSide === 'B' ? 1 : 0;
            return succIdx * 10 + sideOrder;
          }
        }
        return 1000 + originalIdx;
      };

      map[curRound] = curTies
        .map((t, idx) => ({ t, key: getOrderKey(t, idx) }))
        .sort((a, b) => a.key - b.key)
        .map(item => item.t);
    }

    // For Top 6 playoff format fallback if successorMatchId was missing
    if (map['Playoff'] && map['Semi-final'] && map['Semi-final'].length >= 2) {
      const sf1 = map['Semi-final'][0];
      map['Playoff'].sort((a, b) => {
        const aFeedsSf1 = a.successorMatchId === sf1.id || (a.matches && a.matches.some(m => m.successorMatchId === sf1.id)) || (a.placeholderA?.includes('3rd') || a.placeholderA?.includes('#3'));
        const bFeedsSf1 = b.successorMatchId === sf1.id || (b.matches && b.matches.some(m => m.successorMatchId === sf1.id)) || (b.placeholderA?.includes('3rd') || b.placeholderA?.includes('#3'));
        if (aFeedsSf1 && !bFeedsSf1) return -1;
        if (!aFeedsSf1 && bFeedsSf1) return 1;
        return 0;
      });
    }

    return map;
  }, [ties, orderedRounds]);

  // Check Grand Final & Champion
  const finalTie = useMemo(() => {
    return ties.find(t => t.round === 'Final');
  }, [ties]);

  const losersFinalTie = useMemo(() => {
    return ties.find(t => t.round === 'Losers Final');
  }, [ties]);

  // Reset round filter to full tree if the selected round no longer exists
  useEffect(() => {
    if (selectedRoundFilter === 'all') return;
    const isLosersSelected = selectedRoundFilter === 'Losers Final' && !!tournament.hasLosersFinal && !!losersFinalTie;
    if (!orderedRounds.includes(selectedRoundFilter) && !isLosersSelected) {
      setSelectedRoundFilter('all');
    }
  }, [orderedRounds, selectedRoundFilter, tournament.hasLosersFinal, losersFinalTie]);

  const championTeam = useMemo(() => {
    if (finalTie?.isFinished && finalTie.winnerId) {
      return teams.find(t => t.id === finalTie.winnerId) || null;
    }
    return null;
  }, [finalTie, teams]);

  const runnerUpTeam = useMemo(() => {
    if (finalTie?.isFinished && finalTie.loserId) {
      return teams.find(t => t.id === finalTie.loserId) || null;
    }
    return null;
  }, [finalTie, teams]);

  const thirdPlaceTeam = useMemo(() => {
    if (losersFinalTie?.isFinished && losersFinalTie.winnerId) {
      return teams.find(t => t.id === losersFinalTie.winnerId) || null;
    }
    return null;
  }, [losersFinalTie, teams]);

  // Path tracing calculation: Is a tie on the path of selectedTeamFilter?
  const isTieOnTeamPath = (tie: BracketTie, targetTeamId: string) => {
    if (targetTeamId === 'all') return true;
    // Direct participant
    if (tie.teamAId === targetTeamId || tie.teamBId === targetTeamId) return true;
    // Check if the team was the winner of this tie
    if (tie.winnerId === targetTeamId) return true;

    // Check if any ancestor tie fed this team into this match
    // Or check if this tie is a successor to a match where targetTeamId played
    const targetPlayedInDescendant = (currentTie: BracketTie): boolean => {
      if (currentTie.teamAId === targetTeamId || currentTie.teamBId === targetTeamId) return true;
      // find previous ties that feed into this one
      const prevTies = ties.filter(prev => {
        if (!prev.successorMatchId) return false;
        const succIds = prev.successorMatchId.split(',').filter(Boolean);
        return succIds.includes(currentTie.id) || currentTie.matches.some(m => succIds.includes(m.id));
      });
      return prevTies.some(p => targetPlayedInDescendant(p));
    };

    return targetPlayedInDescendant(tie);
  };

  // Helper to trace Champion's path through each round
  const championRoad = useMemo(() => {
    if (!championTeam) return [];
    return orderedRounds.map(r => {
      const roundTies = tiesByRound[r] || [];
      const champTie = roundTies.find(t => t.teamAId === championTeam.id || t.teamBId === championTeam.id);
      if (!champTie) return null;
      const isTeamA = champTie.teamAId === championTeam.id;
      const oppId = isTeamA ? champTie.teamBId : champTie.teamAId;
      const oppTeam = teams.find(t => t.id === oppId);
      const score = champTie.isTwoLegged
        ? `${isTeamA ? champTie.aggA : champTie.aggB} - ${isTeamA ? champTie.aggB : champTie.aggA} (agg)`
        : `${isTeamA ? champTie.scoreA : champTie.scoreB} - ${isTeamA ? champTie.scoreB : champTie.scoreA}`;
      return {
        round: r,
        opponent: oppTeam?.name || (isTeamA ? champTie.placeholderB : champTie.placeholderA) || 'Opponent',
        score
      };
    }).filter(Boolean);
  }, [championTeam, orderedRounds, tiesByRound, teams]);

  // Zoom handlers (shared toolbar works for both Full Tree and Arena View)
  const activeZoom = viewMode === 'arena' ? arenaZoom : zoomLevel;
  const handleZoomIn = () => {
    if (viewMode === 'arena') {
      setIsArenaFitMode(false);
      setArenaZoom(prev => Math.min(1.3, Number((prev + 0.15).toFixed(2))));
    } else {
      setZoomLevel(prev => Math.min(1.4, Number((prev + 0.15).toFixed(2))));
    }
  };
  const handleZoomOut = () => {
    if (viewMode === 'arena') {
      setIsArenaFitMode(false);
      setArenaZoom(prev => Math.max(0.35, Number((prev - 0.15).toFixed(2))));
    } else {
      setZoomLevel(prev => Math.max(0.65, Number((prev - 0.15).toFixed(2))));
    }
  };
  const handleZoomReset = () => {
    if (viewMode === 'arena') {
      setIsArenaFitMode(false);
      setArenaZoom(1);
    } else {
      setZoomLevel(1);
    }
  };

  // Measure real card coordinates & build exact pixel-aligned SVG paths
  const measureConnectors = useCallback(() => {
    const canvasEl = treeCanvasRef.current;
    if (!canvasEl || viewMode !== 'tree' || selectedRoundFilter !== 'all' || orderedRounds.length < 2) {
      setConnectorPaths([]);
      return;
    }

    const canvasRect = canvasEl.getBoundingClientRect();
    const scale = zoomLevel || 1;
    setSvgBounds({
      width: canvasEl.scrollWidth,
      height: canvasEl.scrollHeight,
    });

    const nextPaths: BracketConnectorPath[] = [];

    for (let rIdx = 0; rIdx < orderedRounds.length - 1; rIdx++) {
      const roundName = orderedRounds[rIdx];
      const nextRoundName = orderedRounds[rIdx + 1];
      const roundTies = tiesByRound[roundName] || [];
      const nextRoundTies = tiesByRound[nextRoundName] || [];
      if (nextRoundTies.length === 0) continue;

      // Track how many feeders target each nextTie for fallback slot positioning
      const feederTargets: Record<string, string[]> = {};
      const resolvedTargets = roundTies.map((tie, tIdx) => {
        let toTie: BracketTie | undefined;
        if (tie.successorMatchId) {
          const succIds = tie.successorMatchId.split(',').filter(Boolean);
          toTie = nextRoundTies.find(
            nt => succIds.includes(nt.id) || nt.matches.some(m => succIds.includes(m.id))
          );
        }
        if (!toTie) {
          if (roundTies.length > nextRoundTies.length) {
            toTie = nextRoundTies[Math.floor(tIdx / 2)];
          } else {
            toTie = nextRoundTies[tIdx];
          }
        }
        if (toTie) {
          if (!feederTargets[toTie.id]) feederTargets[toTie.id] = [];
          feederTargets[toTie.id].push(tie.id);
        }
        return { tie, toTie };
      });

      resolvedTargets.forEach(({ tie, toTie }) => {
        if (!toTie) return;
        const fromEl = cardRefs.current[tie.id];
        const toEl = cardRefs.current[toTie.id];
        if (!fromEl || !toEl) return;

        const fromRect = fromEl.getBoundingClientRect();
        const toRect = toEl.getBoundingClientRect();

        // Determine which slot (A or B) on target card this match feeds into
        let targetSide: 'A' | 'B' | null = tie.successorSide || null;
        if (!targetSide && tie.winnerId) {
          if (toTie.teamAId === tie.winnerId) targetSide = 'A';
          else if (toTie.teamBId === tie.winnerId) targetSide = 'B';
        }
        const siblings = feederTargets[toTie.id] || [];
        if (!targetSide && siblings.length >= 2) {
          targetSide = siblings.indexOf(tie.id) === 0 ? 'A' : 'B';
        }

        let sourceRect = fromRect;
        if (tie.isFinished && tie.winnerId) {
          const winSide = tie.winnerId === tie.teamAId ? 'A' : tie.winnerId === tie.teamBId ? 'B' : null;
          if (winSide) {
            const winRowEl = fromEl.querySelector(`[data-slot="${winSide}"]`) as HTMLElement | null;
            if (winRowEl) sourceRect = winRowEl.getBoundingClientRect();
          }
        }

        const slotEl = targetSide
          ? (toEl.querySelector(`[data-slot="${targetSide}"]`) as HTMLElement | null)
          : null;
        const targetRect = slotEl ? slotEl.getBoundingClientRect() : toRect;

        const x1 = (fromRect.right - canvasRect.left) / scale;
        const y1 = (sourceRect.top + sourceRect.height / 2 - canvasRect.top) / scale;
        const x2 = (toRect.left - canvasRect.left) / scale;
        const y2 = (targetRect.top + targetRect.height / 2 - canvasRect.top) / scale;

        const dx = x2 - x1;
        const dy = y2 - y1;
        const slotIndex = siblings.indexOf(tie.id);
        const midFactor = siblings.length >= 2 && slotIndex !== -1 ? (slotIndex === 0 ? 0.46 : 0.54) : 0.5;
        const midX = x1 + dx * midFactor;
        let d = '';
        if (Math.abs(dy) < 1.5) {
          d = `M ${x1} ${y1} L ${x2} ${y2}`;
        } else {
          const dir = dy > 0 ? 1 : -1;
          const r = Math.min(10, Math.abs(dy) / 2, Math.max(0, dx * 0.35));
          d = `M ${x1} ${y1} L ${midX - r} ${y1} Q ${midX} ${y1} ${midX} ${y1 + dir * r} L ${midX} ${y2 - dir * r} Q ${midX} ${y2} ${midX + r} ${y2} L ${x2} ${y2}`;
        }

        const isProgressed = !!(tie.isFinished && tie.winnerId);
        const progressColor = isProgressed ? PROGRESSION_GREEN : null;
        const isHighlighted = selectedTeamFilter !== 'all' && isTieOnTeamPath(tie, selectedTeamFilter);
        const isDimmed = selectedTeamFilter !== 'all' && !isHighlighted;

        nextPaths.push({
          id: `${tie.id}->${toTie.id}`,
          d,
          x1,
          y1,
          x2,
          y2,
          color: progressColor,
          isProgressed,
          isLive: tie.isLive,
          isHighlighted,
          isDimmed,
        });
      });
    }

    setConnectorPaths(nextPaths);
  }, [orderedRounds, tiesByRound, viewMode, selectedRoundFilter, zoomLevel, selectedTeamFilter]);

  // Split pre-final rounds into symmetric Left (Upper) and Right (Lower) wings for Arena View,
  // walking backwards from Final so every feeder stays on the same wing as its successor match.
  const arenaWings = useMemo(() => {
    const preFinalRounds = orderedRounds.filter(r => r !== 'Final');
    const wingSideByTieId: Record<string, 'left' | 'right'> = {};

    const findTarget = (tie: BracketTie, tIdx: number, roundTies: BracketTie[], nextRoundTies: BracketTie[]) => {
      if (tie.successorMatchId) {
        const succIds = tie.successorMatchId.split(',').filter(Boolean);
        const matched = nextRoundTies.find(
          nt => succIds.includes(nt.id) || nt.matches.some(m => succIds.includes(m.id))
        );
        if (matched) return matched;
      }
      if (roundTies.length > nextRoundTies.length) {
        return nextRoundTies[Math.floor(tIdx / 2)];
      }
      return nextRoundTies[tIdx];
    };

    for (let i = preFinalRounds.length - 1; i >= 0; i--) {
      const round = preFinalRounds[i];
      const roundTies = tiesByRound[round] || [];
      if (roundTies.length === 0) continue;

      if (i === preFinalRounds.length - 1) {
        if (roundTies.length === 1) {
          wingSideByTieId[roundTies[0].id] = 'left';
        } else {
          const splitIdx = Math.ceil(roundTies.length / 2);
          roundTies.forEach((t, idx) => {
            if (t.successorSide === 'A') wingSideByTieId[t.id] = 'left';
            else if (t.successorSide === 'B') wingSideByTieId[t.id] = 'right';
            else wingSideByTieId[t.id] = idx < splitIdx ? 'left' : 'right';
          });
        }
      } else {
        const nextRoundTies = tiesByRound[preFinalRounds[i + 1]] || [];
        const splitIdx = Math.ceil(roundTies.length / 2);
        roundTies.forEach((t, idx) => {
          const target = findTarget(t, idx, roundTies, nextRoundTies);
          if (target && wingSideByTieId[target.id]) {
            wingSideByTieId[t.id] = wingSideByTieId[target.id];
          } else {
            wingSideByTieId[t.id] = roundTies.length === 1 ? 'left' : (idx < splitIdx ? 'left' : 'right');
          }
        });
      }
    }

    const leftRounds: { round: string; ties: BracketTie[] }[] = [];
    const rightRounds: { round: string; ties: BracketTie[] }[] = [];

    preFinalRounds.forEach(round => {
      const roundTies = tiesByRound[round] || [];
      const leftSlice = roundTies.filter(t => wingSideByTieId[t.id] === 'left');
      const rightSlice = roundTies.filter(t => wingSideByTieId[t.id] === 'right');
      if (leftSlice.length > 0) leftRounds.push({ round, ties: leftSlice });
      if (rightSlice.length > 0) rightRounds.push({ round, ties: rightSlice });
    });

    return { leftRounds, rightRounds: [...rightRounds].reverse(), wingSideByTieId };
  }, [orderedRounds, tiesByRound]);

  const scrollToArenaZone = useCallback((zone: 'upper' | 'final' | 'lower', behavior: ScrollBehavior = 'smooth') => {
    const scrollEl = arenaScrollRef.current;
    if (!scrollEl) return;
    setArenaActiveZone(zone);
    if (zone === 'upper') {
      scrollEl.scrollTo({ left: 0, behavior });
    } else if (zone === 'lower') {
      scrollEl.scrollTo({ left: scrollEl.scrollWidth, behavior });
    } else {
      const hubEl = finalHubRef.current;
      if (hubEl) {
        const scrollRect = scrollEl.getBoundingClientRect();
        const hubRect = hubEl.getBoundingClientRect();
        const hubCenterInScroll = (hubRect.left - scrollRect.left) + scrollEl.scrollLeft + hubRect.width / 2;
        const targetLeft = Math.max(0, hubCenterInScroll - scrollEl.clientWidth / 2);
        scrollEl.scrollTo({ left: targetLeft, behavior });
      } else {
        const targetLeft = Math.max(0, (scrollEl.scrollWidth - scrollEl.clientWidth) / 2);
        scrollEl.scrollTo({ left: targetLeft, behavior });
      }
    }
  }, []);

  const toggleArenaFit = useCallback(() => {
    const scrollEl = arenaScrollRef.current;
    const canvasEl = arenaCanvasRef.current;
    if (!scrollEl || !canvasEl) return;

    if (isArenaFitMode) {
      setIsArenaFitMode(false);
      setArenaZoom(1);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => scrollToArenaZone('final', 'smooth'));
      });
    } else {
      const naturalW = canvasEl.offsetWidth || canvasEl.scrollWidth;
      if (naturalW > 0) {
        const availableW = Math.max(240, scrollEl.clientWidth - 16);
        const nextScale = Math.max(0.28, Math.min(1, Number((availableW / naturalW).toFixed(3))));
        setIsArenaFitMode(true);
        setArenaZoom(nextScale);
      }
    }
  }, [isArenaFitMode, scrollToArenaZone]);

  // Measure real card coordinates for Arena View symmetric SVG connectors
  const measureArenaConnectors = useCallback(() => {
    const canvasEl = arenaCanvasRef.current;
    if (!canvasEl || viewMode !== 'arena') {
      setArenaConnectorPaths([]);
      return;
    }

    const scale = arenaZoom || 1;
    const naturalWidth = canvasEl.offsetWidth || canvasEl.scrollWidth;
    const naturalHeight = canvasEl.offsetHeight || canvasEl.scrollHeight;

    setArenaSvgBounds({
      width: naturalWidth,
      height: naturalHeight,
    });

    const scrollEl = arenaScrollRef.current;
    if (scrollEl) {
      setArenaOverflows(naturalWidth * scale > scrollEl.clientWidth + 8);
      if (isArenaFitMode && naturalWidth > 0) {
        const availableW = Math.max(240, scrollEl.clientWidth - 16);
        const nextScale = Math.max(0.28, Math.min(1, Number((availableW / naturalWidth).toFixed(3))));
        if (Math.abs(nextScale - arenaZoom) > 0.015) {
          setArenaZoom(nextScale);
        }
      }
    }

    if (orderedRounds.length < 2) {
      setArenaConnectorPaths([]);
      return;
    }

    const canvasRect = canvasEl.getBoundingClientRect();
    const finalHubRect = finalHubRef.current?.getBoundingClientRect() || null;
    const nextPaths: BracketConnectorPath[] = [];

    for (let rIdx = 0; rIdx < orderedRounds.length - 1; rIdx++) {
      const roundName = orderedRounds[rIdx];
      const nextRoundName = orderedRounds[rIdx + 1];
      const roundTies = tiesByRound[roundName] || [];
      const nextRoundTies = tiesByRound[nextRoundName] || [];
      if (nextRoundTies.length === 0) continue;

      const feederTargets: Record<string, string[]> = {};
      const resolvedTargets = roundTies.map((tie, tIdx) => {
        let toTie: BracketTie | undefined;
        if (tie.successorMatchId) {
          const succIds = tie.successorMatchId.split(',').filter(Boolean);
          toTie = nextRoundTies.find(
            nt => succIds.includes(nt.id) || nt.matches.some(m => succIds.includes(m.id))
          );
        }
        if (!toTie) {
          if (roundTies.length > nextRoundTies.length) {
            toTie = nextRoundTies[Math.floor(tIdx / 2)];
          } else {
            toTie = nextRoundTies[tIdx];
          }
        }
        if (toTie) {
          if (!feederTargets[toTie.id]) feederTargets[toTie.id] = [];
          feederTargets[toTie.id].push(tie.id);
        }
        return { tie, toTie };
      });

      resolvedTargets.forEach(({ tie, toTie }) => {
        if (!toTie) return;
        const fromEl = arenaCardRefs.current[tie.id];
        const toEl = arenaCardRefs.current[toTie.id];
        if (!fromEl || !toEl) return;

        const fromRect = fromEl.getBoundingClientRect();
        const toRect = toEl.getBoundingClientRect();

        let targetSide: 'A' | 'B' | null = tie.successorSide || null;
        if (!targetSide && tie.winnerId) {
          if (toTie.teamAId === tie.winnerId) targetSide = 'A';
          else if (toTie.teamBId === tie.winnerId) targetSide = 'B';
        }
        const siblings = feederTargets[toTie.id] || [];
        if (!targetSide && siblings.length >= 2) {
          targetSide = siblings.indexOf(tie.id) === 0 ? 'A' : 'B';
        }

        let sourceRect = fromRect;
        if (tie.isFinished && tie.winnerId) {
          const winSide = tie.winnerId === tie.teamAId ? 'A' : tie.winnerId === tie.teamBId ? 'B' : null;
          if (winSide) {
            const winRowEl = fromEl.querySelector(`[data-slot="${winSide}"]`) as HTMLElement | null;
            if (winRowEl) sourceRect = winRowEl.getBoundingClientRect();
          }
        }

        const slotEl = targetSide
          ? (toEl.querySelector(`[data-slot="${targetSide}"]`) as HTMLElement | null)
          : null;
        const targetRect = slotEl ? slotEl.getBoundingClientRect() : toRect;

        const wing = arenaWings.wingSideByTieId[tie.id] || 'left';
        // Anchor Final connectors cleanly onto the outer amber hub border so the line & dot are never obscured by card padding
        const targetEdgeRect = toTie.round === 'Final' && finalHubRect ? finalHubRect : toRect;

        const x1 = ((wing === 'left' ? fromRect.right : fromRect.left) - canvasRect.left) / scale;
        const y1 = (sourceRect.top + sourceRect.height / 2 - canvasRect.top) / scale;
        const x2 = ((wing === 'left' ? targetEdgeRect.left : targetEdgeRect.right) - canvasRect.left) / scale;
        const y2 = (targetRect.top + targetRect.height / 2 - canvasRect.top) / scale;

        const dx = x2 - x1;
        const dy = y2 - y1;
        const slotIndex = siblings.indexOf(tie.id);
        const midFactor = siblings.length >= 2 && slotIndex !== -1 ? (slotIndex === 0 ? 0.45 : 0.55) : 0.5;
        const midX = x1 + dx * midFactor;

        let d = '';
        if (Math.abs(dy) < 1.5) {
          d = `M ${x1} ${y1} L ${x2} ${y2}`;
        } else {
          const dirY = dy > 0 ? 1 : -1;
          const dirX = dx >= 0 ? 1 : -1;
          const r = Math.min(10, Math.abs(dy) / 2, Math.abs(dx) * 0.35);
          d = `M ${x1} ${y1} L ${midX - dirX * r} ${y1} Q ${midX} ${y1} ${midX} ${y1 + dirY * r} L ${midX} ${y2 - dirY * r} Q ${midX} ${y2} ${midX + dirX * r} ${y2} L ${x2} ${y2}`;
        }

        const isProgressed = !!(tie.isFinished && tie.winnerId);
        const progressColor = isProgressed ? PROGRESSION_GREEN : null;
        const isHighlighted = selectedTeamFilter !== 'all' && isTieOnTeamPath(tie, selectedTeamFilter);
        const isDimmed = selectedTeamFilter !== 'all' && !isHighlighted;

        nextPaths.push({
          id: `arena-${tie.id}->${toTie.id}`,
          d,
          x1,
          y1,
          x2,
          y2,
          color: progressColor,
          isProgressed,
          isLive: tie.isLive,
          isHighlighted,
          isDimmed,
        });
      });
    }

    setArenaConnectorPaths(nextPaths);
  }, [orderedRounds, tiesByRound, viewMode, selectedTeamFilter, arenaWings, arenaZoom, isArenaFitMode]);

  useLayoutEffect(() => {
    const raf = requestAnimationFrame(() => {
      measureConnectors();
      measureArenaConnectors();
    });
    const canvasEl = viewMode === 'arena' ? arenaCanvasRef.current : treeCanvasRef.current;
    const scrollEl = viewMode === 'arena' ? arenaScrollRef.current : containerRef.current;
    let observer: ResizeObserver | null = null;
    if ((canvasEl || scrollEl) && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        if (viewMode === 'arena') measureArenaConnectors();
        else measureConnectors();
      });
      if (canvasEl) observer.observe(canvasEl);
      if (scrollEl) observer.observe(scrollEl);
    }
    const handleResize = () => {
      measureConnectors();
      measureArenaConnectors();
    };
    window.addEventListener('resize', handleResize);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener('resize', handleResize);
    };
  }, [measureConnectors, measureArenaConnectors, viewMode, selectedRoundFilter]);

  // Center the Grand Championship hub automatically whenever Arena View opens
  useEffect(() => {
    if (viewMode !== 'arena') return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        scrollToArenaZone('final', 'auto');
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [viewMode, orderedRounds.length, scrollToArenaZone]);

  // Resolve possible advancing/losing teams for unresolved bracket slots
  const getPossibleTeamsForSlot = useCallback(
    (tie: BracketTie, slot: 'A' | 'B', visited = new Set<string>()): Team[] => {
      if (visited.has(`${tie.id}:${slot}`)) return [];
      visited.add(`${tie.id}:${slot}`);

      const directId = slot === 'A' ? tie.teamAId : tie.teamBId;
      if (directId) {
        const directTeam = teams.find(t => t.id === directId);
        return directTeam ? [directTeam] : [];
      }

      const collectFromTie = (sourceTie: BracketTie, useLoser: boolean): Team[] => {
        if (sourceTie.isFinished) {
          const decidedId = useLoser ? sourceTie.loserId : sourceTie.winnerId;
          if (decidedId) {
            const decidedTeam = teams.find(t => t.id === decidedId);
            return decidedTeam ? [decidedTeam] : [];
          }
        }
        return [
          ...getPossibleTeamsForSlot(sourceTie, 'A', new Set(visited)),
          ...getPossibleTeamsForSlot(sourceTie, 'B', new Set(visited)),
        ];
      };

      const candidates: Team[] = [];
      const seenIds = new Set<string>();
      const pushUnique = (list: Team[]) => {
        list.forEach(t => {
          if (!seenIds.has(t.id)) {
            seenIds.add(t.id);
            candidates.push(t);
          }
        });
      };

      const isMatchTarget = (refIdsStr?: string) => {
        if (!refIdsStr) return false;
        const ids = refIdsStr.split(',').filter(Boolean);
        return ids.includes(tie.id) || tie.matches.some(m => ids.includes(m.id));
      };

      // 1. Direct successor / loserSuccessor link match
      if (tie.round === 'Losers Final') {
        const loserFeeders = ties.filter(
          pt => isMatchTarget(pt.loserSuccessorMatchId) && (!pt.loserSuccessorSide || pt.loserSuccessorSide === slot)
        );
        if (loserFeeders.length > 0) {
          loserFeeders.forEach(ft => pushUnique(collectFromTie(ft, true)));
          return candidates;
        }
      }

      const explicitFeeders = ties.filter(
        pt => isMatchTarget(pt.successorMatchId) && (!pt.successorSide || pt.successorSide === slot)
      );
      if (explicitFeeders.length > 0) {
        // If multiple feeders omitted successorSide, pick based on slot index A=0, B=1
        if (explicitFeeders.length >= 2 && explicitFeeders.every(ft => !ft.successorSide)) {
          const chosen = explicitFeeders[slot === 'A' ? 0 : 1];
          if (chosen) pushUnique(collectFromTie(chosen, false));
        } else {
          explicitFeeders.forEach(ft => pushUnique(collectFromTie(ft, false)));
        }
        return candidates;
      }

      // 2. Fallback: unresolved-slot mapping if successorMatchId is missing
      const roundIdx = orderedRounds.indexOf(tie.round);
      if (roundIdx > 0) {
        const prevRoundTies = tiesByRound[orderedRounds[roundIdx - 1]] || [];
        const curRoundTies = tiesByRound[tie.round] || [];
        if (prevRoundTies.length > 0 && curRoundTies.length > 0) {
          const emptySlots: { tieId: string; slot: 'A' | 'B' }[] = [];
          curRoundTies.forEach(ct => {
            if (!ct.teamAId && ct.placeholderA !== 'BYE') {
              emptySlots.push({ tieId: ct.id, slot: 'A' });
            }
            if (!ct.teamBId && ct.placeholderB !== 'BYE') {
              emptySlots.push({ tieId: ct.id, slot: 'B' });
            }
          });
          const slotIdx = emptySlots.findIndex(
            s => s.tieId === tie.id && s.slot === slot
          );
          if (slotIdx !== -1 && prevRoundTies[slotIdx]) {
            pushUnique(collectFromTie(prevRoundTies[slotIdx], false));
          }
        }
      }

      return candidates;
    },
    [teams, ties, orderedRounds, tiesByRound]
  );

  // Render team node inside match card
  const renderTeamRow = (
    tie: BracketTie,
    teamId: string | undefined,
    placeholder: string | undefined,
    score: number | undefined,
    aggScore: number | undefined,
    pens: number | undefined,
    isWinner: boolean,
    isEliminated: boolean,
    isHighlighted: boolean,
    slot: 'A' | 'B'
  ) => {
    const team = teams.find(t => t.id === teamId);
    const possibleTeams = !team && showPossibleOpponents ? getPossibleTeamsForSlot(tie, slot) : [];
    const hasPossible = !team && possibleTeams.length > 0;
    const possibleFullLabel = possibleTeams.map(t => formatTeamName(t.name)).join(' / ');
    const possibleCompactLabel =
      possibleTeams.length <= 2
        ? possibleFullLabel
        : possibleTeams.map(t => getTeamShortName(t)).join(' / ');

    const isProvTie = tie.id.startsWith('prov-');
    const displayName = team
      ? formatTeamName(team.name)
      : hasPossible
        ? possibleCompactLabel
        : (placeholder || 'TBD');
    const shortName = team
      ? (isProvTie && placeholder && placeholder.startsWith('#') ? placeholder : getTeamShortName(team, placeholder))
      : hasPossible
        ? ''
        : getTeamShortName(undefined, placeholder);

    const canOpenTeam = Boolean(team && onSelectTeam);

    return (
      <div 
        data-slot={slot}
        className={`flex items-center justify-between px-3.5 py-2.5 transition-colors relative ${
          isWinner 
            ? 'bg-emerald-500/10 font-black' 
            : isEliminated 
              ? 'opacity-40' 
              : ''
        }`}
      >
        {isWinner && (
          <span className="absolute left-0 top-1 bottom-1 w-1 rounded-r-full bg-emerald-500" />
        )}
        <div className="min-w-0 flex-1 pr-2">
          <div 
            onClick={canOpenTeam ? (e) => {
              e.stopPropagation();
              if (team && onSelectTeam) onSelectTeam(team);
            } : undefined}
            className={`inline-flex items-center gap-2.5 max-w-full ${canOpenTeam ? 'cursor-pointer group/team' : ''}`}
            title={canOpenTeam ? `View ${displayName}` : hasPossible ? `Possible: ${possibleFullLabel}` : undefined}
          >
            {/* Logo / Badge */}
            {team ? (
              <div className={`shrink-0 ${canOpenTeam ? 'group-hover/team:scale-105 transition-transform' : ''}`}>
                {renderTeamLogo(team.logoURL, team.name, 'w-6 h-6')}
              </div>
            ) : (
              <div className={`w-6 h-6 rounded-lg border flex items-center justify-center overflow-hidden shrink-0 shadow-xs ${
                hasPossible
                  ? 'bg-amber-500/10 border-amber-400/40 text-amber-600 dark:text-amber-400'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-200/80 dark:border-slate-700/80'
              }`}>
                <span className="text-[10px] font-black uppercase text-slate-400">
                  {hasPossible ? '⚔' : '?'}
                </span>
              </div>
            )}

            <div className="min-w-0">
              <span className={`text-xs block truncate ${
                isHighlighted 
                  ? 'text-emerald-600 dark:text-emerald-400 font-black' 
                  : isWinner 
                    ? 'text-slate-900 dark:text-white font-black'
                    : hasPossible
                      ? 'text-amber-700 dark:text-amber-300 font-bold'
                      : 'text-slate-700 dark:text-slate-300 font-bold'
              } ${canOpenTeam ? 'group-hover/team:text-emerald-600 dark:group-hover/team:text-emerald-400 group-hover/team:underline' : ''}`}>
                {displayName}
              </span>
              {shortName && (
                <span className={`text-[9px] font-semibold block tracking-wider uppercase ${
                  isProvTie && placeholder?.startsWith('#') ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                }`}>
                  {shortName}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Scores & Pens */}
        <div className="flex items-center gap-2 shrink-0">
          {pens !== undefined && (
            <span className="text-[9px] font-bold text-amber-500 tracking-tight" title="Penalties">
              ({pens})
            </span>
          )}
          <span 
            className={`text-sm tabular-nums font-black px-1.5 py-0.5 rounded ${
              isWinner 
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' 
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {aggScore !== undefined ? aggScore : (score !== undefined ? score : '-')}
          </span>
        </div>
      </div>
    );
  };

  // Render a Match Card (Tie)
  const renderMatchCard = (tie: BracketTie, refScope?: 'tree' | 'arena') => {
    const isTeamAHighlighted = selectedTeamFilter !== 'all' && (tie.teamAId === selectedTeamFilter || tie.winnerId === selectedTeamFilter);
    const isTeamBHighlighted = selectedTeamFilter !== 'all' && (tie.teamBId === selectedTeamFilter || tie.winnerId === selectedTeamFilter);
    const isPathActive = isTieOnTeamPath(tie, selectedTeamFilter);
    const isFinal = tie.round === 'Final';
    const isLosersFinal = tie.round === 'Losers Final';

    const isAWinner = tie.isFinished && tie.winnerId === tie.teamAId && !!tie.teamAId;
    const isBWinner = tie.isFinished && tie.winnerId === tie.teamBId && !!tie.teamBId;
    const isAEliminated = tie.isFinished && isBWinner;
    const isBEliminated = tie.isFinished && isAWinner;
    const isProv = tie.id.startsWith('prov-');

    return (
      <div 
        key={tie.id}
        ref={
          refScope === 'tree'
            ? (el) => { cardRefs.current[tie.id] = el; }
            : refScope === 'arena'
              ? (el) => { arenaCardRefs.current[tie.id] = el; }
              : undefined
        }
        onClick={() => {
          if (!isProv && tie.matches.length > 0) {
            const targetMatch =
              tie.matches.find(m => m.status === 'live') ||
              tie.matches.find(m => m.status === 'scheduled') ||
              tie.matches[0];
            if (targetMatch) onSelectMatch(targetMatch);
          }
        }}
        className={`group relative z-10 ${
          refScope === 'arena' ? 'w-[220px] sm:w-[250px] lg:w-[265px]' : 'w-[250px] sm:w-[270px]'
        } rounded-2xl border transition-all duration-200 cursor-pointer overflow-hidden ${
          isFinal
            ? 'bg-amber-500/5 dark:bg-amber-950/20 border-amber-400/60 dark:border-amber-600/60 shadow-lg shadow-amber-500/10 hover:shadow-amber-500/20'
            : isLosersFinal
              ? 'bg-slate-50 dark:bg-slate-900/60 border-amber-300/40 dark:border-amber-700/40 shadow-sm'
              : 'bg-white dark:bg-[#0f172a] border-slate-200/90 dark:border-slate-800 shadow-sm hover:shadow-md hover:border-emerald-500/50'
        } ${
          isPathActive && selectedTeamFilter !== 'all'
            ? 'ring-2 ring-emerald-500 ring-offset-2 dark:ring-offset-slate-950 scale-[1.02]'
            : selectedTeamFilter !== 'all'
              ? 'opacity-40 hover:opacity-80'
              : ''
        }`}
      >
        {/* Top Header Bar */}
        <div className="flex items-center justify-between px-3.5 py-1.5 bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800/80 text-[10px] font-bold">
          <div className="flex items-center gap-1.5">
            {isFinal ? (
              <span className="text-amber-600 dark:text-amber-400 font-black uppercase flex items-center gap-1 tracking-wider">
                <Trophy className="w-3 h-3 text-amber-500 inline" /> Grand Final
              </span>
            ) : isLosersFinal ? (
              <span className="text-amber-600 dark:text-amber-400 font-black uppercase flex items-center gap-1 tracking-wider">
                <Award className="w-3 h-3 text-amber-500 inline" /> 3rd Place
              </span>
            ) : (
              <span className="text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                {tie.round}
              </span>
            )}
            {tie.isTwoLegged && (
              <span className="text-[9px] bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-black px-1.5 py-0.2 rounded-md">
                2-Legs
              </span>
            )}
          </div>

          <div>
            {isProv ? (
              <span className="text-[8px] font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded-md uppercase">
                Projected
              </span>
            ) : tie.isLive ? (
              <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-black uppercase text-[9px] animate-pulse">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Live
              </span>
            ) : tie.isFinished ? (
              <span className="text-slate-400 font-bold uppercase text-[9px]">
                FT
              </span>
            ) : (
              <span className="text-slate-400 font-medium text-[9px] flex items-center gap-1">
                <Clock className="w-2.5 h-2.5 text-slate-400" />
                Scheduled
              </span>
            )}
          </div>
        </div>

        {/* Team Rows */}
        <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
          {renderTeamRow(
            tie,
            tie.teamAId,
            tie.placeholderA,
            tie.scoreA,
            tie.aggA,
            tie.pensA,
            isAWinner,
            isAEliminated,
            isTeamAHighlighted,
            'A'
          )}
          {renderTeamRow(
            tie,
            tie.teamBId,
            tie.placeholderB,
            tie.scoreB,
            tie.aggB,
            tie.pensB,
            isBWinner,
            isBEliminated,
            isTeamBHighlighted,
            'B'
          )}
        </div>

        {/* Footer info for two-legged ties or click prompt */}
        {tie.isTwoLegged && (
          <div className="px-3.5 py-1 bg-slate-50/50 dark:bg-slate-900/60 border-t border-slate-100 dark:border-slate-800/70 flex items-center justify-between text-[9px] text-slate-400 font-medium">
            <span>Leg 1: {tie.matches[0]?.scoreA ?? 0}-{tie.matches[0]?.scoreB ?? 0}</span>
            <span>Leg 2: {tie.matches[1]?.scoreA ?? 0}-{tie.matches[1]?.scoreB ?? 0}</span>
          </div>
        )}
      </div>
    );
  };

  // Main view render


  return (
    <div className="space-y-6 py-4 animate-in fade-in duration-300">
      
      {/* Champion Podium Showcase (if tournament is decided) */}
      {championTeam && (
        <div className="relative overflow-hidden bg-gradient-to-r from-amber-500/15 via-emerald-500/10 to-amber-500/15 rounded-3xl p-6 md:p-8 border-2 border-amber-400/50 dark:border-amber-500/30 shadow-xl">
          <div className="flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="flex items-center gap-5 text-center md:text-left">
              <div className="w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-amber-500 text-white shadow-xl shadow-amber-500/30 flex items-center justify-center shrink-0 border-2 border-white/40">
                <Trophy className="w-9 h-9 fill-amber-100" />
              </div>
              <div>
                <span className="text-[10px] font-black uppercase tracking-[0.25em] text-amber-600 dark:text-amber-400 block mb-1">
                  Tournament Champion
                </span>
                <h2 className="text-2xl md:text-3xl font-black text-slate-900 dark:text-white uppercase tracking-tight">
                  {championTeam.name}
                </h2>
                <div className="flex items-center gap-3 mt-1.5 text-xs text-slate-600 dark:text-slate-300 font-bold">
                  {runnerUpTeam && (
                    <span>Runner-up: {runnerUpTeam.name}</span>
                  )}
                  {thirdPlaceTeam && (
                    <>
                      <span>·</span>
                      <span>3rd Place: {thirdPlaceTeam.name}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Road to the Trophy timeline */}
            {championRoad.length > 0 && (
              <div className="w-full md:w-auto bg-white/70 dark:bg-slate-900/80 backdrop-blur-md rounded-2xl p-4 border border-amber-300/40 dark:border-amber-600/30 space-y-2">
                <span className="text-[9px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-widest block">
                  Path to the Championship
                </span>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {championRoad.map((step, idx) => (
                    <React.Fragment key={idx}>
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-bold text-[11px] border border-emerald-500/20">
                        {step.round}: {step.score}
                      </span>
                      {idx < championRoad.length - 1 && (
                        <ArrowRight className="w-3 h-3 text-slate-400" />
                      )}
                    </React.Fragment>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Control Bar: Centered View Switcher + 3-Dot Options, Zoom Controls on Right */}
      <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-2.5 sm:gap-3 p-3 sm:p-3.5 bg-white dark:bg-slate-900 rounded-xl sm:rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xs">
        
        {/* Left: Action button (desktop left, mobile top) */}
        <div className="flex items-center justify-center md:justify-start gap-2 flex-wrap">
          {usingProvisional && canManage && onGenerateBrackets && (
            <button
              type="button"
              onClick={onGenerateBrackets}
              disabled={!(tournament.type === 'knockout' ? teams.length >= 2 : Boolean(allLeagueMatchesFinished))}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition cursor-pointer ${
                (tournament.type === 'knockout' ? teams.length >= 2 : Boolean(allLeagueMatchesFinished))
                  ? 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
              }`}
            >
              <Trophy className="w-3 h-3" />
              <span>{isMixedLeague ? 'Start Playoffs' : 'Generate Bracket'}</span>
            </button>
          )}
        </div>

        {/* Center: View Mode Toggle + 3-Dot Options Menu */}
        <div className="flex items-center justify-center gap-2">
          {ties.length > 0 && (
            <>
              <div className="flex items-center gap-0.5 sm:gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setViewMode('tree')}
                  className={`px-2.5 sm:px-3 py-1.5 sm:py-1 text-[11px] sm:text-xs font-bold rounded-md transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                    viewMode === 'tree'
                      ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <GitFork className="w-3.5 h-3.5 shrink-0" />
                  <span>Full Tree</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('arena')}
                  className={`px-2.5 sm:px-3 py-1.5 sm:py-1 text-[11px] sm:text-xs font-bold rounded-md transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                    viewMode === 'arena'
                      ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Trophy className="w-3.5 h-3.5 shrink-0" />
                  <span>Arena View</span>
                </button>
              </div>

              {/* 3-Dot Options Menu (Trace Path & Possible Opponents) */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsOptionsMenuOpen(prev => !prev)}
                  className={`relative p-1.5 rounded-lg border transition cursor-pointer flex items-center justify-center shrink-0 ${
                    isOptionsMenuOpen || selectedTeamFilter !== 'all'
                      ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                      : 'bg-slate-100 dark:bg-slate-800 border-slate-200/70 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                  title="Bracket Options"
                  aria-label="Bracket options"
                >
                  <MoreVertical className="w-4 h-4" />
                  {selectedTeamFilter !== 'all' && (
                    <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-emerald-500" />
                  )}
                </button>

                {isOptionsMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setIsOptionsMenuOpen(false)}
                    />
                    <div className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl z-50 p-3.5 space-y-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                            Trace Path (Qualified)
                          </span>
                          {selectedTeamFilter !== 'all' && (
                            <button
                              type="button"
                              onClick={() => setSelectedTeamFilter('all')}
                              className="text-[10px] font-black text-rose-500 uppercase hover:underline cursor-pointer"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                        <select
                          value={selectedTeamFilter}
                          onChange={(e) => {
                            setSelectedTeamFilter(e.target.value);
                            setIsOptionsMenuOpen(false);
                          }}
                          className="w-full text-xs font-bold px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 outline-none focus:border-emerald-500 cursor-pointer"
                        >
                          <option value="all">All Qualified Teams ({qualifiedTeams.length})</option>
                          {qualifiedTeams.map(t => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="h-px bg-slate-100 dark:bg-slate-800" />

                      <button
                        type="button"
                        onClick={() => setShowPossibleOpponents(prev => !prev)}
                        className={`w-full px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between border transition-all cursor-pointer ${
                          showPossibleOpponents
                            ? 'bg-amber-500/15 border-amber-400/60 text-amber-700 dark:text-amber-300'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                        title="Show possible advancing opponents instead of TBD in bracket slots"
                      >
                        <span className="flex items-center gap-2">
                          <Eye className={`w-3.5 h-3.5 ${showPossibleOpponents ? 'text-amber-500' : 'text-slate-400'}`} />
                          <span>Possible Opponents</span>
                        </span>
                        <span className="text-[10px] font-black uppercase">
                          {showPossibleOpponents ? 'On' : 'Off'}
                        </span>
                      </button>

                      {((viewMode === 'tree' && selectedRoundFilter === 'all') || viewMode === 'arena') && (
                        <div className="sm:hidden flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Zoom</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={handleZoomOut}
                              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                              aria-label="Zoom out"
                            >
                              <ZoomOut className="w-3.5 h-3.5" />
                            </button>
                            <span className="text-[10px] font-black tabular-nums text-slate-500 w-9 text-center">
                              {Math.round(activeZoom * 100)}%
                            </span>
                            <button
                              type="button"
                              onClick={handleZoomIn}
                              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                              aria-label="Zoom in"
                            >
                              <ZoomIn className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={handleZoomReset}
                              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                              aria-label="Reset zoom"
                            >
                              <RotateCcw className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </div>

        {/* Right: Zoom controls (in tree & arena views on tablet/desktop) */}
        <div className="hidden sm:flex items-center justify-end gap-1">
          {((viewMode === 'tree' && selectedRoundFilter === 'all') || viewMode === 'arena') && (
            <>
              <button
                type="button"
                onClick={handleZoomOut}
                className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[10px] font-black tabular-nums text-slate-400 w-8 text-center">
                {Math.round(activeZoom * 100)}%
              </span>
              <button
                type="button"
                onClick={handleZoomIn}
                className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleZoomReset}
                className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition ml-0.5 cursor-pointer"
                title="Reset Zoom"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* BRACKET VISUALIZATION */}
      {ties.length === 0 ? (
        <div className="p-8 rounded-2xl bg-slate-50/70 dark:bg-slate-900/50 border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-2">
          <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
            Add at least 2 teams to view the live knockout bracket.
          </p>
        </div>
      ) : (
        <>

          {/* VIEW 1: UNIFIED FULL TREE & ROUNDS PROGRESSION */}
          {viewMode === 'tree' && (
            <div className="space-y-4">
              {/* Integrated Round Selector Strip */}
              <div
                data-no-swipe-back="true"
                className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar pb-0.5"
              >
                <button
                  type="button"
                  onClick={() => setSelectedRoundFilter('all')}
                  className={`px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold uppercase tracking-wider whitespace-nowrap shrink-0 transition-all flex items-center gap-1.5 cursor-pointer ${
                    selectedRoundFilter === 'all'
                      ? 'bg-emerald-500 text-white shadow-sm shadow-emerald-500/20'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:border-emerald-400'
                  }`}
                >
                  <GitFork className="w-3.5 h-3.5 shrink-0" />
                  <span>All Rounds</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-md tabular-nums ${
                    selectedRoundFilter === 'all'
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  }`}>
                    {ties.length}
                  </span>
                </button>

                {orderedRounds.map(r => {
                  const roundTies = tiesByRound[r] || [];
                  const count = roundTies.length;
                  const allDone = count > 0 && roundTies.every(t => t.isFinished);
                  const isActive = selectedRoundFilter === r;
                  return (
                    <button
                      type="button"
                      key={r}
                      onClick={() => setSelectedRoundFilter(r)}
                      className={`px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold uppercase tracking-wider whitespace-nowrap shrink-0 transition-all flex items-center gap-1.5 cursor-pointer ${
                        isActive
                          ? 'bg-emerald-500 text-white shadow-sm shadow-emerald-500/20'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:border-emerald-400'
                      }`}
                    >
                      {allDone && (
                        <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white' : 'text-emerald-500'}`} />
                      )}
                      <span>{r}</span>
                      <span className={`text-[10px] px-1.5 py-0.2 rounded-md tabular-nums ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                      }`}>
                        {count}
                      </span>
                    </button>
                  );
                })}

                {tournament.hasLosersFinal && losersFinalTie && (
                  <button
                    type="button"
                    onClick={() => setSelectedRoundFilter('Losers Final')}
                    className={`px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold uppercase tracking-wider whitespace-nowrap shrink-0 transition-all flex items-center gap-1.5 cursor-pointer ${
                      selectedRoundFilter === 'Losers Final'
                        ? 'bg-amber-500 text-white shadow-sm shadow-amber-500/20'
                        : 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 border border-amber-200/80 dark:border-amber-800/70 hover:border-amber-400'
                    }`}
                  >
                    {losersFinalTie.isFinished && (
                      <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${selectedRoundFilter === 'Losers Final' ? 'text-white' : 'text-amber-500'}`} />
                    )}
                    <span>3rd Place</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-md tabular-nums ${
                      selectedRoundFilter === 'Losers Final'
                        ? 'bg-white/20 text-white'
                        : 'bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400'
                    }`}>
                      1
                    </span>
                  </button>
                )}
              </div>

              {selectedRoundFilter === 'all' ? (
                <div 
                  ref={containerRef}
                  data-no-swipe-back="true"
                  className="relative overflow-x-auto pb-6 pt-3 px-2 no-scrollbar rounded-2xl bg-slate-50/50 dark:bg-slate-950/40 border border-slate-200/70 dark:border-slate-800/80"
                >
                  <div 
                    ref={treeCanvasRef}
                    style={{ transform: `scale(${zoomLevel})`, transformOrigin: 'top left' }}
                    className="relative flex items-stretch gap-14 sm:gap-20 min-w-max p-4 sm:p-6"
                  >
                    {/* Precision SVG Connector Overlay */}
                    {connectorPaths.length > 0 && svgBounds.width > 0 && (
                      <svg
                        width={svgBounds.width}
                        height={svgBounds.height}
                        className="absolute inset-0 pointer-events-none z-0 overflow-visible"
                      >
                        {connectorPaths.map((p) => {
                          const strokeColor = p.isHighlighted
                            ? (p.color || '#10b981')
                            : p.isProgressed && p.color
                              ? p.color
                              : p.isLive
                                ? '#f59e0b'
                                : undefined;
                          const strokeWidth = p.isHighlighted ? 3.5 : p.isProgressed ? 2.75 : p.isLive ? 2.25 : 2;
                          return (
                            <g
                              key={p.id}
                              style={{ opacity: p.isDimmed ? 0.2 : 1 }}
                              className={!strokeColor ? 'text-slate-300 dark:text-slate-700' : undefined}
                            >
                              <path
                                d={p.d}
                                fill="none"
                                stroke={strokeColor || 'currentColor'}
                                strokeWidth={strokeWidth}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeDasharray={p.isLive && !p.isProgressed ? '5 4' : undefined}
                                className="transition-all duration-300"
                              />
                              {(p.isProgressed || p.isHighlighted) && (
                                <>
                                  <circle
                                    cx={p.x1}
                                    cy={p.y1}
                                    r={3}
                                    fill={strokeColor || '#10b981'}
                                  />
                                  <circle
                                    cx={p.x2}
                                    cy={p.y2}
                                    r={4}
                                    fill={strokeColor || '#10b981'}
                                    stroke="white"
                                    strokeWidth={1.2}
                                  />
                                </>
                              )}
                            </g>
                          );
                        })}
                      </svg>
                    )}

                    {orderedRounds.map((roundName) => {
                      const roundTies = tiesByRound[roundName] || [];

                      return (
                        <div key={roundName} className="flex flex-col items-center relative z-10">
                          {/* Clickable Round Column Header to focus round */}
                          <button
                            type="button"
                            onClick={() => setSelectedRoundFilter(roundName)}
                            title={`Focus ${roundName} matches`}
                            className="mb-4 text-center shrink-0 group cursor-pointer px-2.5 py-1 rounded-lg hover:bg-emerald-500/10 transition-colors"
                          >
                            <h4 className="text-xs font-black uppercase tracking-widest text-slate-800 dark:text-slate-200 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                              {roundName}
                            </h4>
                            <span className="text-[10px] font-bold text-slate-400 uppercase">
                              {roundTies.length} {roundTies.length === 1 ? 'Match' : 'Matches'}
                            </span>
                          </button>

                          {/* Matches Column: stretches identically across all rounds for balanced bracket symmetry */}
                          <div className="flex-1 flex flex-col justify-around gap-6 min-h-[340px]">
                            {roundTies.map((tie) => (
                              <div key={tie.id} className="relative flex items-center">
                                {renderMatchCard(tie, 'tree')}
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}

                    {/* Losers Final (3rd Place Match) Column if present */}
                    {tournament.hasLosersFinal && losersFinalTie && (
                      <div className="flex flex-col items-center border-l-2 border-dashed border-slate-200 dark:border-slate-800 pl-10 relative z-10">
                        <button
                          type="button"
                          onClick={() => setSelectedRoundFilter('Losers Final')}
                          title="Focus 3rd Place Match"
                          className="mb-4 text-center shrink-0 group cursor-pointer px-2.5 py-1 rounded-lg hover:bg-amber-500/10 transition-colors"
                        >
                          <h4 className="text-xs font-black uppercase tracking-widest text-amber-600 dark:text-amber-400">
                            3rd Place Match
                          </h4>
                          <span className="text-[10px] font-bold text-slate-400 uppercase">
                            Consolation
                          </span>
                        </button>
                        <div className="flex-1 flex flex-col justify-center min-h-[340px]">
                          {renderMatchCard(losersFinalTie)}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* Focused Single-Round Match Grid */
                (() => {
                  const focusedTies =
                    selectedRoundFilter === 'Losers Final'
                      ? (losersFinalTie ? [losersFinalTie] : [])
                      : (tiesByRound[selectedRoundFilter] || []);
                  const finishedCount = focusedTies.filter(t => t.isFinished).length;

                  return (
                    <div className="rounded-2xl bg-slate-50/50 dark:bg-slate-950/40 border border-slate-200/70 dark:border-slate-800/80 p-4 sm:p-5 space-y-4">
                      <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/70 dark:border-slate-800/80">
                        <div className="min-w-0">
                          <h4 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white truncate">
                            {selectedRoundFilter === 'Losers Final' ? '3rd Place Match' : selectedRoundFilter}
                          </h4>
                          <p className="text-[11px] font-bold text-slate-400">
                            {finishedCount}/{focusedTies.length} {focusedTies.length === 1 ? 'match' : 'matches'} completed
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedRoundFilter('all')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                          <span>Full Tree</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {focusedTies.map(tie => {
                          const winner = tie.isFinished && tie.winnerId ? teams.find(t => t.id === tie.winnerId) : null;
                          return (
                            <div key={tie.id} className="flex flex-col items-center gap-1.5">
                              {renderMatchCard(tie)}
                              {winner && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-0.5 rounded-full">
                                  <CheckCircle2 className="w-3 h-3" />
                                  {tie.round === 'Final'
                                    ? `${formatTeamName(winner.name)} — Champion`
                                    : tie.round === 'Losers Final'
                                      ? `${formatTeamName(winner.name)} — 3rd Place`
                                      : `${formatTeamName(winner.name)} advances`}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()
              )}
            </div>
          )}

      {/* VIEW 2: BILATERAL ARENA VIEW (Symmetric split bracket with center Grand Final) */}
      {viewMode === 'arena' && (
        <div className="rounded-2xl bg-slate-50/50 dark:bg-slate-950/40 border border-slate-200/70 dark:border-slate-800/80 overflow-hidden">
          {/* Arena Mobile / Overflow Quick-Pan & Fit Bar */}
          {(arenaOverflows || isArenaFitMode || arenaZoom !== 1) && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 bg-white/80 dark:bg-slate-900/80 border-b border-slate-200/60 dark:border-slate-800/80">
              <div className="flex items-center gap-1 min-w-0">
                {arenaWings.leftRounds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isArenaFitMode) {
                        setIsArenaFitMode(false);
                        setArenaZoom(1);
                        requestAnimationFrame(() => requestAnimationFrame(() => scrollToArenaZone('upper', 'smooth')));
                      } else {
                        scrollToArenaZone('upper', 'smooth');
                      }
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition cursor-pointer ${
                      !isArenaFitMode && arenaActiveZone === 'upper'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <ArrowLeft className="w-3 h-3" />
                    <span>Upper</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (isArenaFitMode) {
                      setIsArenaFitMode(false);
                      setArenaZoom(1);
                      requestAnimationFrame(() => requestAnimationFrame(() => scrollToArenaZone('final', 'smooth')));
                    } else {
                      scrollToArenaZone('final', 'smooth');
                    }
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition cursor-pointer ${
                    !isArenaFitMode && arenaActiveZone === 'final'
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Trophy className="w-3 h-3" />
                  <span>Final</span>
                </button>
                {arenaWings.rightRounds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isArenaFitMode) {
                        setIsArenaFitMode(false);
                        setArenaZoom(1);
                        requestAnimationFrame(() => requestAnimationFrame(() => scrollToArenaZone('lower', 'smooth')));
                      } else {
                        scrollToArenaZone('lower', 'smooth');
                      }
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition cursor-pointer ${
                      !isArenaFitMode && arenaActiveZone === 'lower'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>Lower</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={toggleArenaFit}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition cursor-pointer ${
                  isArenaFitMode
                    ? 'bg-emerald-500 text-white border-emerald-500 shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700 hover:text-slate-900 dark:hover:text-white'
                }`}
                title={isArenaFitMode ? 'Switch back to 100% zoom' : 'Fit entire Arena bracket on screen'}
              >
                {isArenaFitMode ? <Maximize2 className="w-3 h-3" /> : <Minimize2 className="w-3 h-3" />}
                <span>{isArenaFitMode ? '100%' : 'Fit All'}</span>
              </button>
            </div>
          )}

          <div
            ref={arenaScrollRef}
            data-no-swipe-back="true"
            onScroll={() => {
              const el = arenaScrollRef.current;
              if (!el || isArenaFitMode) return;
              const maxScroll = el.scrollWidth - el.clientWidth;
              if (maxScroll <= 24) {
                setArenaActiveZone('final');
                return;
              }
              const ratio = el.scrollLeft / maxScroll;
              if (ratio < 0.28) setArenaActiveZone('upper');
              else if (ratio > 0.72) setArenaActiveZone('lower');
              else setArenaActiveZone('final');
            }}
            className="overflow-x-auto pb-5 pt-3 px-2 no-scrollbar"
          >
            {/* Scaled Sizer Wrapper: centers Arena when it fits, and matches exact scaled scroll bounds when zoomed */}
            <div
              className="mx-auto"
              style={
                arenaSvgBounds.width > 0 && arenaSvgBounds.height > 0
                  ? {
                      width: `${Math.ceil(arenaSvgBounds.width * arenaZoom)}px`,
                      height: `${Math.ceil(arenaSvgBounds.height * arenaZoom)}px`,
                    }
                  : { width: 'max-content' }
              }
            >
              <div
                ref={arenaCanvasRef}
                style={{
                  transform: `scale(${arenaZoom})`,
                  transformOrigin: 'top left',
                }}
                className="relative flex flex-row items-stretch justify-center gap-9 sm:gap-12 lg:gap-14 w-max p-3 sm:p-6"
              >
                {/* Precision SVG Connector Overlay for Arena View */}
                {arenaConnectorPaths.length > 0 && arenaSvgBounds.width > 0 && (
                  <svg
                    width={arenaSvgBounds.width}
                    height={arenaSvgBounds.height}
                    className="absolute inset-0 pointer-events-none z-0 overflow-visible"
                  >
                    {arenaConnectorPaths.map((p) => {
                      const strokeColor = p.isHighlighted
                        ? PROGRESSION_GREEN
                        : p.isProgressed
                          ? PROGRESSION_GREEN
                          : p.isLive
                            ? '#f59e0b'
                            : undefined;
                      const strokeWidth = p.isHighlighted ? 3.5 : p.isProgressed ? 2.75 : p.isLive ? 2.25 : 2;
                      return (
                        <g
                          key={p.id}
                          style={{ opacity: p.isDimmed ? 0.2 : 1 }}
                          className={!strokeColor ? 'text-slate-300 dark:text-slate-700' : undefined}
                        >
                          <path
                            d={p.d}
                            fill="none"
                            stroke={strokeColor || 'currentColor'}
                            strokeWidth={strokeWidth}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeDasharray={p.isLive && !p.isProgressed ? '5 4' : undefined}
                            className="transition-all duration-300"
                          />
                          {(p.isProgressed || p.isHighlighted) && (
                            <>
                              <circle
                                cx={p.x1}
                                cy={p.y1}
                                r={3}
                                fill={PROGRESSION_GREEN}
                              />
                              <circle
                                cx={p.x2}
                                cy={p.y2}
                                r={4}
                                fill={PROGRESSION_GREEN}
                                stroke="white"
                                strokeWidth={1.2}
                              />
                            </>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                )}

                {/* Left Bracket Wing (Upper bracket rounds flowing left-to-right into Grand Final) */}
                {arenaWings.leftRounds.length > 0 && (
                  <div className="flex flex-col gap-3 relative z-10">
                    <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 text-center">
                      Upper Bracket
                    </span>
                    <div className="flex-1 flex items-stretch gap-8 sm:gap-12 lg:gap-14">
                      {arenaWings.leftRounds.map(({ round, ties: wingTies }) => (
                        <div key={`left-${round}`} className="flex flex-col items-center">
                          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-3 shrink-0">
                            {round}
                          </span>
                          <div className="flex-1 flex flex-col justify-around gap-5 min-h-[220px] sm:min-h-[260px]">
                            {wingTies.map(t => (
                              <div key={t.id} className="relative flex items-center">
                                {renderMatchCard(t, 'arena')}
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Center: Grand Final Trophy Hub */}
                <div className="flex flex-col items-center justify-center gap-4 px-1 sm:px-2 relative z-10">
                  <div
                    ref={finalHubRef}
                    className="relative p-3 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border-2 border-amber-400/80 dark:border-amber-500/60 shadow-md text-center space-y-3"
                  >
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center mx-auto shadow-sm">
                      <Trophy className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <div>
                      <h3 className="text-[11px] sm:text-xs font-black uppercase tracking-widest text-amber-600 dark:text-amber-400">
                        Grand Championship
                      </h3>
                      <p className="text-[9px] font-bold text-slate-400 uppercase">
                        The Ultimate Showdown
                      </p>
                    </div>
                    {finalTie ? (
                      renderMatchCard(finalTie, 'arena')
                    ) : (
                      <div className="p-4 sm:p-6 text-xs font-bold text-slate-400 uppercase italic">
                        Finalists to be determined
                      </div>
                    )}
                  </div>

                  {/* 3rd place consolation */}
                  {tournament.hasLosersFinal && losersFinalTie && (
                    <div className="text-center space-y-1.5">
                      <span className="text-[9px] font-black uppercase tracking-widest text-slate-400">
                        3rd Place Match
                      </span>
                      {renderMatchCard(losersFinalTie, 'arena')}
                    </div>
                  )}
                </div>

                {/* Right Bracket Wing (Lower bracket rounds flowing right-to-left into Grand Final) */}
                {arenaWings.rightRounds.length > 0 && (
                  <div className="flex flex-col gap-3 relative z-10">
                    <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 text-center">
                      Lower Bracket
                    </span>
                    <div className="flex-1 flex items-stretch gap-8 sm:gap-12 lg:gap-14">
                      {arenaWings.rightRounds.map(({ round, ties: wingTies }) => (
                        <div key={`right-${round}`} className="flex flex-col items-center">
                          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-3 shrink-0">
                            {round}
                          </span>
                          <div className="flex-1 flex flex-col justify-around gap-5 min-h-[220px] sm:min-h-[260px]">
                            {wingTies.map(t => (
                              <div key={t.id} className="relative flex items-center">
                                {renderMatchCard(t, 'arena')}
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              </div>
            </div>
          </div>
        </div>
      )}


      {/* Footer Legend */}
      <div className="flex flex-wrap items-center justify-between gap-4 pt-4 text-[10px] font-bold text-slate-400 border-t border-slate-200/80 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Team progressed
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Live match
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-slate-300 dark:bg-slate-700 inline-block" /> Pending match
          </span>
        </div>
        <span>Click any match card to view facts, live scoring, and timeline</span>
      </div>
        </>
      )}

    </div>
  );
};

