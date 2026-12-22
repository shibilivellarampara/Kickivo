import { Match, Player, Team, Tournament } from '../types';

/**
 * A match must produce a winner (extra time / penalties) only when it is a knockout match:
 * every match of a knockout tournament, or a playoff-stage match (`group === 'Playoffs'`) of a
 * league / mixed tournament. League and group-stage matches may always end in a draw.
 *
 * Do NOT infer "knockout" from the mere presence of `match.round`: league fixtures also carry a
 * round ("Round 1", "Round 2", ... = matchday), which previously made every drawn league match
 * demand extra time or penalties.
 */
export const KNOCKOUT_ROUND_NAMES = [
  'Round of 64',
  'Round of 32',
  'Round of 16',
  'Pre-quarter',
  'Qualification',
  'Qualifier',
  'Playoff',
  'Play-in',
  'Quarter-final',
  'Semi-final',
  'Losers Final',
  'Final',
];

export const isKnockoutMatch = (
  tournament: Pick<Tournament, 'type'>,
  match: Pick<Match, 'group' | 'round'>
): boolean =>
  tournament.type === 'knockout' ||
  match.group === 'Playoffs' ||
  KNOCKOUT_ROUND_NAMES.includes(match.round || '');

export const positionOrder: Record<string, number> = {
  'FWD': 1,
  'MID': 2,
  'DEF': 3,
  'GK': 4,
  'SUB': 5
};

export const sortPlayersByPosition = (players: Player[]) => {
  return [...players].sort((a, b) => {
    const orderA = positionOrder[a.position || 'SUB'] || 99;
    const orderB = positionOrder[b.position || 'SUB'] || 99;
    if (orderA !== orderB) return orderA - orderB;
    return a.name.localeCompare(b.name);
  });
};

export const formatTeamName = (name: string) => {
  if (!name) return "";
  return name
    .replace(/\bFC\b/gi, '')
    .replace(/\bF\.C\.?\b/gi, '')
    .replace(/\bFootball Club\b/gi, '')
    .trim();
};

export const getTeamShortName = (team?: Team, placeholder?: string) => {
  if (team?.shortName) return team.shortName;
  if (team) {
    const original = team.name.trim();
    if (original.toUpperCase().startsWith("FC ")) {
      const words = original.split(/\s+/);
      if (words.length > 1) return ("FC" + words[1].charAt(0)).toUpperCase();
    }
    if (original.toUpperCase().endsWith(" FC")) {
      const words = original.split(/\s+/);
      if (words.length > 1) return (words[0].charAt(0) + "FC").toUpperCase();
    }
    const sanitized = formatTeamName(team.name);
    return sanitized.substring(0, 3).toUpperCase();
  }
  return placeholder ? placeholder.substring(0, 3).toUpperCase() : 'TBD';
};

/**
 * Returns a deterministic sort order integer for a given round name:
 * "Round 1" -> 1, "Round 2" -> 2 ... "Round 10" -> 10, etc.
 * Knockout rounds are placed after group/league rounds in progression order.
 */
export const getRoundSortOrder = (roundName?: string): number => {
  if (!roundName) return 999;
  const match = roundName.match(/Round\s+(\d+)/i);
  if (match) {
    return parseInt(match[1], 10);
  }
  const knockoutOrder: Record<string, number> = {
    'Round of 64': 1001,
    'Round of 32': 1002,
    'Round of 16': 1003,
    'Pre-quarter': 1003,
    'Qualification': 1004,
    'Qualifier': 1005,
    'Playoff': 1006,
    'Play-in': 1006,
    'Quarter-final': 1007,
    'Semi-final': 1008,
    'Losers Final': 1009,
    'Final': 1010,
  };
  return knockoutOrder[roundName] || 500;
};

/**
 * Resolve possible advancing (or losing for Losers Final) teams for an unresolved match slot.
 * Uses explicit `successorMatchId` / `loserSuccessorMatchId` pointers first and falls back to
 * knockout round topology if legacy fixtures lack explicit successor links.
 */
export const getPossibleTeamsForMatchSlot = (
  targetMatch: Match,
  allMatches: Match[],
  teams: Team[],
  slot: 'A' | 'B',
  visited = new Set<string>()
): Team[] => {
  const visitKey = `${targetMatch.id}:${slot}`;
  if (visited.has(visitKey)) return [];
  visited.add(visitKey);

  const directId = slot === 'A' ? targetMatch.teamAId : targetMatch.teamBId;
  if (directId) {
    const direct = teams.find(t => t.id === directId);
    return direct ? [direct] : [];
  }

  const placeholder = slot === 'A' ? targetMatch.placeholderA : targetMatch.placeholderB;
  if (placeholder === 'BYE') return [];

  // In a 2nd leg match, Team A/B are flipped relative to leg 1
  const effectiveSlot: 'A' | 'B' = targetMatch.leg === 2 ? (slot === 'A' ? 'B' : 'A') : slot;

  // Group all matches that share the same tie together so 2-legged ties resolve as one unit
  const tieMatches = targetMatch.tieId
    ? allMatches.filter(m => m.tieId === targetMatch.tieId)
    : [targetMatch];
  const tieMatchIds = new Set(tieMatches.map(m => m.id));

  const targetsCurrentTie = (refIdsStr?: string): boolean => {
    if (!refIdsStr) return false;
    return refIdsStr
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .some(id => tieMatchIds.has(id));
  };

  // Deduplicate feeder groups by tieId || id (keep leg 1 first)
  const groupFeeders = (rawFeeders: Match[]): Match[][] => {
    const map = new Map<string, Match[]>();
    rawFeeders.forEach(m => {
      const k = m.tieId || m.id;
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(m);
    });
    return Array.from(map.values()).map(group =>
      group.sort((a, b) => (a.leg || 1) - (b.leg || 1))
    );
  };

  const collectFromFeederTie = (feederLegs: Match[], useLoser: boolean): Team[] => {
    const leg1 = feederLegs[0];
    const leg2 = feederLegs[1];
    const allFinished = feederLegs.every(l => l.status === 'finished');

    if (allFinished) {
      let decidedId: string | undefined;
      if (feederLegs.length === 1) {
        const aScore = leg1.scoreA || 0;
        const bScore = leg1.scoreB || 0;
        const aPens = leg1.pensA || 0;
        const bPens = leg1.pensB || 0;
        if (aScore > bScore || (aScore === bScore && aPens > bPens)) {
          decidedId = useLoser ? leg1.teamBId : leg1.teamAId;
        } else if (bScore > aScore || (aScore === bScore && bPens > aPens)) {
          decidedId = useLoser ? leg1.teamAId : leg1.teamBId;
        }
      } else if (leg2) {
        const t1Id = leg1.teamAId;
        const t2Id = leg1.teamBId;
        const aggA = (leg1.scoreA || 0) + (leg2.teamAId === t1Id ? (leg2.scoreA || 0) : (leg2.scoreB || 0));
        const aggB = (leg1.scoreB || 0) + (leg2.teamAId === t2Id ? (leg2.scoreA || 0) : (leg2.scoreB || 0));
        if (aggA > aggB) {
          decidedId = useLoser ? t2Id : t1Id;
        } else if (aggB > aggA) {
          decidedId = useLoser ? t1Id : t2Id;
        } else {
          const pA = leg2.pensA || 0;
          const pB = leg2.pensB || 0;
          if (pA > pB) decidedId = useLoser ? leg2.teamBId : leg2.teamAId;
          else if (pB > pA) decidedId = useLoser ? leg2.teamAId : leg2.teamBId;
        }
      }
      if (decidedId) {
        const tm = teams.find(t => t.id === decidedId);
        return tm ? [tm] : [];
      }
    }

    return [
      ...getPossibleTeamsForMatchSlot(leg1, allMatches, teams, 'A', new Set(visited)),
      ...getPossibleTeamsForMatchSlot(leg1, allMatches, teams, 'B', new Set(visited)),
    ];
  };

  const candidates: Team[] = [];
  const seen = new Set<string>();
  const addTeams = (list: Team[]) => {
    list.forEach(t => {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        candidates.push(t);
      }
    });
  };

  // 1. Losers Final feeders
  if (targetMatch.round === 'Losers Final') {
    const rawLoserFeeders = allMatches.filter(
      m =>
        targetsCurrentTie(m.loserSuccessorMatchId) &&
        (!m.loserSuccessorSide || m.loserSuccessorSide === effectiveSlot)
    );
    const groupedLosers = groupFeeders(rawLoserFeeders);
    if (groupedLosers.length > 0) {
      groupedLosers.forEach(fg => addTeams(collectFromFeederTie(fg, true)));
      return candidates;
    }
  }

  // 2. Explicit successorMatchId feeders
  const rawExplicit = allMatches.filter(
    m =>
      targetsCurrentTie(m.successorMatchId) &&
      (!m.successorSide || m.successorSide === effectiveSlot)
  );
  const groupedExplicit = groupFeeders(rawExplicit);
  if (groupedExplicit.length > 0) {
    if (groupedExplicit.length >= 2 && groupedExplicit.every(g => !g[0].successorSide)) {
      const chosen = groupedExplicit[effectiveSlot === 'A' ? 0 : 1];
      if (chosen) addTeams(collectFromFeederTie(chosen, false));
    } else {
      groupedExplicit.forEach(fg => addTeams(collectFromFeederTie(fg, false)));
    }
    return candidates;
  }

  // 3. Fallback: knockout round progression order if explicit successorMatchId was missing
  if (targetMatch.round && targetMatch.round !== 'Losers Final') {
    const knockoutScope = allMatches.filter(
      m =>
        (m.group === 'Playoffs' || m.group === 'knockout' || KNOCKOUT_ROUND_NAMES.includes(m.round || '')) &&
        m.round !== 'Losers Final'
    );
    const roundBuckets = new Map<string, Match[][]>();
    groupFeeders(knockoutScope).forEach(fg => {
      const rName = fg[0].round || 'Knockout';
      if (!roundBuckets.has(rName)) roundBuckets.set(rName, []);
      roundBuckets.get(rName)!.push(fg);
    });

    const sortedRounds = Array.from(roundBuckets.keys()).sort(
      (a, b) => getRoundSortOrder(a) - getRoundSortOrder(b)
    );
    const curRoundIdx = sortedRounds.indexOf(targetMatch.round);
    if (curRoundIdx > 0) {
      const curList = roundBuckets.get(targetMatch.round) || [];
      const prevList = roundBuckets.get(sortedRounds[curRoundIdx - 1]) || [];
      const myKey = targetMatch.tieId || targetMatch.id;

      // Map all unresolved slots across current round in order against feeder ties in previous round.
      // This handles both full powers of 2 (4->2, 8->4) and partial bye rounds (e.g. 6 teams: 2 QF matches feeding SF1 A & B while byes fill SF2).
      const emptySlots: { tieKey: string; slot: 'A' | 'B' }[] = [];
      curList.forEach(fg => {
        const rep = fg[0];
        const k = rep.tieId || rep.id;
        if (!rep.teamAId && rep.placeholderA !== 'BYE') {
          emptySlots.push({ tieKey: k, slot: 'A' });
        }
        if (!rep.teamBId && rep.placeholderB !== 'BYE') {
          emptySlots.push({ tieKey: k, slot: 'B' });
        }
      });

      const slotIdx = emptySlots.findIndex(
        s => s.tieKey === myKey && s.slot === effectiveSlot
      );
      if (slotIdx !== -1 && prevList[slotIdx]) {
        addTeams(collectFromFeederTie(prevList[slotIdx], false));
      }
    }
  }

  return candidates;
};

export const formatPossibleOpponentsLabel = (possibleTeams: Team[]) => {
  const full = possibleTeams.map(t => formatTeamName(t.name)).join(' / ');
  const compact =
    possibleTeams.length <= 2
      ? full
      : possibleTeams.map(t => getTeamShortName(t)).join(' / ');
  return { full, compact };
};

export const slugifyTournamentName = (name: string): string => {
  const cleaned = (name || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return cleaned || 'tournament';
};
