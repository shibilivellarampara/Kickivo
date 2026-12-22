import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  collection, 
  query, 
  onSnapshot, 
  addDoc, 
  updateDoc,
  deleteDoc,
  serverTimestamp, 
  doc, 
  collectionGroup,
  where,
  Timestamp,
  getDoc,
  getDocs,
  writeBatch,
  setDoc,
  arrayUnion,
  arrayRemove,
  deleteField
} from 'firebase/firestore';
import { 
  Trophy, 
  Users, 
  Calendar, 
  RefreshCw, 
  ChevronRight, 
  Heart, 
  X, 
  Shield, 
  Plus, 
  Footprints,
  Share2,
  Check,
  UserCheck,
  Copy,
  Trash2,
  Link as LinkIcon,
  Globe,
  Lock,
  ChevronDown,
  AlertTriangle,
  Sparkles,
  Edit3,
  Coins,
  WifiOff,
  UserPlus,
  Clock,
  Phone,
  MessageSquare
} from 'lucide-react';
import { db, OperationType, handleFirestoreError, isOfflineFirestoreError } from '../../lib/firebase';
import { DEFAULT_EMBLEMS, renderTeamLogo } from '../../utils/avatarUtils';
import { Tournament, TournamentStatus, Match, Team, Player, MatchEvent, User, TournamentJoinRequest } from '../../types';
import { SoccerIcon } from '../common/Icons';
import { formatTeamName, getTeamShortName, isKnockoutMatch, getPossibleTeamsForMatchSlot, formatPossibleOpponentsLabel, slugifyTournamentName } from '../../utils/football';
import { fileToLogoDataUrl } from '../../utils/image';
import {
  readCachedTournamentDataSync,
  readCachedTournamentData,
  saveCachedTournamentData,
} from '../../utils/offlineCache';
import { MatchScoringView } from '../Match/MatchScoringView';
import { TeamDetailView } from './TeamDetailView';
import { TeamChatsModal } from './OpponentChatPanel';
import { TeamSlot } from './TeamSlot';
import { MatchesModule } from './MatchesModule';
import { PointTableModule } from './PointTableModule';
import { LeaderboardModule } from './LeaderboardModule';
import { TournamentBracketTreeView } from './TournamentBracketTreeView';
import { SeasonsTab } from './SeasonsTab';
import { GenerateNextSeasonModal } from './GenerateNextSeasonModal';
import { User as FirebaseUser } from 'firebase/auth';
import { PlayerProfileModal } from './PlayerProfileModal';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

interface TournamentViewProps {
  tournament: Tournament;
  user: FirebaseUser | null;
  onBack: () => void;
  onSelectTournament?: (t: Tournament) => void;
  onError: (err: any) => void;
  notify: (msg: string) => void;
  searchQuery?: string;
}

export const TournamentView: React.FC<TournamentViewProps> = ({ 
  tournament, 
  user, 
  onBack, 
  onSelectTournament,
  onError, 
  notify,
  searchQuery = ''
}) => {
  const { isOnline } = useOnlineStatus();
  const initialCachedData = useMemo(() => readCachedTournamentDataSync(tournament.id), [tournament.id]);
  type TournamentTab = 'matches' | 'teams' | 'standings' | 'stats' | 'knockout' | 'seasons';
  const [activeTab, setActiveTab] = useState<TournamentTab>(() => {
    const tabParam = new URLSearchParams(window.location.search).get('tab');
    const valid: TournamentTab[] = ['matches', 'teams', 'standings', 'stats', 'knockout', 'seasons'];
    return valid.includes(tabParam as TournamentTab) ? (tabParam as TournamentTab) : 'matches';
  });
  const [teams, setTeams] = useState<Team[]>(() => initialCachedData?.teams || []);
  const [matches, setMatches] = useState<Match[]>(() => initialCachedData?.matches || []);
  const [events, setEvents] = useState<MatchEvent[]>(() => initialCachedData?.events || []);
  const [allPlayers, setAllPlayers] = useState<Player[]>(() => initialCachedData?.players || []);
  const [selectedMatch, setSelectedMatch] = useState<Match | null>(null);
  const [selectedTeam, setSelectedTeam] = useState<Team | null>(null);
  const pendingMatchIdRef = React.useRef<string | null>(new URLSearchParams(window.location.search).get('m'));
  const pendingTeamIdRef = React.useRef<string | null>(new URLSearchParams(window.location.search).get('team'));
  const [matchesHydrated, setMatchesHydrated] = useState(() => Boolean(initialCachedData?.matches?.length));
  const [teamsHydrated, setTeamsHydrated] = useState(() => Boolean(initialCachedData?.teams?.length));
  const [selectedProfilePlayer, setSelectedProfilePlayer] = useState<Player | null>(null);
  const [showAddTeam, setShowAddTeam] = useState(false);
  const [showAddMatch, setShowAddMatch] = useState(false);
  const [selectedEmblemId, setSelectedEmblemId] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [shareStatus, setShareStatus] = useState<'idle' | 'copied' | 'shared'>('idle');
  const shareStatusTimerRef = React.useRef<number | null>(null);
  const [showCoHostModal, setShowCoHostModal] = useState(false);
  const [copiedCoHostLink, setCopiedCoHostLink] = useState(false);
  const [isGeneratingCoHostToken, setIsGeneratingCoHostToken] = useState(false);
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [showRegenerateConfirm, setShowRegenerateConfirm] = useState(false);
  const [showGenerateNextSeason, setShowGenerateNextSeason] = useState(false);
  const [hasLaterSeason, setHasLaterSeason] = useState(false);
  const [showEditSeason, setShowEditSeason] = useState(false);
  const [editTournamentName, setEditTournamentName] = useState<string>(tournament.name);
  const [editTournamentDescription, setEditTournamentDescription] = useState<string>(tournament.description || '');
  const [editSeasonNumber, setEditSeasonNumber] = useState<number>(tournament.seasonNumber || 1);
  const [editSeasonYear, setEditSeasonYear] = useState<string>(tournament.seasonYear || new Date().getFullYear().toString());
  const [editEntryFee, setEditEntryFee] = useState<string>(tournament.entryFee || '');
  const [editPrizeMoney, setEditPrizeMoney] = useState<string>(tournament.prizeMoney || '');
  const [editLinkSeriesId, setEditLinkSeriesId] = useState<string>('');
  const [editHomeAwayGroup, setEditHomeAwayGroup] = useState<boolean>(Boolean(tournament.homeAwayGroup));
  const [editHomeAwayKnockout, setEditHomeAwayKnockout] = useState<boolean>(Boolean(tournament.homeAwayKnockout));
  const [editChatEnabled, setEditChatEnabled] = useState<boolean>(tournament.chatEnabled !== false);
  const [isUpdatingChatSetting, setIsUpdatingChatSetting] = useState(false);
  const [hostTournamentsList, setHostTournamentsList] = useState<Tournament[]>([]);
  const [isSavingSeason, setIsSavingSeason] = useState(false);

  // Community / Direct Join Requests & Admin Join Link state
  const [joinRequests, setJoinRequests] = useState<TournamentJoinRequest[]>([]);
  const [myJoinRequest, setMyJoinRequest] = useState<TournamentJoinRequest | null>(null);
  const [myJoinRequestHydrated, setMyJoinRequestHydrated] = useState(false);
  const [showJoinRequestModal, setShowJoinRequestModal] = useState(false);
  const [showJoinLinkModal, setShowJoinLinkModal] = useState(false);
  const [joinLinkCopied, setJoinLinkCopied] = useState(false);
  const [joinSlug, setJoinSlug] = useState<string>(() => {
    const base = slugifyTournamentName(tournament.name);
    return tournament.slug && (tournament.slug === base || tournament.slug.startsWith(`${base}-`))
      ? tournament.slug
      : base;
  });
  const [hasPendingTournamentJoin, setHasPendingTournamentJoin] = useState<boolean>(() => {
    const jt = new URLSearchParams(window.location.search).get('joinTournament');
    return Boolean(jt && jt !== '0' && jt !== 'false');
  });
  const autoOpenedJoinModalRef = React.useRef(false);
  const [joinTeamName, setJoinTeamName] = useState('');
  const [joinShortName, setJoinShortName] = useState('');
  const [joinTeamNumber, setJoinTeamNumber] = useState('');
  const [joinMessage, setJoinMessage] = useState('');
  const [joinEmblemId, setJoinEmblemId] = useState('');
  const [isSubmittingJoinReq, setIsSubmittingJoinReq] = useState(false);
  const [processingRequestId, setProcessingRequestId] = useState<string | null>(null);

  // Opponent / Team Chat & Team Manager Claim state
  const [showTeamChatsModal, setShowTeamChatsModal] = useState(false);
  const [teamChatInitialPair, setTeamChatInitialPair] = useState<{ teamAId?: string; teamBId?: string } | null>(null);
  const [matchInitialSubTab, setMatchInitialSubTab] = useState<'timeline' | 'details' | 'chat'>('timeline');
  const [pendingClaimTeamId, setPendingClaimTeamId] = useState<string | null>(() => new URLSearchParams(window.location.search).get('claimTeam'));
  const [pendingClaimKey, setPendingClaimKey] = useState<string | null>(() => new URLSearchParams(window.location.search).get('claimKey'));
  const [isClaimingTeam, setIsClaimingTeam] = useState(false);

  // Prevent background scrolling when any modal in TournamentView is open
  useBodyScrollLock(!!(showAddTeam || showAddMatch || showCoHostModal || showJoinLinkModal || selectedProfilePlayer || showRegenerateConfirm || showGenerateNextSeason || showEditSeason || showJoinRequestModal || showTeamChatsModal));

  const isCreator = user?.uid === tournament.creatorId;
  const isEditor = !!(user?.uid && tournament.editors?.includes(user.uid));
  const canManage = isCreator || isEditor;
  const pendingJoinRequests = useMemo(() => joinRequests.filter(r => r.status === 'pending'), [joinRequests]);
  const myOwnedTeams = useMemo(() => {
    if (!user) return [];
    return teams.filter(t => t.captainId === user.uid || (!canManage && t.creatorId === user.uid));
  }, [teams, user, canManage]);
  const isChatEnabled = tournament.chatEnabled !== false;
  const canChatMatch = (m: Match) => {
    if (!isChatEnabled || !user || !m.teamAId || !m.teamBId) return false;
    if (canManage) return true;
    return myOwnedTeams.some(t => t.id === m.teamAId || t.id === m.teamBId);
  };
  const isEfootball = tournament.category === 'efootball' || tournament.isEfootball;
  const isMixedLeague = tournament.type === 'league_playoff' || (tournament.type === 'league' && (tournament.advancingPerGroup || 0) > 0);
  const liveMatches = useMemo(() => matches.filter(m => m.status === 'live'), [matches]);
  const hasKnockoutFixtures = useMemo(() => {
    if (tournament.type === 'knockout') return matches.length > 0;
    return matches.some(m => isKnockoutMatch(tournament, m));
  }, [matches, tournament]);

  const unscheduledTeamsCount = useMemo(() => {
    if (matches.length === 0) return 0;
    const scheduledIds = new Set<string>();
    matches.forEach(m => {
      if (m.teamAId) scheduledIds.add(m.teamAId);
      if (m.teamBId) scheduledIds.add(m.teamBId);
    });
    return teams.filter(t => !scheduledIds.has(t.id)).length;
  }, [matches, teams]);

  const hasAnyMatchStarted = useMemo(() => {
    return matches.some(
      m =>
        m.status !== 'scheduled' ||
        (m.scoreA || 0) > 0 ||
        (m.scoreB || 0) > 0 ||
        (m.pensA || 0) > 0 ||
        (m.pensB || 0) > 0
    );
  }, [matches]);

  const isTournamentCompleted = useMemo(() => {
    if (tournament.status === 'completed' || (tournament.status as string) === 'finished') return true;
    if (matches.length === 0) return false;
    if (tournament.type === 'league') {
      return matches.every(m => m.status === 'finished');
    }
    return matches.some(m => m.round === 'Final' && m.status === 'finished');
  }, [tournament.status, tournament.type, matches]);

  // Check if a newer season has already been created in this series
  useEffect(() => {
    if (!tournament.seriesId) {
      setHasLaterSeason(false);
      return;
    }
    const qSeries = query(collection(db, 'tournaments'), where('seriesId', '==', tournament.seriesId));
    const unsub = onSnapshot(qSeries, (snap) => {
      const currentNum = tournament.seasonNumber || 1;
      const laterExists = snap.docs.some(d => ((d.data().seasonNumber as number) || 1) > currentNum);
      setHasLaterSeason(laterExists);
    }, () => {
      setHasLaterSeason(false);
    });
    return () => unsub();
  }, [tournament.seriesId, tournament.seasonNumber]);

  useEffect(() => {
    if (activeTab === 'standings' && tournament.type === 'knockout') {
      setActiveTab('matches');
    } else if (activeTab === 'knockout' && matchesHydrated && tournament.type !== 'knockout' && !isMixedLeague && !hasKnockoutFixtures) {
      setActiveTab('matches');
    }
  }, [activeTab, tournament.type, isMixedLeague, hasKnockoutFixtures, matchesHydrated]);

  // Restore deep-linked match / team on refresh once collections hydrate
  useEffect(() => {
    if (pendingMatchIdRef.current && matches.length > 0) {
      const foundMatch = matches.find(m => m.id === pendingMatchIdRef.current);
      if (foundMatch) {
        setSelectedMatch(foundMatch);
        pendingMatchIdRef.current = null;
      } else if (matchesHydrated) {
        pendingMatchIdRef.current = null;
      }
    }
  }, [matches, matchesHydrated]);

  useEffect(() => {
    if (pendingTeamIdRef.current && teams.length > 0) {
      const foundTeam = teams.find(t => t.id === pendingTeamIdRef.current);
      if (foundTeam) {
        setSelectedTeam(foundTeam);
        pendingTeamIdRef.current = null;
      } else if (teamsHydrated) {
        pendingTeamIdRef.current = null;
      }
    }
  }, [teams, teamsHydrated]);

  // Keep activeTab, selectedMatch, and selectedTeam synced in URL for refresh persistence
  useEffect(() => {
    const url = new URL(window.location.href);
    const currentT = url.searchParams.get('t') || url.searchParams.get('tournament');
    if (
      currentT &&
      currentT !== tournament.id &&
      currentT !== tournament.slug &&
      currentT !== slugifyTournamentName(tournament.name)
    ) {
      return;
    }

    const jtParam = url.searchParams.get('joinTournament');
    const hasSlugJoin = Boolean(jtParam && jtParam !== '0' && jtParam !== '1' && jtParam !== 'true' && jtParam !== 'false');
    if (!hasSlugJoin) {
      url.searchParams.set('t', tournament.id);
    }
    url.searchParams.set('tab', activeTab);

    if (selectedMatch) {
      url.searchParams.set('m', selectedMatch.id);
    } else if (!pendingMatchIdRef.current) {
      url.searchParams.delete('m');
    }

    if (selectedTeam) {
      url.searchParams.set('team', selectedTeam.id);
    } else if (!pendingTeamIdRef.current) {
      url.searchParams.delete('team');
    }

    window.history.replaceState({}, '', `${url.pathname}${url.search}`);
  }, [tournament.id, tournament.name, tournament.slug, activeTab, selectedMatch, selectedTeam]);

  // Reset invite flag when switching tournaments
  useEffect(() => {
    const jt = new URLSearchParams(window.location.search).get('joinTournament');
    setHasPendingTournamentJoin(Boolean(jt && jt !== '0' && jt !== 'false'));
    autoOpenedJoinModalRef.current = false;
  }, [tournament.id]);

  // Sync readable joinSlug whenever tournament name or slug updates
  useEffect(() => {
    const base = slugifyTournamentName(tournament.name);
    if (tournament.slug && (tournament.slug === base || tournament.slug.startsWith(`${base}-`))) {
      setJoinSlug(tournament.slug);
    } else {
      setJoinSlug(base);
    }
  }, [tournament.id, tournament.name, tournament.slug]);

  // Subscribe to Join Requests (full list for hosts/co-hosts, own request doc for participants)
  useEffect(() => {
    if (!user) {
      setJoinRequests([]);
      setMyJoinRequest(null);
      setMyJoinRequestHydrated(false);
      return;
    }
    if (canManage) {
      setMyJoinRequestHydrated(false);
      const qReq = query(collection(db, `tournaments/${tournament.id}/joinRequests`));
      const unsub = onSnapshot(qReq, (snap) => {
        const list = snap.docs
          .map(d => ({ id: d.id, ...d.data() } as TournamentJoinRequest))
          .sort((a, b) => {
            const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
            const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
            return tb - ta;
          });
        setJoinRequests(list);
      }, (err) => {
        if (!isOfflineFirestoreError(err)) {
          console.warn('Could not load join requests:', err);
        }
      });
      return () => unsub();
    } else {
      setMyJoinRequestHydrated(false);
      const reqDocRef = doc(db, `tournaments/${tournament.id}/joinRequests`, user.uid);
      const unsub = onSnapshot(reqDocRef, (snap) => {
        setMyJoinRequest(snap.exists() ? ({ id: snap.id, ...snap.data() } as TournamentJoinRequest) : null);
        setMyJoinRequestHydrated(true);
      }, () => {
        setMyJoinRequestHydrated(true);
      });
      return () => unsub();
    }
  }, [tournament.id, user, canManage]);

  const clearTournamentJoinParamFromUrl = () => {
    const url = new URL(window.location.href);
    if (url.searchParams.has('joinTournament')) {
      url.searchParams.delete('joinTournament');
      url.searchParams.set('t', tournament.id);
      window.history.replaceState({}, '', `${url.pathname}${url.search}`);
    }
  };

  const dismissTournamentJoinInvite = () => {
    setHasPendingTournamentJoin(false);
    clearTournamentJoinParamFromUrl();
  };

  const openJoinRequestModal = () => {
    if (!user) {
      (window as any).triggerLogin?.();
      notify('Please sign in to join this tournament');
      return;
    }
    setJoinTeamName(myJoinRequest?.teamName || '');
    setJoinShortName(myJoinRequest?.shortName || '');
    setJoinTeamNumber(myJoinRequest?.teamNumber || '');
    setJoinMessage(myJoinRequest?.message || '');
    setJoinEmblemId(myJoinRequest?.logoURL || '');
    setShowJoinRequestModal(true);
  };

  // Auto-open the Join Tournament modal once when a signed-in invitee arrives via a join link
  useEffect(() => {
    if (!hasPendingTournamentJoin || canManage || !user || !teamsHydrated || !myJoinRequestHydrated) return;
    if (autoOpenedJoinModalRef.current) return;
    if (hasAnyMatchStarted) return;
    const isFull = teams.length >= (tournament.maxTeams || 64);
    const alreadyHasTeam = teams.some(t => t.creatorId === user.uid || t.captainId === user.uid);
    if (isFull || alreadyHasTeam || myJoinRequest) return;

    autoOpenedJoinModalRef.current = true;
    setJoinTeamName('');
    setJoinShortName('');
    setJoinTeamNumber('');
    setJoinMessage('');
    setJoinEmblemId('');
    setShowJoinRequestModal(true);
  }, [hasPendingTournamentJoin, canManage, user, teamsHydrated, myJoinRequestHydrated, hasAnyMatchStarted, teams, tournament.maxTeams, myJoinRequest]);

  const handleSubmitJoinRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isSubmittingJoinReq) return;
    const trimmedName = joinTeamName.trim().slice(0, 60);
    if (!trimmedName) return;
    const shortCode = (joinShortName.trim().toUpperCase() || trimmedName.slice(0, 3).toUpperCase()).slice(0, 5);

    setIsSubmittingJoinReq(true);
    try {
      const payload: Record<string, any> = {
        tournamentId: tournament.id,
        userId: user.uid,
        userName: (user.displayName || 'Player').slice(0, 120),
        teamName: trimmedName,
        shortName: shortCode,
        status: 'pending',
        updatedAt: serverTimestamp(),
      };
      if (user.photoURL) payload.userPhoto = user.photoURL.slice(0, 500);
      if (joinEmblemId) payload.logoURL = joinEmblemId.slice(0, 500);
      if (joinTeamNumber.trim()) payload.teamNumber = joinTeamNumber.trim().slice(0, 30);
      if (joinMessage.trim()) payload.message = joinMessage.trim().slice(0, 300);
      if (!myJoinRequest) {
        payload.createdAt = serverTimestamp();
      }
      await setDoc(doc(db, `tournaments/${tournament.id}/joinRequests`, user.uid), payload);
      setShowJoinRequestModal(false);
      clearTournamentJoinParamFromUrl();
      notify('Join request sent to the host!');
    } catch (err) {
      onError(err);
      handleFirestoreError(err, OperationType.WRITE, `tournaments/${tournament.id}/joinRequests/${user.uid}`);
    } finally {
      setIsSubmittingJoinReq(false);
    }
  };

  const handleAcceptJoinRequest = async (req: TournamentJoinRequest) => {
    if (!canManage || processingRequestId) return;
    if (hasAnyMatchStarted) {
      notify('Cannot add new teams after matches have started. Reset matches first.');
      return;
    }
    setProcessingRequestId(req.id);
    try {
      const shortCode = (req.shortName || req.teamName.slice(0, 3)).toUpperCase().slice(0, 3);
      const teamPayload: Record<string, any> = {
        name: req.teamName,
        shortName: shortCode,
        logoURL: req.logoURL || '',
        tournamentId: tournament.id,
        captainId: req.userId,
        creatorId: req.userId,
        createdAt: serverTimestamp(),
      };
      if (req.teamNumber) teamPayload.teamNumber = req.teamNumber;
      const newTeamRef = await addDoc(collection(db, `tournaments/${tournament.id}/teams`), teamPayload);
      await updateDoc(doc(db, `tournaments/${tournament.id}/joinRequests`, req.id), {
        status: 'accepted',
        teamId: newTeamRef.id,
        updatedAt: serverTimestamp(),
      });
      notify(matches.length > 0
        ? `Accepted ${req.teamName}! Click "Regenerate Fixtures" to include them.`
        : `Accepted ${req.teamName} into ${tournament.name}!`
      );
    } catch (err) {
      onError(err);
      handleFirestoreError(err, OperationType.WRITE, `tournaments/${tournament.id}/joinRequests/${req.id}`);
    } finally {
      setProcessingRequestId(null);
    }
  };

  const handleRejectJoinRequest = async (req: TournamentJoinRequest) => {
    if (!canManage || processingRequestId) return;
    setProcessingRequestId(req.id);
    try {
      await updateDoc(doc(db, `tournaments/${tournament.id}/joinRequests`, req.id), {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });
      notify(`Declined join request from ${req.teamName}.`);
    } catch (err) {
      onError(err);
      handleFirestoreError(err, OperationType.UPDATE, `tournaments/${tournament.id}/joinRequests/${req.id}`);
    } finally {
      setProcessingRequestId(null);
    }
  };

  const resolveUniqueJoinSlug = async (targetName: string): Promise<string> => {
    const base = slugifyTournamentName(targetName);
    const idSuffix = tournament.id.slice(0, 4).toLowerCase();
    const candidates = Array.from(
      new Set([
        ...(tournament.slug && (tournament.slug === base || tournament.slug.startsWith(`${base}-`))
          ? [tournament.slug]
          : []),
        base,
        `${base}-2`,
        `${base}-3`,
        `${base}-4`,
        `${base}-${idSuffix}`,
      ])
    );

    for (const cand of candidates) {
      try {
        const ref = doc(db, 'short_urls', cand);
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          await setDoc(ref, {
            tournamentId: tournament.id,
            slug: cand,
            tournamentName: targetName,
            url: `${window.location.origin}/?t=${encodeURIComponent(tournament.id)}&joinTournament=1`,
            createdAt: new Date().toISOString(),
          });
          return cand;
        }
        const existingData = snap.data() as { tournamentId?: string; url?: string };
        let existingTid = existingData.tournamentId || null;
        if (!existingTid && existingData.url) {
          try {
            existingTid = new URL(existingData.url).searchParams.get('t');
          } catch {}
        }
        if (existingTid === tournament.id) {
          return cand;
        }
      } catch {
        // Fallback silently on offline or transient lookup issues
      }
    }
    return base;
  };

  // Ensure the readable tournament-name join slug is registered in short_urls whenever the Join Link modal opens
  useEffect(() => {
    if (!showJoinLinkModal || !canManage) return;
    let cancelled = false;
    resolveUniqueJoinSlug(tournament.name).then((resolved) => {
      if (cancelled) return;
      setJoinSlug(resolved);
      if (isCreator && tournament.slug !== resolved) {
        updateDoc(doc(db, 'tournaments', tournament.id), { slug: resolved }).catch(() => {});
      }
    });
    return () => {
      cancelled = true;
    };
  }, [showJoinLinkModal, canManage, isCreator, tournament.id, tournament.name, tournament.slug]);

  const openEditSeasonModal = async () => {
    if (!isCreator || !user) return;
    setEditTournamentName(tournament.name);
    setEditTournamentDescription(tournament.description || '');
    setEditSeasonNumber(tournament.seasonNumber || 1);
    setEditSeasonYear(tournament.seasonYear || new Date().getFullYear().toString());
    setEditEntryFee(tournament.entryFee || '');
    setEditPrizeMoney(tournament.prizeMoney || '');
    setEditLinkSeriesId('');
    setEditHomeAwayGroup(Boolean(tournament.homeAwayGroup));
    setEditHomeAwayKnockout(Boolean(tournament.homeAwayKnockout));
    setEditChatEnabled(tournament.chatEnabled !== false);
    setShowEditSeason(true);
    try {
      const qMine = query(collection(db, 'tournaments'), where('creatorId', '==', user.uid));
      const snap = await getDocs(qMine);
      const list = snap.docs
        .map(d => ({ id: d.id, ...d.data() } as Tournament))
        .filter(t => t.id !== tournament.id);
      setHostTournamentsList(list);
    } catch (err) {
      console.warn('Could not load host tournaments for series linking:', err);
    }
  };

  const handleSaveSeasonDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isCreator || isSavingSeason) return;
    const trimmedName = editTournamentName.trim().slice(0, 100);
    if (!trimmedName) {
      return onError('Tournament name is required.');
    }

    setIsSavingSeason(true);
    try {
      const parsedSeasonNum = Math.max(1, Number(editSeasonNumber) || 1);
      const trimmedYear = editSeasonYear.trim() || new Date().getFullYear().toString();
      const trimmedDesc = editTournamentDescription.trim().slice(0, 300);
      const nameChanged = trimmedName !== tournament.name;

      const updatePayload: Record<string, any> = {
        name: trimmedName,
        description: trimmedDesc,
        seasonNumber: parsedSeasonNum,
        seasonYear: trimmedYear,
        updatedAt: serverTimestamp(),
      };

      if (nameChanged || !tournament.slug) {
        const nextSlug = await resolveUniqueJoinSlug(trimmedName);
        updatePayload.slug = nextSlug;
        setJoinSlug(nextSlug);
      }

      if (editLinkSeriesId) {
        const targetT = hostTournamentsList.find(t => t.id === editLinkSeriesId);
        if (targetT) {
          const sharedSeriesId = targetT.seriesId || targetT.id;
          updatePayload.seriesId = sharedSeriesId;
          if (!targetT.seriesId) {
            await updateDoc(doc(db, 'tournaments', targetT.id), {
              seriesId: sharedSeriesId,
              ...(targetT.seasonNumber ? {} : { seasonNumber: 1 }),
            });
          }
        }
      }

      if (isEfootball) {
        updatePayload.entryFee = editEntryFee.trim() ? editEntryFee.trim() : deleteField();
        updatePayload.prizeMoney = editPrizeMoney.trim() ? editPrizeMoney.trim() : deleteField();
      }

      if (tournament.type === 'league' || tournament.type === 'league_playoff') {
        updatePayload.homeAwayGroup = editHomeAwayGroup;
      }
      if (tournament.type === 'knockout' || isMixedLeague) {
        updatePayload.homeAwayKnockout = editHomeAwayKnockout;
      }
      updatePayload.chatEnabled = editChatEnabled;

      await updateDoc(doc(db, 'tournaments', tournament.id), updatePayload);
      setShowEditSeason(false);
      notify(nameChanged ? `Tournament renamed to "${trimmedName}"!` : `Updated to Season ${parsedSeasonNum} · ${trimmedYear}!`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tournaments/${tournament.id}`);
      onError(err);
    } finally {
      setIsSavingSeason(false);
    }
  };

  const toggleChatEnabled = async () => {
    if (!isCreator || isUpdatingChatSetting) return;
    setIsUpdatingChatSetting(true);
    try {
      const nextChatEnabled = !isChatEnabled;
      await updateDoc(doc(db, `tournaments/${tournament.id}`), {
        chatEnabled: nextChatEnabled,
        updatedAt: serverTimestamp(),
      });
      if (!nextChatEnabled) {
        setShowTeamChatsModal(false);
        setTeamChatInitialPair(null);
        setMatchInitialSubTab('timeline');
      }
      notify(nextChatEnabled ? 'Opponent team chat enabled.' : 'Opponent team chat removed from this tournament.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tournaments/${tournament.id}`);
      onError(err);
    } finally {
      setIsUpdatingChatSetting(false);
    }
  };

  const [isUpdatingVisibility, setIsUpdatingVisibility] = useState(false);
  const togglePublicVisibility = async () => {
    if (!isCreator || isUpdatingVisibility) return;
    setIsUpdatingVisibility(true);
    try {
      const nextPublic = tournament.isPublic === false ? true : false;
      await updateDoc(doc(db, `tournaments/${tournament.id}`), {
        isPublic: nextPublic
      });
      notify(nextPublic ? 'Tournament is now Public and discoverable on home!' : 'Tournament is now Private (Link-only).');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'tournaments');
      onError(err);
    } finally {
      setIsUpdatingVisibility(false);
    }
  };

  const allMatchesScheduled = useMemo(() => {
    if (teams.length < 2) return false;
    if (tournament.type === 'league') {
      const base = (teams.length * (teams.length - 1)) / 2;
      const expected = tournament.homeAwayGroup ? base * 2 : base;
      return matches.length >= expected;
    }
    if (tournament.type === 'league_playoff') {
      const numGroups = tournament.numberOfGroups || 2;
      let totalExpected = 0;
      for (let i = 0; i < numGroups; i++) {
        const gName = `Group ${String.fromCharCode(65 + i)}`;
        const gTeams = teams.filter(t => t.group === gName).length;
        if (gTeams >= 2) {
          const base = (gTeams * (gTeams - 1)) / 2;
          totalExpected += tournament.homeAwayGroup ? base * 2 : base;
        }
      }
      const hasPlayoffs = matches.some(m => m.group === 'Playoffs');
      return (matches.length >= totalExpected && totalExpected > 0) || hasPlayoffs;
    }
    if (tournament.type === 'knockout') {
      return matches.length > 0;
    }
    return false;
  }, [teams, matches, tournament]);

  const leagueMatches = useMemo(() => matches.filter(m => m.group !== 'Playoffs' && tournament.type !== 'knockout'), [matches, tournament.type]);
  const leagueFinishedMatches = useMemo(() => leagueMatches.filter(m => m.status === 'finished'), [leagueMatches]);
  const allLeagueMatchesFinished = leagueMatches.length > 0 && leagueFinishedMatches.length === leagueMatches.length;
  const leagueRemainingMatchesCount = Math.max(0, leagueMatches.length - leagueFinishedMatches.length);

  useEffect(() => {
    let isCancelled = false;
    const syncCached = readCachedTournamentDataSync(tournament.id);
    if (syncCached) {
      setTeams(prev => (prev.length === 0 ? syncCached.teams : prev));
      setMatches(prev => (prev.length === 0 ? syncCached.matches : prev));
      setEvents(prev => (prev.length === 0 ? syncCached.events : prev));
      setAllPlayers(prev => (prev.length === 0 ? syncCached.players : prev));
    }

    readCachedTournamentData(tournament.id).then((cached) => {
      if (isCancelled || !cached) return;
      setTeams(prev => (prev.length === 0 ? cached.teams : prev));
      setMatches(prev => (prev.length === 0 ? cached.matches : prev));
      setEvents(prev => (prev.length === 0 ? cached.events : prev));
      setAllPlayers(prev => (prev.length === 0 ? cached.players : prev));
    }).catch(() => {});

    const teamsQ = query(collection(db, `/tournaments/${tournament.id}/teams`));
    const unsubscribeTeams = onSnapshot(teamsQ, (s) => {
      const nextTeams = s.docs.map(d => ({ id: d.id, ...d.data() } as Team));
      if (nextTeams.length > 0 || !s.metadata.fromCache) {
        setTeams(nextTeams);
        setTeamsHydrated(true);
      }
    }, (err) => {
      if (!isOfflineFirestoreError(err)) {
        onError(err);
        handleFirestoreError(err, OperationType.GET, 'teams');
      }
    });

    const matchesQ = query(collection(db, `/tournaments/${tournament.id}/matches`));
    const unsubscribeMatches = onSnapshot(matchesQ, (s) => {
      const nextMatches = s.docs.map(d => ({ id: d.id, ...d.data() } as Match));
      if (nextMatches.length > 0 || !s.metadata.fromCache) {
        setMatches(nextMatches);
        setMatchesHydrated(true);
      }
    }, (err) => {
      if (!isOfflineFirestoreError(err)) {
        onError(err);
        handleFirestoreError(err, OperationType.GET, 'matches');
      }
    });

    const q = query(collectionGroup(db, 'events'), where('tournamentId', '==', tournament.id));
    const unsubscribeEvents = onSnapshot(q, (s) => {
      const nextEvents = s.docs.map(d => ({ id: d.id, ...d.data() } as MatchEvent));
      if (nextEvents.length > 0 || !s.metadata.fromCache) {
        setEvents(nextEvents);
      }
    }, (err) => {
      if (!isOfflineFirestoreError(err)) {
        onError(err);
        handleFirestoreError(err, OperationType.GET, 'events');
      }
    });

    const playersQ = query(collectionGroup(db, 'players'), where('tournamentId', '==', tournament.id));
    const unsubscribePlayers = onSnapshot(playersQ, (s) => {
      const nextPlayers = s.docs.map(d => ({ 
        id: d.id, 
        tournamentId: tournament.id,
        ...d.data() 
      } as Player));
      if (nextPlayers.length > 0 || !s.metadata.fromCache) {
        setAllPlayers(nextPlayers);
      }
    }, (err) => {
      console.warn("Failed to fetch all players:", err);
    });

    return () => {
      isCancelled = true;
      unsubscribeMatches();
      unsubscribeTeams();
      unsubscribeEvents();
      unsubscribePlayers();
    };
  }, [tournament.id, onError]);

  // Persist loaded tournament teams, fixtures, events, and players into Service Worker offline cache
  useEffect(() => {
    if (teams.length === 0 && matches.length === 0 && events.length === 0 && allPlayers.length === 0) {
      return;
    }
    saveCachedTournamentData(tournament, {
      teams,
      matches,
      events,
      players: allPlayers,
    }).catch(() => {});
  }, [tournament, teams, matches, events, allPlayers]);

  // Handle subtle page back or subview escape on swipe left to right
  useEffect(() => {
    const handleSwipeBack = (e: Event) => {
      if (selectedMatch) {
        e.preventDefault();
        setSelectedMatch(null);
      } else if (selectedTeam) {
        e.preventDefault();
        setSelectedTeam(null);
      } else if (showAddTeam) {
        e.preventDefault();
        setShowAddTeam(false);
      } else if (showAddMatch) {
        e.preventDefault();
        setShowAddMatch(false);
      } else {
        e.preventDefault();
        onBack();
      }
    };
    window.addEventListener('swipe-back', handleSwipeBack);
    return () => {
      window.removeEventListener('swipe-back', handleSwipeBack);
    };
  }, [selectedMatch, selectedTeam, showAddTeam, showAddMatch, onBack]);

  // Auto-manage tournament status
  useEffect(() => {
    if (!isCreator || matches.length === 0) return;
    
    const startedOrFinished = matches.some(m => m.status !== 'scheduled');
    const finalFinished = matches.some(m => m.round === 'Final' && m.status === 'finished');
    const allFinished = matches.length > 0 && matches.every(m => m.status === 'finished');
    
    const isCompleted = (tournament.type === 'league') ? allFinished : finalFinished;
    
    let targetStatus: TournamentStatus = 'upcoming';
    if (isCompleted) {
      targetStatus = 'completed';
    } else if (startedOrFinished) {
      targetStatus = 'live';
    } else {
      targetStatus = 'upcoming';
    }
    
    if (targetStatus !== tournament.status) {
      const updateStatus = async () => {
        try {
          const updatePayload: Record<string, any> = {
            status: targetStatus,
            updatedAt: serverTimestamp(),
          };
          if (targetStatus === 'completed') {
            updatePayload.teamsCount = teams.length;
            updatePayload.matchesCount = matches.length;
            const finalM = matches.find(m => m.round === 'Final' && m.status === 'finished');
            if (finalM) {
              const aWon = finalM.scoreA > finalM.scoreB || (finalM.scoreA === finalM.scoreB && (finalM.pensA || 0) > (finalM.pensB || 0));
              const champ = teams.find(t => t.id === (aWon ? finalM.teamAId : finalM.teamBId));
              const runner = teams.find(t => t.id === (aWon ? finalM.teamBId : finalM.teamAId));
              if (champ) {
                updatePayload.championTeamId = champ.id;
                updatePayload.championTeamName = champ.name;
                if (champ.logoURL) updatePayload.championLogoURL = champ.logoURL;
              }
              if (runner) updatePayload.runnerUpTeamName = runner.name;
            } else if (tournament.type === 'league' && teams.length > 0) {
              const table = getStandingsForGroup(undefined);
              if (table[0]) {
                updatePayload.championTeamId = table[0].id;
                updatePayload.championTeamName = table[0].name;
                if (table[0].logoURL) updatePayload.championLogoURL = table[0].logoURL;
              }
              if (table[1]) updatePayload.runnerUpTeamName = table[1].name;
            }
          }
          await updateDoc(doc(db, `tournaments/${tournament.id}`), updatePayload);
        } catch (err) {
          console.error("Error updating tournament status:", err);
        }
      };
      updateStatus();
    }
  }, [matches, teams, tournament.status, tournament.id, tournament.type, isCreator]);

  // Check URL query parameters for co-host / editor invite token
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const key = params.get('editorKey');
    if (key) {
      setPendingInviteToken(key);
    }
  }, []);

  // Auto-generate invite token if creator opens modal and none exists yet
  useEffect(() => {
    if (showCoHostModal && isCreator && !tournament.editorInviteToken) {
      const initToken = async () => {
        try {
          setIsGeneratingCoHostToken(true);
          const token = Math.random().toString(36).substring(2, 12) + Math.random().toString(36).substring(2, 8);
          await updateDoc(doc(db, 'tournaments', tournament.id), {
            editorInviteToken: token
          });
        } catch (e) {
          console.error("Failed to generate editor token", e);
        } finally {
          setIsGeneratingCoHostToken(false);
        }
      };
      initToken();
    }
  }, [showCoHostModal, isCreator, tournament.editorInviteToken, tournament.id]);

  const acceptEditorInvite = async () => {
    if (!user) {
      (window as any).triggerLogin?.();
      return;
    }
    if (!pendingInviteToken) return;

    if (tournament.editorInviteToken && tournament.editorInviteToken === pendingInviteToken) {
      try {
        const tRef = doc(db, 'tournaments', tournament.id);
        const newMember = {
          uid: user.uid,
          displayName: user.displayName || 'Co-Host',
          email: user.email || '',
          photoURL: user.photoURL || '',
          addedAt: new Date().toISOString()
        };
        await updateDoc(tRef, {
          editors: arrayUnion(user.uid),
          editorMembers: arrayUnion(newMember)
        });
        notify(`Success! You now have co-host editing access to ${tournament.name}.`);
        setPendingInviteToken(null);
        const url = new URL(window.location.href);
        url.searchParams.delete('editorKey');
        window.history.replaceState({}, '', url.toString());
      } catch (err) {
        console.error("Error joining as co-host:", err);
        handleFirestoreError(err, OperationType.UPDATE, `tournaments/${tournament.id}`);
      }
    } else {
      notify('This Co-Host invitation link is invalid or has expired.');
    }
  };

  const clearClaimTeamParamsFromUrl = () => {
    setPendingClaimTeamId(null);
    setPendingClaimKey(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('claimTeam');
    url.searchParams.delete('claimKey');
    window.history.replaceState({}, '', `${url.pathname}${url.search}`);
  };

  const acceptTeamManagerClaim = async (targetTeam: Team) => {
    if (!user) {
      (window as any).triggerLogin?.();
      notify('Sign in to claim management of your team');
      return;
    }
    if (!pendingClaimKey || targetTeam.claimToken !== pendingClaimKey) {
      notify('This team manager link is invalid or expired.');
      return;
    }
    setIsClaimingTeam(true);
    try {
      await updateDoc(doc(db, `tournaments/${tournament.id}/teams`, targetTeam.id), {
        captainId: user.uid,
        updatedAt: serverTimestamp(),
      });
      notify(`You now manage ${targetTeam.name}! You can edit your number & chat with opponents.`);
      clearClaimTeamParamsFromUrl();
      setSelectedTeam({ ...targetTeam, captainId: user.uid });
    } catch (err) {
      onError(err);
      handleFirestoreError(err, OperationType.UPDATE, `tournaments/${tournament.id}/teams/${targetTeam.id}`);
    } finally {
      setIsClaimingTeam(false);
    }
  };

  const regenerateEditorToken = async () => {
    if (!isCreator) return;
    try {
      setIsGeneratingCoHostToken(true);
      const token = Math.random().toString(36).substring(2, 12) + Math.random().toString(36).substring(2, 8);
      await updateDoc(doc(db, 'tournaments', tournament.id), {
        editorInviteToken: token
      });
      notify("New co-host link created. Prior link is now revoked.");
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, `tournaments/${tournament.id}`);
    } finally {
      setIsGeneratingCoHostToken(false);
    }
  };

  const removeCoHost = async (uid: string) => {
    if (!isCreator) return;
    try {
      const memberToRemove = tournament.editorMembers?.find(m => m.uid === uid);
      const tRef = doc(db, 'tournaments', tournament.id);
      const updateData: any = {
        editors: arrayRemove(uid)
      };
      if (memberToRemove) {
        updateData.editorMembers = arrayRemove(memberToRemove);
      }
      await updateDoc(tRef, updateData);
      notify("Co-host removed.");
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, `tournaments/${tournament.id}`);
    }
  };

  // Helper to remove undefined values before Firestore writes
  const cleanObj = (obj: any) => {
    const newObj = { ...obj };
    Object.keys(newObj).forEach(key => {
      if (newObj[key] === undefined) delete newObj[key];
    });
    return newObj;
  };

  // Unbiased Fisher-Yates shuffle (sort(() => Math.random() - 0.5) is not uniform).
  function shuffle<T>(items: T[]): T[] {
    const a = [...items];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  const generateBrackets = async (sourceTeams: Team[], group: string, opts?: { avoidSameGroup?: boolean }) => {
    const createM = async (data: any) => (await addDoc(collection(db, `/tournaments/${tournament.id}/matches`), cleanObj({ 
      scoreA: 0, 
      scoreB: 0, 
      status: 'scheduled', 
      tournamentId: tournament.id, 
      group, 
      createdAt: serverTimestamp(), 
      ...data 
    }))).id;

    const createP = async (data: any) => {
      const tieId = `tie-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;
      const isHomeAway = tournament.homeAwayKnockout && data.round !== 'Final' && data.round !== 'Losers Final';
      
      const id1 = await createM({ ...data, ...(isHomeAway ? { leg: 1, tieId } : {}) });
      if (isHomeAway) {
        const leg2Data = { 
          ...data, 
          leg: 2, 
          tieId,
          teamAId: data.teamBId,
          teamBId: data.teamAId,
          placeholderA: data.placeholderB,
          placeholderB: data.placeholderA,
        };
        const id2 = await createM(leg2Data);
        return { leg1Id: id1, leg2Id: id2 };
      }
      return { leg1Id: id1 };
    };

    const sId = (res: any) => res.leg2Id ? `${res.leg1Id},${res.leg2Id}` : res.leg1Id;
    const count = sourceTeams.length;

    if (count < 2) return notify('Need at least 2 teams for knockout');

    // With exactly 2 teams there is no round before the Final - they ARE the Final.
    // The general skeleton-building logic below assumes at least one round exists
    // before the Final, so it would index into a nonexistent round and crash.
    if (count === 2) {
      const pair = shuffle(sourceTeams);
      await createP({ teamAId: pair[0].id, teamBId: pair[1].id, round: 'Final' });
      return notify('Knockout bracket (2 teams) generated!');
    }

    // A 3rd-place match needs two losing semi-finalists, i.e. at least 4 teams.
    const wantsLosersFinal = !!tournament.hasLosersFinal && count >= 4;

    const getRoundName = (slots: number) => {
      if (slots === 2) return 'Final';
      if (slots === 4) return 'Semi-final';
      if (slots === 8) return 'Quarter-final';
      if (slots === 16) {
        // If 9-13 teams, call it Qualification to reach QF
        if (count > 8 && count <= 13) return 'Qualification';
        return 'Round of 16';
      }
      if (slots === 32) return 'Round of 32';
      return `Round of ${slots}`;
    };

    // 1. Determine bracket size
    const powerCount = Math.ceil(Math.log2(count));
    const totalSlots = Math.pow(2, powerCount);
    const prevPowerOf2 = Math.pow(2, powerCount - 1);
    
    // Number of matches in the first round to reach the next power of 2
    const matchesInFirstRound = count - prevPowerOf2;
    // Number of teams that get a BYE in the first round
    const teamsWithByes = count - (2 * matchesInFirstRound);

    // Draw order: the first `matchesInFirstRound * 2` teams play the first round in consecutive
    // pairs, the rest receive byes (and two byes sharing a second-round tie meet each other).
    // When the teams come from groups, redraw (up to a bound) so that teams from the same group
    // are not paired against each other that early whenever an arrangement avoiding it exists.
    const sameGroupClashes = (order: Team[]) => {
      let clashes = 0;
      for (let i = 0; i < matchesInFirstRound; i++) {
        const a = order[i * 2], b = order[i * 2 + 1];
        if (a.group && a.group === b.group) clashes++;
      }
      const byeTeams = order.slice(matchesInFirstRound * 2);
      for (let s = matchesInFirstRound; s + 1 < matchesInFirstRound + byeTeams.length; s++) {
        if (s % 2 !== 0) continue; // slots (2k, 2k+1) share a second-round tie
        const a = byeTeams[s - matchesInFirstRound], b = byeTeams[s + 1 - matchesInFirstRound];
        if (a.group && a.group === b.group) clashes++;
      }
      return clashes;
    };
    let shuffledTeams = shuffle(sourceTeams);
    if (opts?.avoidSameGroup) {
      let bestScore = sameGroupClashes(shuffledTeams);
      for (let attempt = 0; attempt < 500 && bestScore > 0; attempt++) {
        const candidate = shuffle(sourceTeams);
        const score = sameGroupClashes(candidate);
        if (score < bestScore) { shuffledTeams = candidate; bestScore = score; }
      }
    }

    // 2. Build skeleton from Final backwards
    const roundsMap: any[][] = []; // [roundIdx][matchIdx] 0 is Final
    
    // Create skeleton for all rounds EXCEPT the partial first round
    // We start from powerCount - 2 (e.g. for 9 teams, this is Quarters)
    
    // Final
    const finalRes = await createP({ round: 'Final', placeholderA: 'Winner SF1', placeholderB: 'Winner SF2' });
    roundsMap[0] = [finalRes];

    // Losers Final
    let lfId = '';
    if (wantsLosersFinal) {
      const res = await createP({ round: 'Losers Final', placeholderA: 'Winner LS1', placeholderB: 'Winner LS2' });
      lfId = sId(res);
    }

    // Build rounds up to the one before the partial first round
    for (let r = 1; r < powerCount - 1; r++) {
      const matchesInR = Math.pow(2, r);
      const roundName = getRoundName(matchesInR * 2);
      const prevRoundRes = roundsMap[r - 1];
      const currentRMatches = [];
      for (let m = 0; m < matchesInR; m++) {
        const successor = prevRoundRes[Math.floor(m / 2)];
        const side = m % 2 === 0 ? 'A' : 'B';
        const res = await createP({
          round: roundName,
          successorMatchId: sId(successor),
          successorSide: side,
          ...(roundName === 'Semi-final' && lfId ? { loserSuccessorMatchId: lfId, loserSuccessorSide: side } : {})
        });
        currentRMatches.push(res);
      }
      roundsMap[r] = currentRMatches;
    }

    // Now handle the partial first round and its successor round (the full power-of-2 round)
    const powerOf2RoundIdx = powerCount - 2;
    const powerOf2Matches = roundsMap[powerOf2RoundIdx];
    const firstRoundName = getRoundName(totalSlots);
    
    // Distribute teams: some go to first round, some go directly to powerOf2 round
    const teamsForFirstRound = shuffledTeams.slice(0, matchesInFirstRound * 2);
    const teamsForByes = shuffledTeams.slice(matchesInFirstRound * 2);

    // Create partial first round matches
    for (let i = 0; i < matchesInFirstRound; i++) {
       const tA = teamsForFirstRound[i * 2];
       const tB = teamsForFirstRound[i * 2 + 1];
       const succ = powerOf2Matches[Math.floor(i / 2)];
       const side = i % 2 === 0 ? 'A' : 'B';

       await createP({
         round: firstRoundName,
         teamAId: tA.id,
         teamBId: tB.id,
         successorMatchId: sId(succ),
         successorSide: side,
         // With 4 teams the "first round" IS the semi-final round, so its losers must feed the
         // Losers Final too (the loop above only links semi-finals when an earlier round exists).
         ...(firstRoundName === 'Semi-final' && lfId ? { loserSuccessorMatchId: lfId, loserSuccessorSide: side } : {})
       });
    }

    // Populate the bye teams directly into their bracket slot. Every leaf pair in the
    // powerOf2 round is either a real first-round match (2 teams) or a bye pair (1 team +
    // 1 empty slot), and matchesInFirstRound + teamsWithByes always equals the total number
    // of pairs, so continuing the same pair-index sequence used for the real matches above
    // guarantees every powerOf2Matches slot is filled exactly once, with no gaps or drops.
    for (let i = 0; i < teamsForByes.length; i++) {
       const team = teamsForByes[i];
       const pairIndex = matchesInFirstRound + i;
       const matchIdx = Math.floor(pairIndex / 2);
       const side = pairIndex % 2 === 0 ? 'A' : 'B';

       const mRes = powerOf2Matches[matchIdx];
       if (mRes) {
         await updateDoc(doc(db, `/tournaments/${tournament.id}/matches/${mRes.leg1Id}`), {
           [side === 'A' ? 'teamAId' : 'teamBId']: team.id
         });
         if (mRes.leg2Id) {
            await updateDoc(doc(db, `/tournaments/${tournament.id}/matches/${mRes.leg2Id}`), {
              [side === 'A' ? 'teamBId' : 'teamAId']: team.id
            });
         }
       }
    }

    notify(`Knockout bracket (${count} teams) generated!${tournament.hasLosersFinal && !wantsLosersFinal ? ' (Losers Final skipped: it needs at least 4 teams.)' : ''}`);
  };

  // Helper to generate fair round-robin rounds using the Circle (Berger) algorithm
  // Every team plays exactly once per round, ensuring 100% distinct teams per round
  const generateRoundRobinRounds = (
    teamIds: string[], 
    homeAndAway: boolean = false, 
    groupName?: string
  ) => {
    if (teamIds.length < 2) return [];

    // Shuffle teams initially for randomized draw
    const pool = shuffle<string>(teamIds);
    const isOdd = pool.length % 2 !== 0;
    const list: (string | null)[] = isOdd ? [...pool, null] : [...pool];
    const n = list.length;
    const numRounds = n - 1;
    const half = n / 2;

    const rounds: { teamAId: string; teamBId: string; group?: string; round?: string }[][] = [];
    let currentList = [...list];

    for (let r = 0; r < numRounds; r++) {
      const roundMatches: { teamAId: string; teamBId: string; group?: string; round?: string }[] = [];
      for (let i = 0; i < half; i++) {
        const t1 = currentList[i];
        const t2 = currentList[n - 1 - i];

        if (t1 !== null && t2 !== null) {
          const swap = (r + i) % 2 === 1;
          roundMatches.push({
            teamAId: swap ? t2 : t1,
            teamBId: swap ? t1 : t2,
            group: groupName,
            round: `Round ${r + 1}`
          });
        }
      }
      rounds.push(roundMatches);

      // Rotate: index 0 is fixed, remaining n-1 elements rotate clockwise
      const fixed = currentList[0];
      const rotating = currentList.slice(1);
      const last = rotating.pop()!;
      currentList = [fixed, last, ...rotating];
    }

    if (homeAndAway) {
      const secondHalf: { teamAId: string; teamBId: string; group?: string; round?: string }[][] = [];
      for (let r = 0; r < numRounds; r++) {
        secondHalf.push(
          rounds[r].map(m => ({
            teamAId: m.teamBId,
            teamBId: m.teamAId,
            group: groupName,
            round: `Round ${r + numRounds + 1}`
          }))
        );
      }
      return [...rounds, ...secondHalf];
    }

    return rounds;
  };

  const generateAutoSchedule = async () => {
    if (teams.length < 2) return onError('Need at least 2 teams to schedule');
    setIsGenerating(true);
    try {
      const orderedMatches: { teamAId: string; teamBId: string; group?: string; round?: string }[] = [];

      if (tournament.type === 'league_playoff') {
        const numGroups = tournament.numberOfGroups || 2;
        const shuffledTeams = shuffle<Team>(teams);
        for (let i = 0; i < shuffledTeams.length; i++) {
          const groupName = `Group ${String.fromCharCode(65 + (i % numGroups))}`;
          await updateDoc(doc(db, `/tournaments/${tournament.id}/teams/${shuffledTeams[i].id}`), { group: groupName });
          shuffledTeams[i] = { ...shuffledTeams[i], group: groupName };
        }

        const groupRoundsList: { teamAId: string; teamBId: string; group?: string; round?: string }[][][] = [];
        for (let g = 0; g < numGroups; g++) {
          const groupName = `Group ${String.fromCharCode(65 + g)}`;
          const groupTeamIds = shuffledTeams.filter(t => t.group === groupName).map(t => t.id);
          groupRoundsList.push(generateRoundRobinRounds(groupTeamIds, !!tournament.homeAwayGroup, groupName));
        }

        // Interleave rounds from each group
        const maxRounds = Math.max(...groupRoundsList.map(r => r.length), 0);
        for (let r = 0; r < maxRounds; r++) {
          for (let g = 0; g < numGroups; g++) {
            if (groupRoundsList[g][r]) {
              orderedMatches.push(...groupRoundsList[g][r]);
            }
          }
        }
      } else if (tournament.type === 'knockout') {
        const shuffledTeams = shuffle<Team>(teams);
        if (shuffledTeams.length < 2) return onError('Need at least 2 teams for knockout');
        
        const result = await generateBrackets(shuffledTeams, 'knockout');
        if (Array.isArray(result)) {
          orderedMatches.push(...result);
        } else {
          return; // generateBrackets already called notify
        }
      } else {
        // Standard League (Single table)
        const teamIds = teams.map(t => t.id);
        const leagueRounds = generateRoundRobinRounds(teamIds, !!tournament.homeAwayGroup);
        for (const round of leagueRounds) {
          orderedMatches.push(...round);
        }
      }

      // Schedule matches day-by-day ensuring distinct teams on each day
      const MATCHES_PER_DAY = tournament.matchesPerDay || Math.max(1, Math.min(8, Math.floor(teams.length / 2)));
      const MATCH_DURATION = (tournament.matchDuration || 30) * 60 * 1000;
      const [startHour, startMin] = (tournament.startTime || '10:00').split(':').map(Number);
      
      const currentDayDate = new Date();
      currentDayDate.setDate(currentDayDate.getDate() + 1);
      currentDayDate.setHours(startHour, startMin, 0, 0);

      let currentKickoffTime = currentDayDate.getTime();
      let teamsPlayedToday = new Set<string>();
      let matchesTodayCount = 0;
      let dayIndex = 1;
      const MAX_DAYS = 365;

      const pendingMatches = [...orderedMatches];
      const scheduledMatches: any[] = [];

      while (pendingMatches.length > 0 && dayIndex <= MAX_DAYS) {
        // Check if we hit the matches per day limit
        if (matchesTodayCount >= MATCHES_PER_DAY) {
          currentDayDate.setDate(currentDayDate.getDate() + 1);
          currentDayDate.setHours(startHour, startMin, 0, 0);
          currentKickoffTime = currentDayDate.getTime();
          teamsPlayedToday.clear();
          matchesTodayCount = 0;
          dayIndex++;
          continue;
        }

        // Look for next match where NEITHER team has played today
        const nextMatchIdx = pendingMatches.findIndex(
          m => !teamsPlayedToday.has(m.teamAId) && !teamsPlayedToday.has(m.teamBId)
        );

        if (nextMatchIdx !== -1) {
          const [m] = pendingMatches.splice(nextMatchIdx, 1);
          scheduledMatches.push(cleanObj({
            ...m,
            kickoff: Timestamp.fromMillis(currentKickoffTime),
            scoreA: 0,
            scoreB: 0,
            status: 'scheduled',
            tournamentId: tournament.id,
            createdAt: serverTimestamp(),
          }));

          teamsPlayedToday.add(m.teamAId);
          teamsPlayedToday.add(m.teamBId);
          matchesTodayCount++;
          currentKickoffTime += MATCH_DURATION;
        } else {
          // No more remaining matches can be played today without repeating a team.
          // Advance to the next day so every day has fresh, distinct teams!
          currentDayDate.setDate(currentDayDate.getDate() + 1);
          currentDayDate.setHours(startHour, startMin, 0, 0);
          currentKickoffTime = currentDayDate.getTime();
          teamsPlayedToday.clear();
          matchesTodayCount = 0;
          dayIndex++;
        }
      }

      // Any remaining safety matches
      for (const m of pendingMatches) {
        scheduledMatches.push(cleanObj({
          ...m,
          scoreA: 0,
          scoreB: 0,
          status: 'scheduled',
          tournamentId: tournament.id,
          createdAt: serverTimestamp(),
        }));
      }

      for (const m of scheduledMatches) {
        await addDoc(collection(db, `/tournaments/${tournament.id}/matches`), m);
      }
      notify(`Fixtures generated! ${scheduledMatches.length} matches scheduled fairly across ${dayIndex} matchdays.`);
    } catch (err) {
      onError(err);
      handleFirestoreError(err, OperationType.WRITE, 'matches');
    } finally { setIsGenerating(false); }
  };

  const clearAndRegenerateFixtures = async () => {
    if (!canManage) return;
    if (hasAnyMatchStarted) {
      setShowRegenerateConfirm(false);
      return onError('Cannot regenerate fixtures once a match has started. Reset all matches to original state first.');
    }
    if (teams.length < 2) {
      setShowRegenerateConfirm(false);
      return onError('Need at least 2 teams to generate fixtures');
    }

    setShowRegenerateConfirm(false);
    setIsGenerating(true);
    try {
      // 1. Delete all existing matches and their events subcollections cleanly
      const matchesSnap = await getDocs(collection(db, `tournaments/${tournament.id}/matches`));
      for (const matchDoc of matchesSnap.docs) {
        const eventsSnap = await getDocs(collection(db, `tournaments/${tournament.id}/matches/${matchDoc.id}/events`));
        if (!eventsSnap.empty) {
          let evBatch = writeBatch(db);
          let evCount = 0;
          for (const ev of eventsSnap.docs) {
            evBatch.delete(ev.ref);
            evCount++;
            if (evCount % 400 === 0) {
              await evBatch.commit();
              evBatch = writeBatch(db);
            }
          }
          if (evCount % 400 !== 0) {
            await evBatch.commit();
          }
        }
      }

      if (!matchesSnap.empty) {
        let matchBatch = writeBatch(db);
        let mCount = 0;
        for (const mDoc of matchesSnap.docs) {
          matchBatch.delete(mDoc.ref);
          mCount++;
          if (mCount % 400 === 0) {
            await matchBatch.commit();
            matchBatch = writeBatch(db);
          }
        }
        if (mCount % 400 !== 0) {
          await matchBatch.commit();
        }
      }

      // 2. Reset tournament status back to upcoming if creator
      if (isCreator && tournament.status !== 'upcoming') {
        await updateDoc(doc(db, `tournaments/${tournament.id}`), {
          status: 'upcoming',
          updatedAt: serverTimestamp()
        });
      }

      // 3. Re-generate fixtures cleanly for all current teams
      await generateAutoSchedule();
    } catch (err) {
      onError(err);
      handleFirestoreError(err, OperationType.DELETE, `tournaments/${tournament.id}/matches`);
      setIsGenerating(false);
    }
  };

  const startPlayoffs = async () => {
    if (matches.some(m => m.group === 'Playoffs')) return onError('Playoffs already generated');
    if (tournament.type === 'league_playoff' || (tournament.type === 'league' && (tournament.advancingPerGroup || 0) > 0)) {
      if (leagueMatches.length === 0) {
        return onError('Please generate and schedule league fixtures first.');
      }
      if (!allLeagueMatchesFinished) {
        return onError(`Official playoffs can only be drawn once all league stage matches are complete. (${leagueRemainingMatchesCount} match${leagueRemainingMatchesCount > 1 ? 'es' : ''} remaining)`);
      }
    }
    const numAdvancing = tournament.advancingPerGroup || 2;
    const numGroups = tournament.type === 'league' ? 1 : (tournament.numberOfGroups || 1);
    const qualified: Team[] = [];
    
    if (numGroups === 1) {
      const standings = getStandingsForGroup(undefined);
      qualified.push(...standings.slice(0, numAdvancing));
    } else {
      for (let i = 0; i < numGroups; i++) {
        const standings = getStandingsForGroup(`Group ${String.fromCharCode(65 + i)}`);
        qualified.push(...standings.slice(0, numAdvancing));
      }
    }

    if (qualified.length < 2) return onError('Not enough teams qualified');
    
    setIsGenerating(true);
    try {
        const cleanObj = (obj: any) => {
          const newObj = { ...obj };
          Object.keys(newObj).forEach(key => {
            if (newObj[key] === undefined) delete newObj[key];
          });
          return newObj;
        };

        const createM = async (data: any) => (await addDoc(collection(db, `/tournaments/${tournament.id}/matches`), cleanObj({ 
          scoreA: 0, 
          scoreB: 0, 
          status: 'scheduled', 
          tournamentId: tournament.id, 
          group: 'Playoffs', 
          createdAt: serverTimestamp(), 
          ...data 
        }))).id;

        const createP = async (data: any) => {
          const tieId = `tie-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;
          const isHomeAway = !!tournament.homeAwayKnockout && data.round !== 'Final' && data.round !== 'Losers Final';
          const id1 = await createM({ ...data, ...(isHomeAway ? { leg: 1, tieId } : {}) });
          if (isHomeAway) {
            const id2 = await createM({
              ...data,
              leg: 2,
              tieId,
              teamAId: data.teamBId,
              teamBId: data.teamAId,
              placeholderA: data.placeholderB,
              placeholderB: data.placeholderA,
            });
            return { leg1Id: id1, leg2Id: id2 };
          }
          return { leg1Id: id1 };
        };
        const sId = (res: { leg1Id: string; leg2Id?: string }) =>
          res.leg2Id ? `${res.leg1Id},${res.leg2Id}` : res.leg1Id;

        // Special Case: Single Group with 2, 3, 4, 6, or 8 teams
        if (numGroups === 1) {
          const groupTeams = qualified;
          if (numAdvancing === 2) {
            // Direct Final
            await createP({ round: 'Final', teamAId: groupTeams[0].id, teamBId: groupTeams[1].id });
            notify('Grand Final generated!');
          } else if (numAdvancing === 3) {
             // Qualifier: 2nd vs 3rd, 1st direct to Final
             const finalRes = await createP({ round: 'Final', teamAId: groupTeams[0].id, placeholderB: `Winner of Qualifier` });
             await createP({ 
               round: 'Qualifier', 
               teamAId: groupTeams[1].id, 
               teamBId: groupTeams[2].id, 
               successorMatchId: sId(finalRes), 
               successorSide: 'B' 
             });
             notify('Qualifier and Final generated!');
          } else if (numAdvancing === 4) {
             // Semi-finals: 1st vs 4th, 2nd vs 3rd
             const finalRes = await createP({ round: 'Final', placeholderA: 'Winner SF1', placeholderB: 'Winner SF2' });
             const lfRes = tournament.hasLosersFinal
               ? await createP({ round: 'Losers Final', placeholderA: 'Loser SF1', placeholderB: 'Loser SF2' })
               : null;
             await createP({ 
               round: 'Semi-final', 
               teamAId: groupTeams[0].id, 
               teamBId: groupTeams[3].id, 
               successorMatchId: sId(finalRes), 
               successorSide: 'A',
               ...(lfRes ? { loserSuccessorMatchId: sId(lfRes), loserSuccessorSide: 'A' } : {})
             });
             await createP({ 
               round: 'Semi-final', 
               teamAId: groupTeams[1].id, 
               teamBId: groupTeams[2].id, 
               successorMatchId: sId(finalRes), 
               successorSide: 'B',
               ...(lfRes ? { loserSuccessorMatchId: sId(lfRes), loserSuccessorSide: 'B' } : {})
             });
             notify('Semi-finals and Final generated!');
          } else if (numAdvancing === 6 && groupTeams.length >= 6) {
             // Top 6 Playoff System:
             // 1st & 2nd direct into Semi-finals!
             // 3rd vs 6th & 4th vs 5th play in Playoffs
             const finalRes = await createP({ round: 'Final', placeholderA: 'Winner SF1', placeholderB: 'Winner SF2' });
             const lfRes = tournament.hasLosersFinal
               ? await createP({ round: 'Losers Final', placeholderA: 'Loser SF1', placeholderB: 'Loser SF2' })
               : null;

             // Semi-final 1: 1st Place vs Winner of Playoff 1 (3rd vs 6th)
             const sf1Res = await createP({
               round: 'Semi-final',
               teamAId: groupTeams[0].id,
               placeholderB: 'Winner Playoff (3rd vs 6th)',
               successorMatchId: sId(finalRes),
               successorSide: 'A',
               ...(lfRes ? { loserSuccessorMatchId: sId(lfRes), loserSuccessorSide: 'A' } : {})
             });

             // Semi-final 2: 2nd Place vs Winner of Playoff 2 (4th vs 5th)
             const sf2Res = await createP({
               round: 'Semi-final',
               teamAId: groupTeams[1].id,
               placeholderB: 'Winner Playoff (4th vs 5th)',
               successorMatchId: sId(finalRes),
               successorSide: 'B',
               ...(lfRes ? { loserSuccessorMatchId: sId(lfRes), loserSuccessorSide: 'B' } : {})
             });

             // Playoff 1: 3rd vs 6th (winner goes to SF1 against 1st place)
             await createP({
               round: 'Playoff',
               teamAId: groupTeams[2].id,
               teamBId: groupTeams[5].id,
               successorMatchId: sId(sf1Res),
               successorSide: 'B'
             });

             // Playoff 2: 4th vs 5th (winner goes to SF2 against 2nd place)
             await createP({
               round: 'Playoff',
               teamAId: groupTeams[3].id,
               teamBId: groupTeams[4].id,
               successorMatchId: sId(sf2Res),
               successorSide: 'B'
             });

             notify('Top 6 Playoffs & Semi-finals generated!');
          } else if (numAdvancing === 8 && groupTeams.length >= 8 && tournament.advancementType === 'ladder') {
             // Top 8 Ladder / Stepped-Bye System:
             // 1st & 2nd -> Direct to Semi-finals
             // 3rd & 4th -> Direct to Quarter-finals
             // 5th vs 8th & 6th vs 7th -> Play-in Round
             const finalRes = await createP({ round: 'Final', placeholderA: 'Winner SF1', placeholderB: 'Winner SF2' });
             const lfRes = tournament.hasLosersFinal
               ? await createP({ round: 'Losers Final', placeholderA: 'Loser SF1', placeholderB: 'Loser SF2' })
               : null;

             const sf1Res = await createP({
               round: 'Semi-final',
               teamAId: groupTeams[0].id,
               placeholderB: 'Winner QF1',
               successorMatchId: sId(finalRes),
               successorSide: 'A',
               ...(lfRes ? { loserSuccessorMatchId: sId(lfRes), loserSuccessorSide: 'A' } : {})
             });
             const sf2Res = await createP({
               round: 'Semi-final',
               teamAId: groupTeams[1].id,
               placeholderB: 'Winner QF2',
               successorMatchId: sId(finalRes),
               successorSide: 'B',
               ...(lfRes ? { loserSuccessorMatchId: sId(lfRes), loserSuccessorSide: 'B' } : {})
             });

             // QF1: 4th vs Winner Play-in 1 (5th vs 8th) -> Winner faces 1st in SF1
             const qf1Res = await createP({
               round: 'Quarter-final',
               teamAId: groupTeams[3].id,
               placeholderB: 'Winner Play-in (5th vs 8th)',
               successorMatchId: sId(sf1Res),
               successorSide: 'B'
             });

             // QF2: 3rd vs Winner Play-in 2 (6th vs 7th) -> Winner faces 2nd in SF2
             const qf2Res = await createP({
               round: 'Quarter-final',
               teamAId: groupTeams[2].id,
               placeholderB: 'Winner Play-in (6th vs 7th)',
               successorMatchId: sId(sf2Res),
               successorSide: 'B'
             });

             // Play-in 1: 5th vs 8th -> feeds QF1 against 4th
             await createP({
               round: 'Play-in',
               teamAId: groupTeams[4].id,
               teamBId: groupTeams[7].id,
               successorMatchId: sId(qf1Res),
               successorSide: 'B'
             });

             // Play-in 2: 6th vs 7th -> feeds QF2 against 3rd
             await createP({
               round: 'Play-in',
               teamAId: groupTeams[5].id,
               teamBId: groupTeams[6].id,
               successorMatchId: sId(qf2Res),
               successorSide: 'B'
             });

             notify('Top 8 Ladder (Play-in, Quarter-finals, Semi-finals & Final) generated!');
          } else if (numAdvancing === 8 && groupTeams.length >= 8) {
             // Top 8 Seeded Quarter-final Playoff System:
             // QF1: 1st vs 8th, QF2: 4th vs 5th -> SF1
             // QF3: 2nd vs 7th, QF4: 3rd vs 6th -> SF2
             const finalRes = await createP({ round: 'Final', placeholderA: 'Winner SF1', placeholderB: 'Winner SF2' });
             const lfRes = tournament.hasLosersFinal
               ? await createP({ round: 'Losers Final', placeholderA: 'Loser SF1', placeholderB: 'Loser SF2' })
               : null;

             const sf1Res = await createP({
               round: 'Semi-final',
               placeholderA: 'Winner QF1',
               placeholderB: 'Winner QF2',
               successorMatchId: sId(finalRes),
               successorSide: 'A',
               ...(lfRes ? { loserSuccessorMatchId: sId(lfRes), loserSuccessorSide: 'A' } : {})
             });
             const sf2Res = await createP({
               round: 'Semi-final',
               placeholderA: 'Winner QF3',
               placeholderB: 'Winner QF4',
               successorMatchId: sId(finalRes),
               successorSide: 'B',
               ...(lfRes ? { loserSuccessorMatchId: sId(lfRes), loserSuccessorSide: 'B' } : {})
             });

             await createP({
               round: 'Quarter-final',
               teamAId: groupTeams[0].id,
               teamBId: groupTeams[7].id,
               successorMatchId: sId(sf1Res),
               successorSide: 'A'
             });
             await createP({
               round: 'Quarter-final',
               teamAId: groupTeams[3].id,
               teamBId: groupTeams[4].id,
               successorMatchId: sId(sf1Res),
               successorSide: 'B'
             });
             await createP({
               round: 'Quarter-final',
               teamAId: groupTeams[1].id,
               teamBId: groupTeams[6].id,
               successorMatchId: sId(sf2Res),
               successorSide: 'A'
             });
             await createP({
               round: 'Quarter-final',
               teamAId: groupTeams[2].id,
               teamBId: groupTeams[5].id,
               successorMatchId: sId(sf2Res),
               successorSide: 'B'
             });

             notify('Top 8 Quarter-finals, Semi-finals & Final generated!');
          } else if (numAdvancing === 12 && groupTeams.length >= 12) {
             // Top 12 Playoff System:
             // 1st–4th -> Direct to Quarter-finals (Byes)
             // 5th–12th -> Play-in Round:
             //   Play-in (8th vs 9th) -> Winner faces 1st in QF1 -> SF1
             //   Play-in (5th vs 12th) -> Winner faces 4th in QF2 -> SF1
             //   Play-in (7th vs 10th) -> Winner faces 2nd in QF3 -> SF2
             //   Play-in (6th vs 11th) -> Winner faces 3rd in QF4 -> SF2
             const finalRes = await createP({ round: 'Final', placeholderA: 'Winner SF1', placeholderB: 'Winner SF2' });
             const lfRes = tournament.hasLosersFinal
               ? await createP({ round: 'Losers Final', placeholderA: 'Loser SF1', placeholderB: 'Loser SF2' })
               : null;

             const sf1Res = await createP({
               round: 'Semi-final',
               placeholderA: 'Winner QF1',
               placeholderB: 'Winner QF2',
               successorMatchId: sId(finalRes),
               successorSide: 'A',
               ...(lfRes ? { loserSuccessorMatchId: sId(lfRes), loserSuccessorSide: 'A' } : {})
             });
             const sf2Res = await createP({
               round: 'Semi-final',
               placeholderA: 'Winner QF3',
               placeholderB: 'Winner QF4',
               successorMatchId: sId(finalRes),
               successorSide: 'B',
               ...(lfRes ? { loserSuccessorMatchId: sId(lfRes), loserSuccessorSide: 'B' } : {})
             });

             // Top Half QFs: 1st vs W(8v9), 4th vs W(5v12)
             const qf1Res = await createP({
               round: 'Quarter-final',
               teamAId: groupTeams[0].id,
               placeholderB: 'Winner Play-in (8th vs 9th)',
               successorMatchId: sId(sf1Res),
               successorSide: 'A'
             });
             const qf2Res = await createP({
               round: 'Quarter-final',
               teamAId: groupTeams[3].id,
               placeholderB: 'Winner Play-in (5th vs 12th)',
               successorMatchId: sId(sf1Res),
               successorSide: 'B'
             });

             // Bottom Half QFs: 2nd vs W(7v10), 3rd vs W(6v11)
             const qf3Res = await createP({
               round: 'Quarter-final',
               teamAId: groupTeams[1].id,
               placeholderB: 'Winner Play-in (7th vs 10th)',
               successorMatchId: sId(sf2Res),
               successorSide: 'A'
             });
             const qf4Res = await createP({
               round: 'Quarter-final',
               teamAId: groupTeams[2].id,
               placeholderB: 'Winner Play-in (6th vs 11th)',
               successorMatchId: sId(sf2Res),
               successorSide: 'B'
             });

             // Play-in Round (5th–12th)
             await createP({
               round: 'Play-in',
               teamAId: groupTeams[7].id,
               teamBId: groupTeams[8].id,
               successorMatchId: sId(qf1Res),
               successorSide: 'B'
             });
             await createP({
               round: 'Play-in',
               teamAId: groupTeams[4].id,
               teamBId: groupTeams[11].id,
               successorMatchId: sId(qf2Res),
               successorSide: 'B'
             });
             await createP({
               round: 'Play-in',
               teamAId: groupTeams[6].id,
               teamBId: groupTeams[9].id,
               successorMatchId: sId(qf3Res),
               successorSide: 'B'
             });
             await createP({
               round: 'Play-in',
               teamAId: groupTeams[5].id,
               teamBId: groupTeams[10].id,
               successorMatchId: sId(qf4Res),
               successorSide: 'B'
             });

             notify('Top 12 Playoffs (Play-in, Quarter-finals, Semi-finals & Final) generated!');
          } else {
             // Standard bracket for other cases
             await generateBrackets(groupTeams, 'Playoffs');
          }
        } else {
          // Standard Group Stage advancement logic
          const result = await generateBrackets(qualified, 'Playoffs', { avoidSameGroup: true });
          if (Array.isArray(result)) {
              for (const m of result) {
                await addDoc(collection(db, `/tournaments/${tournament.id}/matches`), cleanObj({
                    ...m,
                    scoreA: 0, scoreB: 0, status: 'scheduled', tournamentId: tournament.id, createdAt: serverTimestamp(), group: 'Playoffs'
                }));
              }
              notify('Playoff brackets generated!');
          }
        }
    } catch (err) { 
      onError(err); 
      handleFirestoreError(err, OperationType.WRITE, 'matches'); 
    } finally { 
      setIsGenerating(false); 
    }
  };

  const generateNextRound = async () => {
    const playM = matches.filter(m => m.group === 'Playoffs');
    const rounds = ['Round of 16', 'Qualification', 'Qualifier', 'Playoff', 'Play-in', 'Quarter-final', 'Semi-final', 'Final'];
    // Find current round, considering 'Pre-quarter' alias
    const curR = [...rounds].reverse().find(r => 
      playM.some(m => m.round === r || (r === 'Round of 16' && m.round === 'Pre-quarter'))
    );
    const idx = rounds.indexOf(curR || '');
    if (idx === -1 || idx >= rounds.length - 1) return notify('Already at Final!');
    const nextR = rounds[idx + 1];
    const curRM = playM.filter(m => m.round === curR || (curR === 'Round of 16' && m.round === 'Pre-quarter'));
    if (!curRM.every(m => m.status === 'finished')) return onError('Finish all current round matches first');
    const winners: string[] = [];
    if (tournament.homeAwayKnockout) {
      const ties: Record<string, Match[]> = {};
      curRM.forEach(m => { if (m.tieId) (ties[m.tieId] = ties[m.tieId] || []).push(m); });
      Object.values(ties).forEach(ls => {
        const l1 = ls.find(m => m.leg === 1), l2 = ls.find(m => m.leg === 2);
        if (l1 && l2) {
          const aA = l1.scoreA + l2.scoreB, aB = l1.scoreB + l2.scoreA;
          winners.push(aA > aB ? l1.teamAId : aB > aA ? l1.teamBId : ((l2.pensA || 0) > (l2.pensB || 0) ? l2.teamAId : l2.teamBId));
        }
      });
    } else winners.push(...curRM.map(m => m.scoreA > m.scoreB ? m.teamAId : m.scoreB > m.scoreA ? m.teamBId : ((m.pensA || 0) > (m.pensB || 0) ? m.teamAId : m.teamBId)));
    if (winners.length < 2) return onError('Not enough winners');
    setIsGenerating(true);
    try {
      for (let i = 0; i < winners.length; i += 2) if (winners[i+1]) {
        const tId = `tie-${Date.now()}`;
        const m1Data = cleanObj({ teamAId: winners[i], teamBId: winners[i+1], scoreA: 0, scoreB: 0, status: 'scheduled', tournamentId: tournament.id, group: 'Playoffs', round: nextR, createdAt: serverTimestamp(), ...(tournament.homeAwayKnockout ? { leg: 1, tieId: tId } : {}) });
        await addDoc(collection(db, `/tournaments/${tournament.id}/matches`), m1Data);
        
        if (tournament.homeAwayKnockout) {
          const m2Data = cleanObj({ teamAId: winners[i+1], teamBId: winners[i], scoreA: 0, scoreB: 0, status: 'scheduled', tournamentId: tournament.id, group: 'Playoffs', round: nextR, createdAt: serverTimestamp(), leg: 2, tieId: tId });
          await addDoc(collection(db, `/tournaments/${tournament.id}/matches`), m2Data);
        }
      }
      notify(`${nextR} generated!`);
    } catch (err) { onError(err); } finally { setIsGenerating(false); }
  };

  const [isFollowing, setIsFollowing] = useState(false);
  const [followingId, setFollowingId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, `users/${user.uid}/following`), where('tournamentId', '==', tournament.id));
    return onSnapshot(q, (s) => { setIsFollowing(!s.empty); setFollowingId(s.empty ? null : s.docs[0].id); });
  }, [user, tournament.id]);

  const toggleFollow = async () => {
    if (!user) return notify('Please sign in to follow');
    try {
      if (isFollowing && followingId) { await deleteDoc(doc(db, `users/${user.uid}/following`, followingId)); notify('Unfollowed'); }
      else { await addDoc(collection(db, `users/${user.uid}/following`), { tournamentId: tournament.id, followedAt: serverTimestamp() }); notify('Following'); }
    } catch (err) { onError(err); }
  };

  useEffect(() => {
    return () => {
      if (shareStatusTimerRef.current) {
        window.clearTimeout(shareStatusTimerRef.current);
      }
    };
  }, []);

  const markShareStatus = (status: 'copied' | 'shared') => {
    setShareStatus(status);
    if (shareStatusTimerRef.current) {
      window.clearTimeout(shareStatusTimerRef.current);
    }
    shareStatusTimerRef.current = window.setTimeout(() => {
      setShareStatus('idle');
    }, 2200);
  };

  const getTournamentShareUrl = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('s');
    url.searchParams.delete('join');
    url.searchParams.delete('joinTournament');
    url.searchParams.delete('view');
    url.searchParams.delete('dtab');
    url.searchParams.set('t', tournament.id);
    return url.toString();
  };

  const getTournamentJoinUrl = () => {
    const slug = joinSlug || slugifyTournamentName(tournament.name);
    return `${window.location.origin}/?joinTournament=${encodeURIComponent(slug)}`;
  };

  const getTournamentJoinInviteMessage = () => {
    const joinUrl = getTournamentJoinUrl();
    const formatLabel =
      tournament.type === 'league_playoff'
        ? 'League + Playoffs'
        : tournament.type === 'knockout'
          ? 'Knockout'
          : 'League';
    const lines: string[] = [
      `🏆 You're invited to join *${tournament.name}* on Kickivo!`,
      `${isEfootball ? '🎮 eFootball · ' : '⚽ '}Format: ${formatLabel}${tournament.maxTeams ? ` · ${teams.length}/${tournament.maxTeams} Teams` : ''}`,
    ];
    if (isEfootball && (tournament.entryFee || tournament.prizeMoney)) {
      const feeParts = [
        tournament.entryFee ? `Entry: ${tournament.entryFee}` : '',
        tournament.prizeMoney ? `Prize: ${tournament.prizeMoney}` : '',
      ].filter(Boolean);
      if (feeParts.length > 0) lines.push(`💰 ${feeParts.join(' | ')}`);
    }
    lines.push('', 'Tap the link below to register your team:', joinUrl);
    return lines.join('\n');
  };

  const getWhatsAppJoinHref = () => {
    return `https://wa.me/?text=${encodeURIComponent(getTournamentJoinInviteMessage())}`;
  };

  const copyJoinLinkToClipboard = async () => {
    const joinUrl = getTournamentJoinUrl();
    let copied = false;
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(joinUrl);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = joinUrl;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.top = '-9999px';
        textarea.style.left = '-9999px';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setJoinLinkCopied(true);
      notify('Tournament join link copied!');
      window.setTimeout(() => setJoinLinkCopied(false), 2200);
    } else {
      onError('Unable to copy link automatically. Please select and copy the link shown.');
    }
  };

  const handleNativeShareJoinLink = async () => {
    const joinUrl = getTournamentJoinUrl();
    const sharePayload: ShareData = {
      title: `Join ${tournament.name}`,
      text: `You're invited to join ${tournament.name} on Kickivo! Register your team here:`,
      url: joinUrl,
    };
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        if (!navigator.canShare || navigator.canShare(sharePayload)) {
          await navigator.share(sharePayload);
          notify('Join link shared!');
          return;
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    await copyJoinLinkToClipboard();
  };

  const copyToClipboard = async (text: string) => {
    let copied = false;

    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.top = '-9999px';
        textarea.style.left = '-9999px';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      markShareStatus('copied');
      notify('Tournament link copied to clipboard!');
    } else {
      onError('Unable to copy link automatically. Please copy the URL from your browser address bar.');
    }
  };

  const handleShare = async () => {
    const shareUrl = getTournamentShareUrl();
    const sharePayload: ShareData = {
      title: tournament.name,
      text: `Check out ${tournament.name} on Kickivo!`,
      url: shareUrl,
    };

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        if (!navigator.canShare || navigator.canShare(sharePayload)) {
          await navigator.share(sharePayload);
          markShareStatus('shared');
          notify('Link shared successfully!');
          return;
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
      }
    }

    await copyToClipboard(shareUrl);
  };

  const getStandingsForGroup = (group?: string) => {
    const ts = group ? teams.filter(t => t.group === group) : teams;
    return ts.map(t => {
      const ms = matches.filter(m => (m.status === 'finished' || m.status === 'live') && m.group !== 'Playoffs' && (m.teamAId === t.id || m.teamBId === t.id));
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

  if (selectedMatch) return (
    <MatchScoringView 
      tournament={tournament} 
      match={selectedMatch} 
      teams={teams} 
      allPlayers={allPlayers} 
      onBack={() => { setSelectedMatch(null); setMatchInitialSubTab('timeline'); }} 
      isCreator={canManage} 
      notify={notify} 
      matches={matches}
      user={user}
      initialSubTab={matchInitialSubTab}
      onSelectPlayer={setSelectedProfilePlayer}
      onSelectTeam={(t) => { setSelectedMatch(null); setMatchInitialSubTab('timeline'); setSelectedTeam(t); }}
    />
  );
  if (selectedTeam) {
    const liveSelectedTeam = teams.find(t => t.id === selectedTeam.id) || selectedTeam;
    return (
    <>
      <TeamDetailView 
        tournament={tournament} 
        team={liveSelectedTeam} 
        onBack={() => setSelectedTeam(null)} 
        isCreator={canManage} 
        onSelectPlayer={setSelectedProfilePlayer}
        matches={matches}
        events={events}
        teams={teams}
        user={user}
        notify={notify}
        onSelectTeam={setSelectedTeam}
        onSelectMatch={(m) => { setMatchInitialSubTab('timeline'); setSelectedMatch(m); }}
        onOpenOpponentChat={isChatEnabled ? (teamAId, teamBId) => {
          setTeamChatInitialPair({ teamAId, teamBId: teamBId || undefined });
          setShowTeamChatsModal(true);
        } : undefined}
      />
      {selectedProfilePlayer && (
        <PlayerProfileModal
          player={selectedProfilePlayer}
          tournament={tournament}
          teams={teams}
          matches={matches}
          events={events}
          user={user}
          onClose={() => setSelectedProfilePlayer(null)}
          notify={notify}
        />
      )}
      {isChatEnabled && (
        <TeamChatsModal
          isOpen={showTeamChatsModal}
          onClose={() => {
            setShowTeamChatsModal(false);
            setTeamChatInitialPair(null);
          }}
          tournament={tournament}
          teams={teams}
          matches={matches}
          user={user}
          canManage={canManage}
          notify={notify}
          initialTeamAId={teamChatInitialPair?.teamAId}
          initialTeamBId={teamChatInitialPair?.teamBId}
        />
      )}
    </>
    );
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-3.5 sm:space-y-4">
      {/* Pending Co-Host / Editor Invitation Banner */}
      {pendingInviteToken && !isCreator && !isEditor && (
        <div className="p-3 sm:p-3.5 rounded-2xl bg-emerald-500/10 dark:bg-emerald-950/40 border border-emerald-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-emerald-500/20">
              <UserCheck className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300">Co-Host Editing Invitation</p>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                You've been invited as a verified Co-Host to score matches and manage <strong>{tournament.name}</strong>.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              onClick={() => {
                setPendingInviteToken(null);
                const url = new URL(window.location.href);
                url.searchParams.delete('editorKey');
                window.history.replaceState({}, '', url.toString());
              }}
              className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 transition"
            >
              Decline
            </button>
            <button
              onClick={acceptEditorInvite}
              className="px-4 py-1.5 rounded-xl text-xs font-black bg-emerald-500 hover:bg-emerald-600 text-white shadow-md shadow-emerald-500/20 active:scale-95 transition flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              {user ? 'Accept Co-Host Access' : 'Sign In to Accept'}
            </button>
          </div>
        </div>
      )}

      {/* Pending Team Manager Claim Banner */}
      {pendingClaimTeamId && pendingClaimKey && (() => {
        const targetTeam = teams.find(t => t.id === pendingClaimTeamId);
        if (!targetTeam || targetTeam.captainId || !targetTeam.claimToken) return null;
        return (
          <div className="p-3 sm:p-3.5 rounded-2xl bg-indigo-500/10 dark:bg-indigo-950/40 border border-indigo-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-indigo-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-indigo-500/20">
                <Shield className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-black uppercase tracking-wider text-indigo-800 dark:text-indigo-300">Team Manager Link</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Link your account to manage <strong>{targetTeam.name}</strong>, update your number, and chat with opponents.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <button
                type="button"
                onClick={clearClaimTeamParamsFromUrl}
                className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 transition cursor-pointer"
              >
                Dismiss
              </button>
              <button
                type="button"
                disabled={isClaimingTeam}
                onClick={() => acceptTeamManagerClaim(targetTeam)}
                className="px-4 py-1.5 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-500/20 active:scale-95 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                {isClaimingTeam ? 'Claiming...' : user ? `Manage ${targetTeam.name}` : 'Sign In to Manage'}
              </button>
            </div>
          </div>
        );
      })()}

      {/* Tournament Join Link Invitation Banner */}
      {hasPendingTournamentJoin && !canManage && (() => {
        const alreadyInTournament = !!(
          user &&
          (teams.some(t => t.creatorId === user.uid || t.captainId === user.uid) ||
            myJoinRequest?.status === 'accepted')
        );
        const isFull = teams.length >= (tournament.maxTeams || 64);

        return (
          <div className="p-3.5 sm:p-4 rounded-2xl bg-emerald-500/10 dark:bg-emerald-950/40 border border-emerald-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-start sm:items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-emerald-500/20">
                <UserPlus className="w-5 h-5" />
              </div>
              <div className="space-y-0.5">
                <p className="text-[11px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                  {alreadyInTournament
                    ? 'You Are Registered'
                    : hasAnyMatchStarted
                      ? 'Registration Closed'
                      : isFull
                        ? 'Tournament Full'
                        : myJoinRequest?.status === 'pending'
                          ? 'Join Request Pending'
                          : 'Tournament Join Invitation'}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {alreadyInTournament ? (
                    <>Your team is already registered in <strong>{tournament.name}</strong>.</>
                  ) : hasAnyMatchStarted ? (
                    <>Matches have already started in <strong>{tournament.name}</strong>, so new teams cannot join right now.</>
                  ) : isFull ? (
                    <>All {tournament.maxTeams} team spots in <strong>{tournament.name}</strong> are currently filled.</>
                  ) : myJoinRequest?.status === 'pending' ? (
                    <>Your request for <strong>{myJoinRequest.teamName}</strong> was sent to the host for approval.</>
                  ) : (
                    <>You&apos;ve been invited to join <strong>{tournament.name}</strong>. Submit your team details to register!</>
                  )}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto justify-end shrink-0">
              <button
                type="button"
                onClick={dismissTournamentJoinInvite}
                className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 transition cursor-pointer"
              >
                Dismiss
              </button>
              {!alreadyInTournament && !hasAnyMatchStarted && !isFull && (
                <button
                  type="button"
                  onClick={openJoinRequestModal}
                  className="px-4 py-2 rounded-xl text-xs font-black bg-emerald-500 hover:bg-emerald-600 text-white shadow-md shadow-emerald-500/20 active:scale-95 transition flex items-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>
                    {!user
                      ? 'Sign In & Join'
                      : myJoinRequest?.status === 'pending'
                        ? 'Edit Request'
                        : 'Join Tournament'}
                  </span>
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* Unified Premium Tournament Header Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 p-3.5 sm:p-4 md:p-5 shadow-xs flex flex-col gap-3.5 sm:gap-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
          <div className="space-y-2">
            {/* Top row: Only LIVE badge / status & Season Badge */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest text-white shrink-0 ${
                tournament.status === 'live' ? 'bg-emerald-500' : 
                (tournament.status === 'completed' || (tournament.status as string) === 'finished') ? 'bg-amber-500' : 
                'bg-slate-500'
              }`}>
                {tournament.status === 'live' && <span className="w-1.5 h-1.5 bg-white rounded-full block animate-ping shrink-0" />}
                {tournament.status === 'live' ? 'Ongoing' : tournament.status}
              </span>
              {isCreator ? (
                <button
                  type="button"
                  onClick={openEditSeasonModal}
                  title="Edit season details"
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-emerald-600 dark:hover:bg-emerald-400 transition-colors cursor-pointer shrink-0"
                >
                  <span>Season {tournament.seasonNumber || 1}{tournament.seasonYear ? ` · ${tournament.seasonYear}` : ''}</span>
                  <Edit3 className="w-2.5 h-2.5 opacity-80" />
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-slate-900 dark:bg-white text-white dark:text-slate-900 shrink-0">
                  Season {tournament.seasonNumber || 1}{tournament.seasonYear ? ` · ${tournament.seasonYear}` : ''}
                </span>
              )}
              {isEfootball && tournament.entryFee && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25 shrink-0">
                  <Coins className="w-2.5 h-2.5" />
                  Entry: {tournament.entryFee}
                </span>
              )}
              {isEfootball && tournament.prizeMoney && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 shrink-0">
                  <Trophy className="w-2.5 h-2.5" />
                  Prize: {tournament.prizeMoney}
                </span>
              )}
              {isFollowing && (
                <Heart className="w-3.5 h-3.5 text-rose-500 fill-rose-500 shrink-0" />
              )}
            </div>

            {/* Second row: Tournament title (balanced display typography) and Description */}
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <h1 className="text-xl md:text-2.5xl font-black tracking-tight leading-tight text-slate-950 dark:text-white">{tournament.name}</h1>
                {isCreator && (
                  <button
                    type="button"
                    onClick={openEditSeasonModal}
                    title="Edit tournament name & details"
                    aria-label="Edit tournament name"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition cursor-pointer shrink-0"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {tournament.description && (
                <p className="text-slate-500 dark:text-slate-400 font-medium text-xs max-w-2xl leading-relaxed">{tournament.description}</p>
              )}
            </div>

            {/* Dropdown toggle for tournament info & actions */}
            <div className="flex items-center gap-2 flex-wrap pt-0.5">
              <button 
                type="button"
                onClick={() => setShowDetails(!showDetails)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer border border-slate-200/60 dark:border-slate-700/60 shadow-2xs"
                title={showDetails ? 'Hide tournament info and actions' : 'Show tournament info and actions'}
              >
                <span>Info & Actions</span>
                <ChevronDown className={`w-3 h-3 transition-transform duration-200 ${showDetails ? 'rotate-180' : ''}`} />
              </button>
              {!isOnline && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  <WifiOff className="w-3 h-3" />
                  <span>{matches.length > 0 ? 'Viewing Cached Fixtures' : 'Offline — Not Cached Yet'}</span>
                </span>
              )}
            </div>

            {/* Dropdown containing format, game, visibility chips and actions */}
            <AnimatePresence>
              {showDetails && (
                <motion.div 
                  initial={{ opacity: 0, height: 0, y: -4 }}
                  animate={{ opacity: 1, height: 'auto', y: 0 }}
                  exit={{ opacity: 0, height: 0, y: -4 }}
                  transition={{ duration: 0.15 }}
                  className="space-y-2.5 overflow-hidden p-2.5 sm:p-3 bg-slate-50 dark:bg-slate-950/60 rounded-xl border border-slate-200/70 dark:border-slate-800/80 shadow-2xs"
                >
                  {/* Tournament Info Chips (league playoff, eFootball, Public/Link Only) */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[9px] font-black text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-1 rounded-full uppercase tracking-wider shadow-2xs">
                      {tournament.type?.replace('_', ' ')}
                    </span>
                    {(tournament.category === 'efootball' || tournament.isEfootball) && (
                      <span className="text-[9px] font-black text-indigo-500 dark:text-indigo-400 bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200/60 dark:border-indigo-800/60 px-2.5 py-1 rounded-full uppercase tracking-wider flex items-center gap-1 shadow-2xs">
                        🎮 eFootball
                      </span>
                    )}
                    {tournament.isPublic === false ? (
                      <span className="text-[9px] font-black text-amber-600 dark:text-amber-400 bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-800/60 px-2.5 py-1 rounded-full uppercase tracking-wider flex items-center gap-1 shadow-2xs">
                        <Lock className="w-2.5 h-2.5" /> Link Only
                      </span>
                    ) : (
                      <span className="text-[9px] font-black text-emerald-600 dark:text-emerald-400 bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200/60 dark:border-emerald-800/60 px-2.5 py-1 rounded-full uppercase tracking-wider flex items-center gap-1 shadow-2xs">
                        <Globe className="w-2.5 h-2.5" /> Public
                      </span>
                    )}
                  </div>

                  <div className="h-[1px] bg-slate-200/60 dark:bg-slate-800/60 w-full" />

                  {/* Actions inside dropdown */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {/* Copy Link button inside dropdown */}
                    <button 
                      type="button"
                      onClick={() => copyToClipboard(getTournamentShareUrl())}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-bold transition-all border shadow-sm active:scale-95 cursor-pointer ${
                        shareStatus === 'copied'
                          ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700 text-emerald-600 dark:text-emerald-400'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-emerald-500 hover:border-emerald-200'
                      }`}
                      title="Copy tournament link to clipboard"
                    >
                      {shareStatus === 'copied' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                      <span>{shareStatus === 'copied' ? 'Link Copied' : 'Copy Link'}</span>
                    </button>

                    {/* Join Link (WhatsApp Invite) Button inside dropdown for Admins */}
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => setShowJoinLinkModal(true)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-bold transition-all border shadow-sm cursor-pointer bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20"
                        title="Get shareable join link for WhatsApp"
                      >
                        <UserPlus className="w-3 h-3 text-emerald-500" />
                        <span>Join Link</span>
                      </button>
                    )}

                    {/* Co-Hosts / Editors Access Button inside dropdown */}
                    {(isCreator || isEditor) && (
                      <button 
                        onClick={() => setShowCoHostModal(true)} 
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-bold transition-all border shadow-sm cursor-pointer ${
                          isEditor && !isCreator
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/20'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-emerald-500 hover:border-emerald-200'
                        }`}
                        title="Manage Co-Hosts and Editing Access"
                      >
                        <UserCheck className="w-3 h-3 text-emerald-500" />
                        <span>{isCreator ? 'Co-Hosts' : 'Co-Host Active'}</span>
                        {(tournament.editors?.length || 0) > 0 && (
                          <span className="w-4 h-4 rounded-full bg-emerald-500 text-white text-[9px] flex items-center justify-center font-black">
                            {tournament.editors?.length}
                          </span>
                        )}
                      </button>
                    )}

                    {/* Visibility Toggle for Creator inside dropdown */}
                    {isCreator && (
                      <button 
                        type="button"
                        onClick={togglePublicVisibility}
                        disabled={isUpdatingVisibility}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-bold transition-all border shadow-sm cursor-pointer ${
                          tournament.isPublic !== false
                            ? 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-amber-300 hover:text-amber-600'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-emerald-300 hover:text-emerald-600'
                        }`}
                        title={tournament.isPublic !== false ? 'Tournament is Public. Click to switch to Private (Link Only).' : 'Tournament is Private (Link Only). Click to switch to Public.'}
                      >
                        {tournament.isPublic !== false ? (
                          <>
                            <Lock className="w-3 h-3 text-amber-500" />
                            <span>Make Private</span>
                          </>
                        ) : (
                          <>
                            <Globe className="w-3 h-3 text-emerald-500" />
                            <span>Make Public</span>
                          </>
                        )}
                      </button>
                    )}
                    {/* Toggle Opponent Team Chat for Creator inside dropdown */}
                    {isCreator && (
                      <button
                        type="button"
                        onClick={toggleChatEnabled}
                        disabled={isUpdatingChatSetting}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-bold transition-all border shadow-sm cursor-pointer disabled:opacity-50 ${
                          isChatEnabled
                            ? 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-rose-300 hover:text-rose-600'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-emerald-300 hover:text-emerald-600'
                        }`}
                        title={isChatEnabled ? 'Remove opponent team chat from this tournament' : 'Enable opponent team chat for this tournament'}
                      >
                        <MessageSquare className={`w-3 h-3 ${isChatEnabled ? 'text-rose-500' : 'text-emerald-500'}`} />
                        <span>{isChatEnabled ? 'Disable Chat' : 'Enable Chat'}</span>
                      </button>
                    )}
                    {/* Edit Name, Season & Details Button for Creator inside dropdown */}
                    {isCreator && (
                      <button
                        type="button"
                        onClick={openEditSeasonModal}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-bold transition-all border shadow-sm cursor-pointer bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-emerald-300 hover:text-emerald-600"
                        title="Edit Tournament Name, Season Number, Year & Details"
                      >
                        <Edit3 className="w-3 h-3 text-emerald-500" />
                        <span>Edit Name &amp; Season</span>
                      </button>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Third row: Follow, Share CTA, and Winner Badge if exists */}
            <div className="flex items-center gap-2.5 flex-wrap">
              <button 
                type="button"
                onClick={toggleFollow} 
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[10px] font-bold transition-all border shadow-sm cursor-pointer whitespace-nowrap shrink-0 ${
                  isFollowing 
                    ? 'text-rose-500 bg-rose-50/50 dark:bg-rose-950/20 border-rose-200/50 hover:bg-rose-100/50' 
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-rose-500 hover:border-rose-200 dark:hover:text-rose-400'
                }`}
              >
                <Heart className={`w-3 h-3 ${isFollowing ? 'fill-rose-500 text-rose-500' : ''}`} />
                <span>{isFollowing ? 'Following' : 'Follow'}</span>
              </button>
              <button
                type="button"
                onClick={handleShare}
                aria-label="Share tournament"
                title="Share tournament link"
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[10px] font-bold transition-all border shadow-sm active:scale-95 cursor-pointer whitespace-nowrap shrink-0 ${
                  shareStatus !== 'idle'
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700 text-emerald-600 dark:text-emerald-400'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 hover:border-emerald-300 dark:hover:border-emerald-700'
                }`}
              >
                {shareStatus !== 'idle' ? (
                  <Check className="w-3 h-3 text-emerald-500" />
                ) : (
                  <Share2 className="w-3 h-3" />
                )}
                <span>
                  {shareStatus === 'copied'
                    ? 'Link Copied'
                    : shareStatus === 'shared'
                      ? 'Shared'
                      : 'Share'}
                </span>
              </button>
              {canManage && (
                <button
                  type="button"
                  onClick={() => setShowJoinLinkModal(true)}
                  aria-label="Share tournament join link"
                  title="Get join link to share on WhatsApp"
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[10px] font-black transition-all border shadow-sm active:scale-95 cursor-pointer whitespace-nowrap shrink-0 bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300/80 dark:border-emerald-700/70 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40"
                >
                  <UserPlus className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  <span>Join Link</span>
                </button>
              )}
              {isChatEnabled && (canManage || myOwnedTeams.length > 0) && teams.length >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    setTeamChatInitialPair(myOwnedTeams[0] ? { teamAId: myOwnedTeams[0].id } : null);
                    setShowTeamChatsModal(true);
                  }}
                  aria-label="Open opponent team chats"
                  title="Chat with teams you are going to play or already played"
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[10px] font-black transition-all border shadow-sm active:scale-95 cursor-pointer whitespace-nowrap shrink-0 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-400"
                >
                  <MessageSquare className="w-3 h-3 text-emerald-500" />
                  <span>Team Chats</span>
                </button>
              )}
              {(() => {
                const fin = matches.find(m => m.round === 'Final' && m.status === 'finished');
                if (fin) {
                  const champId = (fin.scoreA > fin.scoreB || (fin.scoreA===fin.scoreB && (fin.pensA||0)>(fin.pensB||0))) ? fin.teamAId : fin.teamBId;
                  const champ = teams.find(t => t.id === champId);
                  if (champ) return (
                    <div className="flex items-center gap-1.5 bg-amber-50 border border-amber-200 px-3 py-1 rounded-full text-[10px] select-none font-bold">
                      <Trophy className="w-3.5 h-3.5 text-amber-500" />
                      <span className="text-amber-700">{champ.name}</span>
                      <span className="text-[8px] font-black text-amber-400 uppercase tracking-widest ml-1">Champions</span>
                    </div>
                  );
                }
                return null;
              })()}
            </div>
          </div>

          {/* Header Action Controls */}
          <div className="flex gap-2.5 flex-wrap items-center md:items-end shrink-0">
            {canManage ? (
              <>
                {pendingJoinRequests.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('teams')}
                    className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-full text-xs font-black flex items-center gap-1.5 shadow-md shadow-amber-500/20 transition-all cursor-pointer animate-pulse"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{pendingJoinRequests.length} Join Request{pendingJoinRequests.length === 1 ? '' : 's'}</span>
                  </button>
                )}
                {matches.length === 0 ? (
                  <button onClick={generateAutoSchedule} disabled={isGenerating} className="px-3.5 py-2 bg-slate-950 hover:bg-slate-800 text-white rounded-full text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm disabled:opacity-50 cursor-pointer">
                    <RefreshCw className={`w-3 h-3 ${isGenerating ? 'animate-spin' : ''}`} />
                    Auto-Fixtures
                  </button>
                ) : !hasAnyMatchStarted ? (
                  <button
                    type="button"
                    onClick={() => setShowRegenerateConfirm(true)}
                    disabled={isGenerating}
                    className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm disabled:opacity-50 cursor-pointer ${
                      unscheduledTeamsCount > 0
                        ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-amber-500/20'
                        : 'bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
                    }`}
                    title="Delete old fixtures and generate new fixtures with all teams"
                  >
                    <RefreshCw className={`w-3 h-3 ${isGenerating ? 'animate-spin' : ''}`} />
                    <span>Regenerate Fixtures{unscheduledTeamsCount > 0 ? ` (+${unscheduledTeamsCount})` : ''}</span>
                  </button>
                ) : null}
                {(tournament.type === 'league_playoff' || (tournament.type === 'league' && (tournament.advancingPerGroup || 0) > 0)) && matches.length > 0 && !matches.some(m => m.group === 'Playoffs') && allLeagueMatchesFinished && (
                  <button 
                    onClick={startPlayoffs} 
                    disabled={isGenerating} 
                    className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-full text-xs font-bold flex items-center gap-1.5 shadow-md shadow-emerald-500/20 transition-all cursor-pointer"
                  >
                    <Trophy className="w-3.5 h-3.5" />
                    <span>Start Playoffs</span>
                  </button>
                )}
                {!allMatchesScheduled && (
                  <button onClick={() => setShowAddMatch(true)} className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-full text-xs font-bold flex items-center gap-1.5 shadow-md shadow-emerald-500/10 transition-all cursor-pointer">
                    <Calendar className="w-3 h-3" />
                    Schedule Match
                  </button>
                )}
              </>
            ) : (
              !hasAnyMatchStarted &&
              teams.length < (tournament.maxTeams || 64) &&
              (!user || !teams.some(t => t.creatorId === user.uid || t.captainId === user.uid)) && (
                myJoinRequest?.status === 'pending' ? (
                  <button
                    type="button"
                    onClick={openJoinRequestModal}
                    className="px-4 py-2 bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:bg-amber-500/20 transition"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>Request Pending</span>
                  </button>
                ) : myJoinRequest?.status === 'accepted' ? (
                  <span className="px-3.5 py-2 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 rounded-full text-xs font-black flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5" />
                    <span>Request Accepted</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={openJoinRequestModal}
                    className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-full text-xs font-black flex items-center gap-1.5 shadow-md shadow-emerald-500/20 transition-all active:scale-95 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{myJoinRequest?.status === 'rejected' ? 'Request Again' : 'Request to Join'}</span>
                  </button>
                )
              )
            )}
          </div>
        </div>

        {/* Live Matches Scoreboard Strip (Highly Aligned, Embedded inside header card) */}
        {liveMatches.length > 0 && (
          <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2">
            <div className="flex items-center justify-between pb-0.5">
              <div className="flex items-center gap-1.5 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400 border border-emerald-100/65 dark:border-emerald-900/30 px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest leading-none select-none">
                <span className="relative flex h-1.5 w-1.5 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
                </span>
                <span>Live Matches</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {liveMatches.map(m => {
                const tA = teams.find(t => t.id === m.teamAId);
                const tB = teams.find(t => t.id === m.teamBId);
                const possibleA = !tA ? getPossibleTeamsForMatchSlot(m, matches, teams, 'A') : [];
                const possibleB = !tB ? getPossibleTeamsForMatchSlot(m, matches, teams, 'B') : [];
                const nameA = tA?.name || (possibleA.length > 0 ? formatPossibleOpponentsLabel(possibleA).compact : (m.placeholderA || 'TBD'));
                const nameB = tB?.name || (possibleB.length > 0 ? formatPossibleOpponentsLabel(possibleB).compact : (m.placeholderB || 'TBD'));
                return (
                  <div 
                    key={m.id} 
                    onClick={() => setSelectedMatch(m)}
                    className="bg-slate-50 dark:bg-slate-900 hover:bg-white dark:hover:bg-slate-950 rounded-xl border border-slate-100 dark:border-slate-800 hover:border-emerald-300 transition-all p-2.5 sm:p-3 cursor-pointer shadow-2xs relative group flex flex-col justify-between"
                  >
                    {/* Top aligned metadata row */}
                    <div className="flex items-center justify-between text-[8px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-2 border-b border-slate-100/50 dark:border-slate-800/50 pb-1 flex-wrap gap-1">
                      <span className="text-slate-500/90 flex items-center gap-1.5 shrink-0">
                        <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" />
                        {m.round || m.group || 'Live'}
                      </span>
                      {m.kickoff && (
                        <span className="font-semibold text-slate-400 shrink-0">
                          {m.kickoff.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </div>
                    
                    {/* Perfectly centered scoreboard row */}
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                      {/* Left team name list align container (Team A) */}
                      <div className="flex items-center gap-2 justify-end min-w-0">
                        <span className="text-[11px] font-black text-slate-800 dark:text-slate-200 truncate text-right group-hover:text-emerald-600 transition-colors">
                          {nameA}
                        </span>
                        {renderTeamLogo(tA?.logoURL, nameA, "w-5 h-5")}
                      </div>

                      {/* Score badge perfectly centered vertically */}
                      <div className="flex items-center gap-1 bg-white dark:bg-slate-950 px-2 py-0.5 rounded-lg border border-slate-100 dark:border-slate-850 shadow-2xs shrink-0 min-w-[34px] justify-center mx-1">
                        <span className="text-[11px] font-black text-slate-900 dark:text-slate-100 tabular-nums">{m.scoreA}</span>
                        <span className="text-[9px] text-slate-300 font-bold">:</span>
                        <span className="text-[11px] font-black text-slate-900 dark:text-slate-100 tabular-nums">{m.scoreB}</span>
                      </div>

                      {/* Right team name list align container (Team B) */}
                      <div className="flex items-center gap-2 justify-start min-w-0">
                        {renderTeamLogo(tB?.logoURL, nameB, "w-5 h-5")}
                        <span className="text-[11px] font-black text-slate-800 dark:text-slate-200 truncate text-left group-hover:text-emerald-600 transition-colors">
                          {nameB}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Next Season Prompt Banner when Tournament Completes (Host Only) */}
      {isCreator && isTournamentCompleted && !hasLaterSeason && (
        <div className="bg-gradient-to-r from-emerald-500/10 via-amber-500/10 to-emerald-500/10 border border-emerald-500/30 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-emerald-500/20">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                Season {tournament.seasonNumber || 1} Complete!
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Ready for <strong>Season {(tournament.seasonNumber || 1) + 1}</strong>? Pick returning teams, remove old teams, or add new challengers.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowGenerateNextSeason(true)}
            className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-600 text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-md shadow-emerald-500/20 active:scale-95 transition flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Generate Season {(tournament.seasonNumber || 1) + 1}</span>
          </button>
        </div>
      )}

      {/* Private / Link-Only Tournament Helper Banner */}
      {tournament.isPublic === false && (
        <div className="bg-amber-500/10 dark:bg-amber-950/20 border border-amber-500/25 rounded-xl p-2.5 sm:p-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 text-xs">
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
            <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="text-[11px]">
              <strong>Private (Link-Only) Tournament:</strong> Hidden from public discovery. Anyone with this link can view and join.
            </span>
          </div>
          <button
            type="button"
            onClick={() => copyToClipboard(getTournamentShareUrl())}
            className="px-3 py-1 bg-amber-500 hover:bg-amber-600 text-white font-bold text-[10px] uppercase tracking-wider rounded-lg transition flex items-center gap-1.5 shrink-0 shadow-2xs active:scale-95 cursor-pointer"
          >
            {shareStatus === 'copied' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
            <span>{shareStatus === 'copied' ? 'Copied' : 'Copy Link'}</span>
          </button>
        </div>
      )}

      {/* Inside Tournament Search Results: Show matching team names */}
      {searchQuery && (
        <div className="bg-emerald-50 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-800/60 rounded-2xl p-3 sm:p-4 space-y-2.5 animate-fade-in shadow-2xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200">
                Teams matching &ldquo;{searchQuery}&rdquo;
              </h4>
            </div>
            <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 px-2 py-0.5 rounded-full border border-slate-200/60 dark:border-slate-800">
              {teams.filter(t => {
                const q = searchQuery.trim().toLowerCase();
                return t.name.toLowerCase().includes(q) || (t.shortName && t.shortName.toLowerCase().includes(q));
              }).length} found
            </span>
          </div>
          {teams.filter(t => {
            const q = searchQuery.trim().toLowerCase();
            return t.name.toLowerCase().includes(q) || (t.shortName && t.shortName.toLowerCase().includes(q));
          }).length === 0 ? (
            <p className="text-xs text-slate-400 italic">No teams found matching &ldquo;{searchQuery}&rdquo; in this tournament.</p>
          ) : (
            <div className="flex items-center gap-2 flex-wrap">
              {teams.filter(t => {
                const q = searchQuery.trim().toLowerCase();
                return t.name.toLowerCase().includes(q) || (t.shortName && t.shortName.toLowerCase().includes(q));
              }).map(t => (
                <button
                  key={t.id}
                  onClick={() => setSelectedTeam(t)}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition cursor-pointer shadow-2xs group"
                >
                  <div className="w-5 h-5 flex items-center justify-center shrink-0">
                    {renderTeamLogo(t.logoURL, t.name, "w-5 h-5")}
                  </div>
                  <span className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-emerald-500">{t.name}</span>
                  {t.shortName && (
                    <span className="text-[9px] font-mono font-black uppercase text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-1 rounded">
                      {t.shortName}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex items-center gap-4 md:gap-7 border-b border-slate-200 dark:border-slate-800 overflow-x-auto scrollbar-hide no-scrollbar pt-1">
        {(['matches', 'standings', 'teams', 'knockout', 'stats', 'seasons'] as const)
          .filter(t => {
            if (isEfootball && t === 'stats') return false;
            if (t === 'standings' && tournament.type === 'knockout') return false;
            if (t === 'knockout') {
              return tournament.type === 'knockout' || isMixedLeague || hasKnockoutFixtures;
            }
            return true;
          })
          .map(tab => {
            const label = tab === 'stats' ? 'Leaderboards' : tab === 'knockout' ? 'Knockout' : tab === 'seasons' ? 'Seasons' : tab;
            const knockoutCount = matches.filter(m => isKnockoutMatch(tournament, m)).length;
            const count = tab === 'teams' ? teams.length : tab === 'matches' ? matches.length : tab === 'knockout' ? (knockoutCount > 0 ? knockoutCount : null) : null;
            return (
              <button 
                key={tab} 
                onClick={() => setActiveTab(tab)} 
                className={`pb-2.5 sm:pb-3 text-xs md:text-sm font-bold uppercase tracking-wider relative whitespace-nowrap transition-colors flex items-center gap-1.5 ${activeTab === tab ? 'text-emerald-500' : 'text-slate-400 hover:text-slate-600'}`}
              >
                {label}
                {count !== null && (
                  <span className={`px-2 py-0.5 rounded-full text-[10px] ${activeTab === tab ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400' : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500'}`}>
                    {count}
                  </span>
                )}
                {activeTab === tab && <motion.div layoutId="tab-underline" className="absolute bottom-0 left-0 right-0 h-0.5 bg-emerald-500 rounded-full" />}
              </button>
            );
          })}
      </div>

      <AnimatePresence mode="wait">
        {activeTab === 'matches' && (
          <MatchesModule
            tournament={tournament}
            matches={matches}
            teams={teams}
            onSelectMatch={(m) => { setMatchInitialSubTab('timeline'); setSelectedMatch(m); }}
            onSelectTeam={setSelectedTeam}
            canChatMatch={canChatMatch}
            onOpenMatchChat={(m) => { setMatchInitialSubTab('chat'); setSelectedMatch(m); }}
            canManage={canManage}
            notify={notify}
          />
        )}

        {activeTab === 'knockout' && (
          <TournamentBracketTreeView
            tournament={tournament}
            matches={matches}
            teams={teams}
            onSelectMatch={setSelectedMatch}
            onSelectTeam={setSelectedTeam}
            canManage={canManage}
            allLeagueMatchesFinished={allLeagueMatchesFinished}
            leagueRemainingMatchesCount={leagueRemainingMatchesCount}
            leagueMatchesTotal={leagueMatches.length}
            onGenerateBrackets={async () => {
              if (tournament.type === 'knockout') {
                const shuffledTeams = shuffle<Team>(teams);
                if (shuffledTeams.length < 2) return onError('Need at least 2 teams for knockout');
                await generateBrackets(shuffledTeams, 'knockout');
              } else if (isMixedLeague) {
                await startPlayoffs();
              }
            }}
          />
        )}

        {activeTab === 'standings' && (
          <PointTableModule
            tournament={tournament}
            teams={teams}
            matches={matches}
            onSelectTeam={setSelectedTeam}
          />
        )}

        {/* Removed inline standings body */}




          {activeTab === 'teams' && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-4">
            {/* Pending Team Join Requests for Host / Co-Hosts */}
            {canManage && pendingJoinRequests.length > 0 && (
              <div className="p-4 sm:p-5 rounded-3xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-300/60 dark:border-amber-700/50 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                      <UserPlus className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                        Join Requests ({pendingJoinRequests.length})
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Accept squads to add them directly into {tournament.name}.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {pendingJoinRequests.map(req => (
                    <div key={req.id} className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 flex items-center justify-between gap-3 shadow-2xs">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="shrink-0">
                          {renderTeamLogo(req.logoURL, req.teamName, 'w-11 h-11')}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-black text-sm text-slate-900 dark:text-white truncate">{req.teamName}</span>
                            {req.shortName && (
                              <span className="text-[9px] font-mono font-black uppercase text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded">
                                {req.shortName}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">Requested by {req.userName}</p>
                          {req.teamNumber && (
                            <p className="text-[11px] font-mono font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-0.5 tabular-nums">
                              <Phone className="w-3 h-3 shrink-0" />
                              <span>{req.teamNumber}</span>
                            </p>
                          )}
                          {req.message && (
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 italic mt-0.5 line-clamp-2">&ldquo;{req.message}&rdquo;</p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={processingRequestId === req.id}
                          onClick={() => handleAcceptJoinRequest(req)}
                          className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-[11px] font-black uppercase tracking-wider flex items-center gap-1 shadow-sm active:scale-95 transition cursor-pointer disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{processingRequestId === req.id ? '...' : 'Accept'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={processingRequestId === req.id}
                          onClick={() => handleRejectJoinRequest(req)}
                          className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-slate-500 hover:text-rose-500 transition cursor-pointer disabled:opacity-50"
                          title="Decline request"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {canManage && matches.length > 0 && (
              hasAnyMatchStarted ? (
                <div className="p-3.5 rounded-2xl border bg-slate-50 dark:bg-slate-900/70 border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 flex items-start sm:items-center gap-2.5 text-xs">
                  <Lock className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0 text-slate-400" />
                  <p className="leading-relaxed">
                    <strong>Fixtures &amp; teams locked:</strong> Matches have already started. Reset all matches to their original scheduled state (0&ndash;0) if you want to add teams or regenerate fixtures.
                  </p>
                </div>
              ) : (
                <div className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  unscheduledTeamsCount > 0
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-200'
                    : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}>
                  <div className="flex items-start sm:items-center gap-2.5 text-xs">
                    <AlertTriangle className={`w-4 h-4 shrink-0 mt-0.5 sm:mt-0 ${unscheduledTeamsCount > 0 ? 'text-amber-500' : 'text-slate-400'}`} />
                    <p className="leading-relaxed">
                      {unscheduledTeamsCount > 0 ? (
                        <>
                          <strong>{unscheduledTeamsCount} new team{unscheduledTeamsCount > 1 ? 's' : ''} added</strong> after fixtures were generated. Regenerate fixtures to delete the old schedule and include all {teams.length} teams.
                        </>
                      ) : (
                        <>
                          Fixtures already generated ({matches.length} matches). If you add new teams, regenerate fixtures to delete the old matches and draw fresh fixtures.
                        </>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowRegenerateConfirm(true)}
                    disabled={isGenerating}
                    className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shrink-0 transition cursor-pointer disabled:opacity-50 ${
                      unscheduledTeamsCount > 0
                        ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-sm'
                        : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500'
                    }`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
                    <span>Regenerate Fixtures</span>
                  </button>
                </div>
              )
            )}

            {!hasAnyMatchStarted && (canManage ? (
              <div className="flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowJoinLinkModal(true)}
                  className="bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-700/70 px-5 py-3 rounded-full text-xs font-black shadow-xs flex items-center gap-2 cursor-pointer active:scale-95 transition"
                >
                  <LinkIcon className="w-4 h-4 text-emerald-500" />
                  Share Join Link
                </button>
                <button
                  type="button"
                  onClick={() => { setSelectedEmblemId(''); setShowAddTeam(true); }}
                  className="bg-emerald-500 hover:bg-emerald-600 text-white px-6 py-3 rounded-full text-xs font-black shadow-lg flex items-center gap-2 cursor-pointer active:scale-95 transition"
                >
                  <Plus className="w-4 h-4" />
                  Add Team
                </button>
              </div>
            ) : (teams.length < (tournament.maxTeams || 64) && (!user || !teams.some(t => t.creatorId === user.uid || t.captainId === user.uid))) && (
              <div className="flex justify-end">
                {myJoinRequest?.status === 'pending' ? (
                  <button
                    type="button"
                    onClick={openJoinRequestModal}
                    className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-6 py-3 rounded-full text-xs font-black flex items-center gap-2 cursor-pointer"
                  >
                    <Clock className="w-4 h-4" />
                    Join Request Pending (Edit)
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={openJoinRequestModal}
                    className="bg-emerald-500 hover:bg-emerald-600 text-white px-6 py-3 rounded-full text-xs font-black shadow-lg flex items-center gap-2 cursor-pointer active:scale-95 transition"
                  >
                    <UserPlus className="w-4 h-4" />
                    {myJoinRequest?.status === 'rejected' ? 'Request Again' : 'Request to Join Tournament'}
                  </button>
                )}
              </div>
            ))}
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-6">
              {(() => {
                const q = searchQuery.trim().toLowerCase();
                const displayedTeams = q 
                  ? teams.filter(t => t.name.toLowerCase().includes(q) || (t.shortName && t.shortName.toLowerCase().includes(q)) || (t.teamNumber && t.teamNumber.toLowerCase().includes(q)))
                  : teams;

                if (displayedTeams.length === 0) {
                  return (
                    <div className="col-span-full py-20 text-center font-bold text-slate-300 dark:text-slate-500 uppercase bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl italic">
                      {searchQuery ? `No teams matching "${searchQuery}"` : 'No teams yet'}
                    </div>
                  );
                }

                return displayedTeams.map(t => (
                  <div key={t.id} onClick={() => setSelectedTeam(t)} className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 flex flex-col items-center gap-3 cursor-pointer hover:border-emerald-200 dark:hover:border-emerald-500/50 hover:shadow-xl transition-all h-full shadow-sm group">
                    <div className="w-20 h-20 flex items-center justify-center">{renderTeamLogo(t.logoURL, t.name, "w-20 h-20")}</div>
                    <div className="text-center space-y-0.5 min-w-0 w-full">
                      <span className="font-black text-xs uppercase tracking-tight block text-slate-900 dark:text-slate-100 group-hover:text-emerald-500 transition-colors truncate">{t.name}</span>
                      {t.shortName && (
                        <span className="text-[9px] font-mono font-black uppercase text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded inline-block">
                          {t.shortName}
                        </span>
                      )}
                      {isEfootball && t.teamNumber && (
                        <span className="mt-1 flex items-center justify-center gap-1 text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400 tabular-nums truncate">
                          <Phone className="w-2.5 h-2.5 text-emerald-500 shrink-0" />
                          <span className="truncate">{t.teamNumber}</span>
                        </span>
                      )}
                    </div>
                  </div>
                ));
              })()}
            </div>
          </motion.div>
        )}

        {activeTab === 'stats' && (
          <LeaderboardModule
            allPlayers={allPlayers}
            teams={teams}
            matches={matches}
            events={events}
            onSelectPlayer={setSelectedProfilePlayer}
            onSelectTeam={setSelectedTeam}
          />
        )}

        {activeTab === 'seasons' && (
          <SeasonsTab
            tournament={tournament}
            currentTeams={teams}
            currentMatches={matches}
            isCreator={isCreator}
            isTournamentCompleted={isTournamentCompleted}
            onSelectTournament={onSelectTournament}
            onOpenGenerateNextSeason={() => setShowGenerateNextSeason(true)}
            onOpenEditSeason={openEditSeasonModal}
          />
        )}
      </AnimatePresence>

       <AnimatePresence>
        {showAddTeam && (
          <div key="add-team-modal" onClick={() => setShowAddTeam(false)} className="fixed inset-0 z-[200] flex items-center justify-center p-4">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" />
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} onClick={(e) => e.stopPropagation()} className="relative bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 w-full max-w-md rounded-[32px] p-8 shadow-2xl max-h-[90vh] overflow-y-auto">
              <button onClick={() => setShowAddTeam(false)} className="absolute right-6 top-6 p-2 text-slate-300 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"><X className="w-5 h-5" /></button>
              <h2 className="text-3xl font-black mb-4 tracking-tighter italic text-slate-900 dark:text-white">Register Team</h2>
              {matches.length > 0 && (
                <div className="mb-4 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-[11px] font-semibold text-amber-800 dark:text-amber-300 leading-relaxed flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <span>Fixtures already exist. After adding teams, click <strong>Regenerate Fixtures</strong> to delete the old matches and draw a fresh schedule.</span>
                </div>
              )}
              <form onSubmit={async (e) => {
                e.preventDefault();
                if (hasAnyMatchStarted) {
                  setShowAddTeam(false);
                  return onError('Cannot add teams after matches have started. Reset all matches to original state first.');
                }
                const name = (e.currentTarget.elements.namedItem('team-name') as HTMLInputElement).value.trim();
                const shortNameInput = (e.currentTarget.elements.namedItem('team-short-name') as HTMLInputElement)?.value.trim().toUpperCase();
                const shortName = shortNameInput ? shortNameInput.slice(0, 3) : (name ? name.slice(0, 3).toUpperCase() : '');
                const teamNumberInput = (e.currentTarget.elements.namedItem('team-number') as HTMLInputElement | null)?.value.trim().slice(0, 30);
                const fileInput = e.currentTarget.elements.namedItem('team-logo') as HTMLInputElement;
                let logoURL = "";
                if (fileInput.files?.[0]) {
                  try {
                    // Downscale: a raw phone photo as base64 would exceed Firestore's 1 MiB document limit.
                    logoURL = await fileToLogoDataUrl(fileInput.files[0]);
                  } catch (imgErr) { return onError(imgErr); }
                } else if (selectedEmblemId) {
                  logoURL = selectedEmblemId;
                }
                try {
                  await addDoc(collection(db, `/tournaments/${tournament.id}/teams`), cleanObj({ 
                    name, 
                    shortName, 
                    logoURL, 
                    ...(teamNumberInput ? { teamNumber: teamNumberInput } : {}),
                    tournamentId: tournament.id, 
                    creatorId: user?.uid, 
                    createdAt: serverTimestamp() 
                  }));
                  setShowAddTeam(false);
                  if (matches.length > 0) {
                    notify('Team added! Click "Regenerate Fixtures" to replace old matches with a fresh draw.');
                  }
                } catch (err) { handleFirestoreError(err, OperationType.WRITE, `teams`); }
              }} className="space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2 space-y-1.5">
                    <label className="text-[10px] font-black uppercase text-slate-400">Team Name</label>
                    <input name="team-name" required className="w-full bg-slate-50 dark:bg-slate-950 px-4 py-3.5 rounded-2xl border border-slate-150 dark:border-slate-800/80 font-bold text-slate-900 dark:text-white" placeholder="e.g. Real Madrid" />
                  </div>
                  <div className="col-span-1 space-y-1.5">
                    <label className="text-[10px] font-black uppercase text-slate-400">Code (3-Char)</label>
                    <input name="team-short-name" maxLength={3} className="w-full bg-slate-50 dark:bg-slate-950 px-3 py-3.5 rounded-2xl border border-slate-150 dark:border-slate-800/80 font-mono font-black uppercase text-slate-900 dark:text-white text-center tracking-widest placeholder:text-slate-400" placeholder="RMA" />
                  </div>
                </div>
                {isEfootball && (
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase text-slate-400">Team / WhatsApp Number (Optional)</label>
                    <input
                      name="team-number"
                      maxLength={30}
                      className="w-full bg-slate-50 dark:bg-slate-950 px-4 py-3 rounded-2xl border border-slate-150 dark:border-slate-800/80 font-bold text-slate-900 dark:text-white text-sm"
                      placeholder="e.g. +91 98765 43210 or #07"
                    />
                  </div>
                )}
                
                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Team Icon</label>
                  
                  {/* File Upload Selector */}
                  <div className="relative group">
                    <input name="team-logo" type="file" accept="image/*" onChange={(e) => { if (e.target.files?.length) setSelectedEmblemId(''); }} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" />
                    <div className="w-full bg-slate-50 dark:bg-slate-905 px-5 py-6 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col items-center gap-2 transition-all group-hover:border-emerald-500 group-hover:bg-emerald-50/50">
                      <Plus className="w-6 h-6 text-slate-300" />
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Upload Custom Image Panel</span>
                    </div>
                  </div>

                  {/* Predefined Emblem Selection */}
                  <div className="mt-3">
                    <label className="text-[10px] font-black uppercase text-slate-400 block mb-2">Or select a default emblem</label>
                    <div className="grid grid-cols-4 gap-2 p-2 border border-slate-100 dark:border-slate-800/85 rounded-2xl bg-slate-50/50 dark:bg-slate-950/40">
                      {DEFAULT_EMBLEMS.map(emb => {
                        const Icon = emb.icon;
                        const isSelected = selectedEmblemId === emb.id;
                        return (
                          <button
                            key={emb.id}
                            type="button"
                            onClick={() => setSelectedEmblemId(emb.id)}
                            className={`group h-11 rounded-xl flex items-center justify-center bg-gradient-to-br ${emb.gradientClass} relative ${isSelected ? 'ring-4 ring-emerald-500 scale-95 shadow-md' : 'opacity-80 hover:opacity-100'} transition-all`}
                            title={emb.name}
                          >
                            <Icon className="w-5 h-5 text-white" />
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
                </div>

                <button type="submit" className="w-full bg-emerald-500 text-white font-black py-4.5 rounded-2xl shadow-xl shadow-emerald-500/20 active:scale-95 transition-all mt-4">Confirm Registration</button>
              </form>
            </motion.div>
          </div>
        )}

        {showAddMatch && (
          <div key="add-match-modal" onClick={() => setShowAddMatch(false)} className="fixed inset-0 z-[200] flex items-center justify-center p-4">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" />
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} onClick={(e) => e.stopPropagation()} className="relative bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 w-full max-w-md rounded-[32px] p-10 shadow-2xl">
              <button onClick={() => setShowAddMatch(false)} className="absolute right-6 top-6 p-2 text-slate-300 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"><X className="w-5 h-5" /></button>
              <h2 className="text-3xl font-black mb-8 tracking-tighter italic text-slate-900 dark:text-white">Schedule Match</h2>
              <form onSubmit={async (e) => {
                e.preventDefault();
                const tA = (e.currentTarget.elements.namedItem('teamA') as HTMLSelectElement).value;
                const tB = (e.currentTarget.elements.namedItem('teamB') as HTMLSelectElement).value;
                const kickoff = (e.currentTarget.elements.namedItem('kickoff') as HTMLInputElement).value;
                if (tA === tB) return notify('Choose different teams');
                try {
                  await addDoc(collection(db, `/tournaments/${tournament.id}/matches`), cleanObj({ teamAId: tA, teamBId: tB, scoreA: 0, scoreB: 0, status: 'scheduled', tournamentId: tournament.id, kickoff: kickoff ? Timestamp.fromDate(new Date(kickoff)) : null, createdAt: serverTimestamp() }));
                  setShowAddMatch(false);
                } catch (err) { handleFirestoreError(err, OperationType.WRITE, `matches`); }
              }} className="space-y-4">
                <select name="teamA" required className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-5 py-4 rounded-2xl border border-slate-100 dark:border-slate-800 font-bold"><option value="" className="dark:bg-slate-900">Select Team A</option>{teams.map(t => <option key={t.id} value={t.id} className="dark:bg-slate-900">{t.name}</option>)}</select>
                <select name="teamB" required className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-5 py-4 rounded-2xl border border-slate-100 dark:border-slate-800 font-bold"><option value="" className="dark:bg-slate-900">Select Team B</option>{teams.map(t => <option key={t.id} value={t.id} className="dark:bg-slate-900">{t.name}</option>)}</select>
                <input name="kickoff" type="datetime-local" className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-5 py-4 rounded-2xl border border-slate-100 dark:border-slate-800 font-bold" />
                <button type="submit" className="w-full bg-emerald-500 text-white font-black py-5 rounded-2xl shadow-xl shadow-emerald-500/20 active:scale-95 transition-all">Create Match</button>
              </form>
            </motion.div>
          </div>
        )}

        {selectedProfilePlayer && (
          <PlayerProfileModal
            key="player-profile-modal-main"
            player={selectedProfilePlayer}
            tournament={tournament}
            teams={teams}
            matches={matches}
            events={events}
            user={user}
            onClose={() => setSelectedProfilePlayer(null)}
            notify={notify}
          />
        )}

        {/* Co-Hosts / Editors Access Management Modal */}
        {showCoHostModal && (
          <div key="cohost-modal" onClick={() => setShowCoHostModal(false)} className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.95, opacity: 0 }} 
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-slate-900 rounded-3xl p-6 md:p-8 max-w-lg w-full border border-slate-100 dark:border-slate-800 shadow-2xl relative space-y-6 text-left max-h-[90vh] overflow-y-auto"
            >
              <button 
                onClick={() => setShowCoHostModal(false)} 
                className="absolute top-6 right-6 p-2 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold">
                  <UserCheck className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-black text-lg md:text-xl text-slate-900 dark:text-white tracking-tight">Co-Hosts & Editors</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Collaborative match scoring & tournament management</p>
                </div>
              </div>

              {/* Shareable Invite Link Section */}
              <div className="bg-slate-50 dark:bg-slate-950/60 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <LinkIcon className="w-3.5 h-3.5 text-emerald-500" />
                    Editor Invite Link
                  </span>
                  {isCreator && (
                    <button
                      onClick={regenerateEditorToken}
                      disabled={isGeneratingCoHostToken}
                      className="text-[10px] font-bold text-slate-400 hover:text-emerald-500 flex items-center gap-1 disabled:opacity-50"
                      title="Generate a new link and revoke earlier link"
                    >
                      <RefreshCw className={`w-3 h-3 ${isGeneratingCoHostToken ? 'animate-spin' : ''}`} />
                      Regenerate
                    </button>
                  )}
                </div>

                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Anyone who opens this link can accept Co-Host access to score matches, update timelines, record goals & cards, and manage squad rosters.
                </p>

                {tournament.editorInviteToken ? (
                  <div className="flex items-center gap-2">
                    <div className="flex-1 bg-white dark:bg-slate-900 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 font-mono truncate select-all">
                      {`${window.location.origin}/?t=${tournament.id}&editorKey=${tournament.editorInviteToken}`}
                    </div>
                    <button
                      onClick={() => {
                        const link = `${window.location.origin}/?t=${tournament.id}&editorKey=${tournament.editorInviteToken}`;
                        navigator.clipboard.writeText(link);
                        setCopiedCoHostLink(true);
                        notify('Co-Host invite link copied to clipboard!');
                        setTimeout(() => setCopiedCoHostLink(false), 2500);
                      }}
                      className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-md shadow-emerald-500/20 active:scale-95 transition shrink-0"
                    >
                      {copiedCoHostLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedCoHostLink ? 'Copied' : 'Copy Link'}</span>
                    </button>
                  </div>
                ) : (
                  <div className="py-2 text-center text-xs text-slate-400 italic">
                    Generating your unique co-host invite link...
                  </div>
                )}
              </div>

              {/* Current Co-Hosts List */}
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  <span>Active Co-Hosts ({(tournament.editors?.length || 0)})</span>
                  <span className="text-[10px] font-normal text-slate-400">Creator: Full Control</span>
                </div>

                {(!tournament.editors || tournament.editors.length === 0) ? (
                  <div className="py-6 text-center text-xs text-slate-400 bg-slate-50 dark:bg-slate-950/40 rounded-2xl border border-slate-100 dark:border-slate-800">
                    No co-hosts added yet. Share the invite link above to add partners.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-48 overflow-y-auto pr-1">
                    {tournament.editors.map(uid => {
                      const member = tournament.editorMembers?.find(m => m.uid === uid);
                      const isMe = user?.uid === uid;
                      return (
                        <div key={uid} className="py-2.5 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {member?.photoURL ? (
                              <img src={member.photoURL} alt="" className="w-7 h-7 rounded-full object-cover shrink-0" />
                            ) : (
                              <div className="w-7 h-7 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-xs font-bold shrink-0">
                                {(member?.displayName || 'C')[0]}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate flex items-center gap-1.5">
                                {member?.displayName || 'Co-Host Editor'}
                                {isMe && <span className="text-[9px] bg-slate-100 dark:bg-slate-800 text-slate-500 px-1.5 py-0.5 rounded font-normal">You</span>}
                              </p>
                              {member?.email && <p className="text-[10px] text-slate-400 truncate">{member.email}</p>}
                            </div>
                          </div>
                          {isCreator && (
                            <button
                              onClick={() => removeCoHost(uid)}
                              className="p-1.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition"
                              title="Remove Co-Host Access"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Security info notes */}
              <div className="p-3.5 rounded-2xl bg-emerald-500/5 border border-emerald-500/10 text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
                <p className="font-bold text-emerald-700 dark:text-emerald-400">Co-Host Permissions:</p>
                <p>• Can start match timers, add/delete goals, cards, and milestones in real time.</p>
                <p>• Can add teams, edit rosters, and schedule matches.</p>
                <p>• Cannot delete the tournament or remove other editors (only Creator can).</p>
              </div>
            </motion.div>
          </div>
        )}

        {/* Tournament Join Link & WhatsApp Invite Modal (Admin) */}
        {showJoinLinkModal && canManage && (
          <div
            key="tournament-join-link-modal"
            onClick={() => setShowJoinLinkModal(false)}
            className="fixed inset-0 z-[200] flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-900/70 backdrop-blur-sm"
            />
            <motion.div
              initial={{ scale: 0.94, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.94, opacity: 0, y: 10 }}
              onClick={(e) => e.stopPropagation()}
              className="relative bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 w-full max-w-md rounded-[32px] p-6 sm:p-7 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto"
            >
              <button
                type="button"
                onClick={() => setShowJoinLinkModal(false)}
                className="absolute right-5 top-5 p-2 text-slate-400 hover:text-slate-600 dark:hover:text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-3 pr-8">
                <div className="w-11 h-11 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-black tracking-tight text-slate-900 dark:text-white">
                    Tournament Join Link
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Share on WhatsApp so players can join <strong>{tournament.name}</strong>.
                  </p>
                </div>
              </div>

              {/* Capacity & Pending Requests strip */}
              <div className="flex items-center justify-between gap-2 flex-wrap px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                  <Users className="w-3.5 h-3.5 text-emerald-500" />
                  <span>
                    {teams.length}
                    {tournament.maxTeams ? ` / ${tournament.maxTeams}` : ''} Teams Registered
                  </span>
                </div>
                {pendingJoinRequests.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowJoinLinkModal(false);
                      setActiveTab('teams');
                    }}
                    className="px-2.5 py-1 rounded-full bg-amber-500 text-white text-[10px] font-black uppercase tracking-wider cursor-pointer hover:bg-amber-600 transition"
                  >
                    {pendingJoinRequests.length} Pending
                  </button>
                )}
              </div>

              {hasAnyMatchStarted && (
                <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    Matches have already started. Players opening this link will see that registration is closed until matches are reset.
                  </p>
                </div>
              )}

              {/* Direct Join Link box */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                  Direct Join URL
                </label>
                <div className="flex items-center gap-2 p-1.5 pl-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <input
                    type="text"
                    readOnly
                    value={getTournamentJoinUrl()}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 bg-transparent text-xs font-mono text-slate-700 dark:text-slate-200 outline-none truncate"
                  />
                  <button
                    type="button"
                    onClick={copyJoinLinkToClipboard}
                    className={`px-3.5 py-2 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shrink-0 transition active:scale-95 cursor-pointer ${
                      joinLinkCopied
                        ? 'bg-emerald-500 text-white'
                        : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-emerald-600 dark:hover:bg-emerald-400'
                    }`}
                  >
                    {joinLinkCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{joinLinkCopied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              {/* Primary Share Actions: WhatsApp + Native Share */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <a
                  href={getWhatsAppJoinHref()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-3.5 px-4 rounded-2xl bg-[#25D366] hover:bg-[#1ebe5d] text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-[#25D366]/25 active:scale-95 transition"
                >
                  <svg className="w-4 h-4 fill-current shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.52 0 .2 5.32.2 11.86c0 2.09.55 4.13 1.59 5.93L0 24l6.37-1.67a11.8 11.8 0 0 0 5.68 1.45h.01c6.54 0 11.86-5.32 11.86-11.86 0-3.17-1.23-6.15-3.4-8.44Zm-8.46 18.3h-.01a9.84 9.84 0 0 1-5.02-1.37l-.36-.21-3.78.99 1.01-3.68-.24-.38a9.84 9.84 0 0 1-1.51-5.27c0-5.44 4.43-9.87 9.88-9.87 2.64 0 5.12 1.03 6.98 2.9a9.81 9.81 0 0 1 2.89 6.98c0 5.44-4.43 9.87-9.84 9.91Zm5.41-7.4c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.64.07-.3-.15-1.25-.46-2.38-1.47-.88-.78-1.47-1.75-1.64-2.05-.17-.3-.02-.46.13-.61.13-.13.3-.35.44-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.61-.92-2.21-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.06 2.88 1.21 3.08.15.2 2.09 3.19 5.07 4.48.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35Z" />
                  </svg>
                  <span>WhatsApp</span>
                </a>
                <button
                  type="button"
                  onClick={handleNativeShareJoinLink}
                  className="w-full py-3.5 px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 active:scale-95 transition cursor-pointer"
                >
                  <Share2 className="w-4 h-4 text-emerald-500" />
                  <span>More Options</span>
                </button>
              </div>

              {/* How it works info */}
              <div className="p-3.5 rounded-2xl bg-emerald-500/5 border border-emerald-500/15 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
                <p className="font-black text-emerald-700 dark:text-emerald-400">How Joining Works:</p>
                <p>• Players tap your WhatsApp link and land straight on the join screen.</p>
                <p>• They enter their team name, 3-letter code, and optional emblem.</p>
                <p>• Their squad appears in your <strong>Teams → Join Requests</strong> for 1-tap approval.</p>
              </div>
            </motion.div>
          </div>
        )}

        {/* Regenerate Fixtures Confirmation Modal */}
        {showRegenerateConfirm && (
          <div key="regenerate-confirm-modal" onClick={() => setShowRegenerateConfirm(false)} className="fixed inset-0 z-[200] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-900/75 backdrop-blur-sm"
            />
            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.92, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="relative bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 w-full max-w-md rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5"
            >
              <button
                type="button"
                onClick={() => setShowRegenerateConfirm(false)}
                className="absolute right-5 top-5 p-2 text-slate-400 hover:text-slate-600 dark:hover:text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex flex-col items-center text-center space-y-3 pt-1">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-500 flex items-center justify-center">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-black tracking-tight text-slate-900 dark:text-white">
                  Regenerate Fixtures?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  All <strong>{matches.length} existing match{matches.length === 1 ? '' : 'es'}</strong> (including recorded scores and timeline events) will be permanently deleted, and fresh fixtures will be generated using all <strong>{teams.length} registered teams</strong>.
                </p>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowRegenerateConfirm(false)}
                  className="flex-1 py-3 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={clearAndRegenerateFixtures}
                  disabled={isGenerating}
                  className="flex-1 py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black uppercase tracking-wider shadow-lg shadow-amber-500/20 active:scale-95 transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
                  <span>{isGenerating ? 'Regenerating...' : 'Delete & Regenerate'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
        {/* Edit Season & eFootball Details Modal */}
        {showEditSeason && isCreator && (
          <div key="edit-season-modal" onClick={() => { if (!isSavingSeason) setShowEditSeason(false); }} className="fixed inset-0 z-[200] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-900/75 backdrop-blur-sm"
            />
            <motion.div
              initial={{ scale: 0.94, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.94, opacity: 0, y: 10 }}
              onClick={(e) => e.stopPropagation()}
              className="relative bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full max-w-md rounded-3xl p-6 sm:p-7 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto"
            >
              <button
                type="button"
                onClick={() => !isSavingSeason && setShowEditSeason(false)}
                className="absolute right-5 top-5 p-2 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-3 pr-8">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-500 flex items-center justify-center shrink-0">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-black tracking-tight text-slate-900 dark:text-white">
                    Edit Tournament Details
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Update tournament name, season info, or match options anytime.
                  </p>
                </div>
              </div>

              <form onSubmit={handleSaveSeasonDetails} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Tournament Name</label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={editTournamentName}
                    onChange={e => setEditTournamentName(e.target.value)}
                    placeholder="e.g. Champions League 2026"
                    className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-bold text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Tagline / Location (Optional)</label>
                  <input
                    type="text"
                    maxLength={300}
                    value={editTournamentDescription}
                    onChange={e => setEditTournamentDescription(e.target.value)}
                    placeholder="Venue, prize, or rules..."
                    className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-medium text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Season Number</label>
                    <input
                      type="number"
                      min={1}
                      max={999}
                      required
                      value={editSeasonNumber}
                      onChange={e => setEditSeasonNumber(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-bold text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Season Year</label>
                    <input
                      type="text"
                      maxLength={15}
                      required
                      value={editSeasonYear}
                      onChange={e => setEditSeasonYear(e.target.value)}
                      placeholder="e.g. 2026"
                      className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-bold text-sm"
                    />
                  </div>
                </div>

                {hostTournamentsList.length > 0 && (
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                      Link to Earlier Tournament Series (Optional)
                    </label>
                    <select
                      value={editLinkSeriesId}
                      onChange={e => setEditLinkSeriesId(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-semibold text-xs"
                    >
                      <option value="">
                        {tournament.seriesId ? 'Keep current series link' : '— Standalone / Keep as own series —'}
                      </option>
                      {hostTournamentsList.map(ht => (
                        <option key={ht.id} value={ht.id}>
                          {ht.name} (S{ht.seasonNumber || 1}{ht.seasonYear ? ` · ${ht.seasonYear}` : ''})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {isEfootball && (
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400 flex items-center gap-1">
                        <Coins className="w-3 h-3" />
                        Entry Fee
                      </label>
                      <input
                        type="text"
                        maxLength={60}
                        value={editEntryFee}
                        onChange={e => setEditEntryFee(e.target.value)}
                        placeholder="e.g. Free or ₹50"
                        className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-bold text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                        <Trophy className="w-3 h-3" />
                        Prize Money
                      </label>
                      <input
                        type="text"
                        maxLength={60}
                        value={editPrizeMoney}
                        onChange={e => setEditPrizeMoney(e.target.value)}
                        placeholder="e.g. ₹1,000"
                        className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-bold text-xs"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                    Home &amp; Away Options (Optional)
                  </span>
                  {(tournament.type === 'league' || tournament.type === 'league_playoff') && (
                    <label className="flex items-center gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={editHomeAwayGroup}
                        onChange={e => setEditHomeAwayGroup(e.target.checked)}
                        className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                      />
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Home &amp; Away ({tournament.type === 'league_playoff' ? 'Group Stage' : 'League Fixtures'})
                      </span>
                    </label>
                  )}
                  {(tournament.type === 'knockout' || isMixedLeague) && (
                    <label className="flex items-center gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={editHomeAwayKnockout}
                        onChange={e => setEditHomeAwayKnockout(e.target.checked)}
                        className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                      />
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Home &amp; Away ({tournament.type === 'knockout' ? 'Knockout' : 'Playoffs / Knockout'})
                      </span>
                    </label>
                  )}
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    Applies when generating upcoming fixtures or playoff brackets.
                  </p>
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                    Team Chat Option
                  </span>
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={editChatEnabled}
                      onChange={e => setEditChatEnabled(e.target.checked)}
                      className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Enable Opponent Team Chat
                    </span>
                  </label>
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    When turned off, Team Chats and match chat tabs are hidden and new messages are blocked.
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowEditSeason(false)}
                    disabled={isSavingSeason}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingSeason}
                    className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black uppercase tracking-wider shadow-lg shadow-emerald-500/20 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{isSavingSeason ? 'Saving...' : 'Save Changes'}</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}

        {/* Generate Next Season Modal */}
        {showGenerateNextSeason && user && (
          <GenerateNextSeasonModal
            key="generate-next-season-modal"
            tournament={tournament}
            teams={teams}
            matches={matches}
            user={user}
            onClose={() => setShowGenerateNextSeason(false)}
            onCreated={(newTourney) => {
              setShowGenerateNextSeason(false);
              onSelectTournament?.(newTourney);
            }}
            onError={onError}
            notify={notify}
          />
        )}

        {/* Request to Join Tournament Modal */}
        {showJoinRequestModal && (
          <div
            key="tournament-join-request-modal"
            onClick={() => { if (!isSubmittingJoinReq) setShowJoinRequestModal(false); }}
            className="fixed inset-0 z-[200] flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-900/70 backdrop-blur-sm"
            />
            <motion.div
              initial={{ scale: 0.93, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.93, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="relative bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 w-full max-w-md rounded-[32px] p-6 sm:p-8 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5"
            >
              <button
                type="button"
                onClick={() => { if (!isSubmittingJoinReq) setShowJoinRequestModal(false); }}
                className="absolute right-6 top-6 p-2 text-slate-300 hover:text-slate-600 dark:hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-emerald-500">Request to Join</span>
                <h2 className="text-xl font-black tracking-tight text-slate-900 dark:text-white mt-0.5 pr-6">
                  {tournament.name}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Submit your team details. Once the host accepts, your squad will be added to the tournament.
                </p>
              </div>

              <form onSubmit={handleSubmitJoinRequest} className="space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2 space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Team / Player Name</label>
                    <input
                      required
                      maxLength={60}
                      value={joinTeamName}
                      onChange={e => setJoinTeamName(e.target.value)}
                      placeholder="e.g. Phoenix FC"
                      className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 font-bold text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="col-span-1 space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Code (3-Char)</label>
                    <input
                      maxLength={3}
                      value={joinShortName}
                      onChange={e => setJoinShortName(e.target.value.toUpperCase())}
                      placeholder="PHX"
                      className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-3 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 font-mono font-black uppercase text-center tracking-widest text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">Team Emblem (Optional)</label>
                  <div className="grid grid-cols-4 gap-2 p-2 border border-slate-100 dark:border-slate-800 rounded-2xl bg-slate-50/50 dark:bg-slate-950/40">
                    {DEFAULT_EMBLEMS.map(emb => {
                      const Icon = emb.icon;
                      const isSelected = joinEmblemId === emb.id;
                      return (
                        <button
                          key={emb.id}
                          type="button"
                          onClick={() => setJoinEmblemId(prev => prev === emb.id ? '' : emb.id)}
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

                {isEfootball && (
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Team / WhatsApp Number (Optional)</label>
                    <input
                      maxLength={30}
                      value={joinTeamNumber}
                      onChange={e => setJoinTeamNumber(e.target.value)}
                      placeholder="e.g. +91 98765 43210 or #07"
                      className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 font-bold text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Note to Host (Optional)</label>
                  <textarea
                    maxLength={300}
                    value={joinMessage}
                    onChange={e => setJoinMessage(e.target.value)}
                    placeholder="Contact details, eFootball ID, or squad notes..."
                    className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs h-20 focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmittingJoinReq}
                  className="w-full bg-emerald-500 hover:bg-emerald-600 text-white font-black py-4 rounded-2xl shadow-lg shadow-emerald-500/20 active:scale-95 transition-all disabled:opacity-50 cursor-pointer"
                >
                  {isSubmittingJoinReq ? 'Sending Request...' : myJoinRequest ? 'Update Join Request' : 'Send Join Request'}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {isChatEnabled && (
        <TeamChatsModal
          isOpen={showTeamChatsModal}
          onClose={() => {
            setShowTeamChatsModal(false);
            setTeamChatInitialPair(null);
          }}
          tournament={tournament}
          teams={teams}
          matches={matches}
          user={user}
          canManage={canManage}
          notify={notify}
          initialTeamAId={teamChatInitialPair?.teamAId}
          initialTeamBId={teamChatInitialPair?.teamBId}
        />
      )}
    </motion.div>
  );
};
