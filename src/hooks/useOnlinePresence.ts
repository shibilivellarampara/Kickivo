import { useState, useEffect, useRef } from 'react';
import { 
  collection, 
  doc, 
  setDoc, 
  deleteDoc, 
  onSnapshot 
} from 'firebase/firestore';
import { User as FirebaseUser } from 'firebase/auth';
import { db } from '../lib/firebase';
import { PresenceSession } from '../types';

function getSessionClientId(): string {
  try {
    let id = sessionStorage.getItem('kickivo_presence_session_id');
    if (!id || !/^[a-zA-Z0-9_\-]+$/.test(id)) {
      id = 'p_' + Math.random().toString(36).substring(2, 9) + '_' + Date.now().toString(36);
      sessionStorage.setItem('kickivo_presence_session_id', id);
    }
    return id;
  } catch {
    return 'p_' + Math.random().toString(36).substring(2, 9) + '_' + Date.now().toString(36);
  }
}

const HEARTBEAT_INTERVAL_MS = 25000; // 25 seconds
const OFFLINE_THRESHOLD_MS = 75000;   // 75 seconds threshold for active status

export const ONLINE_COUNT_VIEWER_EMAIL = 'shibilsbl007@gmail.com';

export function useOnlinePresence(user: FirebaseUser | null) {
  const canViewOnlineCount = Boolean(
    user?.email && user.email.toLowerCase() === ONLINE_COUNT_VIEWER_EMAIL
  );
  const [onlineCount, setOnlineCount] = useState<number>(1);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const clientIdRef = useRef<string>(getSessionClientId());

  useEffect(() => {
    const clientId = clientIdRef.current;
    const docRef = doc(db, 'presence', clientId);

    const sendHeartbeat = async (state: 'online' | 'offline' = 'online') => {
      try {
        const payload: PresenceSession = {
          id: clientId,
          userId: user?.uid || null,
          updatedAt: Date.now(),
          state: state
        };
        await setDoc(docRef, payload, { merge: true });
      } catch (err) {
        // Silently handle transient errors (e.g. offline/network)
        console.warn('Presence heartbeat error:', err);
      }
    };

    // Send immediate initial heartbeat on mount or user change
    sendHeartbeat('online');

    // Interval for continuous heartbeats
    const interval = setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        sendHeartbeat('online');
      }
    }, HEARTBEAT_INTERVAL_MS);

    // Visibility change handler: refresh on returning to tab
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat('online');
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Handle beforeunload to mark session offline
    const handleBeforeUnload = () => {
      try {
        sendHeartbeat('offline');
      } catch {
        // Ignore during unload
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      sendHeartbeat('offline').catch(() => {});
    };
  }, [user]);

  // Real-time listener on presence collection (restricted to authorized viewer only)
  useEffect(() => {
    if (!canViewOnlineCount) {
      setOnlineCount(0);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    const presenceCol = collection(db, 'presence');
    const clientId = clientIdRef.current;

    const unsubscribe = onSnapshot(
      presenceCol,
      (snapshot) => {
        const now = Date.now();
        const activeUserIds = new Set<string>();
        const activeGuestIds = new Set<string>();
        let hasSelf = false;
        const staleDocIds: string[] = [];

        snapshot.forEach((snap) => {
          const data = snap.data() as Partial<PresenceSession>;
          if (data && typeof data.updatedAt === 'number') {
            const age = now - data.updatedAt;
            if (data.state !== 'offline' && age <= OFFLINE_THRESHOLD_MS) {
              if (snap.id === clientId || (user?.uid && data.userId === user.uid)) {
                hasSelf = true;
              }
              if (data.userId) {
                activeUserIds.add(data.userId);
              } else {
                activeGuestIds.add(snap.id);
              }
            } else if (age > 300000) {
              staleDocIds.push(snap.id);
            }
          }
        });

        let total = activeUserIds.size + activeGuestIds.size;
        if (!hasSelf) {
          total += 1;
        }

        setOnlineCount(Math.max(1, total));
        setIsLoading(false);

        // Opportunistic background cleanup of max 3 stale docs to avoid unbounded accumulation
        if (staleDocIds.length > 0) {
          staleDocIds.slice(0, 3).forEach((staleId) => {
            deleteDoc(doc(db, 'presence', staleId)).catch(() => {});
          });
        }
      },
      (error) => {
        console.warn('Presence listener notice:', error);
        setOnlineCount((prev) => Math.max(1, prev));
        setIsLoading(false);
      }
    );

    return () => unsubscribe();
  }, [user, canViewOnlineCount]);

  return {
    onlineCount,
    isLoading,
    canViewOnlineCount,
    currentSessionId: clientIdRef.current,
  };
}
