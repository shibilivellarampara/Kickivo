import React, { useMemo } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { Calendar } from 'lucide-react';
import { Match, Team } from '../../types';
import { getTeamShortName } from '../../utils/football';

type FormOutcome = 'W' | 'D' | 'L';

interface FormPoint {
  slotKey: string;
  match: Match;
  opponentName: string;
  opponentShort: string;
  roundLabel: string;
  outcome: FormOutcome;
  outcomeLabel: 'Win' | 'Draw' | 'Loss';
  formValue: number; // 2 = Win, 1 = Draw, 0 = Loss
  scoreLine: string;
  penLine: string | null;
  color: string;
}

interface TeamFormChartProps {
  team: Team;
  teams: Team[];
  completedMatches: Match[];
  hasUpcomingMatches?: boolean;
  onSelectMatch?: (match: Match) => void;
  onViewMatches?: () => void;
}

const OUTCOME_COLORS: Record<FormOutcome, string> = {
  W: '#10b981', // emerald-500
  D: '#f59e0b', // amber-500
  L: '#f43f5e', // rose-500
};

const OUTCOME_BADGE_CLASSES: Record<FormOutcome, string> = {
  W: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20',
  D: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30 hover:bg-amber-500/20',
  L: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30 hover:bg-rose-500/20',
};

const CustomTooltip: React.FC<{
  active?: boolean;
  payload?: Array<{ payload: FormPoint }>;
}> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;

  return (
    <div className="bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 shadow-lg text-left min-w-[170px]">
      <div className="flex items-center justify-between gap-3 mb-1">
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          {point.roundLabel}
        </span>
        <span
          className="text-[11px] font-bold"
          style={{ color: point.color }}
        >
          {point.outcomeLabel}
        </span>
      </div>
      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate max-w-[200px]">
        vs {point.opponentName}
      </p>
      <div className="mt-1 flex items-center gap-2 text-xs font-mono tabular-nums font-bold text-slate-700 dark:text-slate-200">
        <span>{point.scoreLine}</span>
        {point.penLine && (
          <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
            ({point.penLine})
          </span>
        )}
      </div>
    </div>
  );
};

export const TeamFormChart: React.FC<TeamFormChartProps> = ({
  team,
  teams,
  completedMatches,
  hasUpcomingMatches = false,
  onSelectMatch,
  onViewMatches,
}) => {
  const formData = useMemo<FormPoint[]>(() => {
    // completedMatches arrives newest-first; take last 5 and order oldest -> newest left-to-right
    const recentFive = completedMatches.slice(0, 5).reverse();

    return recentFive.map((match, idx) => {
      const isTeamA = match.teamAId === team.id;
      const tScore = isTeamA ? (match.scoreA || 0) : (match.scoreB || 0);
      const oScore = isTeamA ? (match.scoreB || 0) : (match.scoreA || 0);
      const tPens = isTeamA ? (match.pensA || 0) : (match.pensB || 0);
      const oPens = isTeamA ? (match.pensB || 0) : (match.pensA || 0);
      const hasPens = tPens > 0 || oPens > 0;

      const oppId = isTeamA ? match.teamBId : match.teamAId;
      const oppPlaceholder = isTeamA ? match.placeholderB : match.placeholderA;
      const oppTeam = teams.find((t) => t.id === oppId);
      const opponentName = oppTeam?.name || oppPlaceholder || 'Opponent';
      const opponentShort = getTeamShortName(oppTeam, oppPlaceholder || 'OPP');

      let outcome: FormOutcome = 'D';
      let outcomeLabel: 'Win' | 'Draw' | 'Loss' = 'Draw';
      let formValue = 1;

      if (tScore > oScore || (tScore === oScore && tPens > oPens)) {
        outcome = 'W';
        outcomeLabel = 'Win';
        formValue = 2;
      } else if (tScore < oScore || (tScore === oScore && tPens < oPens)) {
        outcome = 'L';
        outcomeLabel = 'Loss';
        formValue = 0;
      }

      const displayOwnScore = hasPens ? tScore + tPens : tScore;
      const displayOppScore = hasPens ? oScore + oPens : oScore;

      return {
        slotKey: `M${idx + 1}`,
        match,
        opponentName,
        opponentShort,
        roundLabel: match.round || `Match ${idx + 1}`,
        outcome,
        outcomeLabel,
        formValue,
        scoreLine: `${displayOwnScore} - ${displayOppScore}`,
        penLine: hasPens ? `PEN ${tPens}-${oPens}` : null,
        color: OUTCOME_COLORS[outcome],
      };
    });
  }, [completedMatches, team.id, teams]);

  const summaryCounts = useMemo(() => {
    return formData.reduce(
      (acc, pt) => {
        if (pt.outcome === 'W') acc.wins += 1;
        else if (pt.outcome === 'D') acc.draws += 1;
        else acc.losses += 1;
        return acc;
      },
      { wins: 0, draws: 0, losses: 0 }
    );
  }, [formData]);

  const slotLabelMap = useMemo(() => {
    const map: Record<string, string> = {};
    formData.forEach((pt) => {
      map[pt.slotKey] = pt.opponentShort;
    });
    return map;
  }, [formData]);

  return (
    <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xs space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h3 className="font-bold tracking-tight text-slate-900 dark:text-white text-sm sm:text-base">
            Recent Form Trend
          </h3>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            <span>
              {formData.length === 0
                ? 'Last 5 tournament matches'
                : `Last ${formData.length} ${formData.length === 1 ? 'match' : 'matches'}`}
            </span>
            {formData.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {summaryCounts.wins}W
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-amber-600 dark:text-amber-400">
                  {summaryCounts.draws}D
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-rose-600 dark:text-rose-400">
                  {summaryCounts.losses}L
                </span>
              </>
            )}
          </div>
        </div>

        {/* Chronological Form Sequence (Oldest -> Newest) */}
        {formData.length > 0 && (
          <div className="flex items-center gap-1.5 shrink-0" aria-label="Last 5 match results">
            {formData.map((pt) => (
              <button
                key={pt.match.id}
                type="button"
                onClick={() => onSelectMatch?.(pt.match)}
                title={`${pt.roundLabel}: vs ${pt.opponentName} (${pt.scoreLine})`}
                className={`w-7 h-7 rounded-lg border text-xs font-bold tabular-nums flex items-center justify-center transition-colors cursor-pointer ${OUTCOME_BADGE_CLASSES[pt.outcome]}`}
              >
                {pt.outcome}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Chart or Empty State */}
      {formData.length === 0 ? (
        <div className="py-10 px-4 bg-slate-50 dark:bg-slate-950/50 rounded-xl border border-slate-100 dark:border-slate-800/80 text-center space-y-3">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            No completed tournament matches recorded for {team.name} yet. Form trends will appear here once results are finalized.
          </p>
          {hasUpcomingMatches && onViewMatches && (
            <button
              type="button"
              onClick={onViewMatches}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-slate-800 text-white hover:bg-emerald-600 transition-colors"
            >
              <Calendar className="w-3.5 h-3.5" />
              View Upcoming Fixtures
            </button>
          )}
        </div>
      ) : (
        <div className="w-full h-52 sm:h-56 text-slate-500 dark:text-slate-400">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={formData}
              margin={{ top: 14, right: 20, left: 4, bottom: 6 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="rgba(148, 163, 184, 0.22)"
              />
              <ReferenceLine
                y={1}
                stroke="rgba(148, 163, 184, 0.25)"
                strokeDasharray="2 4"
              />
              <XAxis
                dataKey="slotKey"
                tickFormatter={(key: string) => slotLabelMap[key] || key}
                tick={{ fill: 'currentColor', fontSize: 11, fontWeight: 600 }}
                axisLine={{ stroke: 'rgba(148, 163, 184, 0.25)' }}
                tickLine={false}
                dy={6}
                padding={{ left: 16, right: 16 }}
              />
              <YAxis
                domain={[-0.25, 2.25]}
                ticks={[0, 1, 2]}
                tickFormatter={(val: number) =>
                  val === 2 ? 'Win' : val === 1 ? 'Draw' : 'Loss'
                }
                tick={{ fill: 'currentColor', fontSize: 11, fontWeight: 600 }}
                axisLine={false}
                tickLine={false}
                width={42}
              />
              <Tooltip
                content={<CustomTooltip />}
                cursor={{ stroke: 'rgba(148, 163, 184, 0.35)', strokeWidth: 1 }}
              />
              <Line
                type="monotone"
                dataKey="formValue"
                stroke="#10b981"
                strokeWidth={2.5}
                isAnimationActive={false}
                dot={(props: any) => {
                  const { cx, cy, payload } = props;
                  if (typeof cx !== 'number' || typeof cy !== 'number' || !payload) {
                    return <g key={`empty-${props.index}`} />;
                  }
                  return (
                    <g
                      key={payload.match.id}
                      onClick={() => onSelectMatch?.(payload.match)}
                      className="cursor-pointer"
                    >
                      <circle
                        cx={cx}
                        cy={cy}
                        r={6}
                        fill={payload.color}
                        stroke="#ffffff"
                        strokeWidth={2}
                      />
                    </g>
                  );
                }}
                activeDot={(props: any) => {
                  const { cx, cy, payload } = props;
                  if (typeof cx !== 'number' || typeof cy !== 'number' || !payload) {
                    return <g key={`active-empty-${props.index}`} />;
                  }
                  return (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={8}
                      fill={payload.color}
                      stroke="#ffffff"
                      strokeWidth={2.5}
                      className="cursor-pointer"
                      onClick={() => onSelectMatch?.(payload.match)}
                    />
                  );
                }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
};
