import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { User as FirebaseUser } from 'firebase/auth';
import { 
  collection, 
  query, 
  orderBy, 
  limit, 
  onSnapshot, 
  addDoc, 
  setDoc,
  updateDoc,
  deleteDoc, 
  deleteField,
  doc, 
  serverTimestamp 
} from 'firebase/firestore';
import { 
  MessageSquare, 
  User as UserIcon, 
  Send, 
  X, 
  Trash2, 
  ExternalLink, 
  Gamepad2, 
  Link as LinkIcon,
  Edit3,
  Coins,
  Trophy,
  UserPlus,
  Clock,
  Check,
  ArrowRight
} from 'lucide-react';
import { db, OperationType, handleFirestoreError, isOfflineFirestoreError } from '../../lib/firebase';
import { RecruitmentPost, TournamentJoinRequest } from '../../types';
import { DEFAULT_EMBLEMS } from '../../utils/avatarUtils';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

interface RecruitmentBoardProps {
  user: FirebaseUser | null;
  onError: (err: any) => void;
  notify: (msg: string) => void;
  searchQuery?: string;
  onSelectTournamentId?: (tournamentId: string) => void;
}

export const RecruitmentBoard: React.FC<RecruitmentBoardProps> = ({ user, onError, notify, searchQuery = '', onSelectTournamentId }) => {
  const [posts, setPosts] = useState<RecruitmentPost[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingPost, setEditingPost] = useState<RecruitmentPost | null>(null);
  const [isEfootballPost, setIsEfootballPost] = useState(false);
  const [postType, setPostType] = useState<RecruitmentPost['type']>('looking_for_team');
  const [postContent, setPostContent] = useState('');
  const [postWhatsapp, setPostWhatsapp] = useState('');
  const [entryFee, setEntryFee] = useState('');
  const [prizeMoney, setPrizeMoney] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'football' | 'efootball'>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Join Tournament Request modal state
  const [joinRequestPost, setJoinRequestPost] = useState<RecruitmentPost | null>(null);
  const [reqTeamName, setReqTeamName] = useState('');
  const [reqShortName, setReqShortName] = useState('');
  const [reqTeamNumber, setReqTeamNumber] = useState('');
  const [reqMessage, setReqMessage] = useState('');
  const [reqEmblemId, setReqEmblemId] = useState('');
  const [isSendingJoinReq, setIsSendingJoinReq] = useState(false);
  const [myJoinRequests, setMyJoinRequests] = useState<Record<string, TournamentJoinRequest | null>>({});

  useBodyScrollLock(!!(showForm || joinRequestPost));

  useEffect(() => {
    const q = query(collection(db, 'recruitment'), orderBy('createdAt', 'desc'), limit(20));
    const unsub = onSnapshot(q, (s) => {
      setPosts(s.docs.map(d => ({ id: d.id, ...d.data() } as RecruitmentPost)));
    }, (err) => {
      if (!isOfflineFirestoreError(err)) {
        onError(err);
        handleFirestoreError(err, OperationType.LIST, 'recruitment');
      }
    });
    return unsub;
  }, []);

  // Listen to current user's join request status for any tournament-linked recruitment posts
  useEffect(() => {
    if (!user) {
      setMyJoinRequests({});
      return;
    }
    const tournamentIds: string[] = Array.from(
      new Set<string>(posts.map(p => p.tournamentId).filter((id): id is string => typeof id === 'string' && id.length > 0))
    );
    if (tournamentIds.length === 0) {
      setMyJoinRequests({});
      return;
    }
    const unsubs = tournamentIds.map((tId: string) =>
      onSnapshot(
        doc(db, `tournaments/${tId}/joinRequests`, user.uid),
        (snap) => {
          setMyJoinRequests(prev => ({
            ...prev,
            [tId]: snap.exists() ? ({ id: snap.id, ...snap.data() } as TournamentJoinRequest) : null
          }));
        },
        () => {}
      )
    );
    return () => {
      unsubs.forEach(u => u());
    };
  }, [posts, user]);

  const normalizeSafeUrl = (raw: string): string | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const parsed = new URL(withProto);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      return parsed.toString();
    } catch {
      return null;
    }
  };

  const isPostEfootball = (post: Partial<RecruitmentPost>) =>
    post.isEfootball === true || post.category === 'efootball' || post.type === 'efootball_tournament';

  const openCreateModal = () => {
    if (!user) {
      notify('Please login to post');
      return;
    }
    const ef = categoryFilter === 'efootball';
    setEditingPost(null);
    setIsEfootballPost(ef);
    setPostType(ef ? 'efootball_tournament' : 'looking_for_team');
    setPostContent('');
    setPostWhatsapp('');
    setEntryFee('');
    setPrizeMoney('');
    setShowForm(true);
  };

  const openEditModal = (post: RecruitmentPost) => {
    const ef = isPostEfootball(post);
    setEditingPost(post);
    setIsEfootballPost(ef);
    setPostType(post.type || 'looking_for_team');
    setPostContent(post.content || '');
    setPostWhatsapp(post.whatsappLink || '');
    setEntryFee(post.entryFee || '');
    setPrizeMoney(post.prizeMoney || '');
    setShowForm(true);
  };

  const closeModal = () => {
    if (isSubmitting) return;
    setShowForm(false);
    setEditingPost(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isSubmitting) return;
    const trimmedContent = postContent.trim();
    if (!trimmedContent) return;

    let whatsappLink: string | undefined;
    if (postWhatsapp.trim()) {
      const normalized = normalizeSafeUrl(postWhatsapp);
      if (!normalized) {
        notify('Please enter a valid WhatsApp group invite link (e.g. https://chat.whatsapp.com/...)');
        return;
      }
      whatsappLink = normalized;
    }

    const effectiveType: RecruitmentPost['type'] =
      !isEfootballPost && postType === 'efootball_tournament' ? 'looking_for_team' : postType;
    const trimmedFee = isEfootballPost ? entryFee.trim() : '';
    const trimmedPrize = isEfootballPost ? prizeMoney.trim() : '';

    setIsSubmitting(true);
    try {
      if (editingPost) {
        const updatePayload: Record<string, any> = {
          content: trimmedContent,
          type: effectiveType,
          category: isEfootballPost ? 'efootball' : 'football',
          isEfootball: isEfootballPost,
          whatsappLink: whatsappLink || deleteField(),
          entryFee: trimmedFee || deleteField(),
          prizeMoney: trimmedPrize || deleteField(),
          updatedAt: serverTimestamp(),
        };
        await updateDoc(doc(db, 'recruitment', editingPost.id), updatePayload);
        setShowForm(false);
        setEditingPost(null);
        notify('Recruitment post updated!');
      } else {
        const payload: Record<string, any> = {
          userId: user.uid,
          userName: user.displayName || 'Player',
          content: trimmedContent,
          type: effectiveType,
          category: isEfootballPost ? 'efootball' : 'football',
          isEfootball: isEfootballPost,
          createdAt: serverTimestamp()
        };
        if (whatsappLink) {
          payload.whatsappLink = whatsappLink;
        }
        if (trimmedFee) {
          payload.entryFee = trimmedFee;
        }
        if (trimmedPrize) {
          payload.prizeMoney = trimmedPrize;
        }

        await addDoc(collection(db, 'recruitment'), payload);
        setShowForm(false);
        setIsEfootballPost(false);
        notify('Recruitment request posted!');
      }
    } catch (err) {
      onError(err);
      handleFirestoreError(err, editingPost ? OperationType.UPDATE : OperationType.WRITE, 'recruitment');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openJoinRequestModal = (post: RecruitmentPost) => {
    if (!user) {
      (window as any).triggerLogin?.();
      notify('Please sign in to request joining a tournament');
      return;
    }
    if (!post.tournamentId) return;
    const existing = myJoinRequests[post.tournamentId];
    setJoinRequestPost(post);
    setReqTeamName(existing?.teamName || '');
    setReqShortName(existing?.shortName || '');
    setReqTeamNumber(existing?.teamNumber || '');
    setReqMessage(existing?.message || '');
    setReqEmblemId(existing?.logoURL || '');
  };

  const closeJoinRequestModal = () => {
    if (isSendingJoinReq) return;
    setJoinRequestPost(null);
  };

  const handleSendJoinRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !joinRequestPost?.tournamentId || isSendingJoinReq) return;
    const trimmedName = reqTeamName.trim().slice(0, 60);
    if (!trimmedName) return;
    const shortCode = (reqShortName.trim().toUpperCase() || trimmedName.slice(0, 3).toUpperCase()).slice(0, 5);
    const tId = joinRequestPost.tournamentId;

    setIsSendingJoinReq(true);
    try {
      const payload: Record<string, any> = {
        tournamentId: tId,
        userId: user.uid,
        userName: (user.displayName || 'Player').slice(0, 120),
        teamName: trimmedName,
        shortName: shortCode,
        status: 'pending',
        updatedAt: serverTimestamp(),
      };
      if (user.photoURL) payload.userPhoto = user.photoURL.slice(0, 500);
      if (reqEmblemId) payload.logoURL = reqEmblemId.slice(0, 500);
      if (reqTeamNumber.trim()) payload.teamNumber = reqTeamNumber.trim().slice(0, 30);
      if (reqMessage.trim()) payload.message = reqMessage.trim().slice(0, 300);
      if (!myJoinRequests[tId]) {
        payload.createdAt = serverTimestamp();
      }
      await setDoc(doc(db, `tournaments/${tId}/joinRequests`, user.uid), payload);
      setJoinRequestPost(null);
      notify(`Join request sent to ${joinRequestPost.tournamentName || 'host'}!`);
    } catch (err) {
      onError(err);
      handleFirestoreError(err, OperationType.WRITE, `tournaments/${tId}/joinRequests/${user.uid}`);
    } finally {
      setIsSendingJoinReq(false);
    }
  };

  const handleDelete = async (postId: string) => {
    if (!user || deletingId) return;
    setDeletingId(postId);
    try {
      await deleteDoc(doc(db, 'recruitment', postId));
      setConfirmDeleteId(null);
      notify('Request deleted.');
    } catch (err) {
      onError(err);
      handleFirestoreError(err, OperationType.DELETE, 'recruitment');
    } finally {
      setDeletingId(null);
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const filteredPosts = posts.filter(post => {
    const ef = isPostEfootball(post);
    if (categoryFilter === 'efootball' && !ef) return false;
    if (categoryFilter === 'football' && ef) return false;
    if (!q) return true;
    return (
      (post.content && post.content.toLowerCase().includes(q)) ||
      (post.userName && post.userName.toLowerCase().includes(q)) ||
      (post.type && post.type.toLowerCase().includes(q)) ||
      (post.entryFee && post.entryFee.toLowerCase().includes(q)) ||
      (post.prizeMoney && post.prizeMoney.toLowerCase().includes(q)) ||
      (ef && 'efootball'.includes(q))
    );
  });

  return (
    <section className="space-y-5 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2 text-slate-900 dark:text-white">
            <MessageSquare className="w-5 h-5 text-emerald-500" />
            Community Recruitment
          </h2>
          {searchQuery && (
            <p className="text-xs text-slate-400 mt-0.5">Filtering posts by &ldquo;{searchQuery}&rdquo;</p>
          )}
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Category Filter Chips (All / Football / eFootball) */}
          <div className="flex items-center bg-slate-150/60 dark:bg-slate-900 p-1 rounded-xl border border-slate-200/60 dark:border-slate-800/80">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                categoryFilter === 'all'
                  ? 'bg-white dark:bg-slate-800 text-emerald-500 shadow-sm'
                  : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter('football')}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                categoryFilter === 'football'
                  ? 'bg-white dark:bg-slate-800 text-emerald-500 shadow-sm'
                  : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300'
              }`}
            >
              Football
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter('efootball')}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1 cursor-pointer ${
                categoryFilter === 'efootball'
                  ? 'bg-indigo-500 text-white shadow-sm'
                  : 'text-slate-400 dark:text-slate-500 hover:text-indigo-500 dark:hover:text-indigo-400'
              }`}
            >
              <Gamepad2 className="w-3 h-3" />
              eFootball
            </button>
          </div>

          <button 
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 bg-slate-900 dark:bg-slate-800 text-white rounded-full text-xs font-bold hover:bg-emerald-500 dark:hover:bg-emerald-500 transition-all shadow-lg active:scale-95 cursor-pointer"
          >
            Post Request
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {filteredPosts.map(post => {
          const isOwner = !!(user && post.userId === user.uid);
          const isEf = isPostEfootball(post);
          const safeWhatsapp = post.whatsappLink ? normalizeSafeUrl(post.whatsappLink) : null;

          return (
            <div key={post.id} className="bg-white dark:bg-slate-900 p-6 rounded-[32px] border border-slate-200 dark:border-slate-800 shadow-sm space-y-4 hover:border-emerald-200 dark:hover:border-emerald-500/50 transition-all flex flex-col justify-between">
              <div className="space-y-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                      isEf 
                        ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-500' 
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500'
                    }`}>
                      {isEf ? <Gamepad2 className="w-5 h-5" /> : <UserIcon className="w-5 h-5" />}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-slate-900 dark:text-slate-200 truncate">{post.userName}</div>
                      <div className="text-[10px] uppercase font-black tracking-widest text-emerald-500 truncate">
                        {post.type?.replace(/_/g, ' ')}
                      </div>
                    </div>
                  </div>

                  {/* Edit & Delete Actions for Owner */}
                  {isOwner && (
                    <div className="shrink-0 flex items-center gap-1">
                      {confirmDeleteId === post.id ? (
                        <div className="flex items-center gap-1 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 px-2 py-1 rounded-xl">
                          <button
                            type="button"
                            disabled={deletingId === post.id}
                            onClick={() => handleDelete(post.id)}
                            className="text-[10px] font-black uppercase text-rose-600 dark:text-rose-400 hover:underline cursor-pointer disabled:opacity-50"
                          >
                            {deletingId === post.id ? '...' : 'Delete'}
                          </button>
                          <span className="text-slate-300 dark:text-slate-700">|</span>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-[10px] font-bold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditModal(post)}
                            title="Edit post"
                            aria-label="Edit recruitment request"
                            className="p-2 rounded-xl text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(post.id)}
                            title="Delete post"
                            aria-label="Delete recruitment request"
                            className="p-2 rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* Tournament Info Chip + eFootball Chip Badge + Entry Fee / Prize Money */}
                {(isEf || post.tournamentId || post.entryFee || post.prizeMoney) && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {post.tournamentId && (
                      <span className="text-[9px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 rounded-full border border-emerald-500/25 inline-flex items-center gap-1">
                        <Trophy className="w-3 h-3" />
                        {post.tournamentName || 'Tournament Open'}
                      </span>
                    )}
                    {isEf && (
                      <span className="text-[9px] font-black uppercase tracking-wider bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 px-2.5 py-0.5 rounded-full border border-indigo-200/50 dark:border-indigo-800/50 inline-flex items-center gap-1">
                        <Gamepad2 className="w-3 h-3" />
                        eFootball
                      </span>
                    )}
                    {post.entryFee && (
                      <span className="text-[9px] font-black uppercase tracking-wider bg-amber-500/10 text-amber-700 dark:text-amber-300 px-2.5 py-0.5 rounded-full border border-amber-500/25 inline-flex items-center gap-1">
                        <Coins className="w-3 h-3" />
                        Entry: {post.entryFee}
                      </span>
                    )}
                    {post.prizeMoney && (
                      <span className="text-[9px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 rounded-full border border-emerald-500/25 inline-flex items-center gap-1">
                        <Trophy className="w-3 h-3" />
                        Prize: {post.prizeMoney}
                      </span>
                    )}
                  </div>
                )}

                <p className="text-sm text-slate-600 dark:text-slate-400 italic leading-relaxed">&ldquo;{post.content}&rdquo;</p>
              </div>

              <div className="space-y-2 pt-1">
                {post.tournamentId && (() => {
                  const myReq = myJoinRequests[post.tournamentId];
                  return (
                    <div className="flex items-center gap-2">
                      {!isOwner && (
                        myReq?.status === 'accepted' ? (
                          <button
                            type="button"
                            onClick={() => onSelectTournamentId?.(post.tournamentId!)}
                            className="flex-1 py-2.5 px-3 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-xs font-black rounded-[16px] flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Joined Tournament</span>
                          </button>
                        ) : myReq?.status === 'pending' ? (
                          <button
                            type="button"
                            onClick={() => openJoinRequestModal(post)}
                            className="flex-1 py-2.5 px-3 bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-xs font-bold rounded-[16px] flex items-center justify-center gap-1.5 cursor-pointer hover:bg-amber-500/20 transition"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            <span>Request Pending</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openJoinRequestModal(post)}
                            className="flex-1 py-2.5 px-3 bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black rounded-[16px] flex items-center justify-center gap-1.5 transition-all shadow-sm shadow-emerald-500/20 active:scale-95 cursor-pointer"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>{myReq?.status === 'rejected' ? 'Request Again' : 'Request to Join'}</span>
                          </button>
                        )
                      )}
                      {onSelectTournamentId && (
                        <button
                          type="button"
                          onClick={() => onSelectTournamentId(post.tournamentId!)}
                          className={`${isOwner ? 'w-full' : 'px-3.5'} py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-[16px] flex items-center justify-center gap-1.5 transition cursor-pointer`}
                        >
                          <span>{isOwner ? 'Manage Requests & Tournament' : 'View'}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })()}

                {safeWhatsapp ? (
                  <a
                    href={safeWhatsapp}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-3 bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold rounded-[18px] flex items-center justify-center gap-2 transition-all shadow-sm shadow-emerald-500/20 group"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Join WhatsApp Group</span>
                    <ExternalLink className="w-3 h-3 opacity-80 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                  </a>
                ) : !post.tournamentId && (
                  <button
                    type="button"
                    onClick={() => notify(`Posted by ${post.userName} (${post.type?.replace(/_/g, ' ')})`)}
                    className="w-full py-3 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-300 text-xs font-bold rounded-[18px] flex items-center justify-center gap-2 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:text-emerald-500 transition-all border border-slate-100 dark:border-slate-800/80 group cursor-pointer"
                  >
                    <Send className="w-3 h-3 group-hover:translate-x-1 group-hover:-translate-y-1 transition-transform" /> Connect
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {filteredPosts.length === 0 && (
          <div className="col-span-full py-16 text-center bg-slate-50 dark:bg-slate-900 rounded-[32px] border border-dashed border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 font-medium italic">
            {searchQuery 
              ? `No community recruitment requests matching "${searchQuery}".` 
              : categoryFilter === 'efootball' 
                ? 'No eFootball recruitment requests yet.' 
                : 'No active recruitment requests yet.'}
          </div>
        )}
      </div>

      <AnimatePresence>
        {showForm && (
          <div key="recruitment-form-modal" onClick={closeModal} className="fixed inset-0 z-[200] flex items-center justify-center p-4">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" />
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} onClick={(e) => e.stopPropagation()} className="relative bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 w-full max-w-md rounded-[32px] p-6 sm:p-8 shadow-2xl max-h-[90vh] overflow-y-auto">
              <button type="button" onClick={closeModal} className="absolute right-6 top-6 p-2 text-slate-300 hover:text-slate-600 dark:hover:text-white transition-colors cursor-pointer"><X className="w-5 h-5" /></button>
              <h2 className="text-2xl font-black tracking-tight mb-5 text-slate-900 dark:text-white">
                {editingPost ? 'Edit Recruitment Post' : 'Recruitment Post'}
              </h2>
              <form onSubmit={handleSubmit} className="space-y-4">
                {/* Football vs eFootball Selector */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500 block">
                    Category
                  </label>
                  <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-slate-950 rounded-2xl border border-slate-200/70 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setIsEfootballPost(false);
                        if (postType === 'efootball_tournament') {
                          setPostType('looking_for_team');
                        }
                      }}
                      className={`py-2.5 px-3 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
                        !isEfootballPost
                          ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                          : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'
                      }`}
                    >
                      Football
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsEfootballPost(true)}
                      className={`py-2.5 px-3 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                        isEfootballPost
                          ? 'bg-indigo-500 text-white shadow-sm'
                          : 'text-slate-400 hover:text-indigo-500'
                      }`}
                    >
                      <Gamepad2 className="w-3.5 h-3.5" />
                      eFootball
                    </button>
                  </div>
                </div>

                {/* Request Type */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500 block">
                    Request Type
                  </label>
                  <select
                    name="type"
                    value={postType}
                    onChange={e => setPostType(e.target.value as RecruitmentPost['type'])}
                    className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-5 py-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 font-bold focus:ring-2 focus:ring-emerald-500 outline-none text-sm"
                  >
                    <option value="looking_for_team">{isEfootballPost ? 'Player seeking Clan / Squad' : 'Player seeking Team'}</option>
                    <option value="looking_for_player">{isEfootballPost ? 'Clan / Squad seeking Player' : 'Team seeking Player'}</option>
                    <option value="friendly_match">Friendly Match Request</option>
                    <option value="tournament_open">Tournament Open for Teams</option>
                    {isEfootballPost && (
                      <option value="efootball_tournament">eFootball Tournament / Co-op</option>
                    )}
                  </select>
                </div>

                {/* eFootball Entry Fee & Prize Money */}
                {isEfootballPost && (
                  <div className="grid grid-cols-2 gap-3 p-3.5 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/25 border border-indigo-200/60 dark:border-indigo-800/50">
                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400 flex items-center gap-1">
                        <Coins className="w-3 h-3" />
                        Entry Fee
                      </label>
                      <input
                        type="text"
                        maxLength={60}
                        value={entryFee}
                        onChange={e => setEntryFee(e.target.value)}
                        placeholder="e.g. Free or ₹50"
                        className="w-full bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-indigo-200/60 dark:border-indigo-800/60 font-bold text-xs focus:ring-2 focus:ring-indigo-500 outline-none placeholder:text-slate-400"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                        <Trophy className="w-3 h-3" />
                        Prize Money
                      </label>
                      <input
                        type="text"
                        maxLength={60}
                        value={prizeMoney}
                        onChange={e => setPrizeMoney(e.target.value)}
                        placeholder="e.g. ₹1,000"
                        className="w-full bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 rounded-xl border border-indigo-200/60 dark:border-indigo-800/60 font-bold text-xs focus:ring-2 focus:ring-indigo-500 outline-none placeholder:text-slate-400"
                      />
                    </div>
                  </div>
                )}

                {/* Description */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500 block">
                    Details
                  </label>
                  <textarea 
                    name="content" 
                    required
                    maxLength={1000}
                    value={postContent}
                    onChange={e => setPostContent(e.target.value)}
                    placeholder={isEfootballPost ? "Share your division, platform, availability, or tournament details..." : "Tell the community what you're looking for..."} 
                    className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-5 py-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 h-28 focus:ring-2 focus:ring-emerald-500 outline-none text-sm placeholder:text-slate-400" 
                  />
                </div>

                {/* Optional WhatsApp Group Join Link */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                    <LinkIcon className="w-3 h-3 text-emerald-500" />
                    WhatsApp Group Join Link (Optional)
                  </label>
                  <input 
                    name="whatsappLink" 
                    type="text"
                    value={postWhatsapp}
                    onChange={e => setPostWhatsapp(e.target.value)}
                    placeholder="https://chat.whatsapp.com/..." 
                    className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 font-medium text-xs focus:ring-2 focus:ring-emerald-500 outline-none placeholder:text-slate-400" 
                  />
                </div>

                <button 
                  type="submit" 
                  disabled={isSubmitting}
                  className="w-full bg-emerald-500 text-white font-bold py-4 rounded-2xl hover:bg-emerald-600 transition-all shadow-lg active:scale-95 disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? (editingPost ? 'Saving...' : 'Posting...') : (editingPost ? 'Save Changes' : 'Post to Board')}
                </button>
              </form>
            </motion.div>
          </div>
        )}

        {joinRequestPost && (
          <div key="join-tournament-request-modal" onClick={closeJoinRequestModal} className="fixed inset-0 z-[200] flex items-center justify-center p-4">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" />
            <motion.div initial={{ scale: 0.92, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.92, opacity: 0 }} onClick={(e) => e.stopPropagation()} className="relative bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 w-full max-w-md rounded-[32px] p-6 sm:p-8 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5">
              <button type="button" onClick={closeJoinRequestModal} className="absolute right-6 top-6 p-2 text-slate-300 hover:text-slate-600 dark:hover:text-white transition-colors cursor-pointer"><X className="w-5 h-5" /></button>

              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-emerald-500">Request to Join Tournament</span>
                <h2 className="text-xl font-black tracking-tight text-slate-900 dark:text-white mt-0.5 pr-6">
                  {joinRequestPost.tournamentName || 'Enter Your Squad'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Submit your team details. The tournament host will review and accept your request.
                </p>
              </div>

              <form onSubmit={handleSendJoinRequest} className="space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2 space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Team / Player Name</label>
                    <input
                      required
                      maxLength={60}
                      value={reqTeamName}
                      onChange={e => setReqTeamName(e.target.value)}
                      placeholder="e.g. Phoenix FC"
                      className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 font-bold text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div className="col-span-1 space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Code (3-Char)</label>
                    <input
                      maxLength={3}
                      value={reqShortName}
                      onChange={e => setReqShortName(e.target.value.toUpperCase())}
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
                      const isSelected = reqEmblemId === emb.id;
                      return (
                        <button
                          key={emb.id}
                          type="button"
                          onClick={() => setReqEmblemId(prev => prev === emb.id ? '' : emb.id)}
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

                {(joinRequestPost.isEfootball || joinRequestPost.category === 'efootball' || joinRequestPost.type === 'efootball_tournament') && (
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Team / WhatsApp Number (Optional)</label>
                    <input
                      maxLength={30}
                      value={reqTeamNumber}
                      onChange={e => setReqTeamNumber(e.target.value)}
                      placeholder="e.g. +91 98765 43210 or #07"
                      className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 font-bold text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Note to Host (Optional)</label>
                  <textarea
                    maxLength={300}
                    value={reqMessage}
                    onChange={e => setReqMessage(e.target.value)}
                    placeholder="Contact number, eFootball ID, or squad info..."
                    className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs h-20 focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSendingJoinReq}
                  className="w-full bg-emerald-500 hover:bg-emerald-600 text-white font-black py-4 rounded-2xl shadow-lg shadow-emerald-500/20 active:scale-95 transition-all disabled:opacity-50 cursor-pointer"
                >
                  {isSendingJoinReq ? 'Sending Request...' : 'Send Join Request'}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </section>
  );
};
