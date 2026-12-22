import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  onAuthStateChanged, 
  signInWithPopup, 
  GoogleAuthProvider, 
  signOut,
  User as FirebaseUser 
} from 'firebase/auth';
import { 
  collection, 
  query, 
  onSnapshot, 
  orderBy, 
  doc, 
  getDocFromServer, 
  getDoc,
  getDocs,
  where,
  limit,
  setDoc 
} from 'firebase/firestore';
import { 
  Trophy, 
  Users, 
  Plus, 
  LogIn, 
  LogOut,
  ChevronRight, 
  User as UserIcon, 
  Zap, 
  X, 
  Menu,
  Star,
  RefreshCw,
  LayoutGrid,
  Activity,
  Shield,
  Sun,
  Moon,
  Smartphone,
  Search
} from 'lucide-react';
import { auth, db, OperationType, handleFirestoreError, isOfflineFirestoreError } from './lib/firebase';
import { Tournament } from './types';
import { AppLogo } from './components/common/Icons';
import {
  readCachedTournamentsSync,
  readCachedTournaments,
  saveCachedTournaments,
  readCachedTournamentDataSync,
} from './utils/offlineCache';
import { slugifyTournamentName } from './utils/football';

// Extracted Components
import { HomeView } from './components/Home/HomeView';
import { DashboardView } from './components/Dashboard/DashboardView';
import { TournamentView } from './components/Tournament/TournamentView';
import { CreateTournamentView } from './components/Tournament/CreateTournamentView';
import { JoinTeamView } from './components/Tournament/JoinTeamView';
import { RecruitmentBoard } from './components/views/RecruitmentBoard';
import { PWAInstallButton } from './components/common/PWAInstallButton';
import { OfflineIndicator } from './components/common/OfflineIndicator';
import { useOnlinePresence } from './hooks/useOnlinePresence';
import { resetBodyScrollLock } from './hooks/useBodyScrollLock';
import { OnlinePresenceBadge } from './components/common/OnlinePresenceBadge';

export default function App() {
  type AppView = 'home' | 'tournament' | 'create-tournament' | 'dashboard' | 'join-team';
  type DashboardTabType = 'tournaments' | 'teams' | 'profile' | 'following';

  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [tournaments, setTournaments] = useState<Tournament[]>(() => readCachedTournamentsSync());
  const resolveTournamentLookupKey = (params: URLSearchParams): string | null => {
    const tParam = params.get('t') || params.get('tournament');
    if (tParam) return tParam;
    const jtParam = params.get('joinTournament');
    if (jtParam && jtParam !== '0' && jtParam !== '1' && jtParam !== 'true' && jtParam !== 'false') {
      return jtParam;
    }
    return null;
  };

  const [view, setView] = useState<AppView>(() => {
    const params = new URLSearchParams(window.location.search);
    const joinT = params.get('join');
    const tourneyId = params.get('t') || params.get('tournament');
    const joinTournamentParam = params.get('joinTournament');
    if (joinT && tourneyId) return 'join-team';
    if (tourneyId || (joinTournamentParam && joinTournamentParam !== '0' && joinTournamentParam !== 'false')) return 'tournament';
    const viewParam = params.get('view');
    if (viewParam === 'dashboard' || viewParam === 'create-tournament') return viewParam;
    return 'home';
  });
  const [dashboardTab, setDashboardTab] = useState<DashboardTabType>(() => {
    const dtab = new URLSearchParams(window.location.search).get('dtab');
    const valid: DashboardTabType[] = ['tournaments', 'teams', 'profile', 'following'];
    return valid.includes(dtab as DashboardTabType) ? (dtab as DashboardTabType) : 'tournaments';
  });
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return (localStorage.getItem('theme') as 'light' | 'dark') || 'light';
  });

  // Real-time online presence tracking across active sessions (count visible only to authorized account)
  const { onlineCount, isLoading: isPresenceLoading, canViewOnlineCount } = useOnlinePresence(user);

  useEffect(() => {
    const root = window.document.documentElement;
    let metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (!metaThemeColor) {
      metaThemeColor = document.createElement('meta');
      metaThemeColor.setAttribute('name', 'theme-color');
      document.head.appendChild(metaThemeColor);
    }

    if (theme === 'dark') {
      root.classList.add('dark');
      metaThemeColor.setAttribute('content', '#020617'); // slate-950
    } else {
      root.classList.remove('dark');
      metaThemeColor.setAttribute('content', '#f8fafc'); // slate-50
    }
    localStorage.setItem('theme', theme);
  }, [theme]);

  const [selectedTournament, setSelectedTournament] = useState<Tournament | null>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('join')) return null;
    const lookupKey = resolveTournamentLookupKey(params);
    if (!lookupKey) return null;
    const cachedList = readCachedTournamentsSync();
    const fromList = cachedList.find(
      t => t.id === lookupKey || t.slug === lookupKey || slugifyTournamentName(t.name) === lookupKey
    );
    if (fromList) return fromList;
    return readCachedTournamentDataSync(lookupKey)?.tournament || null;
  });
  const [joinData, setJoinData] = useState<{ teamId: string, tournamentId: string } | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const joinT = params.get('join');
    const tourneyT = params.get('t');
    return (joinT && tourneyT) ? { teamId: joinT, tournamentId: tourneyT } : null;
  });
  const [followedIds, setFollowedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [headerSearchQuery, setHeaderSearchQuery] = useState('');
  const searchInputRef = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape' && document.activeElement === searchInputRef.current) {
        setHeaderSearchQuery('');
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (!user) {
      setFollowedIds([]);
      return;
    }
    const q = collection(db, `users/${user.uid}/following`);
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const ids = snapshot.docs.map(doc => doc.data().tournamentId as string).filter(Boolean);
      setFollowedIds(ids);
    }, (error) => {
      console.error("Error listening to following subcollection: ", error);
    });
    return () => unsubscribe();
  }, [user]);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [globalMessage, setGlobalMessage] = useState<string | null>(null);

  // Swipe-to-back history tracking
  const [viewHistory, setViewHistory] = useState<string[]>(['home']);
  const historyRef = React.useRef<string[]>(['home']);
  const viewRef = React.useRef<string>('home');

  useEffect(() => {
    viewRef.current = view;
    setViewHistory(prev => {
      if (prev[prev.length - 1] === view) return prev;
      const next = view === 'home' ? ['home'] : [...prev, view];
      historyRef.current = next;
      return next;
    });
  }, [view]);

  const goHome = React.useCallback(() => {
    setIsProfileOpen(false);
    const url = new URL(window.location.href);
    ['view', 'dtab', 't', 'tournament', 'tab', 'm', 'team', 'join', 'joinTournament', 's'].forEach((k) => {
      url.searchParams.delete(k);
    });
    window.history.replaceState({}, '', `${url.pathname}${url.search}`);
    historyRef.current = ['home'];
    setViewHistory(['home']);
    setSelectedTournament(null);
    setView('home');
    resetBodyScrollLock();
  }, []);

  useEffect(() => {
    setIsProfileOpen(false);
    resetBodyScrollLock();
  }, [view]);

  const handleGoBack = React.useCallback(() => {
    const prev = historyRef.current;
    if (prev.length > 1) {
      const nextHistory = [...prev];
      nextHistory.pop(); // Remove current view
      const lastView = nextHistory[nextHistory.length - 1];
      if (lastView === 'home') {
        goHome();
        return;
      }

      historyRef.current = nextHistory;
      setViewHistory(nextHistory);
      setView(lastView as any);
    } else {
      goHome();
    }
  }, [goHome]);

  const clearError = () => setGlobalError(null);
  const clearMessage = () => setGlobalMessage(null);

  const notify = (msg: string) => {
    setGlobalMessage(msg);
    setTimeout(clearMessage, 1500);
  };

  const handleError = (err: any) => {
    let message = "An unexpected error occurred.";
    if (err instanceof Error) {
      message = err.message;
      if (message.startsWith('{')) {
        try {
          const parsed = JSON.parse(message);
          if (parsed.error) message = parsed.error;
          if (message.includes('Missing or insufficient permissions')) {
            message = "You don't have permission to do that. Please make sure you are signed in and are the creator.";
          }
        } catch (e) {}
      }
    } else if (typeof err === 'string') {
      message = err;
    }
    setGlobalError(message);
    setTimeout(clearError, 6000);
  };

  useEffect(() => {
    const errorListener = (e: any) => handleError(e.detail);
    window.addEventListener('app-error', errorListener);

    // Swipe left-to-right detector
    let touchStartX = 0;
    let touchStartY = 0;
    let ignoreSwipeBack = false;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      ignoreSwipeBack = Boolean(target?.closest('[data-no-swipe-back="true"]'));
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (ignoreSwipeBack || viewRef.current === 'home') return;
      if (e.changedTouches.length !== 1) return;
      const touchEndX = e.changedTouches[0].clientX;
      const touchEndY = e.changedTouches[0].clientY;

      const deltaX = touchEndX - touchStartX;
      const deltaY = Math.abs(touchEndY - touchStartY);

      // Trigger standard back gesture if horizontal displacement > 75px and start boundary is left 30%
      if (
        touchStartX < Math.max(150, window.innerWidth * 0.3) &&
        deltaX > 75 &&
        deltaY < 50
      ) {
        const swipeEvent = new CustomEvent('swipe-back', { cancelable: true });
        const defaulted = window.dispatchEvent(swipeEvent);
        if (defaulted) {
          handleGoBack();
        }
      }
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });

    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          const userRef = doc(db, 'users', firebaseUser.uid);
          if (typeof navigator === 'undefined' || navigator.onLine) {
            const userDoc = await getDocFromServer(userRef);
            if (!userDoc.exists()) {
              await setDoc(userRef, {
                uid: firebaseUser.uid,
                displayName: firebaseUser.displayName || 'Anonymous',
                email: firebaseUser.email || '',
                photoURL: firebaseUser.photoURL || '',
                role: 'user'
              });
            }
          } else {
            await getDoc(userRef).catch(() => {});
          }
        } catch (e) {
          if (!isOfflineFirestoreError(e)) {
            handleFirestoreError(e, OperationType.WRITE, `users/${firebaseUser.uid}`);
          }
        }
      }
      setLoading(false);
    });

    // Hydrate from Service Worker Cache Storage if synchronous cache was empty
    readCachedTournaments().then((cached) => {
      if (cached.length > 0) {
        setTournaments(prev => (prev.length === 0 ? cached : prev));
      }
    }).catch(() => {});

    const q = query(collection(db, 'tournaments'), orderBy('createdAt', 'desc'));
    const unsubscribeTournaments = onSnapshot(q, (snapshot) => {
      const docs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Tournament));
      if (docs.length > 0 || !snapshot.metadata.fromCache) {
        setTournaments(docs);
        if (docs.length > 0) {
          saveCachedTournaments(docs).catch(() => {});
        }
      }
    }, (error) => {
      if (!isOfflineFirestoreError(error)) {
        handleFirestoreError(error, OperationType.GET, 'tournaments');
      }
    });

    (window as any).triggerCreateTournament = () => setView('create-tournament');

    const params = new URLSearchParams(window.location.search);
    const joinT = params.get('join');
    const tourneyT = params.get('t');
    if (joinT && tourneyT) {
      setJoinData({ teamId: joinT, tournamentId: tourneyT });
      setView('join-team');
    }

    return () => {
      window.removeEventListener('app-error', errorListener);
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchend', handleTouchEnd);
      unsubscribeAuth();
      unsubscribeTournaments();
    };
  }, [handleGoBack]);

  // Deep linking: Auto-route to selected tournament if t, tournament, or s is in URL on load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const shortCode = params.get('s');

    if (shortCode) {
      const docRef = doc(db, 'short_urls', shortCode);
      getDoc(docRef).then((docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (data && data.url) {
            const urlObj = new URL(data.url);
            window.history.replaceState({}, '', urlObj.search);
            
            const updatedParams = new URLSearchParams(urlObj.search);
            const tVal = updatedParams.get('t');
            const joinVal = updatedParams.get('join');
            
            if (joinVal && tVal) {
              setJoinData({ teamId: joinVal, tournamentId: tVal });
              setView('join-team');
            } else if (tVal && tournaments.length > 0) {
              const found = tournaments.find(t => t.id === tVal);
              if (found) {
                setSelectedTournament(found);
                setView('tournament');
              }
            } else if (tVal) {
              // Force component to re-read updated URL parameters on next render
              setView('home');
            }
          }
        }
      }).catch((err) => {
        console.error('Failed to resolve short URL:', err);
      });
      return;
    }

    const lookupKey = resolveTournamentLookupKey(params);
    const joinT = params.get('join');
    if (lookupKey && !joinT && view === 'tournament' && !selectedTournament) {
      const found = tournaments.find(
        t => t.id === lookupKey || t.slug === lookupKey || slugifyTournamentName(t.name) === lookupKey
      );
      if (found) {
        setSelectedTournament(found);
        return;
      }

      const cachedPayload = readCachedTournamentDataSync(lookupKey);
      if (cachedPayload?.tournament) {
        setSelectedTournament(cachedPayload.tournament);
      }

      let cancelled = false;
      (async () => {
        try {
          // 1. Check short_urls mapping first (handles slug links, duplicate-name disambiguation, and renamed tournaments)
          const shortSnap = await getDoc(doc(db, 'short_urls', lookupKey));
          if (cancelled) return;
          if (shortSnap.exists()) {
            const shortData = shortSnap.data() as { tournamentId?: string; url?: string };
            let resolvedId = shortData.tournamentId || null;
            if (!resolvedId && shortData.url) {
              try {
                resolvedId = new URL(shortData.url).searchParams.get('t');
              } catch {}
            }
            if (resolvedId) {
              const fromList = tournaments.find(t => t.id === resolvedId);
              if (fromList) {
                setSelectedTournament(fromList);
                return;
              }
              const targetSnap = await getDoc(doc(db, 'tournaments', resolvedId));
              if (cancelled) return;
              if (targetSnap.exists()) {
                setSelectedTournament({ id: targetSnap.id, ...targetSnap.data() } as Tournament);
                return;
              }
            }
          }

          // 2. Direct tournament document ID lookup
          const directSnap = await getDoc(doc(db, 'tournaments', lookupKey));
          if (cancelled) return;
          if (directSnap.exists()) {
            setSelectedTournament({ id: directSnap.id, ...directSnap.data() } as Tournament);
            return;
          }

          // 3. Slug field query fallback
          const slugSnap = await getDocs(
            query(collection(db, 'tournaments'), where('slug', '==', lookupKey), limit(1))
          );
          if (cancelled) return;
          if (!slugSnap.empty) {
            const firstDoc = slugSnap.docs[0];
            setSelectedTournament({ id: firstDoc.id, ...firstDoc.data() } as Tournament);
            return;
          }

          if (!cachedPayload?.tournament) {
            goHome();
          }
        } catch (err) {
          if (!cancelled && !isOfflineFirestoreError(err)) {
            console.error('Failed to load tournament via direct link:', err);
          }
        }
      })();

      return () => {
        cancelled = true;
      };
    }
  }, [tournaments, view, selectedTournament, goHome]);

  // If user reloads on an auth-required view while signed out, cleanly redirect once auth finishes loading
  useEffect(() => {
    if (!loading && !user && (view === 'dashboard' || view === 'create-tournament')) {
      setView('home');
    }
  }, [loading, user, view]);

  // Sync top-level navigation state to URL query parameters so refresh returns to exact page
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('s') || view === 'join-team') return;

    if (view === 'home') {
      url.searchParams.delete('view');
      url.searchParams.delete('dtab');
      url.searchParams.delete('t');
      url.searchParams.delete('tournament');
      url.searchParams.delete('tab');
      url.searchParams.delete('m');
      url.searchParams.delete('team');
      url.searchParams.delete('joinTournament');
    } else if (view === 'create-tournament') {
      url.searchParams.set('view', 'create-tournament');
      url.searchParams.delete('dtab');
      url.searchParams.delete('t');
      url.searchParams.delete('tournament');
      url.searchParams.delete('tab');
      url.searchParams.delete('m');
      url.searchParams.delete('team');
      url.searchParams.delete('joinTournament');
    } else if (view === 'dashboard') {
      url.searchParams.set('view', 'dashboard');
      url.searchParams.set('dtab', dashboardTab);
      url.searchParams.delete('t');
      url.searchParams.delete('tournament');
      url.searchParams.delete('tab');
      url.searchParams.delete('m');
      url.searchParams.delete('team');
      url.searchParams.delete('joinTournament');
    } else if (view === 'tournament' && selectedTournament) {
      url.searchParams.delete('view');
      url.searchParams.delete('dtab');
      url.searchParams.delete('tournament');
      const jtParam = url.searchParams.get('joinTournament');
      const hasSlugJoin = Boolean(jtParam && jtParam !== '0' && jtParam !== '1' && jtParam !== 'true' && jtParam !== 'false');
      if (!hasSlugJoin) {
        url.searchParams.set('t', selectedTournament.id);
      }
    }

    window.history.replaceState({}, '', `${url.pathname}${url.search}`);
  }, [view, dashboardTab, selectedTournament?.id]);

  const login = async () => {
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (e) {
      handleError(e);
    }
  };

  useEffect(() => {
    (window as any).triggerLogin = login;
    return () => {
      delete (window as any).triggerLogin;
    };
  }, [login]);

  const logout = async () => {
    try {
      await signOut(auth);
      goHome();
    } catch (e) {
      handleError(e);
    }
  };

  if (loading) {
    const name = "KICKIVO";
    const characters = name.split("");
    const isDark = theme === 'dark';

    return (
      <div className={`min-h-screen ${isDark ? 'bg-slate-950 text-white' : 'bg-white text-slate-900'} flex items-center justify-center overflow-hidden transition-colors duration-300`}>
        <div className="relative flex flex-col items-center">
          {/* Logo Animation: Coming from nothing */}
          <motion.div
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ 
              type: "spring",
              stiffness: 260,
              damping: 20,
              duration: 1 
            }}
            className="mb-8"
          >
            <AppLogo className="w-24 h-24 rounded-[32px] shadow-2xl shadow-emerald-500/20 border border-slate-200/70 dark:border-slate-800" />
          </motion.div>

          {/* Name Display: Character by Character */}
          <div className="flex gap-1">
            {characters.map((char, index) => (
              <motion.span
                key={index}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.5,
                  delay: 0.5 + (index * 0.1),
                  ease: "easeOut"
                }}
                className={`${isDark ? 'text-white' : 'text-slate-900'} text-4xl font-black italic uppercase tracking-tighter`}
              >
                {char}
              </motion.span>
            ))}
          </div>

          {/* Subtext Animation */}
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 1.5, duration: 1 }}
            className="flex items-center gap-3 mt-4"
          >
            <div className={`h-[2px] w-8 ${isDark ? 'bg-emerald-500/40' : 'bg-emerald-500/20'}`} />
            <span className="text-[10px] font-black uppercase text-emerald-500 tracking-[0.4em]">Arena Loading</span>
            <div className={`h-[2px] w-8 ${isDark ? 'bg-emerald-500/40' : 'bg-emerald-500/20'}`} />
          </motion.div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans overflow-x-hidden transition-colors duration-300">
      <header className="fixed top-0 left-0 right-0 z-[100] w-full bg-white/85 dark:bg-slate-900/90 backdrop-blur-3xl border-b border-black/5 dark:border-white/10 shadow-[0_4px_16px_-4px_rgba(15,23,42,0.16)] dark:shadow-[0_4px_16px_-4px_rgba(0,0,0,0.6)] px-3 sm:px-4 md:px-8 pt-[env(safe-area-inset-top,0px)] transition-colors duration-300">
        <div className="h-14 md:h-20 flex items-center justify-between w-full gap-2 sm:gap-3">
          {/* Brand */}
          <div className="flex items-center shrink-0">
            <button type="button" onClick={goHome} className="flex items-center gap-2 cursor-pointer group text-left">
              <AppLogo className="w-8 h-8 md:w-10 md:h-10 rounded-xl shadow-md shadow-emerald-500/15 border border-slate-200/60 dark:border-slate-700/60 shrink-0" />
              <span className="font-black text-xl md:text-2xl tracking-tighter uppercase italic text-slate-900 dark:text-white hidden sm:inline">Kickivo</span>
            </button>
          </div>

          {/* Direct Inline Header Search Input (No popup) */}
          <div className="flex-1 min-w-0 sm:max-w-sm md:max-w-md">
            <div className="relative flex items-center w-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none shrink-0" />
              <input 
                ref={searchInputRef}
                type="text"
                value={headerSearchQuery}
                onChange={(e) => setHeaderSearchQuery(e.target.value)}
                placeholder={
                  view === 'home' 
                    ? 'Search tournaments...' 
                    : view === 'tournament' 
                      ? 'Search teams...' 
                      : view === 'dashboard' 
                        ? 'Search tournaments...' 
                        : 'Search...'
                }
                className="w-full h-9 md:h-10 bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/60 dark:border-slate-700/60 rounded-xl pl-9 pr-8 text-xs md:text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/25 focus:border-emerald-500 transition-all shadow-2xs"
              />
              {headerSearchQuery && (
                <button 
                  type="button"
                  onClick={() => setHeaderSearchQuery('')}
                  className="absolute right-2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Center Desktop Navigation - hidden when in tournament screen to remove replica navigation */}
          {view !== 'tournament' && (
            <nav className="hidden xl:flex items-center gap-1 bg-slate-100/80 dark:bg-slate-800/80 p-1.5 rounded-2xl border border-slate-200/40 dark:border-slate-700/60 shadow-sm transition-colors shrink-0">
              <button 
                onClick={goHome} 
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                  view === 'home' 
                    ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/20 font-black' 
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                Explore
              </button>
              
              <button 
                onClick={() => { setView('dashboard'); setDashboardTab('tournaments'); }} 
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                  view === 'dashboard' && dashboardTab === 'tournaments' 
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-md font-black' 
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white'
                }`}
              >
                <Trophy className="w-3.5 h-3.5" />
                Tournaments
              </button>

              {user && (
                <>
                  <button 
                    onClick={() => { setView('dashboard'); setDashboardTab('following'); }} 
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                      view === 'dashboard' && dashboardTab === 'following' 
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-md font-black' 
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white'
                    }`}
                  >
                    <Star className="w-3.5 h-3.5 text-amber-500" />
                    Following
                  </button>

                  <button 
                    onClick={() => { setView('dashboard'); setDashboardTab('teams'); }} 
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                      view === 'dashboard' && dashboardTab === 'teams' 
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-md font-black' 
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 text-blue-500" />
                    Squads
                  </button>
                </>
              )}
            </nav>
          )}

          {/* Right side Actions: Live Online Presence Badge (authorized viewer only), Theme toggle & Profile */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {canViewOnlineCount && (
              <OnlinePresenceBadge
                onlineCount={onlineCount}
                isLoading={isPresenceLoading}
              />
            )}

            <button 
              type="button" 
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} 
              className="w-9 h-9 md:w-10 md:h-10 flex items-center justify-center bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl transition-all cursor-pointer shadow-2xs shrink-0"
              aria-label="Toggle Theme"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4 text-amber-400" />}
            </button>

          {user ? (
            <div className="relative shrink-0">
              <button 
                onClick={() => setIsProfileOpen(!isProfileOpen)} 
                className="flex items-center justify-center p-0.5 bg-black/5 hover:bg-black/10 dark:bg-white/5 dark:hover:bg-white/10 rounded-full transition-all focus:outline-none"
              >
                <img src={user.photoURL || ''} alt="Profile" className="w-8 h-8 md:w-9 md:h-9 rounded-full border-2 border-white dark:border-slate-800 object-cover" />
              </button>
              
              {isProfileOpen && (
                <div className="fixed inset-0 z-40" onClick={() => setIsProfileOpen(false)} />
              )}
              <AnimatePresence>
                {isProfileOpen && (
                  <motion.div
                    key="user-profile-dropdown"
                    initial={{ opacity: 0, scale: 0.95, y: 15 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 15 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 mt-3 w-64 bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800 rounded-3xl shadow-xl z-50 overflow-hidden divide-y divide-slate-150 dark:divide-slate-800"
                  >
                    <div className="px-5 py-4">
                      <div className="flex items-center justify-between">
                        <p className="text-[9px] font-black uppercase text-slate-400 dark:text-slate-500 tracking-wider">Signed In As</p>
                        {canViewOnlineCount && (
                          <span className="flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            {onlineCount} online
                          </span>
                        )}
                      </div>
                      <p className="font-bold text-sm text-slate-800 dark:text-slate-200 truncate mt-1">{user.displayName || 'Player'}</p>
                      <p className="text-xs text-slate-400 dark:text-slate-500 truncate mt-0.5">{user.email}</p>
                    </div>

                    <div className="p-2 space-y-1">
                      <button 
                        onClick={() => { 
                          setView('dashboard'); 
                          setDashboardTab('profile'); 
                          setIsProfileOpen(false); 
                        }}
                        className="w-full flex items-center gap-3 px-4 py-3 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-2xl transition-all text-left"
                      >
                        <UserIcon className="w-4 h-4 text-emerald-500" />
                        <span>My Profile</span>
                      </button>

                      <button 
                        onClick={() => { 
                          setIsProfileOpen(false);
                          window.location.reload();
                        }}
                        className="w-full flex items-center gap-3 px-4 py-3 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-2xl transition-all text-left cursor-pointer"
                      >
                        <RefreshCw className="w-4 h-4 text-emerald-500" />
                        <span>Refresh</span>
                      </button>

                      <PWAInstallButton 
                        variant="menu" 
                        onSelect={() => setIsProfileOpen(false)} 
                      />

                      <button 
                        onClick={() => { 
                          setTheme(theme === 'light' ? 'dark' : 'light'); 
                        }}
                        className="w-full flex items-center justify-between px-4 py-3 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-2xl transition-all text-left"
                      >
                        <div className="flex items-center gap-3">
                          {theme === 'light' ? <Moon className="w-4 h-4 text-slate-500" /> : <Sun className="w-4 h-4 text-amber-500" />}
                          <span>Dark Theme</span>
                        </div>
                        <span className="text-[10px] text-slate-400 dark:text-slate-500 lowercase bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-full font-mono">
                          {theme === 'dark' ? 'on' : 'off'}
                        </span>
                      </button>
                    </div>

                    <div className="p-2">
                      <button 
                        onClick={() => { 
                          logout(); 
                          setIsProfileOpen(false); 
                        }}
                        className="w-full flex items-center gap-3 px-4 py-3 text-xs font-bold uppercase tracking-wider text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-2xl transition-all text-left"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Logout</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <div className="relative flex items-center gap-2">
              <button onClick={login} className="bg-slate-900 dark:bg-white text-white dark:text-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-emerald-500 dark:hover:bg-emerald-500 dark:hover:text-white px-3.5 md:px-5 py-2 md:py-2.5 rounded-2xl font-black text-[10px] uppercase tracking-widest transition-all shadow-md">
                Sign In
              </button>

              <button 
                onClick={() => setIsProfileOpen(!isProfileOpen)} 
                className="p-2 md:p-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl transition-all"
                title="Options"
                aria-label="Options"
              >
                <UserIcon className="w-4 h-4" />
              </button>

              {isProfileOpen && (
                <div className="fixed inset-0 z-40" onClick={() => setIsProfileOpen(false)} />
              )}
              <AnimatePresence>
                {isProfileOpen && (
                  <motion.div
                    key="guest-profile-dropdown"
                    initial={{ opacity: 0, scale: 0.95, y: 15 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 15 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 mt-3 w-64 bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800 rounded-3xl shadow-xl z-50 overflow-hidden divide-y divide-slate-150 dark:divide-slate-800"
                  >
                    <div className="px-5 py-4">
                      <div className="flex items-center justify-between">
                        <p className="text-[9px] font-black uppercase text-slate-400 dark:text-slate-500 tracking-wider">Welcome Guest</p>
                      </div>
                      <p className="font-bold text-sm text-slate-800 dark:text-slate-200 truncate mt-1">Kickivo Arena</p>
                    </div>

                    <div className="p-2 space-y-1">
                      <button 
                        onClick={() => { login(); setIsProfileOpen(false); }}
                        className="w-full flex items-center gap-3 px-4 py-3 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-2xl transition-all text-left"
                      >
                        <LogIn className="w-4 h-4 text-emerald-500" />
                        <span>Sign In with Google</span>
                      </button>

                      <button 
                        onClick={() => { 
                          setIsProfileOpen(false);
                          window.location.reload();
                        }}
                        className="w-full flex items-center gap-3 px-4 py-3 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-2xl transition-all text-left cursor-pointer"
                      >
                        <RefreshCw className="w-4 h-4 text-emerald-500" />
                        <span>Refresh</span>
                      </button>

                      <PWAInstallButton 
                        variant="menu" 
                        onSelect={() => setIsProfileOpen(false)} 
                      />

                      <button 
                        onClick={() => { setTheme(theme === 'light' ? 'dark' : 'light'); }}
                        className="w-full flex items-center justify-between px-4 py-3 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-2xl transition-all text-left"
                      >
                        <div className="flex items-center gap-3">
                          {theme === 'light' ? <Moon className="w-4 h-4 text-slate-500" /> : <Sun className="w-4 h-4 text-amber-500" />}
                          <span>Dark Theme</span>
                        </div>
                        <span className="text-[10px] text-slate-400 dark:text-slate-500 lowercase bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-full font-mono">
                          {theme === 'dark' ? 'on' : 'off'}
                        </span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>
    </header>

      <AnimatePresence>
        {globalError && (
          <motion.div initial={{ y: -100 }} animate={{ y: 0 }} exit={{ y: -100 }} className="fixed top-4 left-4 right-4 z-[1000] flex justify-center">
            <div className="bg-red-500 text-white px-6 py-4 rounded-2xl shadow-xl flex items-center gap-4 border-2 border-white/20">
              <Zap className="w-5 h-5 flex-shrink-0 animate-pulse" />
              <p className="font-bold">{globalError}</p>
              <button onClick={clearError}><X className="w-5 h-5" /></button>
            </div>
          </motion.div>
        )}
        {globalMessage && (
          <motion.div initial={{ y: -100 }} animate={{ y: 0 }} exit={{ y: -100 }} className="fixed top-4 left-4 right-4 z-[1000] flex justify-center">
            <div className="bg-emerald-500 text-white px-6 py-4 rounded-2xl shadow-xl flex items-center gap-4">
              <Zap className="w-5 h-5" />
              <p className="font-bold">{globalMessage}</p>
              <button onClick={clearMessage}><X className="w-5 h-5" /></button>
            </div>
          </motion.div>
        )}

      </AnimatePresence>

      <div className="max-w-7xl mx-auto px-3 sm:px-4 pt-[calc(4.25rem+env(safe-area-inset-top,0px))] md:pt-[6.25rem] pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] w-full dark:text-slate-100 transition-colors">
        <main className="min-h-[80vh] min-w-0 pb-24 md:pb-8">
            {view === 'home' && (
              <div key="home" className="space-y-12">
                <HomeView 
                  tournaments={tournaments} 
                  user={user} 
                  followedIds={followedIds} 
                  onSelectTournament={(t) => { setSelectedTournament(t); setView('tournament'); }} 
                  searchQuery={headerSearchQuery}
                  onlineCount={canViewOnlineCount ? onlineCount : undefined}
                />
                <RecruitmentBoard 
                  user={user} 
                  onError={handleError} 
                  notify={notify} 
                  searchQuery={headerSearchQuery}
                  onSelectTournamentId={async (tId) => {
                    const cached = tournaments.find(t => t.id === tId) || readCachedTournamentDataSync(tId)?.tournament;
                    if (cached) {
                      setSelectedTournament(cached);
                      setView('tournament');
                      return;
                    }
                    try {
                      const snap = await getDoc(doc(db, 'tournaments', tId));
                      if (snap.exists()) {
                        setSelectedTournament({ id: snap.id, ...snap.data() } as Tournament);
                        setView('tournament');
                      } else {
                        notify('Tournament not found.');
                      }
                    } catch (err) {
                      handleError(err);
                    }
                  }}
                />
              </div>
            )}
            {view === 'tournament' && !selectedTournament && (
              <div key="tournament-loading" className="py-24 text-center space-y-3">
                <div className="w-10 h-10 mx-auto rounded-full border-4 border-emerald-500/25 border-t-emerald-500 animate-spin" />
                <p className="text-xs font-bold uppercase tracking-widest text-slate-400">Loading tournament...</p>
              </div>
            )}
            {view === 'tournament' && selectedTournament && (() => {
              const activeTournament = tournaments.find(t => t.id === selectedTournament.id) || selectedTournament;
              return (
                <div key={`tournament-${activeTournament.id}`}>
                  <TournamentView 
                    key={activeTournament.id}
                    tournament={activeTournament} 
                    user={user} 
                    onBack={goHome} 
                    onSelectTournament={(t) => { setSelectedTournament(t); setView('tournament'); }}
                    onError={handleError} 
                    notify={notify} 
                    searchQuery={headerSearchQuery}
                  />
                </div>
              );
            })()}
            {view === 'create-tournament' && (
              <div key="create">
                <CreateTournamentView user={user} onSuccess={() => { setView('dashboard'); setDashboardTab('tournaments'); notify('Tournament created!'); }} onError={handleError} />
              </div>
            )}
            {view === 'join-team' && user && joinData && (
              <div key="join" className="max-w-xl mx-auto">
                <JoinTeamView 
                  teamId={joinData.teamId} 
                  tournamentId={joinData.tournamentId} 
                  user={user} 
                  onSuccess={() => { setView('dashboard'); setDashboardTab('teams'); notify('Joined the team!'); window.history.replaceState({}, '', '/'); }} 
                  onCancel={goHome} 
                />
              </div>
            )}
            {view === 'join-team' && !user && joinData && (
              <div key="join-signin" className="max-w-xl mx-auto">
                <div className="bg-white dark:bg-slate-900 rounded-[40px] p-8 md:p-12 border border-slate-200 dark:border-slate-800 shadow-xl text-center space-y-6">
                  <p className="text-[10px] font-black uppercase tracking-widest text-emerald-500">Invitation to Join</p>
                  <h2 className="text-3xl font-black uppercase tracking-tighter text-slate-900 dark:text-white">Sign in to join your team</h2>
                  <p className="text-slate-500 dark:text-slate-400 font-medium">You have been invited to join a team. Sign in with Google to continue.</p>
                  <div className="flex flex-col gap-4">
                    <button onClick={login} className="w-full py-5 bg-emerald-500 text-white rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-emerald-600 transition-all shadow-lg shadow-emerald-100">
                      Sign in with Google
                    </button>
                    <button onClick={goHome} className="text-slate-400 font-bold text-xs uppercase tracking-widest hover:text-slate-600">
                      Cancel
                    </button>
                  </div>
                </div>
              </div>
            )}
            {view === 'dashboard' && user && (
              <div key="dashboard">
                <DashboardView 
                  user={user} 
                  activeTab={dashboardTab} 
                  onTabChange={setDashboardTab} 
                  onSelectTournament={(t) => { setSelectedTournament(t); setView('tournament'); }} 
                  onError={handleError} 
                  searchQuery={headerSearchQuery}
                />
              </div>
            )}
        </main>
      </div>

      {/* Mobile Floating Bottom Navigation Bar (Always visible on mobile) */}
      <nav className="md:hidden fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] left-1/2 -translate-x-1/2 z-[100] w-[94%] max-w-[440px] h-16 bg-white/85 dark:bg-slate-900/85 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-700 rounded-[24px] shadow-[0_8px_30px_rgba(15,23,42,0.20),0_2px_6px_rgba(15,23,42,0.10)] dark:shadow-[0_8px_30px_rgba(0,0,0,0.65),0_2px_6px_rgba(0,0,0,0.4)] flex items-center justify-around px-2">
        {user ? (
          [
            { id: 'home', icon: LayoutGrid, label: 'Explore' },
            { id: 'tournaments', icon: Trophy, label: 'Tournaments', tab: 'tournaments' },
            { id: 'following', icon: Star, label: 'Following', tab: 'following' },
            { id: 'teams', icon: Users, label: 'Teams', tab: 'teams' },
            { id: 'profile', icon: UserIcon, label: 'Me', tab: 'profile' }
          ].map((item) => {
            const isActive = item.id === 'home' ? view === 'home' : (view === 'dashboard' && dashboardTab === item.tab);
            const Icon = item.icon;
            return (
              <button 
                key={item.id} 
                onClick={() => { 
                  if (item.id === 'home') {
                    goHome();
                  } else { 
                    setView('dashboard'); 
                    setDashboardTab(item.tab as any); 
                  } 
                }} 
                className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] min-w-[44px] rounded-2xl transition-all ${isActive ? 'text-emerald-500 scale-105' : 'text-slate-400'}`}
              >
                {isActive && <motion.div layoutId="mobile-nav-bg" className="absolute inset-0 bg-emerald-500/10 rounded-2xl" />}
                <Icon className="w-5 h-5 relative z-10" />
                <span className="text-[9px] font-bold uppercase tracking-wider relative z-10">{item.label}</span>
              </button>
            );
          })
        ) : (
          [
            { id: 'home', icon: LayoutGrid, label: 'Explore' },
            { id: 'tournaments', icon: Trophy, label: 'Tournaments' },
            { id: 'install', icon: Smartphone, label: 'Install', isInstall: true },
            { id: 'signin', icon: LogIn, label: 'Sign In', isSignIn: true }
          ].map((item) => {
            if (item.isInstall) {
              return <PWAInstallButton key="install" variant="nav" />;
            }
            const isActive = item.id === 'home' && view === 'home';
            const Icon = item.icon;
            return (
              <button 
                key={item.id} 
                onClick={() => { 
                  if (item.id === 'home' || item.id === 'tournaments') {
                    goHome();
                  } else if (item.isSignIn) {
                    login();
                  }
                }} 
                className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] min-w-[44px] rounded-2xl transition-all ${isActive ? 'text-emerald-500 scale-105' : 'text-slate-400'}`}
              >
                {isActive && <motion.div layoutId="mobile-nav-bg-guest" className="absolute inset-0 bg-emerald-500/10 rounded-2xl" />}
                <Icon className="w-5 h-5 relative z-10" />
                <span className="text-[9px] font-bold uppercase tracking-wider relative z-10">{item.label}</span>
              </button>
            );
          })
        )}
      </nav>
      <OfflineIndicator />
    </div>
  );
}
