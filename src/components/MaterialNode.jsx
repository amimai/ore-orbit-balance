import React, { memo } from 'react';
import { Handle, Position } from '@xyflow/react';
import {
  INDUSTRY_META,
  COST_PARTS_META,
  NET_PROFIT_COLOR,
  formatMoneyCents,
  formatSignedMoneyCents,
  formatPct,
  formatRate,
  formatSignedRate,
} from '../format.js';
import { BALANCED_BAND } from '../engine/solver.js';

function CostMicroBar({ parts, net, sales }) {
  const sumCosts = COST_PARTS_META.reduce((acc, p) => acc + (parts?.[p.id] || 0), 0);
  const denom = Math.max(1, sales || 0, sumCosts);
  const segments = [
    ...COST_PARTS_META.map((p) => ({
      id: p.id,
      color: p.color,
      val: Math.max(0, parts?.[p.id] || 0),
    })),
    {
      id: 'net',
      color: NET_PROFIT_COLOR,
      val: Math.max(0, net || 0),
    },
  ].filter((s) => s.val > 0);

  return (
    <div className="stacked-bar" style={{ marginTop: 5 }}>
      {segments.map((s) => (
        <span
          key={s.id}
          style={{
            width: `${(s.val / denom) * 100}%`,
            background: s.color,
            height: '100%',
          }}
        />
      ))}
    </div>
  );
}

export const MaterialNode = memo(function MaterialNode({ data }) {
  const { row, costMode, isSelected, isDimmed, inHighlightedCycle } = data;
  const ind = INDUSTRY_META[row.industry] || { label: row.industry, color: '#94a3b8' };

  const activeNet =
    costMode === 'scarcity'
      ? row.now.scarcityNetCentsPerHour
      : costMode === 'ripple'
        ? row.now.rippleNetCentsPerHour
        : row.now.netCentsPerHour;
  const activeVs =
    costMode === 'scarcity'
      ? row.now.scarcityVsTarget
      : costMode === 'ripple'
        ? row.now.rippleVsTarget
        : row.now.vsTarget;
  const activeNetDelta =
    costMode === 'scarcity'
      ? row.deltas.scarcityNetCentsPerHour
      : costMode === 'ripple'
        ? row.deltas.rippleNetCentsPerHour
        : row.deltas.stickyNetCentsPerHour;

  const hasNetDelta = Math.abs(activeNetDelta) >= 50;
  const hasMktPriceDelta = Math.abs(row.deltas.simMarketPricePct) >= 0.005;
  const hasEqDelta = Math.abs(row.deltas.eqPricePct) >= 0.005;
  const hasDemandDelta = Math.abs(row.deltas.demandLevels) >= 0.05;

  let statusClass = '';
  if (row.isEdited) statusClass = 'edited';
  else if (hasNetDelta) statusClass = activeNetDelta > 0 ? 'impacted-pos' : 'impacted-neg';

  const vsColor =
    activeVs > BALANCED_BAND
      ? 'var(--good)'
      : activeVs < -BALANCED_BAND
        ? 'var(--bad)'
        : 'var(--ink-300)';

  const needsLabel = row.node?.planetNeeds
    ? Object.values(row.node.planetNeeds).join(' · ')
    : null;

  return (
    <div
      className={`oo-node ${isSelected ? 'selected' : ''} ${statusClass} ${isDimmed ? 'dimmed' : ''}`}
      style={
        inHighlightedCycle
          ? { borderColor: '#c084fc', boxShadow: '0 0 0 2px rgba(192, 132, 252, 0.45)' }
          : undefined
      }
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{ background: ind.color, width: 7, height: 7, border: 'none' }}
      />

      {/* Top Row: Industry dot + Tier + Name + Badges */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 3 }}>
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            background: ind.color,
            flexShrink: 0,
          }}
        />
        <span
          style={{
            fontSize: 10,
            fontWeight: 700,
            color: ind.color,
            flexShrink: 0,
          }}
        >
          T{row.tier}
        </span>
        <span
          style={{
            fontWeight: 600,
            fontSize: 12,
            color: 'var(--ink-100)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            flex: 1,
          }}
          title={row.name}
        >
          {row.name}
        </span>
        {row.isEdited && <span className="pill pill-ember">EDIT</span>}
        {row.now.cappedAtHubAsk && <span className="pill pill-cyan">HUB CAP</span>}
        {row.now.cappedAt4xRef && <span className="pill pill-bad">4× CAP</span>}
        {!row.isEdited && row.hopDistance !== null && row.hopDistance > 0 && (
          <span className="pill pill-cyan">+{row.hopDistance}h</span>
        )}
        {row.node?.isTerminalSinkItem && <span className="pill">SINK</span>}
      </div>

      {/* Subheader: Building + Output Rate + Condition */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 10,
          color: 'var(--ink-400)',
          marginBottom: 5,
        }}
      >
        <span className="stat-num">
          {row.now.hasRecipe
            ? `${row.now.buildingId} · ${formatRate(row.now.outputPerHour)}`
            : `pet (${row.node?.onlyFrom || 'special'})`}
        </span>
        {needsLabel && (
          <span style={{ color: '#38bdf8', fontWeight: 600 }}>{needsLabel}</span>
        )}
      </div>

      {/* Metrics Row: Net $/h vs Demand Levels */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 6,
          alignItems: 'end',
        }}
      >
        <div>
          <div style={{ fontSize: 9, color: 'var(--ink-400)', textTransform: 'uppercase' }}>
            {costMode === 'scarcity'
              ? 'Scarcity $/h'
              : costMode === 'ripple'
                ? 'Eq. Ripple $/h'
                : 'Sticky $/h'}
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
            <span
              className="stat-num"
              style={{
                fontWeight: 700,
                fontSize: 12,
                color: activeNet < 0 ? 'var(--bad)' : 'var(--ink-100)',
              }}
            >
              {row.now.hasRecipe ? formatMoneyCents(Math.round(activeNet / 100) * 100) : '—'}
            </span>
            {row.now.hasRecipe && (
              <span className="stat-num" style={{ fontSize: 10, color: vsColor }}>
                {activeVs >= 0 ? '▲' : '▼'}
                {Math.round(Math.abs(activeVs) * 100)}%
              </span>
            )}
          </div>
          {hasNetDelta && (
            <div
              className="stat-num"
              style={{
                fontSize: 10,
                fontWeight: 600,
                color: activeNetDelta > 0 ? 'var(--good)' : 'var(--bad)',
              }}
            >
              {formatSignedMoneyCents(Math.round(activeNetDelta / 100) * 100)}/h
            </div>
          )}
        </div>

        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 9, color: 'var(--ink-400)', textTransform: 'uppercase' }}>
            Demand · Lvls
          </div>
          <div className="stat-num" style={{ fontWeight: 600, fontSize: 11, color: 'var(--ink-200)' }}>
            {formatRate(row.now.demand.totalUnitsPerHour)} ·{' '}
            {row.now.demand.requiredLevels.toFixed(1)}L
          </div>
          {hasMktPriceDelta && costMode === 'scarcity' ? (
            <div
              className="stat-num"
              style={{
                fontSize: 10,
                fontWeight: 600,
                color: row.deltas.simMarketPricePct > 0 ? '#fbbf24' : '#38bdf8',
              }}
            >
              Mkt {formatPct(row.deltas.simMarketPricePct)}
              {hasDemandDelta ? ` · ${formatSignedRate(row.deltas.demandLevels, 'L')}` : ''}
            </div>
          ) : hasDemandDelta ? (
            <div
              className="stat-num"
              style={{
                fontSize: 10,
                fontWeight: 600,
                color: row.deltas.demandLevels > 0 ? '#38bdf8' : '#fb923c',
              }}
            >
              {formatSignedRate(row.deltas.demandLevels, 'L')}
            </div>
          ) : hasEqDelta ? (
            <div
              className="stat-num"
              style={{
                fontSize: 10,
                color: row.deltas.eqPricePct > 0 ? 'var(--bad)' : 'var(--good)',
              }}
            >
              Cost {formatPct(row.deltas.eqPricePct)}
            </div>
          ) : null}
        </div>
      </div>

      {row.now.hasRecipe && (
        <CostMicroBar
          parts={row.now.partsCentsPerHour}
          net={activeNet}
          sales={row.now.salesCentsPerHour}
        />
      )}

      <Handle
        type="source"
        position={Position.Right}
        style={{ background: ind.color, width: 7, height: 7, border: 'none' }}
      />
    </div>
  );
});
