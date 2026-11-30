import React, { useMemo, useState } from 'react';
import { BALANCED_BAND } from '../engine/solver.js';
import {
  INDUSTRY_META,
  COST_PARTS_META,
  NET_PROFIT_COLOR,
  formatMoneyCents,
  formatSignedMoneyCents,
  formatPct,
} from '../format.js';

export function ProfitMatrixView({ comparison, costMode, selectedId, onSelectId }) {
  const [pickedCell, setPickedCell] = useState(null); // { industry: string | null, tier: number } | null
  const [sortBy, setSortBy] = useState('net'); // 'net' | 'vs_target' | 'delta_net' | 'mkt_delta' | 'eq_delta'
  const [search, setSearch] = useState('');

  const industries = Object.keys(INDUSTRY_META);
  const tiers = [1, 2, 3, 4, 5];

  const toggleCell = (industry, tier) => {
    if (pickedCell && pickedCell.industry === industry && pickedCell.tier === tier) {
      setPickedCell(null);
    } else {
      setPickedCell({ industry, tier });
    }
  };

  const getActiveNet = (r) =>
    costMode === 'scarcity'
      ? r.now.scarcityNetCentsPerHour
      : costMode === 'ripple'
        ? r.now.rippleNetCentsPerHour
        : r.now.netCentsPerHour;

  const getActiveVs = (r) =>
    costMode === 'scarcity'
      ? r.now.scarcityVsTarget
      : costMode === 'ripple'
        ? r.now.rippleVsTarget
        : r.now.vsTarget;

  const getActiveDeltaNet = (r) =>
    costMode === 'scarcity'
      ? r.deltas.scarcityNetCentsPerHour
      : costMode === 'ripple'
        ? r.deltas.rippleNetCentsPerHour
        : r.deltas.stickyNetCentsPerHour;

  const tableRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return comparison.rows
      .filter((r) => {
        if (!r.now.hasRecipe) return false;
        if (pickedCell) {
          if (pickedCell.tier && r.tier !== pickedCell.tier) return false;
          if (pickedCell.industry && r.industry !== pickedCell.industry) return false;
        }
        if (q && !r.name.toLowerCase().includes(q) && !r.id.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'vs_target') return getActiveVs(b) - getActiveVs(a);
        if (sortBy === 'delta_net') {
          return Math.abs(getActiveDeltaNet(b)) - Math.abs(getActiveDeltaNet(a));
        }
        if (sortBy === 'mkt_delta') {
          return Math.abs(b.deltas.simMarketPricePct) - Math.abs(a.deltas.simMarketPricePct);
        }
        if (sortBy === 'eq_delta') {
          return Math.abs(b.deltas.eqPricePct) - Math.abs(a.deltas.eqPricePct);
        }
        return getActiveNet(b) - getActiveNet(a);
      });
  }, [comparison.rows, pickedCell, search, sortBy, costMode]);

  const modeLabel =
    costMode === 'scarcity'
      ? 'Market Scarcity'
      : costMode === 'ripple'
        ? 'Long-Run Eq. Ripple'
        : 'Sticky Market';

  return (
    <div className="data-view-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Industry × Tier Heatmap Matrix (Mirrors & Extends /docs/balance) */}
      <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div>
            <h3 className="section-title" style={{ margin: 0 }}>
              Mean {modeLabel} Net $/h by Industry &amp; Tier
            </h3>
            <div style={{ fontSize: 11, color: 'var(--ink-400)', marginTop: 2 }}>
              Green &gt; +15% over payback target · Red &lt; −15% under target · Neutral within ±15%. Click any cell to filter below.
            </div>
          </div>
          {pickedCell && (
            <button type="button" className="btn" onClick={() => setPickedCell(null)}>
              Clear Cell Filter ({pickedCell.industry || 'All'} · T{pickedCell.tier})
            </button>
          )}
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 4, fontSize: 12 }}>
            <thead>
              <tr style={{ fontSize: 10, color: 'var(--ink-400)', textTransform: 'uppercase' }}>
                <th style={{ textAlign: 'left', padding: '4px 6px' }}>Industry</th>
                {tiers.map((t) => (
                  <th key={t} style={{ textAlign: 'right', padding: '4px 8px' }}>
                    <button
                      type="button"
                      onClick={() => toggleCell(null, t)}
                      style={{
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color:
                          pickedCell?.industry === null && pickedCell?.tier === t
                            ? '#fbbf24'
                            : 'var(--ink-300)',
                        fontWeight: 700,
                      }}
                    >
                      Tier {t}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {industries.map((ind) => {
                const meta = INDUSTRY_META[ind];
                return (
                  <tr key={ind}>
                    <td style={{ padding: '4px 6px', fontWeight: 600 }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: meta.color,
                          }}
                        />
                        {meta.label}
                      </span>
                    </td>
                    {tiers.map((t) => {
                      const cell = comparison.matrix[ind]?.[t];
                      if (!cell) {
                        return (
                          <td
                            key={t}
                            style={{
                              textAlign: 'right',
                              padding: '8px',
                              color: 'var(--ink-400)',
                              background: 'rgba(15, 23, 42, 0.4)',
                              borderRadius: 6,
                            }}
                          >
                            ·
                          </td>
                        );
                      }

                      const net =
                        costMode === 'scarcity'
                          ? cell.meanScarcityNetCents
                          : costMode === 'ripple'
                            ? cell.meanRippleNetCents
                            : cell.meanStickyNetCents;
                      const vs =
                        costMode === 'scarcity'
                          ? cell.meanScarcityVsTarget
                          : costMode === 'ripple'
                            ? cell.meanRippleVsTarget
                            : cell.meanVsTarget;
                      const delta =
                        cell.wasMeanNetCents !== undefined ? net - cell.wasMeanNetCents : 0;

                      const isSelected =
                        pickedCell?.industry === ind && pickedCell?.tier === t;

                      let bg = 'rgba(15, 23, 42, 0.75)';
                      if (vs > BALANCED_BAND) {
                        const alpha = Math.min(0.42, 0.1 + Math.abs(vs) * 0.4);
                        bg = `rgba(34, 197, 94, ${alpha.toFixed(2)})`;
                      } else if (vs < -BALANCED_BAND) {
                        const alpha = Math.min(0.42, 0.1 + Math.abs(vs) * 0.4);
                        bg = `rgba(244, 63, 94, ${alpha.toFixed(2)})`;
                      }

                      return (
                        <td
                          key={t}
                          onClick={() => toggleCell(ind, t)}
                          style={{
                            background: bg,
                            borderRadius: 6,
                            padding: '6px 8px',
                            textAlign: 'right',
                            cursor: 'pointer',
                            border: isSelected
                              ? '2px solid #f59e0b'
                              : '1px solid rgba(148, 163, 184, 0.14)',
                          }}
                          title={`${cell.count} materials · ${formatPct(vs)} vs target`}
                        >
                          <div
                            className="stat-num"
                            style={{
                              fontWeight: 700,
                              color: net < 0 ? 'var(--bad)' : 'var(--ink-100)',
                            }}
                          >
                            {formatMoneyCents(Math.round(net / 100) * 100)}
                          </div>
                          <div
                            className="stat-num"
                            style={{
                              fontSize: 10,
                              color:
                                vs > BALANCED_BAND
                                  ? '#86efac'
                                  : vs < -BALANCED_BAND
                                    ? '#fda4af'
                                    : 'var(--ink-300)',
                            }}
                          >
                            {vs >= 0 ? '▲' : '▼'}
                            {Math.round(Math.abs(vs) * 100)}%
                            {Math.abs(delta) >= 100 && (
                              <span style={{ marginLeft: 4, color: delta > 0 ? '#4ade80' : '#fb7185' }}>
                                ({formatSignedMoneyCents(Math.round(delta / 100) * 100)})
                              </span>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Filter & Cost Legend Bar */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            className="input-field"
            style={{ width: 190 }}
            placeholder="Filter material..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="select-field"
            style={{ width: 'auto' }}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
          >
            <option value="net">Sort: Active Net $/h</option>
            <option value="vs_target">Sort: % vs Target</option>
            <option value="delta_net">Sort: Largest |Δ $/h|</option>
            <option value="mkt_delta">Sort: Largest |Δ Sim. Market Price %|</option>
            <option value="eq_delta">Sort: Largest |Δ Long-Run Eq. Cost %|</option>
          </select>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 11 }}>
          {COST_PARTS_META.map((p) => (
            <span
              key={p.id}
              title={p.tip}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--ink-300)' }}
            >
              <span style={{ width: 8, height: 8, borderRadius: 2, background: p.color }} />
              {p.label}
            </span>
          ))}
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--ink-300)' }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: NET_PROFIT_COLOR }} />
            Net Profit
          </span>
        </div>
      </div>

      {/* Detailed Material Profitability, Source-Price Scarcity & Cost-Ripple Table */}
      <div className="panel-card" style={{ padding: 0, overflow: 'hidden' }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Material</th>
              <th style={{ textAlign: 'right' }}>Sim. Market Price</th>
              <th style={{ textAlign: 'right' }}>Sticky $/h</th>
              <th style={{ textAlign: 'right' }}>Scarcity $/h</th>
              <th style={{ textAlign: 'right' }}>Eq. Ripple $/h</th>
              <th style={{ textAlign: 'right' }}>vs Target</th>
              <th style={{ width: '25%' }}>Hourly Sale Breakdown</th>
            </tr>
          </thead>
          <tbody>
            {tableRows.map((r) => {
              const activeNet = getActiveNet(r);
              const activeVs = getActiveVs(r);
              const parts = r.now.partsCentsPerHour;
              const sumCosts = COST_PARTS_META.reduce((a, p) => a + (parts[p.id] || 0), 0);
              const denom = Math.max(1, r.now.salesCentsPerHour, sumCosts);

              return (
                <tr
                  key={r.id}
                  className={r.id === selectedId ? 'row-selected' : ''}
                  style={{ cursor: 'pointer' }}
                  onClick={() => onSelectId(r.id)}
                >
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: INDUSTRY_META[r.industry]?.color || '#94a3b8',
                        }}
                      />
                      <span style={{ fontSize: 10, color: 'var(--ink-400)', fontWeight: 700 }}>
                        T{r.tier}
                      </span>
                      <span style={{ fontWeight: 600 }}>{r.name}</span>
                      <span style={{ fontSize: 10, color: 'var(--ink-400)' }}>({r.now.buildingId})</span>
                      {r.isEdited && <span className="pill pill-ember">EDIT</span>}
                      {r.now.cappedAtHubAsk && <span className="pill pill-cyan">HUB CAP</span>}
                      {r.now.cappedAt4xRef && <span className="pill pill-bad">4× CAP</span>}
                    </div>
                  </td>

                  <td className="stat-num" style={{ textAlign: 'right' }}>
                    <div>{formatMoneyCents(r.now.simMarketPriceCents, { decimals: 2 })}</div>
                    {Math.abs(r.deltas.simMarketPricePct) >= 0.002 ? (
                      <div
                        style={{
                          fontSize: 10,
                          fontWeight: 600,
                          color: r.deltas.simMarketPricePct > 0 ? '#fbbf24' : '#38bdf8',
                        }}
                      >
                        {formatPct(r.deltas.simMarketPricePct)} (was{' '}
                        {formatMoneyCents(r.now.unitPriceCents, { decimals: 2 })})
                      </div>
                    ) : (
                      <div style={{ fontSize: 10, color: 'var(--ink-400)' }}>unchanged</div>
                    )}
                  </td>

                  <td className="stat-num" style={{ textAlign: 'right' }}>
                    <div style={{ color: r.now.netCentsPerHour < 0 ? 'var(--bad)' : 'var(--ink-200)' }}>
                      {formatMoneyCents(Math.round(r.now.netCentsPerHour / 100) * 100)}
                    </div>
                    {Math.abs(r.deltas.stickyNetCentsPerHour) >= 50 && (
                      <div
                        style={{
                          fontSize: 10,
                          color: r.deltas.stickyNetCentsPerHour > 0 ? 'var(--good)' : 'var(--bad)',
                        }}
                      >
                        {formatSignedMoneyCents(Math.round(r.deltas.stickyNetCentsPerHour / 100) * 100)}
                      </div>
                    )}
                  </td>

                  <td className="stat-num" style={{ textAlign: 'right', fontWeight: 700 }}>
                    <div style={{ color: r.now.scarcityNetCentsPerHour < 0 ? 'var(--bad)' : 'var(--ink-100)' }}>
                      {formatMoneyCents(Math.round(r.now.scarcityNetCentsPerHour / 100) * 100)}
                    </div>
                    {Math.abs(r.deltas.scarcityNetCentsPerHour) >= 50 && (
                      <div
                        style={{
                          fontSize: 10,
                          color: r.deltas.scarcityNetCentsPerHour > 0 ? 'var(--good)' : 'var(--bad)',
                        }}
                      >
                        {formatSignedMoneyCents(Math.round(r.deltas.scarcityNetCentsPerHour / 100) * 100)}
                      </div>
                    )}
                  </td>

                  <td className="stat-num" style={{ textAlign: 'right' }}>
                    <div style={{ color: r.now.rippleNetCentsPerHour < 0 ? 'var(--bad)' : 'var(--ink-200)' }}>
                      {formatMoneyCents(Math.round(r.now.rippleNetCentsPerHour / 100) * 100)}
                    </div>
                    {Math.abs(r.deltas.rippleNetCentsPerHour) >= 50 && (
                      <div
                        style={{
                          fontSize: 10,
                          color: r.deltas.rippleNetCentsPerHour > 0 ? 'var(--good)' : 'var(--bad)',
                        }}
                      >
                        {formatSignedMoneyCents(Math.round(r.deltas.rippleNetCentsPerHour / 100) * 100)}
                      </div>
                    )}
                  </td>

                  <td
                    className="stat-num"
                    style={{
                      textAlign: 'right',
                      fontWeight: 600,
                      color:
                        activeVs > BALANCED_BAND
                          ? 'var(--good)'
                          : activeVs < -BALANCED_BAND
                            ? 'var(--bad)'
                            : 'var(--ink-300)',
                    }}
                  >
                    {formatPct(activeVs)}
                  </td>

                  <td>
                    <div className="stacked-bar" style={{ height: 8 }}>
                      {COST_PARTS_META.map((p) => {
                        const v = Math.max(0, parts[p.id] || 0);
                        if (v <= 0) return null;
                        return (
                          <span
                            key={p.id}
                            title={`${p.label}: ${formatMoneyCents(v)}/h`}
                            style={{
                              width: `${(v / denom) * 100}%`,
                              background: p.color,
                              height: '100%',
                            }}
                          />
                        );
                      })}
                      {activeNet > 0 && (
                        <span
                          title={`Net Profit: ${formatMoneyCents(activeNet)}/h`}
                          style={{
                            width: `${(activeNet / denom) * 100}%`,
                            background: NET_PROFIT_COLOR,
                            height: '100%',
                          }}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
