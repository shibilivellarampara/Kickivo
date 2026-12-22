import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion } from 'motion/react';
import {
  collection,
  doc,
  query,
  orderBy,
  limit,
  where,
  onSnapshot,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { User as FirebaseUser } from 'firebase/auth';
import {
  Send,
  MessageSquare,
  Phone,
  Copy,
  Check,
  ExternalLink,
  Trash2,
  Lock,
  ArrowLeft,
  X,
  Search,
  Calendar,
  CheckCircle2,
  Shield,
} from 'lucide-react';
import { db, OperationType, handleFirestoreError, isOfflineFirestoreError } from '../../lib/firebase';
import { Tournament, Team, Match, TeamChatThread, TeamChatMessage } from '../../types';
import { renderTeamLogo } from '../../utils/avatarUtils';
import { getRoundSortOrder } from '../../utils/football';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

export const getPairChatId = (teamId1: string, teamId2: string): string => {
  return teamId1 < teamId2 ? `${teamId1}__${teamId2}` : `${teamId2}__${teamId1}`;
};

export const formatWhatsAppPhoneHref = (raw?: string): string | null => {
  if (!raw) return null;
  const digits = raw.replace(/[^\d]/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return `https://wa.me/${digits}`;
};

interface OpponentChatPanelProps {
  tournament: Tournament;
  teamA: Team;
  teamB: Team;
  matches: Match[];
  user: FirebaseUser | null;
  canManage: boolean;
  notify: (msg: string) => void;
  viewerTeamId?: string;
  onBack?: () => void;
  compactHeader?: boolean;
}

export const OpponentChatPanel: React.FC<OpponentChatPanelProps> = ({
  tournament,
  teamA,
  teamB,
  matches,
  user,
  canManage,
  notify,
  viewerTeamId,
  onBack,
  compactHeader = false,
}) => {
  const isEfootball = tournament.category === 'efootball' || tournament.isEfootball;
  const chatId = useMemo(() => getPairChatId(teamA.id, teamB.id), [teamA.id, teamB.id]);

  const [threadExists, setThreadExists] = useState(false);
  const [threadLoading, setThreadLoading] = useState(true);
  const [messages, setMessages] = useState<TeamChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [copiedNumber, setCopiedNumber] = useState<string | null>(null);
  const [hostIdentityMode, setHostIdentityMode] = useState<'host' | 'teamA' | 'teamB'>('host');

  const bottomRef = useRef<HTMLDivElement>(null);

  const ownsTeamA = Boolean(
    user && (teamA.captainId === user.uid || (!canManage && teamA.creatorId === user.uid))
  );
  const ownsTeamB = Boolean(
    user && (teamB.captainId === user.uid || (!canManage && teamB.creatorId === user.uid))
  );
  const canParticipate = Boolean(user && (canManage || ownsTeamA || ownsTeamB));

  // Determine the user's primary team perspective in this matchup
  const activePerspectiveTeamId = useMemo(() => {
    if (viewerTeamId === teamA.id || viewerTeamId === teamB.id) return viewerTeamId;
    if (ownsTeamA && !ownsTeamB) return teamA.id;
    if (ownsTeamB && !ownsTeamA) return teamB.id;
    if (canManage && hostIdentityMode === 'teamA') return teamA.id;
    if (canManage && hostIdentityMode === 'teamB') return teamB.id;
    return undefined;
  }, [viewerTeamId, teamA.id, teamB.id, ownsTeamA, ownsTeamB, canManage, hostIdentityMode]);

  // Matchup summary between Team A & Team B
  const matchupSummary = useMemo(() => {
    const pairMatches = matches.filter(
      (m) =>
        (m.teamAId === teamA.id && m.teamBId === teamB.id) ||
        (m.teamAId === teamB.id && m.teamBId === teamA.id)
    );
    const live = pairMatches.find((m) => m.status === 'live');
    const upcoming = pairMatches
      .filter((m) => m.status === 'scheduled')
      .sort((a, b) => getRoundSortOrder(a.round) - getRoundSortOrder(b.round));
    const finished = pairMatches
      .filter((m) => m.status === 'finished')
      .sort((a, b) => getRoundSortOrder(b.round) - getRoundSortOrder(a.round));

    const parts: string[] = [];
    if (live) {
      parts.push(`Live · ${live.scoreA} - ${live.scoreB}`);
    } else if (upcoming.length > 0) {
      const next = upcoming[0];
      parts.push(`Going to play · ${next.round || next.group || 'Scheduled'}`);
    }
    if (finished.length > 0) {
      const last = finished[0];
      const sA = last.teamAId === teamA.id ? last.scoreA : last.scoreB;
      const sB = last.teamAId === teamA.id ? last.scoreB : last.scoreA;
      parts.push(`Played · ${sA} - ${sB}${last.round ? ` (${last.round})` : ''}`);
    }
    if (parts.length === 0) {
      parts.push('Matchup chat');
    }
    return parts.join(' / ');
  }, [matches, teamA.id, teamB.id]);

  // Listen to chat thread existence first so empty threads never trigger permission errors on list
  useEffect(() => {
    if (!user || !canParticipate) {
      setThreadExists(false);
      setThreadLoading(false);
      return;
    }
    setThreadLoading(true);
    const threadRef = doc(db, 'tournaments', tournament.id, 'chats', chatId);
    const unsub = onSnapshot(
      threadRef,
      (snap) => {
        setThreadExists(snap.exists());
        setThreadLoading(false);
      },
      (err) => {
        setThreadLoading(false);
        if (!isOfflineFirestoreError(err)) {
          console.warn('Unable to inspect opponent chat thread:', err);
        }
      }
    );
    return () => unsub();
  }, [tournament.id, chatId, user, canParticipate]);

  // Listen to live messages once thread exists
  useEffect(() => {
    if (!user || !canParticipate || !threadExists) {
      setMessages([]);
      setMessagesLoading(false);
      return;
    }
    setMessagesLoading(true);
    const messagesQuery = query(
      collection(db, 'tournaments', tournament.id, 'chats', chatId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(100)
    );
    const unsub = onSnapshot(
      messagesQuery,
      (snap) => {
        setMessages(snap.docs.map((d) => ({ id: d.id, ...d.data() } as TeamChatMessage)));
        setMessagesLoading(false);
      },
      (err) => {
        setMessagesLoading(false);
        if (!isOfflineFirestoreError(err)) {
          handleFirestoreError(err, OperationType.GET, `tournaments/${tournament.id}/chats/${chatId}/messages`);
        }
      }
    );
    return () => unsub();
  }, [tournament.id, chatId, user, canParticipate, threadExists]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleCopyNumber = async (num: string) => {
    try {
      await navigator.clipboard.writeText(num);
      setCopiedNumber(num);
      notify(`Copied ${num}`);
      setTimeout(() => setCopiedNumber((prev) => (prev === num ? null : prev)), 2000);
    } catch {
      notify('Could not copy number');
    }
  };

  const sendMessage = async (textOverride?: string) => {
    const trimmed = (textOverride ?? draftText).trim().slice(0, 1000);
    if (!trimmed || !user || !canParticipate || isSending) return;

    setIsSending(true);
    try {
      let senderRole: 'team' | 'host' = 'team';
      let senderTeam: Team | undefined = undefined;

      if (canManage) {
        if (hostIdentityMode === 'teamA') {
          senderRole = 'team';
          senderTeam = teamA;
        } else if (hostIdentityMode === 'teamB') {
          senderRole = 'team';
          senderTeam = teamB;
        } else if (ownsTeamA && !ownsTeamB) {
          senderRole = 'team';
          senderTeam = teamA;
        } else if (ownsTeamB && !ownsTeamA) {
          senderRole = 'team';
          senderTeam = teamB;
        } else {
          senderRole = 'host';
        }
      } else {
        senderRole = 'team';
        if (viewerTeamId === teamA.id && ownsTeamA) senderTeam = teamA;
        else if (viewerTeamId === teamB.id && ownsTeamB) senderTeam = teamB;
        else if (ownsTeamA) senderTeam = teamA;
        else if (ownsTeamB) senderTeam = teamB;
      }

      const senderName = (user.displayName || (senderTeam ? senderTeam.name : 'Organizer')).slice(0, 120);
      const participantUids = Array.from(
        new Set(
          [
            teamA.captainId,
            teamA.creatorId,
            teamB.captainId,
            teamB.creatorId,
            user.uid,
          ].filter((id): id is string => typeof id === 'string' && id.length > 0)
        )
      ).slice(0, 10);

      const threadRef = doc(db, 'tournaments', tournament.id, 'chats', chatId);
      const orderedTeamA = teamA.id < teamB.id ? teamA.id : teamB.id;
      const orderedTeamB = teamA.id < teamB.id ? teamB.id : teamA.id;

      const threadSummary: Record<string, any> = {
        tournamentId: tournament.id,
        teamAId: orderedTeamA,
        teamBId: orderedTeamB,
        participantUids,
        lastMessageText: trimmed.slice(0, 200),
        lastSenderUid: user.uid,
        lastSenderName: senderName,
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (senderTeam) {
        threadSummary.lastSenderTeamId = senderTeam.id;
        threadSummary.lastSenderTeamName = senderTeam.name.slice(0, 80);
      }

      if (!threadExists) {
        threadSummary.createdAt = serverTimestamp();
        await setDoc(threadRef, threadSummary);
        setThreadExists(true);
      } else {
        await updateDoc(threadRef, {
          participantUids,
          lastMessageText: trimmed.slice(0, 200),
          lastSenderUid: user.uid,
          lastSenderName: senderName,
          ...(senderTeam
            ? {
                lastSenderTeamId: senderTeam.id,
                lastSenderTeamName: senderTeam.name.slice(0, 80),
              }
            : {}),
          lastMessageAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const messagePayload: Record<string, any> = {
        chatId,
        tournamentId: tournament.id,
        senderUid: user.uid,
        senderName,
        senderRole,
        text: trimmed,
        createdAt: serverTimestamp(),
      };
      if (user.photoURL) messagePayload.senderPhoto = user.photoURL.slice(0, 500);
      if (senderTeam) {
        messagePayload.senderTeamId = senderTeam.id;
        messagePayload.senderTeamName = senderTeam.name.slice(0, 80);
      }

      await addDoc(
        collection(db, 'tournaments', tournament.id, 'chats', chatId, 'messages'),
        messagePayload
      );

      if (!textOverride) {
        setDraftText('');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `tournaments/${tournament.id}/chats/${chatId}`);
      notify('Could not send message. Please try again.');
    } finally {
      setIsSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    try {
      await deleteDoc(doc(db, 'tournaments', tournament.id, 'chats', chatId, 'messages', msgId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `tournaments/${tournament.id}/chats/${chatId}/messages/${msgId}`);
    }
  };

  const quickPrompts = isEfootball
    ? ['Ready to play?', 'Share match room ID', 'What time works?', 'GG! Well played']
    : ['Matchday time check?', 'Where are we meeting?', 'Good luck!', 'Well played!'];

  const renderNumberStrip = () => {
    const entries = [teamA, teamB].filter((t) => Boolean(t.teamNumber?.trim()));
    if (entries.length === 0) return null;

    return (
      <div className="px-3.5 py-2 bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
        {entries.map((t) => {
          const num = t.teamNumber!.trim();
          const waHref = formatWhatsAppPhoneHref(num);
          return (
            <div key={t.id} className="flex items-center gap-2 min-w-0">
              <Phone className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="font-bold text-slate-700 dark:text-slate-200 truncate max-w-[120px]">{t.name}:</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">{num}</span>
              <button
                type="button"
                onClick={() => handleCopyNumber(num)}
                className="p-1 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition cursor-pointer"
                title="Copy number"
              >
                {copiedNumber === num ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              {waHref && (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
                >
                  <span>WhatsApp</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  const formatMsgTime = (ts: any) => {
    if (!ts?.toDate) return '';
    try {
      return ts.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden flex flex-col h-full min-h-[380px] shadow-xs">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/60 dark:bg-slate-950/40 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="min-h-[40px] min-w-[40px] -ml-1 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
              aria-label="Back to opponents list"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="flex items-center -space-x-2 shrink-0">
            <div className="ring-2 ring-white dark:ring-slate-900 rounded-full">
              {renderTeamLogo(teamA.logoURL, teamA.name, compactHeader ? 'w-7 h-7' : 'w-8 h-8')}
            </div>
            <div className="ring-2 ring-white dark:ring-slate-900 rounded-full">
              {renderTeamLogo(teamB.logoURL, teamB.name, compactHeader ? 'w-7 h-7' : 'w-8 h-8')}
            </div>
          </div>
          <div className="min-w-0">
            <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white truncate">
              {teamA.name} vs {teamB.name}
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {matchupSummary}
            </p>
          </div>
        </div>

        {canManage && canParticipate && (
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setHostIdentityMode('host')}
              className={`px-2 py-1 text-[10px] font-bold rounded-md transition whitespace-nowrap cursor-pointer ${
                hostIdentityMode === 'host'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Host
            </button>
            <button
              type="button"
              onClick={() => setHostIdentityMode('teamA')}
              className={`px-2 py-1 text-[10px] font-bold rounded-md transition whitespace-nowrap max-w-[70px] truncate cursor-pointer ${
                hostIdentityMode === 'teamA'
                  ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
              title={`Send as ${teamA.name}`}
            >
              {teamA.shortName || teamA.name}
            </button>
            <button
              type="button"
              onClick={() => setHostIdentityMode('teamB')}
              className={`px-2 py-1 text-[10px] font-bold rounded-md transition whitespace-nowrap max-w-[70px] truncate cursor-pointer ${
                hostIdentityMode === 'teamB'
                  ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
              title={`Send as ${teamB.name}`}
            >
              {teamB.shortName || teamB.name}
            </button>
          </div>
        )}
      </div>

      {/* Team Contact Numbers Bar (eFootball / when provided) */}
      {renderNumberStrip()}

      {/* Messages Area */}
      {!user ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <MessageSquare className="w-5 h-5" />
          </div>
          <div className="space-y-1 max-w-xs">
            <p className="text-sm font-bold text-slate-900 dark:text-white">Sign in to message your opponent</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Coordinate match room codes, kickoff timing, or chat after full time.
            </p>
          </div>
          <button
            type="button"
            onClick={() => (window as any).triggerLogin?.()}
            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold transition cursor-pointer"
          >
            Sign In to Chat
          </button>
        </div>
      ) : !canParticipate ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2.5">
          <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <p className="text-sm font-bold text-slate-800 dark:text-slate-200">Private Match Chat</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm leading-relaxed">
            Only the managers of <strong>{teamA.name}</strong> and <strong>{teamB.name}</strong> or tournament hosts can read and send messages in this chat.
          </p>
        </div>
      ) : (
        <>
          <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[380px] min-h-[220px]">
            {threadLoading || messagesLoading ? (
              <div className="py-12 text-center text-xs font-medium text-slate-400">
                Loading conversation...
              </div>
            ) : messages.length === 0 ? (
              <div className="py-8 text-center space-y-3">
                <MessageSquare className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                <div className="space-y-1">
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    No messages yet
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                    {isEfootball
                      ? 'Send a quick message to share your eFootball room code or arrange kickoff.'
                      : 'Coordinate kickoff timing or say hello to your opponent.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                  {quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={isSending}
                      onClick={() => sendMessage(prompt)}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-300 border border-slate-200/70 dark:border-slate-700 text-[11px] font-semibold transition cursor-pointer disabled:opacity-50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isMine =
                  msg.senderUid === user.uid &&
                  (!activePerspectiveTeamId || !msg.senderTeamId || msg.senderTeamId === activePerspectiveTeamId);
                const canDelete = msg.senderUid === user.uid || canManage;
                const label =
                  msg.senderRole === 'host'
                    ? `${msg.senderName} · Host`
                    : msg.senderTeamName
                      ? `${msg.senderTeamName} · ${msg.senderName}`
                      : msg.senderName;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} group`}
                  >
                    <div className="flex items-center gap-2 mb-1 px-1 text-[10px] text-slate-400 dark:text-slate-500">
                      <span className="font-semibold">{label}</span>
                      {formatMsgTime(msg.createdAt) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatMsgTime(msg.createdAt)}</span>
                        </>
                      )}
                    </div>
                    <div className={`flex items-end gap-1.5 max-w-[85%] ${isMine ? 'flex-row-reverse' : 'flex-row'}`}>
                      <div
                        className={`px-3.5 py-2.5 rounded-2xl text-xs sm:text-sm leading-relaxed break-words ${
                          isMine
                            ? 'bg-emerald-600 text-white rounded-br-sm'
                            : msg.senderRole === 'host'
                              ? 'bg-amber-50 dark:bg-amber-950/30 text-slate-900 dark:text-amber-100 border border-amber-200/70 dark:border-amber-800/50 rounded-bl-sm'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-sm'
                        }`}
                      >
                        {msg.text}
                      </div>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDeleteMessage(msg.id)}
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-slate-300 hover:text-rose-500 transition cursor-pointer shrink-0"
                          title="Delete message"
                          aria-label="Delete message"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="p-3 border-t border-slate-200/70 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              maxLength={1000}
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              placeholder={
                isEfootball
                  ? 'Write a message, room ID, or time...'
                  : 'Message opponent team...'
              }
              className="flex-1 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <button
              type="submit"
              disabled={!draftText.trim() || isSending}
              aria-label="Send message"
              className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 transition active:scale-95 disabled:opacity-40 cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </>
      )}
    </div>
  );
};

interface OpponentRow {
  chatId: string;
  subjectTeam: Team;
  opponentTeam: Team;
  category: 'upcoming' | 'played';
  statusSummary: string;
  sortOrder: number;
  lastMatch?: Match;
}

interface TeamChatsModalProps {
  isOpen: boolean;
  onClose: () => void;
  tournament: Tournament;
  teams: Team[];
  matches: Match[];
  user: FirebaseUser | null;
  canManage: boolean;
  notify: (msg: string) => void;
  initialTeamAId?: string;
  initialTeamBId?: string;
}

export const TeamChatsModal: React.FC<TeamChatsModalProps> = ({
  isOpen,
  onClose,
  tournament,
  teams,
  matches,
  user,
  canManage,
  notify,
  initialTeamAId,
  initialTeamBId,
}) => {
  useBodyScrollLock(isOpen);

  const ownedTeams = useMemo(() => {
    if (!user) return [];
    return teams.filter((t) => t.captainId === user.uid || (!canManage && t.creatorId === user.uid));
  }, [teams, user, canManage]);

  const selectableSubjectTeams = useMemo(() => {
    if (canManage) return teams;
    return ownedTeams;
  }, [canManage, teams, ownedTeams]);

  const [selectedSubjectTeamId, setSelectedSubjectTeamId] = useState<string>('');
  const [selectedPair, setSelectedPair] = useState<{ teamAId: string; teamBId: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [threadsByChatId, setThreadsByChatId] = useState<Record<string, TeamChatThread>>({});

  useEffect(() => {
    if (!isOpen) return;
    if (initialTeamAId && initialTeamBId) {
      setSelectedPair({ teamAId: initialTeamAId, teamBId: initialTeamBId });
      setSelectedSubjectTeamId(initialTeamAId);
    } else if (!selectedSubjectTeamId && selectableSubjectTeams.length > 0) {
      setSelectedSubjectTeamId(selectableSubjectTeams[0].id);
    }
  }, [isOpen, initialTeamAId, initialTeamBId, selectableSubjectTeams, selectedSubjectTeamId]);

  // Subscribe to existing chat threads in this tournament for previews
  useEffect(() => {
    if (!isOpen || !user) return;
    if (!canManage && ownedTeams.length === 0) return;

    const chatsQuery = canManage
      ? query(collection(db, 'tournaments', tournament.id, 'chats'), limit(50))
      : query(
          collection(db, 'tournaments', tournament.id, 'chats'),
          where('participantUids', 'array-contains', user.uid),
          limit(50)
        );

    const unsub = onSnapshot(
      chatsQuery,
      (snap) => {
        const next: Record<string, TeamChatThread> = {};
        snap.docs.forEach((d) => {
          next[d.id] = { id: d.id, ...d.data() } as TeamChatThread;
        });
        setThreadsByChatId(next);
      },
      (err) => {
        if (!isOfflineFirestoreError(err)) {
          console.warn('Could not load chat thread previews:', err);
        }
      }
    );
    return () => unsub();
  }, [isOpen, user, canManage, ownedTeams.length, tournament.id]);

  // Build upcoming ("going to play") & played opponents for the selected team (or all active teams)
  const { upcomingRows, playedRows } = useMemo(() => {
    const subjectTeam = teams.find((t) => t.id === selectedSubjectTeamId);
    const upcoming: OpponentRow[] = [];
    const played: OpponentRow[] = [];

    if (subjectTeam) {
      const oppMap = new Map<
        string,
        { opponent: Team; upcomingMatches: Match[]; finishedMatches: Match[] }
      >();

      matches.forEach((m) => {
        if (m.teamAId !== subjectTeam.id && m.teamBId !== subjectTeam.id) return;
        const oppId = m.teamAId === subjectTeam.id ? m.teamBId : m.teamAId;
        const opp = teams.find((t) => t.id === oppId);
        if (!opp) return;

        if (!oppMap.has(opp.id)) {
          oppMap.set(opp.id, { opponent: opp, upcomingMatches: [], finishedMatches: [] });
        }
        const entry = oppMap.get(opp.id)!;
        if (m.status === 'finished') {
          entry.finishedMatches.push(m);
        } else {
          entry.upcomingMatches.push(m);
        }
      });

      oppMap.forEach(({ opponent, upcomingMatches, finishedMatches }) => {
        const chatId = getPairChatId(subjectTeam.id, opponent.id);
        if (upcomingMatches.length > 0) {
          const sorted = [...upcomingMatches].sort((a, b) => {
            if (a.status === 'live' && b.status !== 'live') return -1;
            if (b.status === 'live' && a.status !== 'live') return 1;
            return getRoundSortOrder(a.round) - getRoundSortOrder(b.round);
          });
          const next = sorted[0];
          const label =
            next.status === 'live'
              ? `Live · ${next.scoreA}-${next.scoreB}`
              : next.round || next.group || 'Scheduled';
          upcoming.push({
            chatId,
            subjectTeam,
            opponentTeam: opponent,
            category: 'upcoming',
            statusSummary: label,
            sortOrder: next.status === 'live' ? -1 : getRoundSortOrder(next.round),
            lastMatch: next,
          });
        }
        if (finishedMatches.length > 0) {
          const sorted = [...finishedMatches].sort(
            (a, b) => getRoundSortOrder(b.round) - getRoundSortOrder(a.round)
          );
          const last = sorted[0];
          const myScore = last.teamAId === subjectTeam.id ? last.scoreA : last.scoreB;
          const oppScore = last.teamAId === subjectTeam.id ? last.scoreB : last.scoreA;
          const res = myScore > oppScore ? 'W' : myScore < oppScore ? 'L' : 'D';
          played.push({
            chatId,
            subjectTeam,
            opponentTeam: opponent,
            category: 'played',
            statusSummary: `${res} ${myScore}-${oppScore}${last.round ? ` · ${last.round}` : ''}`,
            sortOrder: getRoundSortOrder(last.round),
            lastMatch: last,
          });
        }
      });

      upcoming.sort((a, b) => a.sortOrder - b.sortOrder);
      played.sort((a, b) => b.sortOrder - a.sortOrder);
    }

    return { upcomingRows: upcoming, playedRows: played };
  }, [selectedSubjectTeamId, teams, matches]);

  const filterRow = (row: OpponentRow) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      row.opponentTeam.name.toLowerCase().includes(q) ||
      Boolean(row.opponentTeam.shortName?.toLowerCase().includes(q)) ||
      Boolean(row.opponentTeam.teamNumber?.toLowerCase().includes(q))
    );
  };

  const filteredUpcoming = upcomingRows.filter(filterRow);
  const filteredPlayed = playedRows.filter(filterRow);

  const activeTeamA = selectedPair ? teams.find((t) => t.id === selectedPair.teamAId) : undefined;
  const activeTeamB = selectedPair ? teams.find((t) => t.id === selectedPair.teamBId) : undefined;

  if (!isOpen) return null;

  const renderOpponentItem = (row: OpponentRow) => {
    const thread = threadsByChatId[row.chatId];
    const isSelected =
      selectedPair &&
      getPairChatId(selectedPair.teamAId, selectedPair.teamBId) === row.chatId;

    return (
      <button
        key={`${row.category}-${row.chatId}`}
        type="button"
        onClick={() =>
          setSelectedPair({
            teamAId: row.subjectTeam.id,
            teamBId: row.opponentTeam.id,
          })
        }
        className={`w-full text-left p-3 rounded-xl border transition flex items-center gap-3 cursor-pointer ${
          isSelected
            ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-600'
            : 'bg-white dark:bg-slate-900 border-slate-200/70 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-700'
        }`}
      >
        <div className="shrink-0">
          {renderTeamLogo(row.opponentTeam.logoURL, row.opponentTeam.name, 'w-10 h-10')}
        </div>
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white truncate">
              {row.opponentTeam.name}
            </span>
            <span
              className={`text-[10px] font-bold tabular-nums shrink-0 ${
                row.category === 'upcoming'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {row.statusSummary}
            </span>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {row.opponentTeam.teamNumber && (
              <>
                <span className="font-mono text-slate-600 dark:text-slate-300">
                  {row.opponentTeam.teamNumber}
                </span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span className="truncate">
              {thread?.lastMessageText || 'Tap to message opponent'}
            </span>
          </div>
        </div>
      </button>
    );
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[210] flex items-center justify-center p-2 sm:p-4"
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="absolute inset-0 bg-slate-900/65 backdrop-blur-sm"
      />
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="relative bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full max-w-4xl rounded-3xl shadow-2xl overflow-hidden flex flex-col h-[86vh] max-h-[700px]"
      >
        {/* Top Modal Header */}
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <MessageSquare className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black tracking-tight text-slate-900 dark:text-white truncate">
                Team &amp; Opponent Chats
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Message teams you&apos;re going to play or have played in {tournament.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            aria-label="Close chats"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body Split */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12">
          {/* Opponents Sidebar */}
          <div
            className={`md:col-span-5 border-r border-slate-200/80 dark:border-slate-800 flex flex-col min-h-0 bg-slate-50/40 dark:bg-slate-950/20 ${
              activeTeamA && activeTeamB ? 'hidden md:flex' : 'flex'
            }`}
          >
            {/* Team Selector + Search */}
            <div className="p-3.5 border-b border-slate-200/70 dark:border-slate-800 space-y-2.5 shrink-0">
              {selectableSubjectTeams.length > 1 && (
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Shield className="w-3 h-3 text-emerald-500" />
                    <span>{canManage ? 'Viewing Opponents For Team' : 'Your Team'}</span>
                  </label>
                  <select
                    value={selectedSubjectTeamId}
                    onChange={(e) => {
                      setSelectedSubjectTeamId(e.target.value);
                      setSelectedPair(null);
                    }}
                    className="w-full bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {selectableSubjectTeams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}{t.teamNumber ? ` (${t.teamNumber})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search opponent name or number..."
                  className="w-full bg-white dark:bg-slate-900 text-slate-900 dark:text-white pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            {/* Opponents List */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
              {selectableSubjectTeams.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <MessageSquare className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300">No team linked to your account</p>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 max-w-xs mx-auto">
                    Join the tournament with your squad to chat directly with opponents you are going to play or have played.
                  </p>
                </div>
              ) : filteredUpcoming.length === 0 && filteredPlayed.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <Calendar className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    {searchQuery ? 'No matching opponents' : 'No fixtures scheduled yet'}
                  </p>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 max-w-xs mx-auto">
                    {searchQuery
                      ? 'Try another team name or number.'
                      : 'Once fixtures are generated, your upcoming and played opponents appear here.'}
                  </p>
                </div>
              ) : (
                <>
                  {filteredUpcoming.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <span className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-emerald-500" />
                          Going to Play
                        </span>
                        <span className="tabular-nums">{filteredUpcoming.length}</span>
                      </div>
                      <div className="space-y-2">{filteredUpcoming.map(renderOpponentItem)}</div>
                    </div>
                  )}

                  {filteredPlayed.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <span className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-slate-400" />
                          Already Played
                        </span>
                        <span className="tabular-nums">{filteredPlayed.length}</span>
                      </div>
                      <div className="space-y-2">{filteredPlayed.map(renderOpponentItem)}</div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Active Chat Pane */}
          <div
            className={`md:col-span-7 p-3 sm:p-4 flex flex-col min-h-0 ${
              activeTeamA && activeTeamB ? 'flex' : 'hidden md:flex'
            }`}
          >
            {activeTeamA && activeTeamB ? (
              <OpponentChatPanel
                tournament={tournament}
                teamA={activeTeamA}
                teamB={activeTeamB}
                matches={matches}
                user={user}
                canManage={canManage}
                notify={notify}
                viewerTeamId={selectedSubjectTeamId}
                onBack={() => setSelectedPair(null)}
                compactHeader
              />
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-6 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl space-y-2">
                <MessageSquare className="w-9 h-9 text-slate-300 dark:text-slate-700" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                  Select an opponent to start chatting
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs">
                  Pick any team from Going to Play or Already Played on the left to open your real-time match thread.
                </p>
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
};
