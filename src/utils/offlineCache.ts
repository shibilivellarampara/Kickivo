import { Timestamp } from 'firebase/firestore';
import type { Match, MatchEvent, Player, Team, Tournament } from '../types';

const SW_DATA_CACHE_NAME = 'kickivo-tournament-data-v1';
const TOURNAMENTS_CACHE_URL = '/__kickivo_cache__/tournaments.json';
const LS_TOURNAMENTS_KEY = 'kickivo_offline_tournaments_v1';
const LS_TOURNAMENT_PREFIX = 'kickivo_offline_tournament_v1_';
const LS_CACHED_INDEX_KEY = 'kickivo_offline_cached_ids_v1';

export interface CachedTournamentPayload {
  tournament: Tournament;
  teams: Team[];
  matches: Match[];
  events: MatchEvent[];
  players: Player[];
  cachedAt: number;
}

interface SerializedTimestamp {
  __kickivoTs: true;
  seconds: number;
  nanoseconds: number;
}

function isTimestampLike(val: any): val is { seconds: number; nanoseconds?: number } {
  return (
    val !== null &&
    typeof val === 'object' &&
    typeof val.seconds === 'number' &&
    (typeof val.toDate === 'function' || typeof val.nanoseconds === 'number')
  );
}

function serializeValue(val: any): any {
  if (val === null || val === undefined) return val;
  if (isTimestampLike(val)) {
    return {
      __kickivoTs: true,
      seconds: val.seconds,
      nanoseconds: typeof val.nanoseconds === 'number' ? val.nanoseconds : 0,
    } satisfies SerializedTimestamp;
  }
  if (Array.isArray(val)) {
    return val.map(serializeValue);
  }
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const key of Object.keys(val)) {
      const serialized = serializeValue(val[key]);
      if (serialized !== undefined) {
        out[key] = serialized;
      }
    }
    return out;
  }
  return val;
}

function deserializeValue(val: any): any {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) {
    return val.map(deserializeValue);
  }
  if (typeof val === 'object') {
    if (val.__kickivoTs === true && typeof val.seconds === 'number') {
      return new Timestamp(val.seconds, typeof val.nanoseconds === 'number' ? val.nanoseconds : 0);
    }
    const out: Record<string, any> = {};
    for (const key of Object.keys(val)) {
      out[key] = deserializeValue(val[key]);
    }
    return out;
  }
  return val;
}

async function writeToServiceWorkerCache(url: string, data: unknown): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cache = await caches.open(SW_DATA_CACHE_NAME);
    const json = JSON.stringify(serializeValue(data));
    const response = new Response(json, {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'X-Cached-At': String(Date.now()),
      },
    });
    await cache.put(url, response);
  } catch {
    // Ignore storage quota or unsupported cache errors
  }
}

async function readFromServiceWorkerCache<T>(url: string): Promise<T | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    const cache = await caches.open(SW_DATA_CACHE_NAME);
    const match = await cache.match(url);
    if (!match) return null;
    const raw = await match.json();
    return deserializeValue(raw) as T;
  } catch {
    return null;
  }
}

function writeToLocalStorage(key: string, data: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(serializeValue(data)));
  } catch {
    // Ignore storage quota errors
  }
}

function readFromLocalStorage<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return deserializeValue(JSON.parse(raw)) as T;
  } catch {
    return null;
  }
}

function recordCachedTournamentId(tournamentId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const current = getCachedTournamentIds();
    if (!current.includes(tournamentId)) {
      const next = [tournamentId, ...current].slice(0, 30);
      localStorage.setItem(LS_CACHED_INDEX_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore
  }
}

export function getCachedTournamentIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LS_CACHED_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export async function saveCachedTournaments(tournaments: Tournament[]): Promise<void> {
  if (!tournaments || tournaments.length === 0) return;
  writeToLocalStorage(LS_TOURNAMENTS_KEY, tournaments);
  await writeToServiceWorkerCache(TOURNAMENTS_CACHE_URL, tournaments);
}

export function readCachedTournamentsSync(): Tournament[] {
  return readFromLocalStorage<Tournament[]>(LS_TOURNAMENTS_KEY) || [];
}

export async function readCachedTournaments(): Promise<Tournament[]> {
  const fromSwCache = await readFromServiceWorkerCache<Tournament[]>(TOURNAMENTS_CACHE_URL);
  if (fromSwCache && fromSwCache.length > 0) return fromSwCache;
  return readCachedTournamentsSync();
}

export async function saveCachedTournamentData(
  tournament: Tournament,
  data: {
    teams: Team[];
    matches: Match[];
    events: MatchEvent[];
    players: Player[];
  }
): Promise<void> {
  if (!tournament?.id) return;
  const payload: CachedTournamentPayload = {
    tournament,
    teams: data.teams,
    matches: data.matches,
    events: data.events,
    players: data.players,
    cachedAt: Date.now(),
  };

  recordCachedTournamentId(tournament.id);
  writeToLocalStorage(`${LS_TOURNAMENT_PREFIX}${tournament.id}`, payload);
  await writeToServiceWorkerCache(`/__kickivo_cache__/tournament-${tournament.id}.json`, payload);
}

export function readCachedTournamentDataSync(tournamentId: string): CachedTournamentPayload | null {
  if (!tournamentId) return null;
  return readFromLocalStorage<CachedTournamentPayload>(`${LS_TOURNAMENT_PREFIX}${tournamentId}`);
}

export async function readCachedTournamentData(tournamentId: string): Promise<CachedTournamentPayload | null> {
  if (!tournamentId) return null;
  const fromSwCache = await readFromServiceWorkerCache<CachedTournamentPayload>(
    `/__kickivo_cache__/tournament-${tournamentId}.json`
  );
  if (fromSwCache) return fromSwCache;
  return readCachedTournamentDataSync(tournamentId);
}
