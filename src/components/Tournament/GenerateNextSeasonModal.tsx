import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { User as FirebaseUser } from 'firebase/auth';
import {
  X,
  Check,
  Plus,
  Trash2,
  Trophy,
  Users,
  Calendar,
  Sparkles,
  Globe,
  Lock,
  Coins,
  GitFork
} from 'lucide-react';
import { db, OperationType, handleFirestoreError } from '../../lib/firebase';
import { Tournament, Team, Match } from '../../types';
import { DEFAULT_EMBLEMS, renderTeamLogo } from '../../utils/avatarUtils';
import { fileToLogoDataUrl } from '../../utils/image';
import { slugifyTournamentName } from '../../utils/football';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

interface NewSeasonDraftTeam {
  tempId: string;
  name: string;
  shortName: string;
  teamNumber?: string;
  logoURL: string;
}

interface GenerateNextSeasonModalProps {
  tournament: Tournament;
  teams: Team[];
  matches: Match[];
  user: FirebaseUser;
  onClose: () => void;
  onCreated: (newTournament: Tournament) => void;
  onError: (err: any) => void;
  notify: (msg: string) => void;
}

const cleanObj = (obj: Record<string, any>) => {
  const next: Record<string, any> = { ...obj };
  Object.keys(next).forEach((k) => {
    if (next[k] === undefined) delete next[k];
  });
  return next;
};

export const GenerateNextSeasonModal: React.FC<GenerateNextSeasonModalProps> = ({
  tournament,
  teams,
  matches,
  user,
  onClose,
  onCreated,
  onError,
  notify,
}) => {
  useBodyScrollLock(true);

  const currentSeasonNumber = tournament.seasonNumber || 1;
  const nextSeasonNumber = currentSeasonNumber + 1;
  const suggestYear = (prev?: string) => {
    if (prev && /^\d{4}$/.test(prev.trim())) {
      return String(Number(prev.trim()) + 1);
    }
    return new Date().getFullYear().toString();
  };

  const [name, setName] = useState(tournament.name);
  const [seasonNumber, setSeasonNumber] = useState(nextSeasonNumber);
  const [seasonYear, setSeasonYear] = useState(() => suggestYear(tournament.seasonYear));
  const [isPublic, setIsPublic] = useState(tournament.isPublic !== false);
  const [carryOverRosters, setCarryOverRosters] = useState(true);

  // Editable Format & Playoff configuration for the new season
  const [formatType, setFormatType] = useState<Tournament['type']>(tournament.type);
  const [numberOfGroups, setNumberOfGroups] = useState<number>(
    tournament.type === 'league_playoff' ? (tournament.numberOfGroups || 2) : 2
  );
  const [advancingPerGroup, setAdvancingPerGroup] = useState<number>(
    tournament.advancingPerGroup ?? (tournament.type === 'league_playoff' ? 2 : 0)
  );
  const [advancementType, setAdvancementType] = useState<'standard' | 'qualifier' | 'ladder'>(
    tournament.advancementType || 'standard'
  );
  const [homeAwayGroup, setHomeAwayGroup] = useState<boolean>(Boolean(tournament.homeAwayGroup));
  const [homeAwayKnockout, setHomeAwayKnockout] = useState<boolean>(Boolean(tournament.homeAwayKnockout));
  const [hasLosersFinal, setHasLosersFinal] = useState<boolean>(Boolean(tournament.hasLosersFinal));
  const [chatEnabled, setChatEnabled] = useState<boolean>(tournament.chatEnabled !== false);

  // Pre-select all teams from current season so host can remove unwanted teams cleanly
  const [selectedTeamIds, setSelectedTeamIds] = useState<Set<string>>(
    () => new Set(teams.map((t) => t.id))
  );
  const [newTeams, setNewTeams] = useState<NewSeasonDraftTeam[]>([]);
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamShort, setNewTeamShort] = useState('');
  const [newTeamNumber, setNewTeamNumber] = useState('');
  const [newTeamEmblem, setNewTeamEmblem] = useState('');
  const [newTeamUploadLogo, setNewTeamUploadLogo] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isEfootball = tournament.category === 'efootball' || tournament.isEfootball;
  const [entryFee, setEntryFee] = useState(tournament.entryFee || '');
  const [prizeMoney, setPrizeMoney] = useState(tournament.prizeMoney || '');

  const toggleExistingTeam = (teamId: string) => {
    setSelectedTeamIds((prev) => {
      const next = new Set(prev);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      return next;
    });
  };

  const handleAddNewDraftTeam = () => {
    const trimmed = newTeamName.trim();
    if (!trimmed) {
      notify('Enter a team name first.');
      return;
    }
    const shortName = newTeamShort.trim()
      ? newTeamShort.trim().toUpperCase().slice(0, 3)
      : trimmed.slice(0, 3).toUpperCase();
    const logoURL = newTeamUploadLogo || newTeamEmblem || '';
    const teamNumber = newTeamNumber.trim().slice(0, 30);

    setNewTeams((prev) => [
      ...prev,
      {
        tempId: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: trimmed,
        shortName,
        ...(teamNumber ? { teamNumber } : {}),
        logoURL,
      },
    ]);
    setNewTeamName('');
    setNewTeamShort('');
    setNewTeamNumber('');
    setNewTeamEmblem('');
    setNewTeamUploadLogo('');
  };

  const computeCurrentChampionSummary = () => {
    const finalMatch = matches.find((m) => m.round === 'Final' && m.status === 'finished');
    if (finalMatch) {
      const aWon =
        finalMatch.scoreA > finalMatch.scoreB ||
        (finalMatch.scoreA === finalMatch.scoreB &&
          (finalMatch.pensA || 0) > (finalMatch.pensB || 0));
      const champId = aWon ? finalMatch.teamAId : finalMatch.teamBId;
      const runnerId = aWon ? finalMatch.teamBId : finalMatch.teamAId;
      const champ = teams.find((t) => t.id === champId);
      const runner = teams.find((t) => t.id === runnerId);
      return {
        championTeamId: champ?.id,
        championTeamName: champ?.name,
        championLogoURL: champ?.logoURL,
        runnerUpTeamName: runner?.name,
      };
    }

    if (tournament.type === 'league' && teams.length > 0) {
      const standings = teams
        .map((t) => {
          const ms = matches.filter(
            (m) =>
              m.status === 'finished' &&
              m.group !== 'Playoffs' &&
              (m.teamAId === t.id || m.teamBId === t.id)
          );
          let w = 0,
            d = 0,
            gf = 0,
            ga = 0;
          ms.forEach((m) => {
            const isA = m.teamAId === t.id;
            const s = isA ? m.scoreA || 0 : m.scoreB || 0;
            const o = isA ? m.scoreB || 0 : m.scoreA || 0;
            gf += s;
            ga += o;
            if (s > o) w++;
            else if (s === o) d++;
          });
          return { team: t, points: w * 3 + d, gd: gf - ga, gf };
        })
        .sort((a, b) => b.points - a.points || b.gd - a.gd || b.gf - a.gf);

      return {
        championTeamId: standings[0]?.team.id,
        championTeamName: standings[0]?.team.name,
        championLogoURL: standings[0]?.team.logoURL,
        runnerUpTeamName: standings[1]?.team.name,
      };
    }

    return {};
  };

  const totalSelectedCount = selectedTeamIds.size + newTeams.length;
  const canUseTop8 = totalSelectedCount > 8;
  const canUseTop12 = totalSelectedCount >= 12;

  // Keep Top 8 / Top 12 cutoffs valid if total selected teams drops
  useEffect(() => {
    if (!canUseTop12 && advancingPerGroup === 12) {
      setAdvancingPerGroup(canUseTop8 ? 8 : 4);
      setAdvancementType('standard');
    } else if (!canUseTop8 && advancingPerGroup === 8) {
      setAdvancingPerGroup(4);
      setAdvancementType('standard');
    }
  }, [canUseTop8, canUseTop12, advancingPerGroup]);

  const handleFormatChange = (nextType: Tournament['type']) => {
    setFormatType(nextType);
    if (nextType === 'league') {
      if (advancingPerGroup === 1) setAdvancingPerGroup(2);
    } else if (nextType === 'league_playoff') {
      if (numberOfGroups === 1) {
        const allowed = [
          2, 3, 4, 6,
          ...(canUseTop8 ? [8] : []),
          ...(canUseTop12 ? [12] : []),
        ];
        if (!allowed.includes(advancingPerGroup)) setAdvancingPerGroup(2);
      } else if (![1, 2, 4].includes(advancingPerGroup)) {
        setAdvancingPerGroup(2);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const trimmedName = name.trim().slice(0, 100);
    if (!trimmedName) return onError('Competition name is required.');

    setIsSubmitting(true);
    try {
      const seriesId = tournament.seriesId || tournament.id;
      const champSummary = computeCurrentChampionSummary();

      // 1. Ensure current season has seriesId and archived winner summary
      await updateDoc(
        doc(db, 'tournaments', tournament.id),
        cleanObj({
          seriesId,
          seasonNumber: currentSeasonNumber,
          seasonYear: tournament.seasonYear || new Date().getFullYear().toString(),
          teamsCount: teams.length,
          matchesCount: matches.length,
          ...champSummary,
          updatedAt: serverTimestamp(),
        })
      );

      // 2. Create the new Season tournament document
      const now = new Date();
      const effectiveGroups = formatType === 'league_playoff' ? numberOfGroups : 1;
      const effectiveAdvancing =
        formatType === 'league_playoff' || (formatType === 'league' && advancingPerGroup > 0)
          ? advancingPerGroup
          : null;
      const effectiveAdvancementType =
        effectiveAdvancing === 8 && advancementType === 'ladder' && (formatType === 'league' || effectiveGroups === 1)
          ? 'ladder'
          : effectiveAdvancing === 3 && (formatType === 'league' || effectiveGroups === 1)
            ? 'qualifier'
            : 'standard';

      const newTournamentPayload = cleanObj({
        name: trimmedName,
        slug: slugifyTournamentName(trimmedName),
        description: tournament.description || '',
        type: formatType,
        category: tournament.category || (isEfootball ? 'efootball' : 'football'),
        isEfootball: Boolean(isEfootball),
        numberOfGroups: effectiveGroups,
        advancingPerGroup: effectiveAdvancing,
        advancementType: effectiveAdvancementType,
        maxTeams: Math.max(tournament.maxTeams || 12, totalSelectedCount, 2),
        matchesPerDay: tournament.matchesPerDay || Math.max(1, Math.floor(Math.max(totalSelectedCount, 2) / 2)),
        startTime: tournament.startTime || '10:00',
        matchDuration: tournament.matchDuration ?? null,
        homeAwayGroup: formatType === 'league' || formatType === 'league_playoff' ? homeAwayGroup : false,
        homeAwayKnockout: (formatType === 'knockout' || formatType === 'league_playoff' || (formatType === 'league' && advancingPerGroup > 0)) ? homeAwayKnockout : false,
        hasLosersFinal: (formatType === 'knockout' || formatType === 'league_playoff' || (formatType === 'league' && advancingPerGroup > 0)) ? hasLosersFinal : false,
        chatEnabled,
        creatorId: user.uid,
        editors: tournament.editors || [],
        editorMembers: tournament.editorMembers || [],
        status: 'upcoming',
        isPublic,
        seriesId,
        previousSeasonId: tournament.id,
        seasonNumber: Math.max(1, Number(seasonNumber) || nextSeasonNumber),
        seasonYear: seasonYear.trim() || new Date().getFullYear().toString(),
        ...(isEfootball && entryFee.trim() ? { entryFee: entryFee.trim() } : {}),
        ...(isEfootball && prizeMoney.trim() ? { prizeMoney: prizeMoney.trim() } : {}),
        createdAt: now,
      });

      const newTourneyRef = await addDoc(collection(db, 'tournaments'), newTournamentPayload);

      // 3. Copy kept teams (and rosters if enabled) into the new Season
      const keptTeams = teams.filter((t) => selectedTeamIds.has(t.id));
      for (const oldTeam of keptTeams) {
        const newTeamRef = await addDoc(
          collection(db, `tournaments/${newTourneyRef.id}/teams`),
          cleanObj({
            name: oldTeam.name,
            shortName: oldTeam.shortName || oldTeam.name.slice(0, 3).toUpperCase(),
            logoURL: oldTeam.logoURL || '',
            teamNumber: oldTeam.teamNumber,
            captainId: oldTeam.captainId,
            creatorId: oldTeam.creatorId || user.uid,
            tournamentId: newTourneyRef.id,
            createdAt: serverTimestamp(),
          })
        );

        if (carryOverRosters && !isEfootball) {
          const playersSnap = await getDocs(
            collection(db, `tournaments/${tournament.id}/teams/${oldTeam.id}/players`)
          );
          for (const pDoc of playersSnap.docs) {
            const pData = pDoc.data();
            await addDoc(
              collection(db, `tournaments/${newTourneyRef.id}/teams/${newTeamRef.id}/players`),
              cleanObj({
                name: pData.name,
                number: pData.number,
                position: pData.position,
                userId: pData.userId,
                photoURL: pData.photoURL,
                bio: pData.bio,
                preferredFoot: pData.preferredFoot,
                age: pData.age,
                teamId: newTeamRef.id,
                tournamentId: newTourneyRef.id,
                goals: 0,
                assists: 0,
                matchesPlayed: 0,
                yellowCards: 0,
                redCards: 0,
                saves: 0,
              })
            );
          }
        }
      }

      // 4. Add brand-new teams entered in the modal
      for (const draft of newTeams) {
        await addDoc(
          collection(db, `tournaments/${newTourneyRef.id}/teams`),
          cleanObj({
            name: draft.name,
            shortName: draft.shortName,
            logoURL: draft.logoURL || '',
            teamNumber: draft.teamNumber,
            tournamentId: newTourneyRef.id,
            creatorId: user.uid,
            createdAt: serverTimestamp(),
          })
        );
      }

      const createdTournament: Tournament = {
        id: newTourneyRef.id,
        ...newTournamentPayload,
        createdAt: now.toISOString(),
      } as Tournament;

      notify(`Season ${createdTournament.seasonNumber} created with ${totalSelectedCount} teams!`);
      onCreated(createdTournament);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'tournaments');
      onError(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
      className="fixed inset-0 z-[200] flex items-center justify-center p-4"
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="absolute inset-0 bg-slate-900/75 backdrop-blur-sm"
      />
      <motion.div
        initial={{ scale: 0.94, opacity: 0, y: 12 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.94, opacity: 0, y: 12 }}
        onClick={(e) => e.stopPropagation()}
        className="relative bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full max-w-2xl rounded-3xl p-5 sm:p-7 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5"
      >
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          className="absolute right-5 top-5 p-2 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3 pr-8">
          <div className="w-11 h-11 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-500 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-black tracking-tight text-slate-900 dark:text-white">
              Generate Season {seasonNumber}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Carry forward your competition, pick returning teams, remove old teams, and add new challengers.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Season Details */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 space-y-3.5">
            <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-slate-400">
              <Calendar className="w-3.5 h-3.5 text-emerald-500" />
              <span>Season Details</span>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Competition Name
              </label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-bold text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Season #
                </label>
                <input
                  type="number"
                  min={1}
                  max={999}
                  required
                  value={seasonNumber}
                  onChange={(e) => setSeasonNumber(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-bold text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Season Year
                </label>
                <input
                  type="text"
                  maxLength={15}
                  required
                  value={seasonYear}
                  onChange={(e) => setSeasonYear(e.target.value)}
                  placeholder="2026"
                  className="w-full bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-bold text-sm"
                />
              </div>
              <div className="space-y-1 col-span-2 sm:col-span-1">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Visibility
                </label>
                <button
                  type="button"
                  onClick={() => setIsPublic((p) => !p)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold flex items-center justify-center gap-1.5 text-slate-700 dark:text-slate-200 hover:border-emerald-500 transition cursor-pointer"
                >
                  {isPublic ? (
                    <>
                      <Globe className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Public</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5 text-amber-500" />
                      <span>Link Only</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {isEfootball && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-400 flex items-center gap-1">
                    <Coins className="w-3 h-3" />
                    Entry Fee (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={entryFee}
                    onChange={(e) => setEntryFee(e.target.value)}
                    placeholder="e.g. Free or ₹50"
                    className="w-full bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-bold text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                    <Trophy className="w-3 h-3" />
                    Prize Money (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={prizeMoney}
                    onChange={(e) => setPrizeMoney(e.target.value)}
                    placeholder="e.g. ₹2,000"
                    className="w-full bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-bold text-xs"
                  />
                </div>
              </div>
            )}

            {!isEfootball && (
              <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={carryOverRosters}
                  onChange={(e) => setCarryOverRosters(e.target.checked)}
                  className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                />
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Carry over player rosters for returning teams (stats reset to 0 for the new season)
                </span>
              </label>
            )}
          </div>

          {/* Format & Playoff Options */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-slate-400">
                <GitFork className="w-3.5 h-3.5 text-emerald-500" />
                <span>Format & Playoffs</span>
              </div>
              <span className="text-[10px] font-bold text-slate-400">
                {totalSelectedCount} {totalSelectedCount === 1 ? 'team' : 'teams'} selected
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Tournament Format
              </label>
              <div className="flex bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => handleFormatChange('league')}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
                    formatType === 'league'
                      ? 'bg-emerald-500 text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  League
                </button>
                <button
                  type="button"
                  onClick={() => handleFormatChange('knockout')}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
                    formatType === 'knockout'
                      ? 'bg-emerald-500 text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Knockout
                </button>
                <button
                  type="button"
                  onClick={() => handleFormatChange('league_playoff')}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
                    formatType === 'league_playoff'
                      ? 'bg-emerald-500 text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Mixed
                </button>
              </div>
            </div>

            {formatType === 'league' && (
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Playoff Teams / Qualification Cutoff
                  </label>
                  <select
                    value={advancingPerGroup === 8 && advancementType === 'ladder' ? '8_ladder' : String(advancingPerGroup)}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '8_ladder') {
                        setAdvancingPerGroup(8);
                        setAdvancementType('ladder');
                      } else {
                        const num = Number(raw);
                        setAdvancingPerGroup(num);
                        setAdvancementType(num === 3 ? 'qualifier' : 'standard');
                      }
                    }}
                    className="w-full bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-bold text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/30 cursor-pointer"
                  >
                    <option value="0">None (Pure League Table)</option>
                    <option value="2">Top 2 Teams (Grand Final)</option>
                    <option value="3">Top 3 Teams (1st to Final, 2nd vs 3rd Qualifier)</option>
                    <option value="4">Top 4 Teams (Semi-finals)</option>
                    <option value="6">Top 6 Teams (Top 2 to Semis, 3rd–6th to Playoffs)</option>
                    {canUseTop8 && (
                      <>
                        <option value="8">Top 8 Teams (Seeded Quarter-finals)</option>
                        <option value="8_ladder">Top 8 Ladder (1–2 Semis, 3–4 QFs, 5–8 Play-in)</option>
                      </>
                    )}
                    {canUseTop12 && (
                      <option value="12">Top 12 Teams (Top 4 Direct QFs, 5th–12th Play-in)</option>
                    )}
                  </select>
                </div>

                {advancingPerGroup === 12 && (
                  <p className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 border border-blue-500/20 px-3 py-2 rounded-xl">
                    1st–4th advance direct to Quarter-finals. 5th vs 12th, 6th vs 11th, 7th vs 10th &amp; 8th vs 9th play in the Play-in round.
                  </p>
                )}
                {advancingPerGroup === 8 && advancementType === 'ladder' && (
                  <p className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 border border-blue-500/20 px-3 py-2 rounded-xl">
                    1st &amp; 2nd go straight to Semi-finals. 3rd &amp; 4th go straight to Quarter-finals. 5th vs 8th &amp; 6th vs 7th play in the Play-in round.
                  </p>
                )}
                {advancingPerGroup === 8 && advancementType !== 'ladder' && (
                  <p className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-3 py-2 rounded-xl">
                    Top 8 teams advance to seeded Quarter-finals (1st vs 8th, 4th vs 5th, 2nd vs 7th, 3rd vs 6th).
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={homeAwayGroup}
                      onChange={(e) => setHomeAwayGroup(e.target.checked)}
                      className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Home &amp; Away (League)
                    </span>
                  </label>
                  {advancingPerGroup > 0 && (
                    <>
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={homeAwayKnockout}
                          onChange={(e) => setHomeAwayKnockout(e.target.checked)}
                          className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                        />
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                          Home &amp; Away (Playoffs)
                        </span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={hasLosersFinal}
                          onChange={(e) => setHasLosersFinal(e.target.checked)}
                          className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                        />
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                          3rd Place Match
                        </span>
                      </label>
                    </>
                  )}
                </div>
              </div>
            )}

            {formatType === 'league_playoff' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Number of Groups
                    </label>
                    <select
                      value={numberOfGroups}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setNumberOfGroups(val);
                        if (val !== 1) {
                          setAdvancementType('standard');
                          if (![1, 2, 4].includes(advancingPerGroup)) setAdvancingPerGroup(2);
                        } else {
                          const allowed = [
                            2, 3, 4, 6,
                            ...(canUseTop8 ? [8] : []),
                            ...(canUseTop12 ? [12] : []),
                          ];
                          if (!allowed.includes(advancingPerGroup)) setAdvancingPerGroup(2);
                        }
                      }}
                      className="w-full bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-bold text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/30 cursor-pointer"
                    >
                      {[1, 2, 4, 8].map((n) => (
                        <option key={n} value={n}>
                          {n} {n === 1 ? 'Group (Single)' : 'Groups'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Playoff Teams
                    </label>
                    <select
                      value={numberOfGroups === 1 && advancingPerGroup === 8 && advancementType === 'ladder' ? '8_ladder' : String(advancingPerGroup)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === '8_ladder') {
                          setAdvancingPerGroup(8);
                          setAdvancementType('ladder');
                        } else {
                          const num = Number(raw);
                          setAdvancingPerGroup(num);
                          setAdvancementType(numberOfGroups === 1 && num === 3 ? 'qualifier' : 'standard');
                        }
                      }}
                      className="w-full bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-bold text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/30 cursor-pointer"
                    >
                      {numberOfGroups === 1 ? (
                        <>
                          <option value="2">Top 2 Teams (Grand Final)</option>
                          <option value="3">Top 3 Teams (Qualifier)</option>
                          <option value="4">Top 4 Teams (Semi-finals)</option>
                          <option value="6">Top 6 Teams (Top 2 Bye)</option>
                          {canUseTop8 && (
                            <>
                              <option value="8">Top 8 Teams (Seeded Quarter-finals)</option>
                              <option value="8_ladder">Top 8 Ladder (1–2 Semis, 3–4 QFs, 5–8 Play-in)</option>
                            </>
                          )}
                          {canUseTop12 && (
                            <option value="12">Top 12 Teams (Top 4 Direct QFs, 5th–12th Play-in)</option>
                          )}
                        </>
                      ) : (
                        [1, 2, 4].map((n) => (
                          <option key={n} value={String(n)}>
                            Top {n} per Group
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>

                {numberOfGroups === 1 && advancingPerGroup === 12 && (
                  <p className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 border border-blue-500/20 px-3 py-2 rounded-xl">
                    1st–4th advance direct to Quarter-finals. 5th vs 12th, 6th vs 11th, 7th vs 10th &amp; 8th vs 9th play in the Play-in round.
                  </p>
                )}
                {numberOfGroups === 1 && advancingPerGroup === 8 && advancementType === 'ladder' && (
                  <p className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 border border-blue-500/20 px-3 py-2 rounded-xl">
                    1st &amp; 2nd go straight to Semi-finals. 3rd &amp; 4th go straight to Quarter-finals. 5th vs 8th &amp; 6th vs 7th play in the Play-in round.
                  </p>
                )}
                {numberOfGroups === 1 && advancingPerGroup === 8 && advancementType !== 'ladder' && (
                  <p className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-3 py-2 rounded-xl">
                    Top 8 teams advance to seeded Quarter-finals (1st vs 8th, 4th vs 5th, 2nd vs 7th, 3rd vs 6th).
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={homeAwayGroup}
                      onChange={(e) => setHomeAwayGroup(e.target.checked)}
                      className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Home &amp; Away (Groups)
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={homeAwayKnockout}
                      onChange={(e) => setHomeAwayKnockout(e.target.checked)}
                      className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Home &amp; Away (Playoffs)
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={hasLosersFinal}
                      onChange={(e) => setHasLosersFinal(e.target.checked)}
                      className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      3rd Place Match
                    </span>
                  </label>
                </div>
              </div>
            )}

            {formatType === 'knockout' && (
              <div className="flex flex-wrap items-center gap-4 pt-0.5">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={homeAwayKnockout}
                    onChange={(e) => setHomeAwayKnockout(e.target.checked)}
                    className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                  />
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Home & Away (Two-legged)
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={hasLosersFinal}
                    onChange={(e) => setHasLosersFinal(e.target.checked)}
                    className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                  />
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Include 3rd Place Match
                  </span>
                </label>
              </div>
            )}
            <label className="flex items-center gap-2 cursor-pointer select-none pt-1">
              <input
                type="checkbox"
                checked={chatEnabled}
                onChange={(e) => setChatEnabled(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
              />
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Enable Opponent Team Chat
              </span>
            </label>
          </div>

          {/* Returning Teams Selector */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-500" />
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200">
                  Select Returning Teams ({selectedTeamIds.size}/{teams.length})
                </h3>
              </div>
              {teams.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedTeamIds(new Set(teams.map((t) => t.id)))}
                    className="text-[10px] font-black uppercase text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Select All
                  </button>
                  <span className="text-slate-300 dark:text-slate-700">|</span>
                  <button
                    type="button"
                    onClick={() => setSelectedTeamIds(new Set())}
                    className="text-[10px] font-black uppercase text-rose-500 hover:underline cursor-pointer"
                  >
                    Remove All
                  </button>
                </div>
              )}
            </div>

            {teams.length === 0 ? (
              <p className="text-xs text-slate-400 italic py-2">No teams from the previous season.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-1">
                {teams.map((t) => {
                  const isKept = selectedTeamIds.has(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => toggleExistingTeam(t.id)}
                      className={`p-2.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2.5 cursor-pointer ${
                        isKept
                          ? 'bg-emerald-500/10 border-emerald-500/50 text-slate-900 dark:text-white'
                          : 'bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 text-slate-400 opacity-60 hover:opacity-90'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 shrink-0 flex items-center justify-center">
                          {renderTeamLogo(t.logoURL, t.name, 'w-7 h-7')}
                        </div>
                        <div className="min-w-0">
                          <span className="text-xs font-bold block truncate">{t.name}</span>
                          <span className="text-[9px] uppercase font-bold tracking-wider text-slate-400">
                            {isKept ? 'Included' : 'Removed'}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                          isKept
                            ? 'bg-emerald-500 border-emerald-500 text-white'
                            : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {isKept && <Check className="w-3 h-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Add New Teams */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-emerald-500" />
                Add New Teams ({newTeams.length})
              </span>
            </div>

            <div className="grid grid-cols-12 gap-2 items-center">
              <input
                type="text"
                value={newTeamName}
                onChange={(e) => setNewTeamName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddNewDraftTeam();
                  }
                }}
                placeholder="New team name"
                className="col-span-6 sm:col-span-7 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold"
              />
              <input
                type="text"
                maxLength={3}
                value={newTeamShort}
                onChange={(e) => setNewTeamShort(e.target.value.toUpperCase())}
                placeholder="ABC"
                className="col-span-3 sm:col-span-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-2 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-mono font-black text-center uppercase"
              />
              <button
                type="button"
                onClick={handleAddNewDraftTeam}
                className="col-span-3 py-2 px-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1 cursor-pointer transition active:scale-95"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
            {isEfootball && (
              <input
                type="text"
                maxLength={30}
                value={newTeamNumber}
                onChange={(e) => setNewTeamNumber(e.target.value)}
                placeholder="Team / WhatsApp number (optional, e.g. +91 98765 43210 or #07)"
                className="w-full bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold"
              />
            )}

            {/* Optional quick emblem / logo upload for the new team */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
              <label className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 text-[10px] font-bold text-slate-500 hover:border-emerald-500 cursor-pointer shrink-0">
                {newTeamUploadLogo ? 'Image Ready' : 'Upload Logo'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      const url = await fileToLogoDataUrl(f);
                      setNewTeamUploadLogo(url);
                      setNewTeamEmblem('');
                    } catch (err) {
                      onError(err);
                    }
                  }}
                />
              </label>
              {DEFAULT_EMBLEMS.slice(0, 6).map((emb) => {
                const Icon = emb.icon;
                const isSel = newTeamEmblem === emb.id;
                return (
                  <button
                    key={emb.id}
                    type="button"
                    onClick={() => {
                      setNewTeamEmblem(isSel ? '' : emb.id);
                      setNewTeamUploadLogo('');
                    }}
                    className={`w-7 h-7 rounded-lg bg-gradient-to-br ${emb.gradientClass} flex items-center justify-center shrink-0 cursor-pointer ${
                      isSel ? 'ring-2 ring-emerald-500 scale-105' : 'opacity-75 hover:opacity-100'
                    }`}
                    title={emb.name}
                  >
                    <Icon className="w-3.5 h-3.5 text-white" />
                  </button>
                );
              })}
            </div>

            {newTeams.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {newTeams.map((dt) => (
                  <div
                    key={dt.tempId}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-500/40 text-xs font-bold text-slate-800 dark:text-slate-100 shadow-2xs"
                  >
                    {renderTeamLogo(dt.logoURL, dt.name, 'w-5 h-5')}
                    <span>{dt.name}</span>
                    {dt.teamNumber && (
                      <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        {dt.teamNumber}
                      </span>
                    )}
                    <span className="text-[9px] font-mono text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-1 rounded">
                      NEW
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setNewTeams((prev) => prev.filter((item) => item.tempId !== dt.tempId))
                      }
                      className="text-slate-400 hover:text-rose-500 transition cursor-pointer"
                      title="Remove new team"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Footer Submit */}
          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              Total teams for Season {seasonNumber}:{' '}
              <strong className="text-emerald-600 dark:text-emerald-400">{totalSelectedCount}</strong>
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black uppercase tracking-wider shadow-lg shadow-emerald-500/20 flex items-center gap-1.5 cursor-pointer active:scale-95 transition disabled:opacity-50"
              >
                <Trophy className="w-3.5 h-3.5" />
                <span>{isSubmitting ? 'Creating Season...' : `Create Season ${seasonNumber}`}</span>
              </button>
            </div>
          </div>
        </form>
      </motion.div>
    </div>
  );
};
