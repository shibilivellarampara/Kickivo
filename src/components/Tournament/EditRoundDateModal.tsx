import React, { useMemo, useState, useRef } from 'react';
import { motion } from 'motion/react';
import {
  X,
  Calendar,
  AlertTriangle,
  ArrowLeftRight,
  Check,
  Clock,
  Sparkles,
} from 'lucide-react';
import { doc, Timestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { Tournament, Match } from '../../types';
import { getRoundSortOrder } from '../../utils/football';

interface EditRoundDateModalProps {
  tournament: Tournament;
  allMatches: Match[];
  initialRoundKey?: string | null;
  onClose: () => void;
  notify: (msg: string) => void;
}

interface RoundSummary {
  key: string;
  label: string;
  sortOrder: number;
  matches: Match[];
  scheduledMatches: Match[];
  liveOrFinishedCount: number;
  dateKeys: string[];
  primaryDateKey: string;
  timeRangeLabel: string;
}

export const getMatchRoundKey = (m: Match): string => {
  return (
    m.round ||
    m.group ||
    (m.kickoff
      ? m.kickoff.toDate().toLocaleDateString(undefined, {
          weekday: 'long',
          month: 'short',
          day: 'numeric',
        })
      : 'Matchday')
  );
};

export const toLocalDateKey = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const parseLocalDateKey = (dateKey: string): Date | null => {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return null;
  const [y, m, d] = parts;
  return new Date(y, m - 1, d, 0, 0, 0, 0);
};

const formatReadableDate = (dateKey: string): string => {
  const d = parseLocalDateKey(dateKey);
  if (!d) return dateKey;
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

const formatShortDate = (dateKey: string): string => {
  const d = parseLocalDateKey(dateKey);
  if (!d) return dateKey;
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
};

const applyDateToKickoff = (
  targetDateKey: string,
  existingKickoff: Date | null,
  fallbackHour: number,
  fallbackMinute: number,
  offsetMinutes: number
): Timestamp => {
  const base = parseLocalDateKey(targetDateKey) || new Date();
  if (existingKickoff) {
    base.setHours(
      existingKickoff.getHours(),
      existingKickoff.getMinutes(),
      existingKickoff.getSeconds(),
      0
    );
  } else {
    base.setHours(fallbackHour, fallbackMinute + offsetMinutes, 0, 0);
  }
  return Timestamp.fromDate(base);
};

export const EditRoundDateModal: React.FC<EditRoundDateModalProps> = ({
  tournament,
  allMatches,
  initialRoundKey = null,
  onClose,
  notify,
}) => {
  useBodyScrollLock(true);
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  // Group all matches into rounds with normalized date keys
  const roundSummaries = useMemo<RoundSummary[]>(() => {
    const map = new Map<string, Match[]>();
    for (const m of allMatches) {
      const key = getMatchRoundKey(m);
      const list = map.get(key);
      if (list) {
        list.push(m);
      } else {
        map.set(key, [m]);
      }
    }

    const summaries: RoundSummary[] = [];
    map.forEach((matches, key) => {
      const scheduledMatches = matches.filter(m => m.status === 'scheduled');
      const liveOrFinishedCount = matches.length - scheduledMatches.length;

      const dateSet = new Set<string>();
      const timeValues: Date[] = [];

      // Prefer scheduled match dates when present, otherwise fall back to all matches in round
      const sourceForDates = scheduledMatches.length > 0 ? scheduledMatches : matches;
      for (const m of sourceForDates) {
        if (m.kickoff?.toDate) {
          const dt = m.kickoff.toDate();
          dateSet.add(toLocalDateKey(dt));
          timeValues.push(dt);
        }
      }
      // Still track all dates occupied by any match in this round
      for (const m of matches) {
        if (m.kickoff?.toDate) {
          dateSet.add(toLocalDateKey(m.kickoff.toDate()));
        }
      }

      const sortedDates = Array.from(dateSet).sort();
      const sortedTimes = [...timeValues].sort((a, b) => {
        const minA = a.getHours() * 60 + a.getMinutes();
        const minB = b.getHours() * 60 + b.getMinutes();
        return minA - minB;
      });

      let timeRangeLabel = 'No time set';
      if (sortedTimes.length === 1) {
        timeRangeLabel = sortedTimes[0].toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });
      } else if (sortedTimes.length > 1) {
        const first = sortedTimes[0].toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });
        const last = sortedTimes[sortedTimes.length - 1].toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });
        timeRangeLabel = first === last ? first : `${first} – ${last}`;
      }

      const firstScheduledWithKickoff = scheduledMatches.find(m => m.kickoff?.toDate);
      const primaryDateKey = firstScheduledWithKickoff
        ? toLocalDateKey(firstScheduledWithKickoff.kickoff.toDate())
        : sortedDates[0] || '';

      summaries.push({
        key,
        label: key,
        sortOrder: getRoundSortOrder(matches[0]?.round || key),
        matches,
        scheduledMatches,
        liveOrFinishedCount,
        dateKeys: sortedDates,
        primaryDateKey,
        timeRangeLabel,
      });
    });

    return summaries.sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      if (a.primaryDateKey && b.primaryDateKey && a.primaryDateKey !== b.primaryDateKey) {
        return a.primaryDateKey.localeCompare(b.primaryDateKey);
      }
      return a.label.localeCompare(b.label);
    });
  }, [allMatches]);

  const editableRounds = useMemo(
    () => roundSummaries.filter(r => r.scheduledMatches.length > 0),
    [roundSummaries]
  );

  const [activeRoundKey, setActiveRoundKey] = useState<string>(() => {
    if (initialRoundKey && editableRounds.some(r => r.key === initialRoundKey)) {
      return initialRoundKey;
    }
    return editableRounds[0]?.key || roundSummaries[0]?.key || '';
  });

  const activeRound = useMemo(
    () => roundSummaries.find(r => r.key === activeRoundKey) || null,
    [roundSummaries, activeRoundKey]
  );

  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const initial =
      (initialRoundKey && roundSummaries.find(r => r.key === initialRoundKey)) ||
      editableRounds[0] ||
      roundSummaries[0];
    return initial?.primaryDateKey || toLocalDateKey(new Date());
  });
  const [isSaving, setIsSaving] = useState(false);

  const handleSelectRound = (round: RoundSummary) => {
    if (round.scheduledMatches.length === 0) return;
    setActiveRoundKey(round.key);
    setSelectedDate(round.primaryDateKey || toLocalDateKey(new Date()));
  };

  // Detect default fallback time from existing tournament fixtures
  const fallbackTime = useMemo(() => {
    const sample = allMatches.find(m => m.kickoff?.toDate);
    if (sample?.kickoff) {
      const dt = sample.kickoff.toDate();
      return { hour: dt.getHours(), minute: dt.getMinutes() };
    }
    return { hour: 18, minute: 0 };
  }, [allMatches]);

  // All dates occupied by OTHER rounds (any match status: scheduled, live, or finished)
  const conflictingRounds = useMemo(() => {
    if (!selectedDate || !activeRound) return [];
    return roundSummaries.filter(
      r => r.key !== activeRound.key && r.dateKeys.includes(selectedDate)
    );
  }, [roundSummaries, activeRound, selectedDate]);

  // Occupied date keys by all other rounds (for finding next open date)
  const occupiedByOtherRounds = useMemo(() => {
    const set = new Set<string>();
    for (const r of roundSummaries) {
      if (r.key === activeRound?.key) continue;
      for (const dk of r.dateKeys) {
        set.add(dk);
      }
    }
    return set;
  }, [roundSummaries, activeRound]);

  // Compute nearest open date starting from selectedDate + 1 day
  const nextAvailableDate = useMemo(() => {
    const start = parseLocalDateKey(selectedDate || toLocalDateKey(new Date()));
    if (!start) return null;
    const probe = new Date(start.getTime());
    for (let i = 1; i <= 120; i++) {
      probe.setDate(probe.getDate() + 1);
      const key = toLocalDateKey(probe);
      if (!occupiedByOtherRounds.has(key)) {
        return key;
      }
    }
    return null;
  }, [selectedDate, occupiedByOtherRounds]);

  const singleConflict = conflictingRounds.length === 1 ? conflictingRounds[0] : null;
  const canSwapWithConflict = Boolean(
    singleConflict &&
      activeRound &&
      singleConflict.scheduledMatches.length > 0 &&
      singleConflict.liveOrFinishedCount === 0 &&
      activeRound.scheduledMatches.length > 0 &&
      activeRound.primaryDateKey &&
      activeRound.primaryDateKey !== selectedDate &&
      !roundSummaries.some(
        r =>
          r.key !== activeRound.key &&
          r.key !== singleConflict.key &&
          r.dateKeys.includes(activeRound.primaryDateKey)
      )
  );

  const isUnchanged = Boolean(
    activeRound &&
      activeRound.primaryDateKey === selectedDate &&
      activeRound.dateKeys.length <= 1
  );

  const commitBatchUpdates = async (
    updates: Array<{ matchId: string; kickoff: Timestamp }>
  ) => {
    const CHUNK_SIZE = 450;
    for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      const slice = updates.slice(i, i + CHUNK_SIZE);
      for (const item of slice) {
        const ref = doc(db, `tournaments/${tournament.id}/matches/${item.matchId}`);
        batch.update(ref, { kickoff: item.kickoff });
      }
      await batch.commit();
    }
  };

  const handleSaveDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRound || !selectedDate || isSaving) return;

    if (activeRound.scheduledMatches.length === 0) {
      notify('No scheduled matches left to reschedule in this round.');
      return;
    }

    // Defensive check: strictly disallow placing two rounds on the same date
    if (conflictingRounds.length > 0) {
      const names = conflictingRounds.map(r => r.label).join(', ');
      notify(`Date already used by ${names}. Please change the date or swap rounds.`);
      return;
    }

    setIsSaving(true);
    try {
      const matchStep = Math.max(15, Number(tournament.matchDuration) || 30);
      const updates = activeRound.scheduledMatches.map((m, idx) => ({
        matchId: m.id,
        kickoff: applyDateToKickoff(
          selectedDate,
          m.kickoff?.toDate ? m.kickoff.toDate() : null,
          fallbackTime.hour,
          fallbackTime.minute,
          idx * matchStep
        ),
      }));

      await commitBatchUpdates(updates);
      notify(
        `Updated ${activeRound.label} to ${formatReadableDate(selectedDate)} (${updates.length} ${
          updates.length === 1 ? 'match' : 'matches'
        }).`
      );
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tournaments/${tournament.id}/matches`);
      notify('Failed to update round date.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSwapDates = async () => {
    if (!activeRound || !singleConflict || !canSwapWithConflict || isSaving) return;

    const oldDateA = activeRound.primaryDateKey;
    const newDateA = selectedDate;

    setIsSaving(true);
    try {
      const matchStep = Math.max(15, Number(tournament.matchDuration) || 30);
      const updatesA = activeRound.scheduledMatches.map((m, idx) => ({
        matchId: m.id,
        kickoff: applyDateToKickoff(
          newDateA,
          m.kickoff?.toDate ? m.kickoff.toDate() : null,
          fallbackTime.hour,
          fallbackTime.minute,
          idx * matchStep
        ),
      }));
      const updatesB = singleConflict.scheduledMatches.map((m, idx) => ({
        matchId: m.id,
        kickoff: applyDateToKickoff(
          oldDateA,
          m.kickoff?.toDate ? m.kickoff.toDate() : null,
          fallbackTime.hour,
          fallbackTime.minute,
          idx * matchStep
        ),
      }));

      await commitBatchUpdates([...updatesA, ...updatesB]);
      notify(
        `Swapped ${activeRound.label} (${formatShortDate(newDateA)}) and ${singleConflict.label} (${formatShortDate(oldDateA)}).`
      );
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tournaments/${tournament.id}/matches`);
      notify('Failed to swap round dates.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[260] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="absolute inset-0 bg-slate-900/65 backdrop-blur-sm"
      />
      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 20, scale: 0.98 }}
        transition={{ duration: 0.18 }}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full sm:max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 sm:p-6 space-y-4"
      >
        {/* Mobile grab indicator */}
        <div className="sm:hidden w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto -mt-1 mb-1" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
              <Calendar className="w-4 h-4 shrink-0" />
              <span className="text-[10px] font-black uppercase tracking-[0.2em]">
                Edit Schedule Date
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight mt-0.5 truncate">
              {activeRound ? activeRound.label : 'Schedule Dates'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 flex items-center justify-center shrink-0 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {editableRounds.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            All rounds have already started or finished. There are no scheduled dates left to edit.
          </div>
        ) : (
          <form onSubmit={handleSaveDate} className="space-y-4">
            {/* Round selector (if more than 1 editable round) */}
            {editableRounds.length > 1 && (
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                  Select Round
                </label>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-1">
                  {editableRounds.map(round => {
                    const isSelected = round.key === activeRoundKey;
                    const hasConflictOnSelected =
                      !isSelected &&
                      Boolean(selectedDate) &&
                      round.dateKeys.includes(selectedDate);
                    return (
                      <button
                        key={round.key}
                        type="button"
                        onClick={() => handleSelectRound(round)}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer flex items-center gap-1.5 ${
                          isSelected
                            ? 'bg-emerald-500 text-white border-emerald-500 shadow-xs'
                            : hasConflictOnSelected
                            ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                            : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                        }`}
                      >
                        <span>{round.label}</span>
                        {round.primaryDateKey && (
                          <span
                            className={`text-[9.5px] font-semibold tabular-nums ${
                              isSelected ? 'text-emerald-100' : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {formatShortDate(round.primaryDateKey)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Selected round summary */}
            {activeRound && (
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5 min-w-0">
                  <p className="font-bold text-slate-800 dark:text-slate-100">
                    {activeRound.scheduledMatches.length} scheduled{' '}
                    {activeRound.scheduledMatches.length === 1 ? 'match' : 'matches'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <Clock className="w-3 h-3 shrink-0" />
                    <span>Times kept: {activeRound.timeRangeLabel}</span>
                  </p>
                </div>
                {activeRound.primaryDateKey && (
                  <div className="text-right shrink-0">
                    <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 block">
                      Current
                    </span>
                    <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200 tabular-nums">
                      {formatShortDate(activeRound.primaryDateKey)}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Date Picker */}
            <div className="space-y-1.5">
              <label
                htmlFor="round-schedule-date"
                className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 block"
              >
                New Date for {activeRound?.label}
              </label>
              <input
                ref={dateInputRef}
                id="round-schedule-date"
                type="date"
                required
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className={`w-full min-h-[48px] px-4 py-3 rounded-2xl border font-bold text-sm tabular-nums focus:outline-none focus:ring-2 transition ${
                  conflictingRounds.length > 0
                    ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-400 dark:border-amber-600 text-amber-900 dark:text-amber-100 focus:ring-amber-400/30'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:border-emerald-500 focus:ring-emerald-500/20'
                }`}
              />
            </div>

            {/* Conflict Warning & Resolution Actions */}
            {conflictingRounds.length > 0 && (
              <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300/80 dark:border-amber-700/60 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="text-xs leading-relaxed text-amber-900 dark:text-amber-100">
                    <p className="font-extrabold">
                      {conflictingRounds.map(r => r.label).join(', ')}{' '}
                      {conflictingRounds.length === 1 ? 'is' : 'are'} already scheduled on{' '}
                      {formatReadableDate(selectedDate)}.
                    </p>
                    <p className="text-amber-800/85 dark:text-amber-200/85 mt-0.5">
                      Two rounds cannot be placed on the same date. Would you like to change the date
                      {canSwapWithConflict
                        ? ` or swap dates with ${singleConflict?.label}`
                        : singleConflict && singleConflict.scheduledMatches.length > 0
                        ? ` or edit ${singleConflict.label}'s date first`
                        : ''}
                      ?
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {nextAvailableDate && (
                    <button
                      type="button"
                      onClick={() => setSelectedDate(nextAvailableDate)}
                      className="flex-1 min-w-[140px] min-h-[40px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 text-[11px] font-black flex items-center justify-center gap-1.5 transition cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>Use {formatShortDate(nextAvailableDate)}</span>
                    </button>
                  )}

                  {canSwapWithConflict && singleConflict && (
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={handleSwapDates}
                      className="flex-1 min-w-[150px] min-h-[40px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-black flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-50"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                      <span>Swap with {singleConflict.label}</span>
                    </button>
                  )}

                  {singleConflict && singleConflict.scheduledMatches.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleSelectRound(singleConflict)}
                      className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-black hover:opacity-90 transition cursor-pointer"
                    >
                      Edit {singleConflict.label}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => dateInputRef.current?.showPicker?.() ?? dateInputRef.current?.focus()}
                    className="min-h-[40px] px-3 py-2 rounded-xl text-[11px] font-bold text-amber-800 dark:text-amber-300 hover:underline cursor-pointer"
                  >
                    Pick another date
                  </button>
                </div>
              </div>
            )}

            {/* Overview of all round dates so conflicts are obvious at a glance */}
            {roundSummaries.length > 1 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Planned Round Dates
                </p>
                <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30">
                  {roundSummaries.map(r => {
                    const isCurrent = r.key === activeRoundKey;
                    const isConflicting =
                      !isCurrent && Boolean(selectedDate) && r.dateKeys.includes(selectedDate);
                    const dateLabel =
                      r.dateKeys.length === 0
                        ? 'No date'
                        : r.dateKeys.length === 1
                        ? formatShortDate(r.dateKeys[0])
                        : `${formatShortDate(r.dateKeys[0])} – ${formatShortDate(
                            r.dateKeys[r.dateKeys.length - 1]
                          )}`;

                    return (
                      <div
                        key={r.key}
                        onClick={() => r.scheduledMatches.length > 0 && handleSelectRound(r)}
                        className={`px-3 py-2 flex items-center justify-between gap-2 text-xs transition ${
                          r.scheduledMatches.length > 0 ? 'cursor-pointer' : 'opacity-65'
                        } ${
                          isConflicting
                            ? 'bg-amber-50 dark:bg-amber-950/35'
                            : isCurrent
                            ? 'bg-emerald-50/70 dark:bg-emerald-950/25'
                            : 'hover:bg-white dark:hover:bg-slate-900/60'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isConflicting
                                ? 'bg-amber-500'
                                : isCurrent
                                ? 'bg-emerald-500'
                                : r.scheduledMatches.length === 0
                                ? 'bg-slate-300 dark:bg-slate-600'
                                : 'bg-blue-500/70'
                            }`}
                          />
                          <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                            {r.label}
                          </span>
                          {r.scheduledMatches.length === 0 && (
                            <span className="text-[9.5px] font-bold uppercase text-slate-400">
                              Done
                            </span>
                          )}
                        </div>
                        <span
                          className={`font-bold tabular-nums whitespace-nowrap ${
                            isConflicting
                              ? 'text-amber-700 dark:text-amber-300'
                              : isCurrent
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {dateLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[46px] px-4 py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs uppercase tracking-wider hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  isSaving ||
                  !selectedDate ||
                  !activeRound ||
                  activeRound.scheduledMatches.length === 0 ||
                  conflictingRounds.length > 0 ||
                  isUnchanged
                }
                className="flex-[1.4] min-h-[46px] px-4 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-black text-xs uppercase tracking-wider shadow-md shadow-emerald-500/20 flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:shadow-none"
              >
                <Check className="w-4 h-4" />
                <span>
                  {isSaving
                    ? 'Saving...'
                    : conflictingRounds.length > 0
                    ? 'Date Taken'
                    : 'Save Date'}
                </span>
              </button>
            </div>
          </form>
        )}
      </motion.div>
    </div>
  );
};
