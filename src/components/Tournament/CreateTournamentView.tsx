import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { User as FirebaseUser } from 'firebase/auth';
import { Globe, Lock, Coins, Trophy, MessageSquare, Link as LinkIcon } from 'lucide-react';
import { db } from '../../lib/firebase';
import { Tournament } from '../../types';
import { slugifyTournamentName } from '../../utils/football';

interface CreateTournamentViewProps {
  user: FirebaseUser | null;
  onSuccess: () => void;
  onError: (err: any) => void;
}

export const CreateTournamentView: React.FC<CreateTournamentViewProps> = ({ user, onSuccess, onError }) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [seasonNumber, setSeasonNumber] = useState(1);
  const [seasonYear, setSeasonYear] = useState(() => new Date().getFullYear().toString());
  const [type, setType] = useState<Tournament['type']>('league');
  const [category, setCategory] = useState<'football' | 'efootball'>('football');
  const [entryFee, setEntryFee] = useState('');
  const [prizeMoney, setPrizeMoney] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [numberOfGroups, setNumberOfGroups] = useState(2);
  const [advancingPerGroup, setAdvancingPerGroup] = useState(2);
  const [advancementType, setAdvancementType] = useState<'standard' | 'qualifier' | 'ladder'>('standard');
  const [maxTeams, setMaxTeams] = useState(12);
  const [matchesPerDay, setMatchesPerDay] = useState(6);
  const [startTime, setStartTime] = useState('10:00');
  const [matchDuration, setMatchDuration] = useState(30);
  const [enableTimer, setEnableTimer] = useState(false);
  const [homeAwayGroup, setHomeAwayGroup] = useState(false);
  const [homeAwayKnockout, setHomeAwayKnockout] = useState(false);
  const [hasLosersFinal, setHasLosersFinal] = useState(false);
  const [chatEnabled, setChatEnabled] = useState(true);
  const [postToCommunity, setPostToCommunity] = useState(false);
  const [communityMessage, setCommunityMessage] = useState('');
  const [communityWhatsapp, setCommunityWhatsapp] = useState('');
  const [useDemoData, setUseDemoData] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionProgress, setSubmissionProgress] = useState(0);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isSubmitting) return;

    let validatedWhatsapp: string | null = null;
    if (postToCommunity && communityWhatsapp.trim()) {
      validatedWhatsapp = normalizeSafeUrl(communityWhatsapp);
      if (!validatedWhatsapp) {
        onError('Please enter a valid WhatsApp group invite link (e.g. https://chat.whatsapp.com/...)');
        return;
      }
    }

    setIsSubmitting(true);
    setSubmissionProgress(5);
    try {
      const docRef = await addDoc(collection(db, 'tournaments'), {
        name,
        slug: slugifyTournamentName(name),
        description,
        type,
        category,
        isEfootball: category === 'efootball',
        numberOfGroups: type === 'league_playoff' ? numberOfGroups : 1,
        advancingPerGroup: (type === 'league_playoff' || (type === 'league' && advancingPerGroup > 0)) ? advancingPerGroup : null,
        advancementType:
          advancingPerGroup === 8 && advancementType === 'ladder' && (type === 'league' || numberOfGroups === 1)
            ? 'ladder'
            : advancingPerGroup === 3 && (type === 'league' || numberOfGroups === 1)
              ? 'qualifier'
              : 'standard',
        maxTeams: Number(maxTeams),
        matchesPerDay: Number(matchesPerDay),
        startTime,
        matchDuration: enableTimer ? matchDuration : null,
        homeAwayGroup: (type === 'league' || type === 'league_playoff') ? homeAwayGroup : false,
        homeAwayKnockout: (type === 'knockout' || type === 'league_playoff' || (type === 'league' && advancingPerGroup > 0)) ? homeAwayKnockout : false,
        hasLosersFinal: (type === 'knockout' || type === 'league_playoff' || (type === 'league' && advancingPerGroup > 0)) ? hasLosersFinal : false,
        chatEnabled,
        creatorId: user.uid,
        status: 'upcoming',
        isPublic,
        seasonNumber: Math.max(1, Number(seasonNumber) || 1),
        seasonYear: seasonYear.trim() || new Date().getFullYear().toString(),
        ...(category === 'efootball' && entryFee.trim() ? { entryFee: entryFee.trim() } : {}),
        ...(category === 'efootball' && prizeMoney.trim() ? { prizeMoney: prizeMoney.trim() } : {}),
        createdAt: new Date(),
      });
      setSubmissionProgress(20);

      if (postToCommunity) {
        const formatLabel = type === 'league_playoff' ? 'Mixed League + Playoffs' : type === 'knockout' ? 'Knockout' : 'League';
        const fallbackMsg = `${name.trim()} (${formatLabel} · ${maxTeams} teams) is open for entries! Request to join with your squad.${description.trim() ? ` — ${description.trim()}` : ''}`;
        const postContent = (communityMessage.trim() || fallbackMsg).slice(0, 1000);
        const recruitPayload: Record<string, any> = {
          userId: user.uid,
          userName: user.displayName || 'Host',
          content: postContent,
          type: category === 'efootball' ? 'efootball_tournament' : 'tournament_open',
          category,
          isEfootball: category === 'efootball',
          tournamentId: docRef.id,
          tournamentName: name.trim().slice(0, 100),
          tournamentType: type,
          maxTeams: Number(maxTeams),
          createdAt: serverTimestamp(),
        };
        if (category === 'efootball' && entryFee.trim()) {
          recruitPayload.entryFee = entryFee.trim().slice(0, 60);
        }
        if (category === 'efootball' && prizeMoney.trim()) {
          recruitPayload.prizeMoney = prizeMoney.trim().slice(0, 60);
        }
        if (validatedWhatsapp) {
          recruitPayload.whatsappLink = validatedWhatsapp.slice(0, 300);
        }
        await addDoc(collection(db, 'recruitment'), recruitPayload);
      }

      if (useDemoData) {
        // Generate Demo Teams (European Elite)
        const demoTeams = [
          { name: 'Real Madrid', logo: 'https://images.unsplash.com/photo-1522778119026-d647f0596c20?w=200&h=200&fit=crop', players: ['Vinícius Jr', 'Bellingham', 'Rodrygo', 'Valverde', 'Courtois'] },
          { name: 'Manchester City', logo: 'https://images.unsplash.com/photo-1543353071-10c8ba85a902?w=200&h=200&fit=crop', players: ['Haaland', 'De Bruyne', 'Rodri', 'Foden', 'Ederson'] },
          { name: 'Bayern Munich', logo: 'https://images.unsplash.com/photo-1508098682722-e99c43a406b2?w=200&h=200&fit=crop', players: ['Harry Kane', 'Musiala', 'Sané', 'Kimmich', 'Neuer'] },
          { name: 'Liverpool FC', logo: 'https://images.unsplash.com/photo-1516239482977-b5536283ff86?w=200&h=200&fit=crop', players: ['Mo Salah', 'Van Dijk', 'Alisson', 'Mac Allister', 'Luis Díaz'] },
          { name: 'Paris Saint-Germain', logo: 'https://images.unsplash.com/photo-1519750783826-e2420f4d687f?w=200&h=200&fit=crop', players: ['Dembélé', 'Vitinha', 'Donnarumma', 'Hakimi', 'Zaire-Emery'] },
          { name: 'Inter Milan', logo: 'https://images.unsplash.com/photo-1504450708461-91369b76c88f?w=200&h=200&fit=crop', players: ['Lautaro Martínez', 'Barella', 'Bastoni', 'Dimarco', 'Sommer'] },
          { name: 'Bayer Leverkusen', logo: 'https://images.unsplash.com/photo-1563299796-175967249174?w=200&h=200&fit=crop', players: ['Wirtz', 'Xhaka', 'Grimaldo', 'Frimpong', 'Schick'] },
          { name: 'Arsenal FC', logo: 'https://images.unsplash.com/photo-1534361960057-19889db9621e?w=200&h=200&fit=crop', players: ['Ødegaard', 'Saka', 'Rice', 'Saliba', 'Raya'] },
          { name: 'FC Barcelona', logo: 'https://images.unsplash.com/photo-1517466787929-bc90951d0974?w=200&h=200&fit=crop', players: ['Lamine Yamal', 'Lewandowski', 'Gavi', 'Pedri', 'Ter Stegen'] },
          { name: 'Borussia Dortmund', logo: 'https://images.unsplash.com/photo-1552674605-db6ffd4facb5?w=200&h=200&fit=crop', players: ['Guirassy', 'Brandt', 'Sabitzer', 'Kobel', 'Schlotterbeck'] },
          { name: 'Atlético Madrid', logo: 'https://images.unsplash.com/photo-1508098682722-e99c43a406b2?w=200&h=200&fit=crop', players: ['Griezmann', 'Julián Alvarez', 'Oblak', 'De Paul', 'Koke'] },
          { name: 'AC Milan', logo: 'https://images.unsplash.com/photo-1550745165-9bc0b252726f?w=200&h=200&fit=crop', players: ['Leão', 'Maignan', 'Theo Hernandez', 'Pulisic', 'Morata'] },
          { name: 'Juventus', logo: 'https://images.unsplash.com/photo-1522778119026-d647f0596c20?w=200&h=200&fit=crop', players: ['Vlahović', 'Douglas Luiz', 'Koopmeiners', 'Bremer', 'Di Gregorio'] },
          { name: 'Chelsea FC', logo: 'https://images.unsplash.com/photo-1543353071-10c8ba85a902?w=200&h=200&fit=crop', players: ['Palmer', 'Enzo Fernández', 'Caicedo', 'Jackson', 'Robert Sánchez'] },
          { name: 'Napoli', logo: 'https://images.unsplash.com/photo-1508098682722-e99c43a406b2?w=200&h=200&fit=crop', players: ['Kvaratskhelia', 'Lukaku', 'Osimhen', 'Zambo Anguissa', 'Meret'] },
          { name: 'RB Leipzig', logo: 'https://images.unsplash.com/photo-1516239482977-b5536283ff86?w=200&h=200&fit=crop', players: ['Openda', 'Xavi Simons', 'Sesko', 'Gulácsi', 'Raum'] },
        ];

        const teamsToCreate = demoTeams.slice(0, Math.min(Number(maxTeams), 16));
        const totalTeams = teamsToCreate.length;
        let teamsDone = 0;

        for (const t of teamsToCreate) {
          const teamDoc = await addDoc(collection(db, `tournaments/${docRef.id}/teams`), {
            name: t.name,
            logoURL: t.logo,
            tournamentId: docRef.id,
            creatorId: user.uid,
            createdAt: new Date()
          });

          // Add some demo players
          const positions = ['GK', 'DEF', 'MID', 'FWD'];
          for (let i = 0; i < t.players.length; i++) {
            await addDoc(collection(db, `tournaments/${docRef.id}/teams/${teamDoc.id}/players`), {
              name: t.players[i],
              number: [1, 7, 8, 9, 10][i] || (i + 1),
              position: positions[Math.min(i, positions.length - 1)],
              tournamentId: docRef.id,
              teamId: teamDoc.id,
              userId: null
            });
          }
          teamsDone++;
          setSubmissionProgress(20 + Math.floor((teamsDone / totalTeams) * 80));
        }
      } else {
        setSubmissionProgress(100);
      }

      onSuccess();
    } catch (err) {
      onError(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      className="max-w-2xl mx-auto bg-white dark:bg-slate-900 p-5 sm:p-7 md:p-8 rounded-2xl sm:rounded-3xl shadow-xl border border-slate-100 dark:border-slate-800/80 shadow-slate-900/10"
    >
      <div className="text-center mb-6">
        <h1 className="text-2xl sm:text-3xl font-black tracking-tight italic uppercase text-slate-900 dark:text-white">Create Tournament</h1>
        <p className="text-slate-400 dark:text-slate-500 text-xs sm:text-sm font-medium mt-1">Design your competition structure</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Competition Name</label>
            <input 
              required
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-bold text-base"
              placeholder="e.g. Champions League 2024"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Tagline / Location</label>
            <textarea 
              value={description}
              onChange={e => setDescription(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium h-20 text-sm"
              placeholder="Tell players about the venue, prize, or rules..."
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Season Number</label>
              <input
                type="number"
                min={1}
                max={999}
                required
                value={seasonNumber}
                onChange={e => setSeasonNumber(Math.max(1, Number(e.target.value) || 1))}
                className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-bold text-sm"
                placeholder="1"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Season Year</label>
              <input
                type="text"
                maxLength={15}
                required
                value={seasonYear}
                onChange={e => setSeasonYear(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-bold text-sm"
                placeholder="e.g. 2026 or 2025/26"
              />
            </div>
          </div>
        </div>

        {/* Category: Standard Football vs eFootball (Esports) */}
        <div className="space-y-3">
          <label className="text-xs font-bold uppercase tracking-widest text-slate-400">Competition Category</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setCategory('football')}
              className={`p-4 rounded-2xl border text-left transition-all flex items-start gap-3 ${
                category === 'football'
                  ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20 shadow-sm ring-1 ring-emerald-500'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 opacity-70 hover:opacity-100'
              }`}
            >
              <div className="w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0 font-bold text-lg shadow-sm">
                ⚽
              </div>
              <div className="min-w-0">
                <p className={`text-xs font-black uppercase tracking-wider ${category === 'football' ? 'text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400'}`}>
                  Standard Football
                </p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1 leading-relaxed">
                  Real 11v11 / squads with player rosters, goal scorers, assists, cards, & lineups.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setCategory('efootball')}
              className={`p-4 rounded-2xl border text-left transition-all flex items-start gap-3 ${
                category === 'efootball'
                  ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/20 shadow-sm ring-1 ring-indigo-500'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 opacity-70 hover:opacity-100'
              }`}
            >
              <div className="w-10 h-10 rounded-xl bg-indigo-500 text-white flex items-center justify-center shrink-0 font-bold text-lg shadow-sm">
                🎮
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className={`text-xs font-black uppercase tracking-wider ${category === 'efootball' ? 'text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400'}`}>
                    eFootball / Esports
                  </p>
                  <span className="text-[8px] font-black uppercase tracking-wider bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 px-1.5 py-0.5 rounded-full border border-indigo-200/50 dark:border-indigo-800/50">
                    Quick Goals
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1 leading-relaxed">
                  Direct team goals only. No players, lineups, or rosters required!
                </p>
              </div>
            </button>
          </div>

          {category === 'efootball' && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-2xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200/60 dark:border-indigo-800/50"
            >
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-widest text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                  <Coins className="w-3.5 h-3.5 text-amber-500" />
                  Entry Fee (Optional)
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={entryFee}
                  onChange={e => setEntryFee(e.target.value)}
                  placeholder="e.g. Free, ₹50, or $5"
                  className="w-full bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-4 py-2.5 rounded-xl border border-indigo-200/70 dark:border-indigo-800/60 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-bold text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-widest text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-emerald-500" />
                  Prize Money (Optional)
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={prizeMoney}
                  onChange={e => setPrizeMoney(e.target.value)}
                  placeholder="e.g. ₹2,000, Trophy, Coins"
                  className="w-full bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-4 py-2.5 rounded-xl border border-indigo-200/70 dark:border-indigo-800/60 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-bold text-sm"
                />
              </div>
            </motion.div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-widest text-slate-400">Format</label>
            <div className="flex bg-slate-100 dark:bg-slate-950 p-1 rounded-2xl border border-slate-200 dark:border-slate-800">
              <button 
                type="button"
                onClick={() => {
                  setType('league');
                  if (advancingPerGroup === 1) setAdvancingPerGroup(2);
                }}
                className={`flex-1 py-3 px-4 rounded-xl text-xs font-bold uppercase tracking-wider transition-all ${type === 'league' ? 'bg-white dark:bg-slate-800 shadow-sm text-emerald-500' : 'text-slate-400 dark:text-slate-500'}`}
              >
                League
              </button>
              <button 
                type="button"
                onClick={() => setType('knockout')}
                className={`flex-1 py-3 px-4 rounded-xl text-xs font-bold uppercase tracking-wider transition-all ${type === 'knockout' ? 'bg-white dark:bg-slate-800 shadow-sm text-emerald-500' : 'text-slate-400 dark:text-slate-500'}`}
              >
                Knockout
              </button>
              <button 
                type="button"
                onClick={() => {
                  setType('league_playoff');
                  if (numberOfGroups === 1) {
                    const allowed = [
                      2, 3, 4, 6,
                      ...(Number(maxTeams) > 8 ? [8] : []),
                      ...(Number(maxTeams) >= 12 ? [12] : []),
                    ];
                    if (!allowed.includes(advancingPerGroup)) setAdvancingPerGroup(2);
                  } else if (![1, 2, 4].includes(advancingPerGroup)) {
                    setAdvancingPerGroup(2);
                  }
                }}
                className={`flex-1 py-3 px-4 rounded-xl text-xs font-bold uppercase tracking-wider transition-all ${type === 'league_playoff' ? 'bg-white dark:bg-slate-800 shadow-sm text-emerald-500' : 'text-slate-400 dark:text-slate-500'}`}
              >
                Mixed
              </button>
            </div>
          </div>
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-widest text-slate-400">Total Teams</label>
            <input 
              type="number"
              required
              min="2"
              max="64"
              value={maxTeams}
              onChange={e => {
                const val = Number(e.target.value);
                setMaxTeams(val);
                if (val > 0) setMatchesPerDay(Math.max(1, Math.floor(val / 2)));
                if (val < 12 && advancingPerGroup === 12) {
                  setAdvancingPerGroup(val > 8 ? 8 : 4);
                  setAdvancementType('standard');
                } else if (val <= 8 && advancingPerGroup === 8) {
                  setAdvancingPerGroup(4);
                  setAdvancementType('standard');
                }
              }}
              className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-5 py-4 rounded-2xl border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
              placeholder="e.g. 12"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase tracking-widest text-slate-400">Matches Per Day</label>
              {maxTeams > 0 && (
                <span className="text-[10px] text-emerald-500 font-bold">
                  Recommended: {Math.max(1, Math.floor(Number(maxTeams) / 2))} (all {maxTeams} teams play once/day)
                </span>
              )}
            </div>
            <input 
              type="number"
              required
              min="1"
              max="24"
              value={matchesPerDay}
              onChange={e => setMatchesPerDay(Number(e.target.value))}
              className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-5 py-4 rounded-2xl border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
              placeholder="e.g. 6"
            />
          </div>
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-widest text-slate-400">First Match Time</label>
            <input 
              type="time"
              required
              value={startTime}
              onChange={e => setStartTime(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-5 py-4 rounded-2xl border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-950/40 rounded-2xl border border-slate-200 dark:border-slate-800">
               <div className="flex items-center gap-3">
                 <input 
                   type="checkbox"
                   id="enable-timer"
                   checked={enableTimer}
                   onChange={e => setEnableTimer(e.target.checked)}
                   className="w-5 h-5 accent-emerald-500 cursor-pointer"
                 />
                 <label htmlFor="enable-timer" className="text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">Enable Match Timer</label>
               </div>
               {enableTimer && (
                 <div className="flex items-center gap-2">
                   <input 
                     type="number"
                     min="1"
                     max="120"
                     value={matchDuration}
                     onChange={e => setMatchDuration(Number(e.target.value))}
                     className="w-16 bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-705 rounded-lg px-2 py-1 text-center font-bold text-xs"
                   />
                   <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">MINS</span>
                 </div>
               )}
            </div>
          </div>
          <div className="space-y-3 p-4 bg-slate-50 dark:bg-slate-950/40 rounded-2xl border border-slate-200 dark:border-slate-800">
             <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
               Match Options (Optional)
             </span>
             {(type === 'league' || type === 'league_playoff') && (
               <label htmlFor="ha-group" className="flex items-center gap-3 cursor-pointer select-none">
                 <input 
                   type="checkbox"
                   id="ha-group"
                   checked={homeAwayGroup}
                   onChange={e => setHomeAwayGroup(e.target.checked)}
                   className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
                 />
                 <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                   Home &amp; Away ({type === 'league_playoff' ? 'Group Stage' : 'League Fixtures'})
                 </span>
               </label>
             )}
             {(type === 'knockout' || type === 'league_playoff' || (type === 'league' && advancingPerGroup > 0)) && (
               <>
                 <label htmlFor="ha-knockout" className="flex items-center gap-3 cursor-pointer select-none">
                   <input 
                     type="checkbox"
                     id="ha-knockout"
                     checked={homeAwayKnockout}
                     onChange={e => setHomeAwayKnockout(e.target.checked)}
                     className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
                   />
                   <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                     Home &amp; Away ({type === 'knockout' ? 'Knockout' : 'Playoffs / Knockout'})
                   </span>
                 </label>
                 <label htmlFor="losers-final" className="flex items-center gap-3 cursor-pointer select-none">
                   <input 
                     type="checkbox"
                     id="losers-final"
                     checked={hasLosersFinal}
                     onChange={e => setHasLosersFinal(e.target.checked)}
                     className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
                   />
                   <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                     Include Losers Final (3rd Place)
                   </span>
                 </label>
               </>
             )}
             <label htmlFor="chat-enabled" className="flex items-center gap-3 cursor-pointer select-none">
               <input
                 type="checkbox"
                 id="chat-enabled"
                 checked={chatEnabled}
                 onChange={e => setChatEnabled(e.target.checked)}
                 className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
               />
               <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                 Enable Opponent Team Chat
               </span>
             </label>
          </div>
        </div>

        {/* Tournament Visibility: Public vs Private / Link Only */}
        <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
          <label className="text-xs font-bold uppercase tracking-widest text-slate-400">
            Tournament Visibility
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setIsPublic(true)}
              className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                isPublic
                  ? 'bg-emerald-500/10 border-emerald-500 text-emerald-600 dark:text-emerald-400 shadow-sm'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-500 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-sm">
                <Globe className="w-4 h-4 text-emerald-500" />
                <span>Public Tournament</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-normal">
                Visible to everyone on the home screen and public discovery.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setIsPublic(false)}
              className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                !isPublic
                  ? 'bg-amber-500/10 border-amber-500 text-amber-600 dark:text-amber-400 shadow-sm'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-500 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-sm">
                <Lock className="w-4 h-4 text-amber-500" />
                <span>Private (Link Only)</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-normal">
                Hidden from home feed. Visible and joinable only by players with the link.
              </p>
            </button>
          </div>
        </div>

        {type === 'league' && (
          <motion.div 
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800"
          >
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-widest text-slate-400">Playoffs / Qualification Cutoff</label>
              <select 
                value={advancingPerGroup === 8 && advancementType === 'ladder' ? '8_ladder' : String(advancingPerGroup)}
                onChange={e => {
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
                className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-5 py-4 rounded-2xl border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
              >
                <option value="0">None (Pure League Table)</option>
                <option value="2">Top 2 Teams (Grand Final)</option>
                <option value="3">Top 3 Teams (1st to Final, 2nd vs 3rd Qualifier)</option>
                <option value="4">Top 4 Teams (Semi-finals)</option>
                <option value="6">Top 6 Teams (Top 2 to Semis, 3rd–6th to Playoffs)</option>
                {Number(maxTeams) > 8 && (
                  <>
                    <option value="8">Top 8 Teams (Seeded Quarter-finals)</option>
                    <option value="8_ladder">Top 8 Ladder (1–2 Semis, 3–4 QFs, 5–8 Play-in)</option>
                  </>
                )}
                {Number(maxTeams) >= 12 && (
                  <option value="12">Top 12 Teams (Top 4 Direct QFs, 5th–12th Play-in)</option>
                )}
              </select>
            </div>
            {advancingPerGroup === 12 && (
              <div className="p-4 bg-blue-50 dark:bg-blue-950/20 rounded-2xl border border-blue-100 dark:border-blue-900/30">
                <p className="text-[10px] font-bold text-blue-700 dark:text-blue-400 uppercase tracking-widest flex items-center gap-2">
                  <span className="w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
                  Top 12 Playoff System Active
                </p>
                <p className="text-[10px] text-blue-600 dark:text-blue-400 mt-1">
                  1st–4th advance direct to Quarter-finals. 5th vs 12th, 6th vs 11th, 7th vs 10th &amp; 8th vs 9th play in the Play-in round.
                </p>
              </div>
            )}
            {advancingPerGroup === 8 && advancementType === 'ladder' && (
              <div className="p-4 bg-blue-50 dark:bg-blue-950/20 rounded-2xl border border-blue-100 dark:border-blue-900/30">
                <p className="text-[10px] font-bold text-blue-700 dark:text-blue-400 uppercase tracking-widest flex items-center gap-2">
                  <span className="w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
                  Top 8 Stepped-Bye Ladder Active
                </p>
                <p className="text-[10px] text-blue-600 dark:text-blue-400 mt-1">
                  1st &amp; 2nd go straight to Semi-finals. 3rd &amp; 4th go straight to Quarter-finals. 5th vs 8th &amp; 6th vs 7th play in the Play-in round.
                </p>
              </div>
            )}
            {advancingPerGroup === 8 && advancementType !== 'ladder' && (
              <div className="p-4 bg-emerald-50 dark:bg-emerald-950/20 rounded-2xl border border-emerald-100 dark:border-emerald-900/30">
                <p className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-widest flex items-center gap-2">
                  <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
                  Top 8 Quarter-final System Active
                </p>
                <p className="text-[10px] text-emerald-600 dark:text-emerald-500 mt-1">
                  Top 8 teams advance to seeded Quarter-finals (1st vs 8th, 4th vs 5th, 2nd vs 7th, 3rd vs 6th).
                </p>
              </div>
            )}
            {advancingPerGroup === 6 && (
              <div className="p-4 bg-emerald-50 dark:bg-emerald-950/20 rounded-2xl border border-emerald-100 dark:border-emerald-900/30">
                <p className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-widest flex items-center gap-2">
                  <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
                  Top 6 Playoff System Active
                </p>
                <p className="text-[10px] text-emerald-600 dark:text-emerald-500 mt-1">
                  1st and 2nd advance direct to Semis. 3rd vs 6th & 4th vs 5th play in the Playoffs for Semi-final spots.
                </p>
              </div>
            )}
            {advancingPerGroup === 3 && (
              <div className="p-4 bg-amber-50 dark:bg-amber-950/20 rounded-2xl border border-amber-100 dark:border-amber-900/30">
                <p className="text-[10px] font-bold text-amber-700 dark:text-amber-400 uppercase tracking-widest flex items-center gap-2">
                  <span className="w-2 h-2 bg-amber-500 rounded-full animate-pulse" />
                  Qualifier Mode Active
                </p>
                <p className="text-[10px] text-amber-600 dark:text-amber-500 mt-1">
                  1st place goes to Final. 2nd vs 3rd play a Qualifier for the last Final spot.
                </p>
              </div>
            )}
            {advancingPerGroup === 2 && (
              <div className="p-4 bg-blue-50 dark:bg-blue-950/20 rounded-2xl border border-blue-100 dark:border-blue-900/30">
                <p className="text-[10px] font-bold text-blue-700 dark:text-blue-400 uppercase tracking-widest">Straight to Final</p>
                <p className="text-[10px] text-blue-600 dark:text-blue-500 mt-1">1st and 2nd will play the Grand Final.</p>
              </div>
            )}
          </motion.div>
        )}

        {type === 'league_playoff' && (
          <motion.div 
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            className="grid grid-cols-2 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800"
          >
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-widest text-slate-400">Number of Groups</label>
              <select 
                value={numberOfGroups}
                onChange={e => {
                  const val = Number(e.target.value);
                  setNumberOfGroups(val);
                  if (val !== 1) {
                    setAdvancementType('standard');
                    if (![1, 2, 4].includes(advancingPerGroup)) setAdvancingPerGroup(2);
                  } else {
                    const allowed = [
                      2, 3, 4, 6,
                      ...(Number(maxTeams) > 8 ? [8] : []),
                      ...(Number(maxTeams) >= 12 ? [12] : []),
                    ];
                    if (!allowed.includes(advancingPerGroup)) setAdvancingPerGroup(2);
                  }
                }}
                className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-5 py-4 rounded-2xl border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
              >
                {[1, 2, 4, 8].map(n => <option key={n} value={n}>{n} {n === 1 ? 'Group (Single)' : 'Groups'}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-widest text-slate-400">Advancing to Knockout</label>
              <select 
                value={numberOfGroups === 1 && advancingPerGroup === 8 && advancementType === 'ladder' ? '8_ladder' : String(advancingPerGroup)}
                onChange={e => {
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
                className="w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white px-5 py-4 rounded-2xl border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
              >
                {numberOfGroups === 1 ? (
                  <>
                    <option value="2">Top 2 Teams (Grand Final)</option>
                    <option value="3">Top 3 Teams (Qualifier)</option>
                    <option value="4">Top 4 Teams (Semi-finals)</option>
                    <option value="6">Top 6 Teams (Top 2 Bye)</option>
                    {Number(maxTeams) > 8 && (
                      <>
                        <option value="8">Top 8 Teams (Seeded Quarter-finals)</option>
                        <option value="8_ladder">Top 8 Ladder (1–2 Semis, 3–4 QFs, 5–8 Play-in)</option>
                      </>
                    )}
                    {Number(maxTeams) >= 12 && (
                      <option value="12">Top 12 Teams (Top 4 Direct QFs, 5th–12th Play-in)</option>
                    )}
                  </>
                ) : (
                  [1, 2, 4].map(n => <option key={n} value={String(n)}>Top {n} per Group</option>)
                )}
              </select>
            </div>
            {numberOfGroups === 1 && advancingPerGroup === 12 && (
              <div className="col-span-2 p-4 bg-blue-50 dark:bg-blue-950/20 rounded-2xl border border-blue-100 dark:border-blue-900/30">
                <p className="text-[10px] font-bold text-blue-700 dark:text-blue-400 uppercase tracking-widest flex items-center gap-2">
                  <span className="w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
                  Top 12 Playoff System Active
                </p>
                <p className="text-[10px] text-blue-600 dark:text-blue-400 mt-1">
                  1st–4th advance direct to Quarter-finals. 5th vs 12th, 6th vs 11th, 7th vs 10th &amp; 8th vs 9th play in the Play-in round.
                </p>
              </div>
            )}
            {numberOfGroups === 1 && advancingPerGroup === 8 && advancementType === 'ladder' && (
              <div className="col-span-2 p-4 bg-blue-50 dark:bg-blue-950/20 rounded-2xl border border-blue-100 dark:border-blue-900/30">
                <p className="text-[10px] font-bold text-blue-700 dark:text-blue-400 uppercase tracking-widest flex items-center gap-2">
                  <span className="w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
                  Top 8 Stepped-Bye Ladder Active
                </p>
                <p className="text-[10px] text-blue-600 dark:text-blue-400 mt-1">
                  1st &amp; 2nd go straight to Semi-finals. 3rd &amp; 4th go straight to Quarter-finals. 5th vs 8th &amp; 6th vs 7th play in the Play-in round.
                </p>
              </div>
            )}
            {numberOfGroups === 1 && advancingPerGroup === 8 && advancementType !== 'ladder' && (
              <div className="col-span-2 p-4 bg-emerald-50 dark:bg-emerald-950/20 rounded-2xl border border-emerald-100 dark:border-emerald-900/30">
                <p className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-widest flex items-center gap-2">
                  <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
                  Top 8 Quarter-final System Active
                </p>
                <p className="text-[10px] text-emerald-600 dark:text-emerald-500 mt-1">
                  Top 8 teams advance to seeded Quarter-finals (1st vs 8th, 4th vs 5th, 2nd vs 7th, 3rd vs 6th).
                </p>
              </div>
            )}
            {numberOfGroups === 1 && advancingPerGroup === 6 && (
              <div className="col-span-2 p-4 bg-emerald-50 dark:bg-emerald-950/20 rounded-2xl border border-emerald-100 dark:border-emerald-900/30">
                <p className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-widest flex items-center gap-2">
                  <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
                  Top 6 Playoff System Active
                </p>
                <p className="text-[10px] text-emerald-600 dark:text-emerald-500 mt-1">
                  1st & 2nd advance direct to Semi-finals. 3rd vs 6th and 4th vs 5th play in the Playoffs for the remaining Semi-final spots.
                </p>
              </div>
            )}
            {numberOfGroups === 1 && advancingPerGroup === 3 && (
              <div className="col-span-2 p-4 bg-amber-50 dark:bg-amber-950/20 rounded-2xl border border-amber-100 dark:border-amber-900/30">
                <p className="text-[10px] font-bold text-amber-700 dark:text-amber-400 uppercase tracking-widest flex items-center gap-2">
                  <span className="w-2 h-2 bg-amber-500 rounded-full animate-pulse" />
                  Qualifier Mode Active
                </p>
                <p className="text-[10px] text-amber-600 dark:text-amber-500 mt-1">1st place goes to Final. 2nd vs 3rd play a Qualifier for the last Final spot.</p>
              </div>
            )}
            {numberOfGroups === 1 && advancingPerGroup === 2 && (
              <div className="col-span-2 p-4 bg-blue-50 dark:bg-blue-950/20 rounded-2xl border border-blue-100 dark:border-blue-900/30">
                <p className="text-[10px] font-bold text-blue-700 dark:text-blue-400 uppercase tracking-widest">Straight to Final</p>
                <p className="text-[10px] text-blue-600 dark:text-blue-500 mt-1">1st and 2nd will play the Grand Final immediately.</p>
              </div>
            )}
          </motion.div>
        )}
        {/* Post in Community Recruitment Option */}
        <div className={`space-y-3 p-5 rounded-2xl border transition-all ${
          postToCommunity
            ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-500/50'
            : 'bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800'
        }`}>
          <div className="flex items-start gap-3">
            <input
              type="checkbox"
              id="post-community"
              checked={postToCommunity}
              onChange={e => setPostToCommunity(e.target.checked)}
              className="w-5 h-5 mt-0.5 accent-emerald-500 cursor-pointer shrink-0"
            />
            <label htmlFor="post-community" className="text-sm font-bold text-slate-800 dark:text-slate-200 cursor-pointer flex-1">
              <span className="flex items-center gap-1.5">
                <MessageSquare className="w-4 h-4 text-emerald-500" />
                <span>Post in Community Recruitment</span>
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-0.5 leading-relaxed">
                Share this tournament on the home Community Recruitment board so players/teams can send join requests for you to accept.
              </p>
            </label>
          </div>

          {postToCommunity && (
            <div className="space-y-3 pt-2 border-t border-emerald-500/20">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-emerald-700 dark:text-emerald-300">
                  Community Invitation Message (Optional)
                </label>
                <textarea
                  maxLength={1000}
                  value={communityMessage}
                  onChange={e => setCommunityMessage(e.target.value)}
                  placeholder="Looking for squads to join! Tap Request to Join and I'll approve your team..."
                  className="w-full bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-4 py-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800/60 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-xs h-20"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <LinkIcon className="w-3 h-3" />
                  WhatsApp Group Link (Optional)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={communityWhatsapp}
                  onChange={e => setCommunityWhatsapp(e.target.value)}
                  placeholder="https://chat.whatsapp.com/..."
                  className="w-full bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-4 py-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800/60 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-xs font-medium"
                />
              </div>
            </div>
          )}
        </div>

        <div className="space-y-4 p-5 bg-slate-50 dark:bg-slate-950/40 rounded-2xl border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <input 
              type="checkbox"
              id="demo-data"
              checked={useDemoData}
              onChange={e => setUseDemoData(e.target.checked)}
              className="w-5 h-5 accent-emerald-500 cursor-pointer"
            />
            <label htmlFor="demo-data" className="text-sm font-bold text-slate-700 dark:text-slate-350 cursor-pointer flex-1">
              Initialize with Full Demo Data <span className="text-[10px] text-rose-500 font-extrabold uppercase tracking-tighter ml-1">(Live Testing)</span>
              <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">Automatically populates all {maxTeams} team slots with realistic squads and players.</p>
            </label>
          </div>
        </div>

        <button 
          type="submit"
          disabled={isSubmitting}
          className="w-full bg-emerald-500 text-white font-black py-5 rounded-2xl shadow-xl shadow-emerald-500/20 hover:bg-emerald-600 transition-all active:scale-95 disabled:opacity-50 relative overflow-hidden"
        >
          {isSubmitting && (
            <motion.div 
              initial={{ width: 0 }}
              animate={{ width: `${submissionProgress}%` }}
              className="absolute inset-0 bg-white/20"
            />
          )}
          <span className="relative z-10">
            {isSubmitting ? `Architecting... ${submissionProgress}%` : 'Create Tournament'}
          </span>
        </button>
      </form>
    </motion.div>
  );
};
