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
  const [sortBy, setSortBy] = useState('net'); // 'net' | 'vs_target' | 'delta_net' | 'eq_delta'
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
        const netA = costMode === 'ripple' ? a.now.rippleNetCentsPerHour : a.now.netCentsPerHour;
        const netB = costMode === 'ripple' ? b.now.rippleNetCentsPerHour : b.now.netCentsPerHour;
        if (sortBy === 'vs_target') {
          const vsA = costMode === 'ripple' ? a.now.rippleVsTarget : a.now.vsTarget;
          const vsB = costMode === 'ripple' ? b.now.rippleVsTarget : b.now.vsTarget;
          return vsB - vsA;
        }
        if (sortBy === 'delta_net') {
          const dA =
            costMode === 'ripple' ? a.deltas.rippleNetCentsPerHour : a.deltas.stickyNetCentsPerHour;
          const dB =
            costMode === 'ripple' ? b.deltas.rippleNetCentsPerHour : b.deltas.stickyNetCentsPerHour;
          return Math.abs(dB) - Math.abs(dA);
        }
        if (sortBy === 'eq_delta') {
          return Math.abs(b.deltas.eqPricePct) - Math.abs(a.deltas.eqPricePct);
        }
        return netB - netA;
      });
  }, [comparison.rows, pickedCell, search, sortBy, costMode]);

  return (
    <div className="data-view-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Industry × Tier Heatmap Matrix (Mirrors & Extends /docs/balance) */}
      <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div>
            <h3 className="section-title" style={{ margin: 0 }}>
              Mean {costMode === 'ripple' ? 'Cost-Ripple' : 'Sticky Market'} Net $/h by Industry &amp; Tier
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
                        costMode === 'ripple' ? cell.meanRippleNetCents : cell.meanStickyNetCents;
                      const vs =
                        costMode === 'ripple' ? cell.meanRippleVsTarget : cell.meanVsTarget;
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
            <option value="net">Sort: Net $/h</option>
            <option value="vs_target">Sort: % vs Target</option>
            <option value="delta_net">Sort: Largest |Δ $/h|</option>
            <option value="eq_delta">Sort: Largest |Δ Equilibrium Cost %|</option>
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

      {/* Detailed Material Profitability & Cost-Ripple Table */}
      <div className="panel-card" style={{ padding: 0, overflow: 'hidden' }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Material</th>
              <th style={{ textAlign: 'right' }}>Market Price</th>
              <th style={{ textAlign: 'right' }}>Fair Eq. Cost</th>
              <th style={{ textAlign: 'right' }}>Sticky $/h</th>
              <th style={{ textAlign: 'right' }}>Cost-Ripple $/h</th>
              <th style={{ textAlign: 'right' }}>vs Target</th>
              <th style={{ width: '28%' }}>Hourly Sale Breakdown</th>
            </tr>
          </thead>
          <tbody>
            {tableRows.map((r) => {
              const activeNet =
                costMode === 'ripple' ? r.now.rippleNetCentsPerHour : r.now.netCentsPerHour;
              const activeVs = costMode === 'ripple' ? r.now.rippleVsTarget : r.now.vsTarget;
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
                    </div>
                  </td>

                  <td className="stat-num" style={{ textAlign: 'right' }}>
                    {formatMoneyCents(r.now.unitPriceCents, { decimals: 2 })}
                  </td>

                  <td className="stat-num" style={{ textAlign: 'right' }}>
                    <div>{formatMoneyCents(r.now.equilibriumPriceCents, { decimals: 2 })}</div>
                    {Math.abs(r.deltas.eqPricePct) >= 0.002 && (
                      <div
                        style={{
                          fontSize: 10,
                          color: r.deltas.eqPricePct > 0 ? 'var(--bad)' : 'var(--good)',
                        }}
                      >
                        {formatPct(r.deltas.eqPricePct)}
                      </div>
                    )}
                  </td>

                  <td className="stat-num" style={{ textAlign: 'right' }}>
                    <div style={{ color: r.now.netCentsPerHour < 0 ? 'var(--bad)' : 'var(--ink-100)' }}>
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
                    <div style={{ color: r.now.rippleNetCentsPerHour < 0 ? 'var(--bad)' : 'var(--ink-100)' }}>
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
