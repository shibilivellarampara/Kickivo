import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { X, Users, RotateCcw, Check, ArrowLeftRight } from 'lucide-react';
import { Match, Team, Player, MatchEvent } from '../../types';
import { sortPlayersByPosition } from '../../utils/football';

interface PenaltyShootoutModalProps {
  isPenaltyShootoutMode: boolean;
  setIsPenaltyShootoutMode: (show: boolean) => void;
  teamA?: Team;
  teamB?: Team;
  liveMatch: Match;
  playersA: Player[];
  playersB: Player[];
  events: MatchEvent[];
  penaltyTakerIds: Set<string>;
  isOnPitch: (playerId: string, teamId: string) => boolean;
  addPenaltyKick: (playerId: string, teamId: string, result: 'goal' | 'miss') => Promise<void>;
  isEfootball?: boolean;
  onUndoLastPenalty?: (teamId: string) => Promise<void>;
}

export const PenaltyShootoutModal: React.FC<PenaltyShootoutModalProps> = ({
  isPenaltyShootoutMode,
  setIsPenaltyShootoutMode,
  teamA,
  teamB,
  liveMatch,
  playersA,
  playersB,
  events,
  penaltyTakerIds,
  isOnPitch,
  addPenaltyKick,
  isEfootball = false,
  onUndoLastPenalty,
}) => {
  const [preferredFirstSide, setPreferredFirstSide] = useState<'A' | 'B'>('A');
  const [selectedTakers, setSelectedTakers] = useState<{ A: string; B: string }>({ A: '', B: '' });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const sortedPenaltyEvents = useMemo(() => {
    return events
      .filter(e => e.type === 'penalty_kick' && e.isPenaltyShootout !== false)
      .slice()
      .sort((a, b) => {
        const minA = a.minute || 0;
        const minB = b.minute || 0;
        if (minA !== minB && minA > 0 && minB > 0) return minA - minB;
        const ca = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
        const cb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
        if (ca !== cb) return ca - cb;
        return a.id.localeCompare(b.id);
      });
  }, [events]);

  const kicksA = useMemo(
    () => (teamA ? sortedPenaltyEvents.filter(e => e.teamId === teamA.id) : []),
    [sortedPenaltyEvents, teamA]
  );
  const kicksB = useMemo(
    () => (teamB ? sortedPenaltyEvents.filter(e => e.teamId === teamB.id) : []),
    [sortedPenaltyEvents, teamB]
  );

  // Determine who started the shootout; lock once first kick is taken
  const startingSide: 'A' | 'B' = useMemo(() => {
    if (sortedPenaltyEvents.length > 0 && teamA && teamB) {
      return sortedPenaltyEvents[0].teamId === teamB.id ? 'B' : 'A';
    }
    return preferredFirstSide;
  }, [sortedPenaltyEvents, teamA, teamB, preferredFirstSide]);

  // Strict alternating 1-by-1 turn logic
  const activeSide: 'A' | 'B' = useMemo(() => {
    if (kicksA.length < kicksB.length) return 'A';
    if (kicksB.length < kicksA.length) return 'B';
    return startingSide;
  }, [kicksA.length, kicksB.length, startingSide]);

  const lastKickTeamId = sortedPenaltyEvents.length > 0
    ? sortedPenaltyEvents[sortedPenaltyEvents.length - 1].teamId
    : null;

  // Number of 5-kick rows to render (minimum 1 row of 5; grows in blocks of 5 for sudden death)
  const totalSlots = useMemo(() => {
    const maxKicks = Math.max(kicksA.length, kicksB.length);
    const needed = Math.max(5, maxKicks + (maxKicks >= 5 ? 1 : 0));
    return Math.ceil(needed / 5) * 5;
  }, [kicksA.length, kicksB.length]);

  const slotRows = useMemo(() => {
    const rows: number[][] = [];
    for (let start = 0; start < totalSlots; start += 5) {
      rows.push([start, start + 1, start + 2, start + 3, start + 4]);
    }
    return rows;
  }, [totalSlots]);

  if (!isPenaltyShootoutMode) return null;

  const handleRecordKick = async (side: 'A' | 'B', result: 'goal' | 'miss') => {
    const sideTeam = side === 'A' ? teamA : teamB;
    if (!sideTeam || side !== activeSide || isSubmitting) return;

    const sidePlayers = side === 'A' ? playersA : playersB;
    const takerId = selectedTakers[side];

    // If non-eFootball and team has players, require a selected taker
    if (!isEfootball && sidePlayers.length > 0 && !takerId) return;

    setIsSubmitting(true);
    try {
      await addPenaltyKick(isEfootball ? '' : takerId, sideTeam.id, result);
      if (takerId) {
        setSelectedTakers(prev => ({ ...prev, [side]: '' }));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUndo = async (teamId: string) => {
    if (!onUndoLastPenalty || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await onUndoLastPenalty(teamId);
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderFiveInARow = (side: 'A' | 'B', sideTeam: Team | undefined, teamKicks: MatchEvent[], sidePlayers: Player[]) => {
    const isTurn = activeSide === side;
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 truncate">
            {sideTeam?.name || `Team ${side}`}
          </span>
          <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
            {teamKicks.filter(k => k.penaltyResult === 'goal').length}/{teamKicks.length}
          </span>
        </div>

        <div className="space-y-1.5">
          {slotRows.map((rowIndices, rowIdx) => (
            <div key={rowIdx} className="grid grid-cols-5 gap-2">
              {rowIndices.map(slotIdx => {
                const kick = teamKicks[slotIdx];
                const isNextActiveSlot = isTurn && slotIdx === teamKicks.length;
                const playerName = kick?.playerId
                  ? sidePlayers.find(p => p.id === kick.playerId)?.name
                  : undefined;

                if (kick) {
                  const isGoal = kick.penaltyResult === 'goal';
                  return (
                    <div
                      key={slotIdx}
                      title={`Kick ${slotIdx + 1}: ${isGoal ? 'Goal' : 'Miss'}${playerName ? ` (${playerName})` : ''}`}
                      className={`h-8 rounded-xl flex items-center justify-center font-black text-xs shadow-xs transition-all ${
                        isGoal
                          ? 'bg-emerald-500 text-white border border-emerald-400/60 shadow-emerald-500/20'
                          : 'bg-rose-500 text-white border border-rose-400/60 shadow-rose-500/20'
                      }`}
                    >
                      {isGoal ? <Check className="w-4 h-4 stroke-[3]" /> : <X className="w-4 h-4 stroke-[3]" />}
                    </div>
                  );
                }

                return (
                  <div
                    key={slotIdx}
                    title={`Kick ${slotIdx + 1}: ${isNextActiveSlot ? 'Current Kick' : 'Pending'}`}
                    className={`h-8 rounded-xl flex items-center justify-center text-[10px] font-black tabular-nums transition-all ${
                      isNextActiveSlot
                        ? 'bg-amber-500/15 dark:bg-amber-500/20 text-amber-600 dark:text-amber-300 border-2 border-amber-500 ring-2 ring-amber-400/30 animate-pulse'
                        : 'bg-white dark:bg-slate-900/70 text-slate-300 dark:text-slate-600 border border-dashed border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {slotIdx + 1}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    );
  };

  const activeTeamName = activeSide === 'A' ? teamA?.name : teamB?.name;

  return (
    <div key="penalty-shootout-modal" onClick={() => setIsPenaltyShootoutMode(false)} className="fixed inset-0 z-[500] flex items-center justify-center p-3 sm:p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="absolute inset-0 bg-slate-900/90 backdrop-blur-md"
      />
      <motion.div
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.9, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="relative bg-white dark:bg-slate-900 w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-[32px] sm:rounded-[40px] p-5 sm:p-8 shadow-2xl border border-slate-100 dark:border-slate-800"
      >
        <div className="absolute top-0 left-0 w-full h-1.5 bg-amber-500" />
        <button
          type="button"
          onClick={() => setIsPenaltyShootoutMode(false)}
          className="absolute right-5 top-5 p-2 text-slate-300 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
        >
          <X className="w-6 h-6" />
        </button>

        <div className="text-center mb-5">
          <h3 className="text-xl sm:text-2xl font-black italic uppercase tracking-tighter text-slate-900 dark:text-white">
            Penalty Shootout
          </h3>
          <div className="flex items-center justify-center gap-3 mt-1.5">
            <div className="h-px w-8 bg-slate-100 dark:bg-slate-800" />
            <span className="text-[10px] font-bold text-amber-500 uppercase tracking-[0.25em]">
              {isEfootball ? '🎮 eFootball Tiebreaker' : 'Turn-by-Turn Tiebreaker'}
            </span>
            <div className="h-px w-8 bg-slate-100 dark:bg-slate-800" />
          </div>
        </div>

        {/* Scoreboard + 5-in-a-Row Penalty Tracker */}
        <div className="mb-5 p-4 sm:p-5 bg-slate-50 dark:bg-slate-950/60 rounded-3xl border border-slate-100 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-center gap-8 sm:gap-12">
            <div className="flex flex-col items-center gap-1">
              <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest max-w-[110px] truncate">{teamA?.name}</p>
              <span className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-white tracking-tighter tabular-nums">{liveMatch.pensA || 0}</span>
            </div>
            <div className="text-lg sm:text-xl font-black text-slate-300 dark:text-slate-700">VS</div>
            <div className="flex flex-col items-center gap-1">
              <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest max-w-[110px] truncate">{teamB?.name}</p>
              <span className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-white tracking-tighter tabular-nums">{liveMatch.pensB || 0}</span>
            </div>
          </div>

          <div className="h-px bg-slate-200/70 dark:bg-slate-800/80" />

          {/* 5-in-a-row trackers for both teams */}
          <div className="space-y-3">
            {renderFiveInARow('A', teamA, kicksA, playersA)}
            {renderFiveInARow('B', teamB, kicksB, playersB)}
          </div>

          {/* Active turn indicator & optional first-kicker switcher before kick #1 */}
          <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>Turn: {activeTeamName || `Team ${activeSide}`}</span>
            </div>

            {sortedPenaltyEvents.length === 0 && (
              <button
                type="button"
                onClick={() => setPreferredFirstSide(prev => (prev === 'A' ? 'B' : 'A'))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:border-amber-400 hover:text-amber-600 transition cursor-pointer"
              >
                <ArrowLeftRight className="w-3 h-3" />
                <span>Switch 1st Kicker</span>
              </button>
            )}
          </div>
        </div>

        {/* Team Kick Controls (1-by-1 alternating) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
          {(['A', 'B'] as const).map(side => {
            const sideTeam = side === 'A' ? teamA : teamB;
            const sidePlayers = side === 'A' ? playersA : playersB;
            const teamKicks = side === 'A' ? kicksA : kicksB;
            const isTurn = activeSide === side;
            const isLastKicker = !!(sideTeam && lastKickTeamId === sideTeam.id);

            const onPitchEligible = sortPlayersByPosition(sidePlayers).filter(
              p => sideTeam && isOnPitch(p.id, sideTeam.id) && !penaltyTakerIds.has(p.id)
            );
            // If all on-pitch players have kicked (e.g. sudden death round 2), allow repeating takers
            const fallbackTakers = sortPlayersByPosition(sidePlayers).filter(
              p => sideTeam && isOnPitch(p.id, sideTeam.id)
            );
            const takerOptions = onPitchEligible.length > 0
              ? onPitchEligible
              : fallbackTakers.length > 0
                ? fallbackTakers
                : sortPlayersByPosition(sidePlayers);

            const needsTakerSelection = !isEfootball && sidePlayers.length > 0 && !selectedTakers[side];
            const buttonsDisabled = !isTurn || isSubmitting || needsTakerSelection;

            return (
              <div
                key={side}
                className={`space-y-3 p-4 rounded-2xl border transition-all ${
                  isTurn
                    ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-400 dark:border-emerald-500/60 ring-2 ring-emerald-500/15 shadow-sm'
                    : 'bg-slate-50/60 dark:bg-slate-950/30 border-slate-200/70 dark:border-slate-800/60 opacity-60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-white dark:bg-slate-900 flex items-center justify-center border border-slate-200 dark:border-slate-800 shrink-0">
                      {sideTeam?.logoURL ? (
                        <img src={sideTeam.logoURL} className="w-5 h-5 object-contain" alt="" />
                      ) : (
                        <Users className="w-4 h-4 text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] font-black text-slate-900 dark:text-white uppercase tracking-widest truncate">
                        {sideTeam?.name}
                      </p>
                      <p className={`text-[9px] font-bold uppercase tracking-wider ${
                        isTurn ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
                      }`}>
                        {isTurn ? `Kick #${teamKicks.length + 1} Active` : 'Waiting Turn'}
                      </p>
                    </div>
                  </div>
                  {onUndoLastPenalty && sideTeam && isLastKicker && (
                    <button
                      type="button"
                      onClick={() => handleUndo(sideTeam.id)}
                      disabled={isSubmitting}
                      title="Undo last penalty kick"
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-500 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer disabled:opacity-40"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="space-y-2.5">
                  {!isEfootball && sidePlayers.length > 0 && (
                    <select
                      value={selectedTakers[side]}
                      disabled={!isTurn || isSubmitting}
                      onChange={(e) => setSelectedTakers(prev => ({ ...prev, [side]: e.target.value }))}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-3.5 py-2.5 text-xs font-bold focus:ring-2 focus:ring-emerald-500 transition-all outline-none text-slate-800 dark:text-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <option value="" disabled>
                        {isTurn ? 'Select Taker' : 'Wait for turn...'}
                      </option>
                      {takerOptions.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name}{p.number ? ` (#${p.number})` : ''}
                        </option>
                      ))}
                    </select>
                  )}

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={buttonsDisabled}
                      onClick={() => handleRecordKick(side, 'goal')}
                      className={`flex-1 py-3 rounded-2xl text-[10px] font-black uppercase transition-all ${
                        !isTurn
                          ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                          : needsTakerSelection || isSubmitting
                            ? 'bg-emerald-500/50 text-white/80 cursor-not-allowed'
                            : 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-lg shadow-emerald-500/20 active:scale-95 cursor-pointer'
                      }`}
                    >
                      + Goal
                    </button>
                    <button
                      type="button"
                      disabled={buttonsDisabled}
                      onClick={() => handleRecordKick(side, 'miss')}
                      className={`flex-1 py-3 rounded-2xl text-[10px] font-black uppercase transition-all ${
                        !isTurn
                          ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                          : needsTakerSelection || isSubmitting
                            ? 'bg-rose-500/50 text-white/80 cursor-not-allowed'
                            : 'bg-rose-500 hover:bg-rose-600 text-white shadow-lg shadow-rose-500/20 active:scale-95 cursor-pointer'
                      }`}
                    >
                      Miss
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setIsPenaltyShootoutMode(false)}
          className="w-full mt-6 py-3.5 bg-slate-900 dark:bg-slate-800 text-white rounded-2xl font-black text-[10px] uppercase tracking-[0.2em] shadow-xl hover:bg-slate-800 dark:hover:bg-slate-700 transition-all cursor-pointer"
        >
          Done / Exit Panel
        </button>
      </motion.div>
    </div>
  );
};
