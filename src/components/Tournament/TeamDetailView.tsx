import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  collection, 
  query, 
  onSnapshot, 
  addDoc, 
  updateDoc,
  deleteDoc,
  deleteField,
  serverTimestamp,
  doc 
} from 'firebase/firestore';
import { 
  Users, 
  Plus, 
  X, 
  Star,
  Settings,
  Shield,
  Zap,
  Trash2,
  Activity,
  Trophy,
  Calendar,
  TrendingUp,
  Award,
  Sparkles,
  Target,
  Check,
  ArrowLeftRight,
  Phone,
  Copy,
  ExternalLink,
  MessageSquare,
  Edit3,
  Link as LinkIcon
} from 'lucide-react';
import { db, OperationType, handleFirestoreError } from '../../lib/firebase';
import { getRoundSortOrder, sortPlayersByPosition, getPossibleTeamsForMatchSlot, formatPossibleOpponentsLabel } from '../../utils/football';
import { DEFAULT_AVATARS, DEFAULT_EMBLEMS, renderTeamLogo, renderPlayerAvatar } from '../../utils/avatarUtils';
import { fileToLogoDataUrl } from '../../utils/image';
import { Tournament, Team, Player, Match, MatchEvent } from '../../types';
import { PointTableModule } from './PointTableModule';
import { TeamFormChart } from './TeamFormChart';
import { TeamHeadToHeadView } from './TeamHeadToHeadView';
import { formatWhatsAppPhoneHref } from './OpponentChatPanel';

interface TeamDetailViewProps {
  tournament: Tournament;
  team: Team;
  onBack: () => void;
  isCreator: boolean;
  onSelectPlayer?: (player: Player) => void;
  matches: Match[];
  events: MatchEvent[];
  teams: Team[];
  user: any;
  notify: (msg: string) => void;
  onSelectTeam?: (team: Team) => void;
  onSelectMatch?: (match: Match) => void;
  onOpenOpponentChat?: (teamAId: string, teamBId: string) => void;
}

export const TeamDetailView: React.FC<TeamDetailViewProps> = ({ 
  tournament, 
  team, 
  onBack, 
  isCreator,
  onSelectPlayer,
  matches,
  events,
  teams,
  user,
  notify,
  onSelectTeam,
  onSelectMatch,
  onOpenOpponentChat,
}) => {
  const [players, setPlayers] = useState<Player[]>([]);
  const [showAddPlayer, setShowAddPlayer] = useState(false);
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null);
  const [selectedPlayerAvatarId, setSelectedPlayerAvatarId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'overview' | 'squad' | 'matches' | 'standings' | 'h2h'>('overview');
  const [showEditTeamModal, setShowEditTeamModal] = useState(false);
  const [editTeamName, setEditTeamName] = useState(team.name);
  const [editShortName, setEditShortName] = useState(team.shortName || '');
  const [editTeamNumber, setEditTeamNumber] = useState(team.teamNumber || '');
  const [editTeamEmblemId, setEditTeamEmblemId] = useState(team.logoURL || '');
  const [editTeamUploadLogo, setEditTeamUploadLogo] = useState('');
  const [isSavingTeam, setIsSavingTeam] = useState(false);
  const [copiedNumber, setCopiedNumber] = useState(false);
  const [copiedClaimLink, setCopiedClaimLink] = useState(false);
  const isEfootball = tournament.category === 'efootball' || tournament.isEfootball;
  const isTeamOwner = Boolean(user?.uid && (team.captainId === user.uid || (!isCreator && team.creatorId === user.uid)));
  const canEditTeam = isCreator || isTeamOwner;
  const myOwnedTeams = user?.uid
    ? teams.filter((t) => t.captainId === user.uid || (!isCreator && t.creatorId === user.uid))
    : [];
  const matchingOwnedTeam = myOwnedTeams.find(
    (myT) =>
      myT.id !== team.id &&
      matches.some(
        (m) =>
          (m.teamAId === myT.id && m.teamBId === team.id) ||
          (m.teamAId === team.id && m.teamBId === myT.id)
      )
  );
  const isViewingMyOwnTeam = myOwnedTeams.some((myT) => myT.id === team.id);

  useEffect(() => {
    if (tournament.type === 'knockout' && activeTab === 'standings') {
      setActiveTab('overview');
    }
  }, [tournament.type, activeTab]);

  useEffect(() => {
    const q = query(collection(db, `tournaments/${tournament.id}/teams/${team.id}/players`));
    return onSnapshot(q, (s) => {
      setPlayers(s.docs.map(d => ({ id: d.id, ...d.data() } as Player)));
    }, (err) => {
      handleFirestoreError(err, OperationType.GET, `players`);
    });
  }, [tournament.id, team.id]);

  const addPlayer = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const name = (form.elements.namedItem('player-name') as HTMLInputElement).value;
    const number = parseInt((form.elements.namedItem('player-number') as HTMLInputElement).value);
    const position = (form.elements.namedItem('player-position') as HTMLSelectElement).value;

    try {
      await addDoc(collection(db, `tournaments/${tournament.id}/teams/${team.id}/players`), {
        name,
        number,
        position,
        teamId: team.id,
        tournamentId: tournament.id,
        photoURL: selectedPlayerAvatarId,
        goals: 0,
        assists: 0,
        matchesPlayed: 0
      });
      setShowAddPlayer(false);
      notify(`${name} successfully registered to squad!`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `players`);
    }
  };

  const updatePlayer = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingPlayer) return;
    const form = e.currentTarget;
    const name = (form.elements.namedItem('player-name') as HTMLInputElement).value;
    const number = parseInt((form.elements.namedItem('player-number') as HTMLInputElement).value);
    const position = (form.elements.namedItem('player-position') as HTMLSelectElement).value;

    try {
      await updateDoc(doc(db, `tournaments/${tournament.id}/teams/${team.id}/players/${editingPlayer.id}`), {
        name,
        number,
        position,
        photoURL: selectedPlayerAvatarId
      });
      setEditingPlayer(null);
      notify('Player settings saved!');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `players`);
    }
  };

  // Standings calculation for highlight
  const getPointsTable = () => {
    return teams.map(t => {
      const ms = matches.filter(m => m.status === 'finished' && (m.teamAId === t.id || m.teamBId === t.id));
      let w = 0, d = 0, l = 0, gf = 0, ga = 0;
      ms.forEach(m => {
        const isA = m.teamAId === t.id;
        const s = isA ? (m.scoreA || 0) : (m.scoreB || 0);
        const o = isA ? (m.scoreB || 0) : (m.scoreA || 0);
        gf += s; ga += o;
        if (s > o) w++; else if (s < o) l++; else d++;
      });
      return { ...t, played: ms.length, won: w, drawn: d, lost: l, gf, ga, gd: gf - ga, points: (w * 3) + d };
    }).sort((a, b) => b.points - a.points || b.gd - a.gd || b.gf - a.gf);
  };

  const standings = getPointsTable();
  const currentRank = standings.findIndex(t => t.id === team.id) + 1;
  const currentPoints = standings.find(t => t.id === team.id)?.points || 0;
  const teamStats = standings.find(t => t.id === team.id);
  const winsCount = teamStats?.won || 0;
  const goalsFor = teamStats?.gf || 0;
  const goalDiff = teamStats?.gd || 0;

  // Filter team specific matches
  const teamMatches = matches.filter(m => m.teamAId === team.id || m.teamBId === team.id);
  const completedMatches = teamMatches
    .filter(m => m.status === 'finished')
    .sort((a, b) => {
      const orderA = getRoundSortOrder(a.round);
      const orderB = getRoundSortOrder(b.round);
      if (orderA !== orderB) return orderB - orderA; // Last completed match first
      const timeA = a.kickoff?.seconds || (a.createdAt?.seconds || 0);
      const timeB = b.kickoff?.seconds || (b.createdAt?.seconds || 0);
      return timeB - timeA;
    });
  const upcomingMatches = teamMatches
    .filter(m => m.status !== 'finished')
    .sort((a, b) => {
      const orderA = getRoundSortOrder(a.round);
      const orderB = getRoundSortOrder(b.round);
      if (orderA !== orderB) return orderA - orderB;
      return (a.kickoff?.seconds || 0) - (b.kickoff?.seconds || 0);
    });

  // Compute stats for overview achievements
  const totalGoalsScored = completedMatches.reduce((acc, m) => {
    const isA = m.teamAId === team.id;
    return acc + (isA ? (m.scoreA || 0) : (m.scoreB || 0));
  }, 0);

  const teamWins = completedMatches.filter(m => {
    const isA = m.teamAId === team.id;
    return isA ? (m.scoreA || 0) > (m.scoreB || 0) : (m.scoreB || 0) > (m.scoreA || 0);
  }).length;

  const teamLosses = completedMatches.filter(m => {
    const isA = m.teamAId === team.id;
    return isA ? (m.scoreA || 0) < (m.scoreB || 0) : (m.scoreB || 0) < (m.scoreA || 0);
  }).length;

  const hasInvincibles = completedMatches.length >= 3 && teamLosses === 0;

  // Check top goalscorer
  const teamScorers = players.map(p => {
    const goals = events.filter(e => e.type === 'goal' && e.playerId === p.id && e.goalType !== 'own_goal' && !e.isPenaltyShootout).length;
    return { name: p.name, goals };
  }).sort((a, b) => b.goals - a.goals);
  const topGoalScorer = teamScorers[0]?.goals > 0 ? teamScorers[0] : null;

  // Classify players for the tactical lineup grid
  const gks = players.filter(p => p.position === 'GK');
  const defs = players.filter(p => p.position === 'DEF');
  const mids = players.filter(p => p.position === 'MID');
  const fwds = players.filter(p => p.position === 'FWD');

  const openEditTeamModal = () => {
    setEditTeamName(team.name);
    setEditShortName(team.shortName || '');
    setEditTeamNumber(team.teamNumber || '');
    setEditTeamEmblemId(team.logoURL?.startsWith('emblem:') ? team.logoURL : '');
    setEditTeamUploadLogo('');
    setShowEditTeamModal(true);
  };

  const handleSaveTeamEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditTeam || isSavingTeam) return;
    setIsSavingTeam(true);
    try {
      const trimmedNumber = editTeamNumber.trim().slice(0, 30);
      if (isCreator) {
        const trimmedName = editTeamName.trim().slice(0, 60);
        if (!trimmedName) {
          setIsSavingTeam(false);
          return;
        }
        const trimmedShort = (editShortName.trim().toUpperCase() || trimmedName.slice(0, 3).toUpperCase()).slice(0, 3);
        const payload: Record<string, any> = {
          name: trimmedName,
          shortName: trimmedShort,
          teamNumber: trimmedNumber ? trimmedNumber : deleteField(),
          updatedAt: serverTimestamp(),
        };
        if (editTeamUploadLogo) {
          payload.logoURL = editTeamUploadLogo;
        } else if (editTeamEmblemId) {
          payload.logoURL = editTeamEmblemId;
        }
        await updateDoc(doc(db, `tournaments/${tournament.id}/teams`, team.id), payload);
      } else {
        await updateDoc(doc(db, `tournaments/${tournament.id}/teams`, team.id), {
          teamNumber: trimmedNumber ? trimmedNumber : deleteField(),
          updatedAt: serverTimestamp(),
        });
      }
      setShowEditTeamModal(false);
      notify('Team details updated!');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tournaments/${tournament.id}/teams/${team.id}`);
      notify('Could not update team details.');
    } finally {
      setIsSavingTeam(false);
    }
  };

  const handleCopyManagerClaimLink = async () => {
    if (!isCreator) return;
    try {
      let token = team.claimToken;
      if (!token) {
        token = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
        await updateDoc(doc(db, `tournaments/${tournament.id}/teams`, team.id), {
          claimToken: token,
          updatedAt: serverTimestamp(),
        });
      }
      const link = `${window.location.origin}/?t=${encodeURIComponent(tournament.id)}&claimTeam=${encodeURIComponent(team.id)}&claimKey=${encodeURIComponent(token)}`;
      await navigator.clipboard.writeText(link);
      setCopiedClaimLink(true);
      notify('Team Manager invite link copied! Share it so the player can manage their number & chats.');
      setTimeout(() => setCopiedClaimLink(false), 2500);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tournaments/${tournament.id}/teams/${team.id}`);
    }
  };

  const teamWaHref = formatWhatsAppPhoneHref(team.teamNumber);

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-4 pb-12">
      
      {/* Back Header navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button onClick={onBack} className="text-slate-400 font-extrabold hover:text-slate-900 dark:hover:text-white transition-colors uppercase tracking-widest text-[9px] min-h-[40px] flex items-center cursor-pointer">
          &larr; Back to Tournament
        </button>
        <div className="flex items-center gap-2 flex-wrap">
          {onOpenOpponentChat && matchingOwnedTeam && (
            <button
              type="button"
              onClick={() => onOpenOpponentChat(matchingOwnedTeam.id, team.id)}
              className="bg-emerald-500 hover:bg-emerald-600 text-white px-4 py-2 rounded-full text-xs font-bold shadow-sm transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chat with {team.shortName || team.name}</span>
            </button>
          )}
          {onOpenOpponentChat && (isCreator || isViewingMyOwnTeam) && !matchingOwnedTeam && (
            <button
              type="button"
              onClick={() => onOpenOpponentChat(team.id, '')}
              className="bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 px-4 py-2 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Opponent Chats</span>
            </button>
          )}
          {canEditTeam && (
            <button
              type="button"
              onClick={openEditTeamModal}
              className="bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-emerald-500 px-4 py-2 rounded-full text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 active:scale-95 border border-slate-200 dark:border-slate-700 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5 text-emerald-500" />
              <span>{isCreator ? 'Edit Team' : 'Edit Number'}</span>
            </button>
          )}
          {isCreator && !isEfootball && (
            <button 
              type="button"
              onClick={() => { setSelectedPlayerAvatarId(''); setShowAddPlayer(true); }}
              className="bg-slate-900 text-white px-4 py-2 rounded-full text-xs font-bold shadow-sm hover:bg-emerald-500 hover:text-slate-950 transition-all flex items-center gap-1.5 active:scale-95 border border-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Squad Player
            </button>
          )}
        </div>
      </div>

      {/* Team Header Bio Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-7 text-slate-900 dark:text-white relative overflow-hidden shadow-sm border border-slate-200/80 dark:border-slate-800">
        <div className="absolute top-0 right-0 w-80 h-80 bg-emerald-500/10 dark:bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="flex flex-col md:flex-row items-center gap-4 md:gap-6 relative z-10">
          <div className="w-20 h-20 md:w-28 md:h-28 flex items-center justify-center shrink-0">
             {renderTeamLogo(team.logoURL, team.name, "w-20 h-20 md:w-28 md:h-28")}
          </div>
          <div className="flex-1 text-center md:text-left space-y-2.5">
            <div className="flex items-center justify-center md:justify-start gap-2.5 flex-wrap">
               <h1 className="text-2xl md:text-4xl font-black uppercase italic tracking-tight text-slate-900 dark:text-white">{team.name}</h1>
               {team.shortName && (
                 <span className="text-xs md:text-sm font-mono font-black uppercase tracking-wider px-2.5 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                   {team.shortName}
                 </span>
               )}
               {team.captainId && <Star className="w-4 h-4 text-amber-500 fill-amber-500" />}
            </div>
            
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-4 gap-y-2 text-xs text-slate-600 dark:text-slate-300">
              {!isEfootball && (
                <div className="flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="font-bold tabular-nums">{players.length} Athletic Roster</span>
                </div>
              )}
              {team.teamNumber && (
                <div className="flex items-center gap-2">
                  <Phone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">{team.teamNumber}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(team.teamNumber || '');
                        setCopiedNumber(true);
                        notify('Team number copied!');
                        setTimeout(() => setCopiedNumber(false), 2000);
                      } catch {}
                    }}
                    className="p-1 text-slate-400 hover:text-emerald-500 transition cursor-pointer"
                    title="Copy team number"
                  >
                    {copiedNumber ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                  {teamWaHref && (
                    <a
                      href={teamWaHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
                    >
                      <span>WhatsApp</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
              {!team.teamNumber && isEfootball && canEditTeam && (
                <button
                  type="button"
                  onClick={openEditTeamModal}
                  className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold hover:underline cursor-pointer"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>+ Add Team Number</span>
                </button>
              )}
              {team.group && (
                <div className="flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span className="font-bold">{team.group}</span>
                </div>
              )}
              {tournament.type !== 'knockout' && (
                <div className="flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span className="font-bold tabular-nums">PTS: {currentPoints} · Rank #{currentRank}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Tabs Navigation */}
      <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto pb-px scrollbar-thin">
        {[
          { id: 'overview', label: 'Overview', icon: Target },
          { id: 'squad', label: 'Squad', icon: Users },
          { id: 'matches', label: 'Matches', icon: Calendar },
          { id: 'standings', label: 'Standings', icon: TrendingUp },
          { id: 'h2h', label: 'Head-to-Head', icon: ArrowLeftRight },
        ]
          .filter(tab => {
            if (isEfootball && tab.id === 'squad') return false;
            if (tournament.type === 'knockout' && tab.id === 'standings') return false;
            return true;
          })
          .map(tab => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex items-center gap-2 px-5 py-3 border-b-2 font-black uppercase text-[10px] tracking-wider transition-all shrink-0 whitespace-nowrap ${
                isActive 
                  ? 'border-emerald-500 text-slate-900 dark:text-emerald-400 bg-emerald-50/10 dark:bg-emerald-950/25' 
                  : 'border-transparent text-slate-400 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/40'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-emerald-500' : 'text-slate-400'}`} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Panels */}
      <div className="min-h-[400px]">
        {activeTab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            
            {/* Left side: Football Pitch Lineup for standard football, OR Form Guide & Performance Stats for eFootball */}
            <div className="lg:col-span-8 space-y-5">
              {!isEfootball ? (
                <>
                  <TeamFormChart
                    team={team}
                    teams={teams}
                    completedMatches={completedMatches}
                    hasUpcomingMatches={upcomingMatches.length > 0}
                    onSelectMatch={onSelectMatch}
                    onViewMatches={() => setActiveTab('matches')}
                  />
                  <div className="bg-white dark:bg-slate-900 p-5 rounded-[32px] border border-slate-100 dark:border-slate-800/80 shadow-sm">
                  <div className="flex justify-between items-center mb-4 pb-3 border-b border-slate-100 dark:border-slate-800/60">
                    <div>
                      <h3 className="font-black uppercase tracking-tight text-slate-900 dark:text-white text-sm">Lineup Pitch</h3>
                      <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase">Probable squad arrangement</p>
                    </div>
                    <span className="text-[8px] font-black uppercase tracking-widest bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/40 text-emerald-600 dark:text-emerald-400 px-2.5 py-1 rounded-full">
                      Interactable Matchday Pitch
                    </span>
                  </div>

                  {players.length === 0 ? (
                    <div className="py-24 text-center bg-slate-50 dark:bg-slate-955/30 rounded-2xl border border-slate-100 dark:border-slate-800/80">
                       <Users className="w-12 h-12 text-slate-200 dark:text-slate-700 mx-auto mb-4" />
                       <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                         No squad members assigned to map
                       </p>
                    </div>
                  ) : (
                    /* The visual field */
                    <div className="relative w-full aspect-[4/3] rounded-2xl bg-gradient-to-b from-emerald-800 to-emerald-950 dark:from-slate-900 dark:to-slate-950 border-4 border-emerald-900 dark:border-slate-800 field-dark shadow-inner overflow-hidden p-3 flex flex-col justify-between">
                      {/* Pitch markings */}
                      <div className="absolute inset-x-0 top-0 h-1/2 border-b-2 border-white/10" />
                      <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 w-28 h-28 border-2 border-white/10 rounded-full" />
                      <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 bg-white/20 rounded-full" />
                      {/* Penalty area top */}
                      <div className="absolute top-0 left-1/2 transform -translate-x-1/2 w-48 h-12 border-b-2 border-x-2 border-white/10" />
                      {/* Penalty area bottom */}
                      <div className="absolute bottom-0 left-1/2 transform -translate-x-1/2 w-48 h-12 border-t-2 border-x-2 border-white/10" />

                      {/* FWD line */}
                      <div className="flex justify-around items-center w-full min-h-[4rem] relative z-10 pt-2">
                        {fwds.length > 0 ? (
                          fwds.map(p => (
                            <motion.button
                              whileHover={{ scale: 1.1 }}
                              key={p.id}
                              onClick={() => onSelectPlayer?.(p)}
                              className="flex flex-col items-center gap-1 focus:outline-none"
                            >
                              <div className="w-9 h-9 md:w-11 md:h-11 rounded-full bg-rose-500 text-white font-black text-xs border-2 border-white shadow-lg flex items-center justify-center">
                                #{p.number}
                              </div>
                              <span className="bg-slate-900/90 text-white font-bold text-[8px] uppercase tracking-wider px-2 py-0.5 rounded shadow text-center truncate max-w-[70px]">
                                {p.name.split(' ').pop()}
                              </span>
                            </motion.button>
                          ))
                        ) : (
                          <div className="text-[7.5px] font-bold text-white/40 uppercase tracking-widest bg-white/5 px-3 py-1 rounded-full border border-white/5">FWD Position Open</div>
                        )}
                      </div>

                      {/* MID line */}
                      <div className="flex justify-around items-center w-full min-h-[4rem] relative z-10">
                        {mids.length > 0 ? (
                          mids.map(p => (
                            <motion.button
                              whileHover={{ scale: 1.1 }}
                              key={p.id}
                              onClick={() => onSelectPlayer?.(p)}
                              className="flex flex-col items-center gap-1 focus:outline-none"
                            >
                              <div className="w-9 h-9 md:w-11 md:h-11 rounded-full bg-amber-500 text-white font-black text-xs border-2 border-white shadow-lg flex items-center justify-center">
                                #{p.number}
                              </div>
                              <span className="bg-slate-900/90 text-white font-bold text-[8px] uppercase tracking-wider px-2 py-0.5 rounded shadow text-center truncate max-w-[70px]">
                                {p.name.split(' ').pop()}
                              </span>
                            </motion.button>
                          ))
                        ) : (
                          <div className="text-[7.5px] font-bold text-white/40 uppercase tracking-widest bg-white/5 px-3 py-1 rounded-full border border-white/5">MID Position Open</div>
                        )}
                      </div>

                      {/* DEF line */}
                      <div className="flex justify-around items-center w-full min-h-[4rem] relative z-10">
                        {defs.length > 0 ? (
                          defs.map(p => (
                            <motion.button
                              whileHover={{ scale: 1.1 }}
                              key={p.id}
                              onClick={() => onSelectPlayer?.(p)}
                              className="flex flex-col items-center gap-1 focus:outline-none"
                            >
                              <div className="w-9 h-9 md:w-11 md:h-11 rounded-full bg-blue-500 text-white font-black text-xs border-2 border-white shadow-lg flex items-center justify-center">
                                #{p.number}
                              </div>
                              <span className="bg-slate-900/90 text-white font-bold text-[8px] uppercase tracking-wider px-2 py-0.5 rounded shadow text-center truncate max-w-[70px]">
                                {p.name.split(' ').pop()}
                              </span>
                            </motion.button>
                          ))
                        ) : (
                          <div className="text-[7.5px] font-bold text-white/40 uppercase tracking-widest bg-white/5 px-3 py-1 rounded-full border border-white/5">DEF Position Open</div>
                        )}
                      </div>

                      {/* GK line */}
                      <div className="flex justify-center items-center w-full min-h-[3rem] relative z-10 pb-2">
                        {gks.length > 0 ? (
                          gks.slice(0, 1).map(p => (
                            <motion.button
                              whileHover={{ scale: 1.1 }}
                              key={p.id}
                              onClick={() => onSelectPlayer?.(p)}
                              className="flex flex-col items-center gap-1 focus:outline-none"
                            >
                              <div className="w-9 h-9 md:w-11 md:h-11 rounded-full bg-indigo-500 text-white font-black text-xs border-2 border-white shadow-lg flex items-center justify-center">
                                #{p.number}
                              </div>
                              <span className="bg-slate-900/90 text-white font-bold text-[8px] uppercase tracking-wider px-2 py-0.5 rounded shadow text-center truncate max-w-[70px]">
                                {p.name.split(' ').pop()} (GK)
                              </span>
                            </motion.button>
                          ))
                        ) : (
                          <div className="text-[7.5px] font-bold text-white/40 uppercase tracking-widest bg-white/5 px-3 py-1 rounded-full border border-white/5">GK Position Open</div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                </>
              ) : (
                <div className="space-y-4">
                  {/* eFootball Overview: Clean Campaign Stats & Form without pitch */}
                  <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-2xs space-y-3">
                    <div className="flex justify-between items-center pb-2.5 border-b border-slate-100 dark:border-slate-800">
                      <div>
                        <h3 className="font-black uppercase tracking-tight text-slate-900 dark:text-white text-xs sm:text-sm">eFootball Campaign Overview</h3>
                        <p className="text-[9.5px] font-bold text-slate-400 dark:text-slate-500 uppercase">Season record and goal difference</p>
                      </div>
                      <span className="text-[8.5px] font-black uppercase tracking-widest bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 px-2.5 py-0.5 rounded-full border border-emerald-200/50 dark:border-emerald-800/40">
                        Rank #{currentRank}
                      </span>
                    </div>

                    {/* Stats Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="p-2.5 sm:p-3 bg-slate-50 dark:bg-slate-950/60 rounded-xl border border-slate-100 dark:border-slate-800 text-center">
                        <span className="text-[8.5px] font-bold uppercase text-slate-400 block mb-0.5">Total Points</span>
                        <span className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400">{currentPoints}</span>
                      </div>
                      <div className="p-2.5 sm:p-3 bg-slate-50 dark:bg-slate-950/60 rounded-xl border border-slate-100 dark:border-slate-800 text-center">
                        <span className="text-[8.5px] font-bold uppercase text-slate-400 block mb-0.5">Win Rate</span>
                        <span className="text-xl sm:text-2xl font-black text-blue-500">
                          {completedMatches.length > 0 ? Math.round((winsCount / completedMatches.length) * 100) : 0}%
                        </span>
                      </div>
                      <div className="p-2.5 sm:p-3 bg-slate-50 dark:bg-slate-950/60 rounded-xl border border-slate-100 dark:border-slate-800 text-center">
                        <span className="text-[8.5px] font-bold uppercase text-slate-400 block mb-0.5">Goals Scored</span>
                        <span className="text-xl sm:text-2xl font-black text-slate-800 dark:text-slate-200">{goalsFor}</span>
                      </div>
                      <div className="p-4 bg-slate-50 dark:bg-slate-950/60 rounded-2xl border border-slate-100 dark:border-slate-800 text-center">
                        <span className="text-[9px] font-bold uppercase text-slate-400 block mb-1">Goal Diff</span>
                        <span className={`text-2xl font-black ${goalDiff > 0 ? 'text-emerald-500' : goalDiff < 0 ? 'text-rose-500' : 'text-slate-400'}`}>
                          {goalDiff > 0 ? `+${goalDiff}` : goalDiff}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Last 5 Matches Form Trend Chart */}
                  <TeamFormChart
                    team={team}
                    teams={teams}
                    completedMatches={completedMatches}
                    hasUpcomingMatches={upcomingMatches.length > 0}
                    onSelectMatch={onSelectMatch}
                    onViewMatches={() => setActiveTab('matches')}
                  />

                  {/* Recent Match Results */}
                  <div className="bg-white dark:bg-slate-900 p-6 rounded-[32px] border border-slate-100 dark:border-slate-800 shadow-sm space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                      <h4 className="font-black uppercase tracking-tight text-slate-900 dark:text-white text-xs">Recent Results</h4>
                      <span className="text-[9px] font-bold text-slate-400 uppercase">Last {Math.min(5, completedMatches.length)} Games</span>
                    </div>
                    {completedMatches.length === 0 ? (
                      <p className="text-xs text-slate-400 italic py-4 text-center">No completed matches yet</p>
                    ) : (
                      <div className="space-y-2">
                        {completedMatches.slice(0, 5).map(m => {
                          const isTeamA = m.teamAId === team.id;
                          const tScore = isTeamA ? m.scoreA : m.scoreB;
                          const oScore = isTeamA ? m.scoreB : m.scoreA;
                          const oppId = isTeamA ? m.teamBId : m.teamAId;
                          const oppTeam = teams.find(t => t.id === oppId);
                          const win = tScore > oScore;
                          const draw = tScore === oScore;
                          return (
                            <div 
                              key={m.id} 
                              onClick={() => onSelectMatch?.(m)} 
                              className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-950/50 rounded-xl border border-slate-100 dark:border-slate-800 transition-all cursor-pointer hover:border-emerald-400 group"
                            >
                              <div className="flex items-center gap-2.5">
                                <span className={`w-5 h-5 rounded-md flex items-center justify-center font-black text-[10px] text-white ${win ? 'bg-emerald-500' : draw ? 'bg-amber-500' : 'bg-rose-500'}`}>
                                  {win ? 'W' : draw ? 'D' : 'L'}
                                </span>
                                <span 
                                  onClick={(e) => {
                                    if (oppTeam && onSelectTeam) {
                                      e.stopPropagation();
                                      onSelectTeam(oppTeam);
                                    }
                                  }}
                                  className={`font-bold text-xs text-slate-800 dark:text-slate-200 ${oppTeam && onSelectTeam ? 'hover:text-emerald-500 hover:underline' : ''}`}
                                >
                                  vs {oppTeam?.name || (isTeamA ? m.placeholderB : m.placeholderA) || 'Opponent'}
                                </span>
                              </div>
                              <span className="text-xs font-black tabular-nums bg-white dark:bg-slate-900 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800 group-hover:border-emerald-400">
                                {tScore} - {oScore}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Right side: Achievements & Quick Stats Column */}
            <div className="lg:col-span-4 space-y-3.5">
              {/* Trophies & Awards section */}
              <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-2xs space-y-3">
                <div>
                  <h3 className="font-black uppercase tracking-tight text-slate-900 dark:text-white text-xs sm:text-sm">Achievements Cabinet</h3>
                  <p className="text-[9.5px] font-bold text-slate-400 dark:text-slate-500">Team historic & active awards</p>
                </div>

                <div className="space-y-2.5">
                  {/* Dynamic Champions Recognition */}
                  {tournament.status === 'finished' && currentRank === 1 ? (
                    <div className="flex items-start gap-2.5 p-3 bg-amber-50 dark:bg-amber-950/20 rounded-xl border border-amber-200 dark:border-amber-800/40">
                      <Trophy className="w-6 h-6 text-amber-500 fill-amber-500/15 shrink-0 mt-0.5 animate-bounce" />
                      <div>
                        <h4 className="font-extrabold text-slate-800 dark:text-slate-200 text-xs uppercase tracking-tight">Tournament Champion</h4>
                        <p className="text-[9.5px] text-slate-500 dark:text-slate-400 mt-0.5">Grand champions of {tournament.name}! Undefeated tournament finish.</p>
                      </div>
                    </div>
                  ) : null}

                  {/* Dynamic Runners up recognition */}
                  {tournament.status === 'finished' && currentRank === 2 ? (
                    <div className="flex items-start gap-2.5 p-3 bg-slate-50 dark:bg-slate-950/40 rounded-xl border border-slate-200 dark:border-slate-800">
                      <Award className="w-6 h-6 text-slate-400 fill-slate-300 shrink-0 mt-0.5" />
                      <div>
                        <h4 className="font-extrabold text-slate-800 dark:text-slate-200 text-xs uppercase tracking-tight">Silver Medalist</h4>
                        <p className="text-[9.5px] text-slate-500 dark:text-slate-400 mt-0.5">Fought fiercely throughout the championship and finalized in 2nd place.</p>
                      </div>
                    </div>
                  ) : null}

                  {/* Invincibles Award */}
                  {hasInvincibles ? (
                    <div className="flex items-start gap-2.5 p-3 bg-emerald-50 dark:bg-emerald-950/20 rounded-xl border border-emerald-200 dark:border-emerald-800/40">
                      <Zap className="w-6 h-6 text-emerald-500 fill-emerald-500/10 shrink-0 mt-0.5" />
                      <div>
                        <h4 className="font-extrabold text-slate-800 dark:text-slate-200 text-xs uppercase tracking-tight">The Invincibles</h4>
                        <p className="text-[9.5px] text-slate-500 dark:text-slate-400 mt-0.5">Completed {completedMatches.length} matches in this campaign without letting in a single defeat!</p>
                      </div>
                    </div>
                  ) : null}

                  {/* Top goalscorer club */}
                  {topGoalScorer ? (
                    <div className="flex items-start gap-2.5 p-3 bg-indigo-50 dark:bg-indigo-950/20 rounded-xl border border-indigo-200 dark:border-indigo-800/40">
                      <Sparkles className="w-6 h-6 text-indigo-500 fill-indigo-500/10 shrink-0 mt-0.5" />
                      <div>
                        <h4 className="font-extrabold text-slate-800 dark:text-slate-200 text-xs uppercase tracking-tight">Club Golden Striker</h4>
                        <p className="text-[9.5px] text-slate-500 dark:text-slate-400 mt-0.5">Lead by <strong className="text-slate-800 dark:text-slate-100">{topGoalScorer.name}</strong> with {topGoalScorer.goals} tournament goals.</p>
                      </div>
                    </div>
                  ) : null}

                  {/* Standard club registration award */}
                  <div className="flex items-start gap-2.5 p-3 bg-slate-50/50 dark:bg-slate-950/20 rounded-xl border border-slate-100 dark:border-slate-800">
                    <Shield className="w-6 h-6 text-slate-400 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-extrabold text-slate-800 dark:text-slate-200 text-[10.5px] uppercase tracking-tight">Affiliated Squad</h4>
                      <p className="text-[9.5px] text-slate-500 dark:text-slate-400 mt-0.5">Registered and actively competing in the {tournament.name} football division.</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* General Statistical Summary */}
              <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-2xs space-y-2.5">
                <h3 className="font-black uppercase tracking-tight text-slate-900 dark:text-white text-xs sm:text-sm">Campaign Stats</h3>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="bg-slate-50 dark:bg-slate-950/40 p-2.5 sm:p-3 rounded-xl text-center">
                    <span className="block text-[8px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-0.5">Goals Scored</span>
                    <span className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">{totalGoalsScored}</span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-950/40 p-2.5 sm:p-3 rounded-xl text-center">
                    <span className="block text-[8px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-0.5">Total Wins</span>
                    <span className="text-lg sm:text-xl font-black text-emerald-500">{teamWins}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'squad' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {sortPlayersByPosition(players).map(p => (
                <div 
                  key={p.id} 
                  onClick={() => onSelectPlayer?.(p)}
                  className="bg-white dark:bg-slate-900 p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border border-slate-100 dark:border-slate-800 flex items-center justify-between group hover:border-emerald-500 hover:shadow-md transition-all shadow-2xs cursor-pointer"
                >
                   <div className="flex items-center gap-3">
                      {/* Separate custom or default profile avatar from metadata details */}
                      <div className="relative shrink-0 select-none">
                        {renderPlayerAvatar(p.photoURL, p.name, "w-9 h-9 sm:w-10 sm:h-10 rounded-xl")}
                        <div className="absolute -bottom-1 -right-1 w-4.5 h-4.5 bg-emerald-500 text-white rounded-full flex items-center justify-center text-[8.5px] font-black tracking-tighter border border-white group-hover:bg-slate-900 group-hover:scale-105 transition-all">
                          {p.number || '#'}
                        </div>
                      </div>
                      <div>
                         <h4 className="font-bold text-slate-900 dark:text-slate-100 text-xs sm:text-sm flex items-center gap-1.5">{p.name}</h4>
                         <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">{p.position || 'Player'}</span>
                      </div>
                   </div>
                   {isCreator && (
                     <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button 
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setSelectedPlayerAvatarId(p.photoURL || ''); setEditingPlayer(p); }}
                          className="p-1.5 text-slate-300 dark:text-slate-600 hover:text-slate-900 dark:hover:text-white transition-colors"
                        >
                          <Settings className="w-3.5 h-3.5" />
                        </button>
                        <button 
                          type="button"
                          onClick={async (e) => {
                             e.stopPropagation();
                             if (window.confirm(`Delete ${p.name}?`)) {
                                try {
                                  await deleteDoc(doc(db, `tournaments/${tournament.id}/teams/${team.id}/players/${p.id}`));
                                  notify(`Player ${p.name} removed from roster`);
                                } catch (err) {
                                  handleFirestoreError(err, OperationType.WRITE, `players/${p.id}`);
                                }
                             }
                          }} 
                          className="p-1.5 text-slate-300 dark:text-slate-600 hover:text-red-500 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                     </div>
                   )}
                </div>
              ))}
            </div>
            {players.length === 0 && (
              <div className="py-12 text-center bg-white dark:bg-slate-900 rounded-2xl border border-slate-150 dark:border-slate-800">
                <Users className="w-10 h-10 text-slate-200 dark:text-slate-700 mx-auto mb-3" />
                <p className="text-slate-400 dark:text-slate-500 font-bold uppercase tracking-widest text-[9.5px]">
                  {isEfootball ? '🎮 eFootball Tournament: Matches use direct team scoring without player rosters' : 'No active players added yet'}
                </p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'matches' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
            
            {/* Upcoming fixtures panel */}
            <div className="space-y-3">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-1.5">
                <h3 className="font-black uppercase tracking-tight text-slate-900 dark:text-white text-xs sm:text-sm flex items-center gap-2">
                  <Calendar className="w-3.5 h-3.5 text-emerald-500" /> Upcoming Matches ({upcomingMatches.length})
                </h3>
              </div>
              
              {upcomingMatches.length > 0 ? (
                <div className="space-y-2">
                  {upcomingMatches.map(m => {
                    const tA = teams.find(t => t.id === m.teamAId);
                    const tB = teams.find(t => t.id === m.teamBId);
                    const isF = m.status === 'finished';
                    const winA = isF && (m.scoreA > m.scoreB || (m.scoreA === m.scoreB && (m.pensA || 0) > (m.pensB || 0)));
                    const winB = isF && (m.scoreB > m.scoreA || (m.scoreA === m.scoreB && (m.pensB || 0) > (m.pensA || 0)));
                    const isBye = m.placeholderA === 'BYE' || m.placeholderB === 'BYE';
                    const possibleA = !tA ? getPossibleTeamsForMatchSlot(m, matches, teams, 'A') : [];
                    const possibleB = !tB ? getPossibleTeamsForMatchSlot(m, matches, teams, 'B') : [];
                    const possibleALabel = possibleA.length > 0 ? formatPossibleOpponentsLabel(possibleA) : null;
                    const possibleBLabel = possibleB.length > 0 ? formatPossibleOpponentsLabel(possibleB) : null;
                    return (
                      <div 
                        key={m.id} 
                        onClick={() => onSelectMatch?.(m)}
                        className="bg-white dark:bg-slate-900 px-3 py-2 sm:px-3.5 sm:py-2.5 rounded-xl sm:rounded-2xl border border-slate-100 dark:border-slate-800 flex items-center group hover:border-emerald-400 hover:shadow-2xs transition-all shadow-2xs cursor-pointer"
                      >
                        <div className="w-12 text-center border-r border-slate-100 dark:border-slate-800 pr-2 mr-2 flex flex-col items-center justify-center shrink-0">
                          <span className="text-[8px] font-black uppercase text-slate-400 dark:text-slate-500 tracking-tight">
                            MD {m.round || '1'}
                          </span>
                          <span className={`text-[9px] font-black uppercase ${m.status === 'live' ? 'text-emerald-500 animate-pulse' : 'text-slate-300 dark:text-slate-650'}`}>
                            {isBye ? 'BYE' : (m.status === 'live' ? 'Live' : 'VS')}
                          </span>
                          {m.status === 'scheduled' && m.kickoff && !isBye && (
                            <span className="text-[7px] font-bold text-slate-400 dark:text-slate-500 mt-0.5 scale-90">
                              {m.kickoff.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          )}
                        </div>

                        <div className="flex-1 grid grid-cols-[1fr_auto_1fr] items-center gap-2 min-w-0">
                          {/* Team A */}
                          <div className="flex items-center justify-end gap-1.5 min-w-0">
                            <span 
                              onClick={tA && onSelectTeam ? (e) => {
                                e.stopPropagation();
                                onSelectTeam(tA);
                              } : undefined}
                              title={possibleALabel ? `Possible: ${possibleALabel.full}` : undefined}
                              className={`font-bold truncate text-[11px] md:text-xs text-right leading-tight ${possibleALabel ? 'text-amber-600 dark:text-amber-400' : 'text-slate-700 dark:text-slate-200'} ${tA && onSelectTeam ? 'hover:text-emerald-500 hover:underline cursor-pointer' : ''}`}
                            >
                              {tA?.name || possibleALabel?.compact || m.placeholderA || 'TBD'}
                            </span>
                            {tA ? renderTeamLogo(tA.logoURL, tA.name, "w-5 h-5 md:w-6 md:h-6 hover:scale-105 transition-transform") : renderTeamLogo(undefined, m.placeholderA || '', "w-5 h-5 md:w-6 md:h-6")}
                          </div>

                          {/* Score Box */}
                          <div className={`px-2 py-1 bg-slate-50 dark:bg-slate-950/70 rounded-lg border border-slate-100 dark:border-slate-800 flex items-center justify-center gap-1.5 ${isBye ? 'min-w-[70px]' : 'min-w-[45px] md:min-w-[55px]'}`}>
                            {isBye ? (
                              <span className="text-[8px] font-black text-amber-500 uppercase tracking-tight">BYE</span>
                            ) : (
                              <span className="text-[9px] font-bold text-slate-300 dark:text-slate-500">VS</span>
                            )}
                          </div>

                          {/* Team B */}
                          <div className="flex items-center justify-start gap-1.5 min-w-0">
                            {tB ? renderTeamLogo(tB.logoURL, tB.name, "w-5 h-5 md:w-6 md:h-6 hover:scale-105 transition-transform") : renderTeamLogo(undefined, m.placeholderB || '', "w-5 h-5 md:w-6 md:h-6")}
                            <span 
                              onClick={tB && onSelectTeam ? (e) => {
                                e.stopPropagation();
                                onSelectTeam(tB);
                              } : undefined}
                              title={possibleBLabel ? `Possible: ${possibleBLabel.full}` : undefined}
                              className={`font-bold truncate text-[11px] md:text-xs text-left leading-tight ${possibleBLabel ? 'text-amber-600 dark:text-amber-400' : 'text-slate-700 dark:text-slate-200'} ${tB && onSelectTeam ? 'hover:text-emerald-500 hover:underline cursor-pointer' : ''}`}
                            >
                              {tB?.name || possibleBLabel?.compact || m.placeholderB || 'TBD'}
                            </span>
                          </div>
                        </div>

                        {onOpenOpponentChat && tA && tB && (isCreator || (user?.uid && (tA.captainId === user.uid || tB.captainId === user.uid || tA.creatorId === user.uid || tB.creatorId === user.uid))) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenOpponentChat(tA.id, tB.id);
                            }}
                            title="Chat with opponent"
                            aria-label="Chat with opponent"
                            className="ml-2 p-2 rounded-lg text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition shrink-0 cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-12 bg-slate-50/50 dark:bg-slate-950/20 text-center rounded-[32px] border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] text-slate-400 dark:text-slate-505 font-extrabold uppercase tracking-wider">No remaining fixtures scheduled</p>
                </div>
              )}
            </div>

            {/* Completed matches panel */}
            <div className="space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-2">
                <h3 className="font-black uppercase tracking-tight text-slate-900 dark:text-white text-sm flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-yellow-500" /> Completed Matches ({completedMatches.length})
                </h3>
              </div>
              
              {completedMatches.length > 0 ? (
                <div className="space-y-3">
                  {completedMatches.map(m => {
                    const tA = teams.find(t => t.id === m.teamAId);
                    const tB = teams.find(t => t.id === m.teamBId);
                    const isF = m.status === 'finished';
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

                    return (
                      <div 
                        key={m.id} 
                        onClick={() => onSelectMatch?.(m)}
                        className="bg-white dark:bg-slate-900 px-4 py-3 rounded-2xl border border-slate-100 dark:border-slate-800 flex items-center group hover:border-emerald-400 hover:shadow-sm transition-all shadow-sm cursor-pointer"
                      >
                        <div className="w-12 text-center border-r border-slate-100 dark:border-slate-800 pr-2 mr-2 flex flex-col items-center justify-center shrink-0">
                          <span className="text-[8px] font-black uppercase text-slate-400 dark:text-slate-500 tracking-tight">
                            MD {m.round || '1'}
                          </span>
                          <span className="text-[9px] font-black uppercase text-slate-400 dark:text-slate-500">
                            FT
                          </span>
                        </div>

                        <div className="flex-1 grid grid-cols-[1fr_auto_1fr] items-center gap-2 min-w-0">
                          {/* Team A */}
                          <div className="flex items-center justify-end gap-1.5 min-w-0">
                            <span 
                              onClick={tA && onSelectTeam ? (e) => {
                                e.stopPropagation();
                                onSelectTeam(tA);
                              } : undefined}
                              className={`font-bold truncate text-[11px] md:text-xs text-right leading-tight ${winA ? 'text-emerald-500 font-extrabold' : possibleALabel ? 'text-amber-600 dark:text-amber-400' : 'text-slate-700 dark:text-slate-200'} ${tA && onSelectTeam ? 'hover:text-emerald-500 hover:underline cursor-pointer' : ''}`}
                            >
                              {tA?.name || possibleALabel?.compact || m.placeholderA || 'TBD'}
                            </span>
                            {tA ? renderTeamLogo(tA.logoURL, tA.name, "w-5 h-5 md:w-6 md:h-6 hover:scale-105 transition-transform") : renderTeamLogo(undefined, m.placeholderA || '', "w-5 h-5 md:w-6 md:h-6")}
                          </div>

                          {/* Score Box */}
                          <div
                            title={hasPens ? `Full Time: ${m.scoreA}-${m.scoreB} | Penalties: ${m.pensA || 0}-${m.pensB || 0}` : undefined}
                            className={`px-2 py-1 rounded-lg border flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950/70 border-slate-100 dark:border-slate-800 ${
                              isBye ? 'min-w-[70px]' : 'min-w-[45px] md:min-w-[55px]'
                            }`}
                          >
                            {isBye ? (
                              <span className="text-[8px] font-black text-amber-500 uppercase tracking-tight">BYE</span>
                            ) : (
                              <>
                                <div className="flex items-center justify-center gap-1.5 whitespace-nowrap">
                                  <span className={`font-black text-xs md:text-sm tabular-nums ${
                                    winA ? 'text-emerald-500' : 'text-slate-700 dark:text-slate-200'
                                  }`}>{displayScoreA}</span>
                                  <span className="text-slate-300 dark:text-slate-650 font-medium text-xs">-</span>
                                  <span className={`font-black text-xs md:text-sm tabular-nums ${
                                    winB ? 'text-emerald-500' : 'text-slate-700 dark:text-slate-200'
                                  }`}>{displayScoreB}</span>
                                </div>
                                {hasPens && (
                                  <span className="text-[7px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-none mt-0.5 whitespace-nowrap">
                                    PEN {m.pensA || 0}-{m.pensB || 0}
                                  </span>
                                )}
                              </>
                            )}
                          </div>

                          {/* Team B */}
                          <div className="flex items-center justify-start gap-1.5 min-w-0">
                            {tB ? renderTeamLogo(tB.logoURL, tB.name, "w-5 h-5 md:w-6 md:h-6 hover:scale-105 transition-transform") : renderTeamLogo(undefined, m.placeholderB || '', "w-5 h-5 md:w-6 md:h-6")}
                            <span 
                              onClick={tB && onSelectTeam ? (e) => {
                                e.stopPropagation();
                                onSelectTeam(tB);
                              } : undefined}
                              className={`font-bold truncate text-[11px] md:text-xs text-left leading-tight ${winB ? 'text-emerald-500 font-extrabold' : possibleBLabel ? 'text-amber-600 dark:text-amber-400' : 'text-slate-700 dark:text-slate-200'} ${tB && onSelectTeam ? 'hover:text-emerald-500 hover:underline cursor-pointer' : ''}`}
                            >
                              {tB?.name || possibleBLabel?.compact || m.placeholderB || 'TBD'}
                            </span>
                          </div>
                        </div>

                        {onOpenOpponentChat && tA && tB && (isCreator || (user?.uid && (tA.captainId === user.uid || tB.captainId === user.uid || tA.creatorId === user.uid || tB.creatorId === user.uid))) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenOpponentChat(tA.id, tB.id);
                            }}
                            title="Chat with opponent"
                            aria-label="Chat with opponent"
                            className="ml-2 p-2 rounded-lg text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition shrink-0 cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-12 bg-slate-50/50 dark:bg-slate-950/20 text-center rounded-[32px] border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] text-slate-400 dark:text-slate-505 font-extrabold uppercase tracking-wider">No tournament matches played yet</p>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'standings' && (
          <div className="space-y-4">
            <PointTableModule 
              tournament={tournament}
              teams={teams}
              matches={matches}
              onSelectTeam={onSelectTeam || (() => {})}
            />
          </div>
        )}

        {activeTab === 'h2h' && (
          <TeamHeadToHeadView
            tournament={tournament}
            currentTeam={team}
            currentTeamPlayers={players}
            teams={teams}
            matches={matches}
            events={events}
            onSelectMatch={onSelectMatch}
            onSelectTeam={onSelectTeam}
            onSelectPlayer={onSelectPlayer}
          />
        )}
      </div>

      <AnimatePresence>
        {(showAddPlayer || editingPlayer) && (
          <div key="team-player-modal" onClick={() => { setShowAddPlayer(false); setEditingPlayer(null); }} className="fixed inset-0 z-[200] flex items-center justify-center p-4">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" />
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} onClick={(e) => e.stopPropagation()} className="relative bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 w-full max-w-md rounded-[32px] p-8 shadow-2xl">
              <button type="button" onClick={() => { setShowAddPlayer(false); setEditingPlayer(null); }} className="absolute right-6 top-6 p-2 text-slate-300 hover:text-slate-600 dark:hover:text-white transition-colors"><X className="w-5 h-5" /></button>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight mb-6">{editingPlayer ? 'Edit Player' : 'Join Squad'}</h2>
              <form onSubmit={editingPlayer ? updatePlayer : addPlayer} className="space-y-4">
                <div className="space-y-2">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500">Full Name</label>
                  <input name="player-name" required defaultValue={editingPlayer?.name} className="w-full bg-slate-50 dark:bg-slate-950 px-5 py-4 rounded-2xl border border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-emerald-500 outline-none font-bold text-slate-900 dark:text-white" placeholder="e.g. Cristiano Ronaldo" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                   <div className="space-y-2">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500">Squad Number</label>
                      <input name="player-number" type="number" required defaultValue={editingPlayer?.number} className="w-full bg-slate-50 dark:bg-slate-950 px-5 py-4 rounded-2xl border border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-emerald-500 outline-none font-bold text-slate-900 dark:text-white" placeholder="7" />
                   </div>
                   <div className="space-y-2">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500">Position</label>
                      <select name="player-position" required defaultValue={editingPlayer?.position || 'FWD'} className="w-full bg-slate-50 dark:bg-slate-950 px-5 py-4 rounded-2xl border border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-emerald-500 outline-none font-bold text-slate-900 dark:text-white">
                         <option value="GK">Goalkeeper (GK)</option>
                         <option value="DEF">Defender (DEF)</option>
                         <option value="MID">Midfielder (MID)</option>
                         <option value="FWD">Forward (FWD)</option>
                         <option value="SUB">Substitute (SUB)</option>
                      </select>
                   </div>
                </div>

                {/* Predefined Player Avatar Selection */}
                <div className="space-y-2">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-50block mb-1">Select Profile Avatar</label>
                  <div className="grid grid-cols-4 gap-2 p-2 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 rounded-2xl max-h-[140px] overflow-y-auto">
                    {DEFAULT_AVATARS.map(avatar => {
                      const Icon = avatar.icon;
                      const isSelected = selectedPlayerAvatarId === avatar.id;
                      return (
                        <button
                          key={avatar.id}
                          type="button"
                          onClick={() => setSelectedPlayerAvatarId(avatar.id)}
                          className={`group h-11 rounded-xl flex items-center justify-center bg-gradient-to-br ${avatar.gradientClass} relative ${isSelected ? 'ring-4 ring-emerald-500 scale-95 shadow-md' : 'opacity-80 hover:opacity-100'} transition-all`}
                          title={avatar.name}
                        >
                          <Icon className={`w-5 h-5 ${avatar.textClass}`} />
                          {isSelected && (
                            <span className="absolute -top-1 -right-1 bg-emerald-500 text-white rounded-full p-0.5 shadow-sm">
                              <Check className="w-2 h-2" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <button type="submit" className="w-full bg-emerald-500 text-white font-bold py-5 rounded-2xl shadow-lg hover:bg-emerald-600 transition-all active:scale-95 mt-4">
                   {editingPlayer ? 'Save Changes' : 'Confirm Registration'}
                </button>
              </form>
            </motion.div>
          </div>
        )}

        {showEditTeamModal && (
          <div key="edit-team-modal" onClick={() => !isSavingTeam && setShowEditTeamModal(false)} className="fixed inset-0 z-[200] flex items-center justify-center p-4">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" />
            <motion.div initial={{ scale: 0.92, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.92, opacity: 0 }} onClick={(e) => e.stopPropagation()} className="relative bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 w-full max-w-md rounded-[32px] p-6 sm:p-8 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5">
              <button type="button" onClick={() => !isSavingTeam && setShowEditTeamModal(false)} className="absolute right-6 top-6 p-2 text-slate-300 hover:text-slate-600 dark:hover:text-white transition-colors cursor-pointer"><X className="w-5 h-5" /></button>
              <div>
                <h2 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">
                  {isCreator ? 'Edit Team Details' : 'Update Team Number'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {isEfootball
                    ? 'Add a contact/WhatsApp or team number so opponents can reach you for matches.'
                    : 'Update team details for this tournament.'}
                </p>
              </div>

              <form onSubmit={handleSaveTeamEdit} className="space-y-4">
                {isCreator && (
                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2 space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Team Name</label>
                      <input
                        required
                        maxLength={60}
                        value={editTeamName}
                        onChange={(e) => setEditTeamName(e.target.value)}
                        className="w-full bg-slate-50 dark:bg-slate-950 px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 font-bold text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                    <div className="col-span-1 space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Code</label>
                      <input
                        maxLength={3}
                        value={editShortName}
                        onChange={(e) => setEditShortName(e.target.value.toUpperCase())}
                        className="w-full bg-slate-50 dark:bg-slate-950 px-3 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 font-mono font-black uppercase text-center tracking-widest text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                    <Phone className="w-3 h-3 text-emerald-500" />
                    <span>{isEfootball ? 'Team / WhatsApp Number (Optional)' : 'Contact Number (Optional)'}</span>
                  </label>
                  <input
                    type="text"
                    maxLength={30}
                    value={editTeamNumber}
                    onChange={(e) => setEditTeamNumber(e.target.value)}
                    placeholder={isEfootball ? 'e.g. +91 98765 43210 or #07' : 'e.g. +91 98765 43210'}
                    className="w-full bg-slate-50 dark:bg-slate-950 px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 font-mono font-bold text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>

                {isCreator && (
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">Team Emblem / Logo</label>
                    <label className="w-full bg-slate-50 dark:bg-slate-950 px-4 py-3 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl flex items-center justify-center gap-2 text-xs font-bold text-slate-500 hover:border-emerald-500 cursor-pointer">
                      <Plus className="w-4 h-4" />
                      <span>{editTeamUploadLogo ? 'New Image Selected' : 'Upload New Logo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          try {
                            const url = await fileToLogoDataUrl(f);
                            setEditTeamUploadLogo(url);
                            setEditTeamEmblemId('');
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'Invalid image');
                          }
                        }}
                      />
                    </label>
                    <div className="grid grid-cols-4 gap-2 p-2 border border-slate-100 dark:border-slate-800 rounded-2xl bg-slate-50/50 dark:bg-slate-950/40">
                      {DEFAULT_EMBLEMS.map(emb => {
                        const Icon = emb.icon;
                        const isSelected = editTeamEmblemId === emb.id;
                        return (
                          <button
                            key={emb.id}
                            type="button"
                            onClick={() => {
                              setEditTeamEmblemId(emb.id);
                              setEditTeamUploadLogo('');
                            }}
                            className={`h-10 rounded-xl flex items-center justify-center bg-gradient-to-br ${emb.gradientClass} relative ${isSelected ? 'ring-4 ring-emerald-500 scale-95 shadow-md' : 'opacity-80 hover:opacity-100'} transition-all cursor-pointer`}
                            title={emb.name}
                          >
                            <Icon className="w-4 h-4 text-white" />
                            {isSelected && (
                              <span className="absolute -top-1 -right-1 bg-emerald-500 text-white rounded-full p-0.5 shadow-sm">
                                <Check className="w-2 h-2" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {isCreator && !team.captainId && (
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-2">
                    <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                      Link Player / Captain Account
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      Send this invite link to the player managing <strong>{team.name}</strong> so they can update their number and chat directly with opponents.
                    </p>
                    <button
                      type="button"
                      onClick={handleCopyManagerClaimLink}
                      className="w-full py-2.5 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer transition"
                    >
                      {copiedClaimLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <LinkIcon className="w-3.5 h-3.5 text-emerald-500" />}
                      <span>{copiedClaimLink ? 'Invite Link Copied' : 'Copy Team Manager Link'}</span>
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSavingTeam}
                  className="w-full bg-emerald-500 hover:bg-emerald-600 text-white font-black py-4 rounded-2xl shadow-lg shadow-emerald-500/20 active:scale-95 transition-all disabled:opacity-50 cursor-pointer"
                >
                  {isSavingTeam ? 'Saving...' : 'Save Team Details'}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};
