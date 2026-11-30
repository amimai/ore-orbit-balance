import React, { useMemo, useState } from 'react';
import { SINK_CATEGORIES } from '../engine/sinks.js';
import {
  INDUSTRY_META,
  DEMAND_PARTS_META,
  formatMoneyCents,
  formatSignedMoneyCents,
  formatPct,
  formatRate,
  formatSignedRate,
} from '../format.js';

export function DemandSinksView({ comparison, selectedId, onSelectId }) {
  const [search, setSearch] = useState('');
  const [industryFilter, setIndustryFilter] = useState('all');
  const [sortBy, setSortBy] = useState('turnover'); // 'turnover' | 'levels' | 'delta_levels' | 'sink_share' | 'units'

  const baseSum = comparison.baseline.economySummary;
  const propSum = comparison.proposed.economySummary;

  const dLevels = propSum.totalLevels - baseSum.totalLevels;
  const dMw = propSum.totalMw - baseSum.totalMw;
  const dCrew = propSum.totalCrewCount - baseSum.totalCrewCount;
  const dTurnover = propSum.totalMarketTurnoverCentsHr - baseSum.totalMarketTurnoverCentsHr;

  // Aggregate total final sink value (₡/h) across the 7 sink categories
  const sinkValueByCategory = useMemo(() => {
    const totals = Object.fromEntries(SINK_CATEGORIES.map((c) => [c.id, 0]));
    for (const r of comparison.rows) {
      const price = r.now.unitPriceCents || 0;
      const byCat = r.now.demand.finalSinkBreakdown || {};
      for (const c of SINK_CATEGORIES) {
        totals[c.id] += (byCat[c.id] || 0) * price;
      }
    }
    return totals;
  }, [comparison.rows]);

  const totalFinalSinkValueHr = Object.values(sinkValueByCategory).reduce((a, b) => a + b, 0);

  const sortedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return comparison.rows
      .filter((r) => {
        if (industryFilter !== 'all' && r.industry !== industryFilter) return false;
        if (q && !r.name.toLowerCase().includes(q) && !r.id.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'levels') return b.now.demand.requiredLevels - a.now.demand.requiredLevels;
        if (sortBy === 'delta_levels') {
          return Math.abs(b.deltas.demandLevels) - Math.abs(a.deltas.demandLevels);
        }
        if (sortBy === 'price_impact') {
          return Math.abs(b.deltas.simMarketPricePct) - Math.abs(a.deltas.simMarketPricePct);
        }
        if (sortBy === 'units') return b.now.demand.totalUnitsPerHour - a.now.demand.totalUnitsPerHour;
        if (sortBy === 'sink_share') {
          const sa = a.now.demand.finalSinkUnitsPerHour / Math.max(1e-6, a.now.demand.totalUnitsPerHour);
          const sb = b.now.demand.finalSinkUnitsPerHour / Math.max(1e-6, b.now.demand.totalUnitsPerHour);
          return sb - sa;
        }
        return b.now.demand.turnoverCentsPerHour - a.now.demand.turnoverCentsPerHour;
      });
  }, [comparison.rows, industryFilter, search, sortBy]);

  return (
    <div className="data-view-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Macro Economy KPI Summary Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))',
          gap: 10,
        }}
      >
        <div className="panel-card">
          <div style={{ fontSize: 10, color: 'var(--ink-400)', textTransform: 'uppercase' }}>
            Required Production Levels
          </div>
          <div className="stat-num" style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>
            {propSum.totalLevels.toFixed(1)}
          </div>
          <div
            className="stat-num"
            style={{
              fontSize: 11,
              color: Math.abs(dLevels) < 0.05 ? 'var(--ink-400)' : '#38bdf8',
            }}
          >
            {Math.abs(dLevels) >= 0.05 ? `${formatSignedRate(dLevels, ' lvls')} vs baseline` : 'All 8 industries combined'}
          </div>
        </div>

        <div className="panel-card">
          <div style={{ fontSize: 10, color: 'var(--ink-400)', textTransform: 'uppercase' }}>
            Power Grid Draw
          </div>
          <div className="stat-num" style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>
            {Math.round(propSum.totalMw).toLocaleString()} MW
          </div>
          <div className="stat-num" style={{ fontSize: 11, color: 'var(--ink-400)' }}>
            {Math.abs(dMw) >= 0.5 ? `${formatSignedRate(dMw, ' MW')} vs baseline` : 'Production buildings active'}
          </div>
        </div>

        <div className="panel-card">
          <div style={{ fontSize: 10, color: 'var(--ink-400)', textTransform: 'uppercase' }}>
            Active Workforce
          </div>
          <div className="stat-num" style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>
            {Math.round(propSum.totalCrewCount).toLocaleString()} crew
          </div>
          <div className="stat-num" style={{ fontSize: 10, color: 'var(--ink-400)' }}>
            {Math.abs(dCrew) >= 1
              ? `${formatSignedRate(dCrew, ' workers')} vs baseline`
              : `L:${Math.round(propSum.totalWorkers.labourer)} · T:${Math.round(propSum.totalWorkers.technician)} · E:${Math.round(propSum.totalWorkers.engineer)} · S:${Math.round(propSum.totalWorkers.scientist)}`}
          </div>
        </div>

        <div className="panel-card">
          <div style={{ fontSize: 10, color: 'var(--ink-400)', textTransform: 'uppercase' }}>
            Hourly Economy Turnover
          </div>
          <div className="stat-num" style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>
            {formatMoneyCents(propSum.totalMarketTurnoverCentsHr, { compact: true })}/h
          </div>
          <div className="stat-num" style={{ fontSize: 11, color: 'var(--ink-400)' }}>
            {Math.abs(dTurnover) >= 500
              ? `${formatSignedMoneyCents(dTurnover, { compact: true })}/h vs baseline`
              : `Final sinks: ${formatMoneyCents(totalFinalSinkValueHr, { compact: true })}/h`}
          </div>
        </div>
      </div>

      {/* Exogenous Final Sink Value Breakdown Bar */}
      <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 className="section-title" style={{ margin: 0 }}>
            Final Consumption Sink Drivers ({formatMoneyCents(totalFinalSinkValueHr, { compact: true })}/h)
          </h3>
          <span style={{ fontSize: 11, color: 'var(--ink-400)' }}>
            Drives upstream Leontief production + endogenous upkeep loops
          </span>
        </div>

        <div className="stacked-bar" style={{ height: 10 }}>
          {SINK_CATEGORIES.map((cat) => {
            const v = sinkValueByCategory[cat.id] || 0;
            if (v <= 0 || totalFinalSinkValueHr <= 0) return null;
            return (
              <span
                key={cat.id}
                title={`${cat.label}: ${formatMoneyCents(v, { compact: true })}/h`}
                style={{
                  width: `${(v / totalFinalSinkValueHr) * 100}%`,
                  background: cat.color,
                  height: '100%',
                }}
              />
            );
          })}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 11 }}>
          {SINK_CATEGORIES.map((cat) => {
            const v = sinkValueByCategory[cat.id] || 0;
            if (v <= 0) return null;
            return (
              <span key={cat.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span style={{ width: 8, height: 8, borderRadius: 2, background: cat.color }} />
                <span style={{ color: 'var(--ink-300)' }}>{cat.label}:</span>
                <strong className="stat-num">{formatMoneyCents(v, { compact: true })}/h</strong>
              </span>
            );
          })}
        </div>
      </div>

      {/* Filter & Legend Bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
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
            value={industryFilter}
            onChange={(e) => setIndustryFilter(e.target.value)}
          >
            <option value="all">All Industries</option>
            {Object.entries(INDUSTRY_META).map(([id, m]) => (
              <option key={id} value={id}>
                {m.label}
              </option>
            ))}
          </select>
          <select
            className="select-field"
            style={{ width: 'auto' }}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
          >
            <option value="turnover">Sort: Market Value (₡/h)</option>
            <option value="levels">Sort: Building Levels Needed</option>
            <option value="delta_levels">Sort: Largest |Δ Levels|</option>
            <option value="price_impact">Sort: Largest |Δ Source Price %|</option>
            <option value="units">Sort: Total Units/h</option>
            <option value="sink_share">Sort: Final Sink Share %</option>
          </select>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 11 }}>
          {DEMAND_PARTS_META.map((p) => (
            <span key={p.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--ink-300)' }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: p.color }} />
              {p.label}
            </span>
          ))}
        </div>
      </div>

      {/* 150-Material Demand Decomposition Table */}
      <div className="panel-card" style={{ padding: 0, overflow: 'hidden' }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Material</th>
              <th style={{ textAlign: 'right' }}>Total Demand/h</th>
              <th style={{ textAlign: 'right' }}>Building Lvls</th>
              <th style={{ textAlign: 'right' }}>Δ Lvls</th>
              <th style={{ textAlign: 'right' }}>Sim. Price Impact</th>
              <th style={{ width: '31%' }}>Consumption Channel Breakdown</th>
            </tr>
          </thead>
          <tbody>
            {sortedRows.map((r) => {
              const d = r.now.demand;
              const tot = Math.max(1e-6, d.totalUnitsPerHour);
              const segments = [
                { id: 'recipe', color: '#06b6d4', label: 'Recipe Inputs', val: d.recipeIntermediateUnitsPerHour },
                { id: 'crew', color: '#a855f7', label: 'Crew Food', val: d.upkeepBreakdown.crew },
                { id: 'power', color: '#f59e0b', label: 'Power Fuel', val: d.upkeepBreakdown.power },
                { id: 'kits', color: '#ec4899', label: 'Kit Wear', val: d.upkeepBreakdown.kits },
                { id: 'haul', color: '#3b82f6', label: 'Haul Burn', val: d.upkeepBreakdown.haul },
                { id: 'sink', color: '#10b981', label: 'Final Sinks', val: d.finalSinkUnitsPerHour },
              ].filter((s) => s.val > 1e-5);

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
                      {r.isEdited && <span className="pill pill-ember">EDIT</span>}
                    </div>
                  </td>

                  <td className="stat-num" style={{ textAlign: 'right', fontWeight: 600 }}>
                    {formatRate(d.totalUnitsPerHour)}
                  </td>

                  <td className="stat-num" style={{ textAlign: 'right' }}>
                    {r.now.hasRecipe ? `${d.requiredLevels.toFixed(2)} (${r.now.buildingId})` : '—'}
                  </td>

                  <td
                    className="stat-num"
                    style={{
                      textAlign: 'right',
                      fontWeight: 600,
                      color:
                        Math.abs(r.deltas.demandLevels) < 0.02
                          ? 'var(--ink-400)'
                          : r.deltas.demandLevels > 0
                            ? '#38bdf8'
                            : '#fb923c',
                    }}
                  >
                    {Math.abs(r.deltas.demandLevels) < 0.02
                      ? '·'
                      : formatSignedRate(r.deltas.demandLevels, 'L')}
                  </td>

                  <td className="stat-num" style={{ textAlign: 'right' }}>
                    <div>
                      {formatMoneyCents(r.now.simMarketPriceCents, { decimals: 2 })}
                      {r.now.cappedAtHubAsk && (
                        <span className="pill pill-cyan" style={{ marginLeft: 4 }}>
                          HUB
                        </span>
                      )}
                      {r.now.cappedAt4xRef && (
                        <span className="pill pill-bad" style={{ marginLeft: 4 }}>
                          4×
                        </span>
                      )}
                    </div>
                    {Math.abs(r.deltas.simMarketPricePct) >= 0.002 ? (
                      <div
                        style={{
                          fontSize: 10,
                          fontWeight: 600,
                          color: r.deltas.simMarketPricePct > 0 ? '#fbbf24' : '#38bdf8',
                        }}
                      >
                        {formatPct(r.deltas.simMarketPricePct)} ({r.now.pressureRatio.toFixed(2)}× cap)
                      </div>
                    ) : (
                      <div style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                        {formatMoneyCents(d.turnoverCentsPerHour, { compact: true })}/h
                      </div>
                    )}
                  </td>

                  <td>
                    {d.totalUnitsPerHour > 1e-4 ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div className="stacked-bar" style={{ height: 8, flex: 1 }}>
                          {segments.map((s) => (
                            <span
                              key={s.id}
                              title={`${s.label}: ${formatRate(s.val)} (${Math.round((s.val / tot) * 100)}%)`}
                              style={{
                                width: `${(s.val / tot) * 100}%`,
                                background: s.color,
                                height: '100%',
                              }}
                            />
                          ))}
                        </div>
                        <span className="stat-num" style={{ fontSize: 10, color: 'var(--ink-400)', width: 82, textAlign: 'right' }}>
                          {Math.round((d.recipeIntermediateUnitsPerHour / tot) * 100)}% rec ·{' '}
                          {Math.round(((d.upkeepUnitsPerHour + d.finalSinkUnitsPerHour) / tot) * 100)}% sink
                        </span>
                      </div>
                    ) : (
                      <span style={{ fontSize: 11, color: 'var(--ink-400)' }}>0 demand</span>
                    )}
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
