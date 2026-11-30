import React from 'react';
import { AlertTriangle, ArrowRight, Crosshair, Pin, TrendingUp, Wrench } from 'lucide-react';

import {
  INDUSTRY_META,
  COST_PARTS_META,
  SINK_TAG_LABELS,
  formatMoneyCents,
  formatSignedMoneyCents,
  formatPct,
  formatRate,
  formatSignedRate,
} from '../format.js';

export function InspectorPanel({
  comparison,
  costMode,
  selectedId,
  onSelectId,
  onQuickEditMaterial,
  customDemand,
  onSetCustomDemand,
}) {
  const selectedRow = selectedId ? comparison.rowsById.get(selectedId) : null;
  const graph = comparison.proposed.graph;

  const incomingEdges = selectedRow
    ? graph.edges.filter((e) => e.target === selectedRow.id && e.kind === 'recipe')
    : [];
  const outgoingEdges = selectedRow
    ? graph.edges.filter((e) => e.source === selectedRow.id && e.kind === 'recipe')
    : [];

  return (
    <aside className="side-rail right">
      <div className="rail-scroll">
        {/* Selected Material Deep Dive */}
        {selectedRow ? (
          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 6 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      color: INDUSTRY_META[selectedRow.industry]?.color || '#94a3b8',
                    }}
                  >
                    T{selectedRow.tier} · {INDUSTRY_META[selectedRow.industry]?.label}
                  </span>
                  {selectedRow.isEdited && <span className="pill pill-ember">EDITED</span>}
                </div>
                <h2 style={{ margin: '2px 0 0 0', fontSize: 15, fontWeight: 700 }}>
                  {selectedRow.name}
                </h2>
              </div>

              {selectedRow.now.hasRecipe && (
                <button
                  type="button"
                  className="btn btn-ember"
                  style={{ padding: '4px 8px', fontSize: 11 }}
                  onClick={() => onQuickEditMaterial(selectedRow.id)}
                >
                  <Wrench size={11} /> Edit
                </button>
              )}
            </div>

            {/* Sink Tags & Planetary Locks */}
            {(selectedRow.node?.sinkTags?.length > 0 || selectedRow.node?.planetNeeds || selectedRow.node?.deposit) && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {selectedRow.node?.deposit && (
                  <span className="pill pill-cyan">Deposit: {selectedRow.node.deposit}</span>
                )}
                {selectedRow.node?.planetNeeds &&
                  Object.entries(selectedRow.node.planetNeeds).map(([k, v]) => (
                    <span key={k} className="pill pill-cyan">
                      {k}: {v}
                    </span>
                  ))}
                {selectedRow.node?.sinkTags?.map((t) => (
                  <span key={t} className="pill">
                    {SINK_TAG_LABELS[t] || t}
                  </span>
                ))}
              </div>
            )}

            {/* Base Market Price vs Scarcity Market Price vs Fair Eq Cost */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 8,
                background: 'var(--bg-950)',
                padding: '7px 9px',
                borderRadius: 6,
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div>
                <div style={{ fontSize: 10, color: 'var(--ink-400)' }}>Sim. Market Price</div>
                <div className="stat-num" style={{ fontSize: 13, fontWeight: 700 }}>
                  {formatMoneyCents(selectedRow.now.simMarketPriceCents, { decimals: 2 })}
                </div>
                {Math.abs(selectedRow.deltas.simMarketPricePct) >= 0.002 ? (
                  <div
                    className="stat-num"
                    style={{
                      fontSize: 10,
                      fontWeight: 600,
                      color: selectedRow.deltas.simMarketPricePct > 0 ? '#fbbf24' : '#38bdf8',
                    }}
                  >
                    {formatPct(selectedRow.deltas.simMarketPricePct)} (was{' '}
                    {formatMoneyCents(selectedRow.now.unitPriceCents, { decimals: 2 })})
                  </div>
                ) : (
                  <div style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                    Bounds: {formatMoneyCents(selectedRow.now.minPriceCents, { decimals: 2 })}–
                    {formatMoneyCents(selectedRow.now.maxPriceCents, { decimals: 2 })}
                  </div>
                )}
                {selectedRow.now.cappedAtHubAsk && (
                  <span className="pill pill-cyan" style={{ marginTop: 2 }}>
                    Capped at T1 Hub Ask
                  </span>
                )}
                {selectedRow.now.cappedAt4xRef && (
                  <span className="pill pill-bad" style={{ marginTop: 2 }}>
                    Capped at 4× Max
                  </span>
                )}
              </div>

              <div>
                <div style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                  Long-Run Eq. Cost
                </div>
                <div className="stat-num" style={{ fontSize: 13, fontWeight: 700 }}>
                  {formatMoneyCents(selectedRow.now.equilibriumPriceCents, { decimals: 2 })}
                </div>
                <div className="stat-num" style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                  Cap. Pressure: {selectedRow.now.pressureRatio.toFixed(2)}× · {selectedRow.massKg} kg
                </div>
                {Math.abs(selectedRow.deltas.eqPricePct) >= 0.002 && (
                  <div
                    className="stat-num"
                    style={{
                      fontSize: 10,
                      fontWeight: 600,
                      color: selectedRow.deltas.eqPricePct > 0 ? 'var(--bad)' : 'var(--good)',
                    }}
                  >
                    Eq {formatPct(selectedRow.deltas.eqPricePct)}
                  </div>
                )}
              </div>
            </div>

            {/* Building Level Unit Economics */}
            {selectedRow.now.hasRecipe && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--ink-300)' }}>
                  <span>Building · Batch</span>
                  <span className="stat-num" style={{ color: 'var(--ink-100)', fontWeight: 600 }}>
                    {selectedRow.now.buildingId} · {selectedRow.node.recipe.qty} / {selectedRow.node.recipe.minutes}m (
                    {formatRate(selectedRow.now.outputPerHour)})
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--ink-300)' }}>
                  <span>Sales (after 2% fee)</span>
                  <span className="stat-num">{formatMoneyCents(selectedRow.now.salesCentsPerHour)}/h</span>
                </div>

                {COST_PARTS_META.map((p) => {
                  const val = selectedRow.now.partsCentsPerHour[p.id] || 0;
                  return (
                    <div
                      key={p.id}
                      style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--ink-300)' }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <span
                          style={{ width: 7, height: 7, borderRadius: 2, background: p.color }}
                        />
                        {p.label}
                      </span>
                      <span className="stat-num">−{formatMoneyCents(val)}/h</span>
                    </div>
                  );
                })}

                <div
                  style={{
                    borderTop: '1px solid var(--border-subtle)',
                    paddingTop: 5,
                    marginTop: 2,
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontWeight: 600,
                  }}
                >
                  <span>Sticky (Day-0) $/h</span>
                  <span
                    className="stat-num"
                    style={{
                      color: selectedRow.now.netCentsPerHour < 0 ? 'var(--bad)' : 'var(--ink-200)',
                    }}
                  >
                    {formatMoneyCents(selectedRow.now.netCentsPerHour)}/h
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                  <span>Market Scarcity $/h</span>
                  <span
                    className="stat-num"
                    style={{
                      color:
                        selectedRow.now.scarcityNetCentsPerHour < 0 ? 'var(--bad)' : 'var(--good)',
                    }}
                  >
                    {formatMoneyCents(selectedRow.now.scarcityNetCentsPerHour)}/h
                    {Math.abs(selectedRow.deltas.scarcityNetCentsPerHour) >= 50 && (
                      <span
                        style={{
                          marginLeft: 4,
                          color:
                            selectedRow.deltas.scarcityNetCentsPerHour > 0
                              ? 'var(--good)'
                              : 'var(--bad)',
                        }}
                      >
                        ({formatSignedMoneyCents(selectedRow.deltas.scarcityNetCentsPerHour)})
                      </span>
                    )}
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                  <span>Long-Run Eq. $/h</span>
                  <span
                    className="stat-num"
                    style={{
                      color: selectedRow.now.rippleNetCentsPerHour < 0 ? 'var(--bad)' : 'var(--ink-200)',
                    }}
                  >
                    {formatMoneyCents(selectedRow.now.rippleNetCentsPerHour)}/h
                    {Math.abs(selectedRow.deltas.rippleNetCentsPerHour) >= 50 && (
                      <span
                        style={{
                          marginLeft: 4,
                          color:
                            selectedRow.deltas.rippleNetCentsPerHour > 0
                              ? 'var(--good)'
                              : 'var(--bad)',
                        }}
                      >
                        ({formatSignedMoneyCents(selectedRow.deltas.rippleNetCentsPerHour)})
                      </span>
                    )}
                  </span>
                </div>
              </div>
            )}

            {/* Demand Decomposition & Pin Override */}
            <div
              style={{
                borderTop: '1px solid var(--border-subtle)',
                paddingTop: 7,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                fontSize: 11,
              }}
            >
              <div className="section-title" style={{ marginBottom: 2 }}>
                <span>Simulated Consumption</span>
                <span className="stat-num" style={{ color: 'var(--accent)' }}>
                  {formatRate(selectedRow.now.demand.totalUnitsPerHour)} (
                  {selectedRow.now.demand.requiredLevels.toFixed(1)} lvls)
                </span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--ink-300)' }}>
                <span>Used by Downstream Recipes</span>
                <span className="stat-num">
                  {formatRate(selectedRow.now.demand.recipeIntermediateUnitsPerHour)}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--ink-300)' }}>
                <span>Upkeep Loops (Crew/Power/Kits/Haul)</span>
                <span className="stat-num">
                  {formatRate(selectedRow.now.demand.upkeepUnitsPerHour)}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--ink-300)' }}>
                <span>Final Economy Sinks</span>
                <span className="stat-num">
                  {formatRate(selectedRow.now.demand.finalSinkUnitsPerHour)}
                </span>
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  marginTop: 4,
                  fontSize: 11,
                  color: 'var(--ink-200)',
                }}
                title="Add extra manual final sink demand (units/hour) to simulate a contract, guild build, or demand spike"
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Pin size={11} color="#eab308" /> Pin Extra Sink (/h):
                </span>
                <input
                  type="number"
                  min="0"
                  step="5"
                  className="input-field stat-num"
                  style={{ width: 82, textAlign: 'right' }}
                  value={customDemand?.[selectedRow.id] ?? 0}
                  onChange={(e) =>
                    onSetCustomDemand(selectedRow.id, Math.max(0, Number(e.target.value) || 0))
                  }
                />
              </label>
            </div>

            {/* Direct Upstream & Downstream Links */}
            {(incomingEdges.length > 0 || outgoingEdges.length > 0) && (
              <div
                style={{
                  borderTop: '1px solid var(--border-subtle)',
                  paddingTop: 7,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                  fontSize: 11,
                }}
              >
                {incomingEdges.length > 0 && (
                  <div>
                    <div style={{ fontSize: 10, color: 'var(--ink-400)', marginBottom: 3 }}>
                      INPUTS (MIX RATIO PROD:CONS)
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {incomingEdges.map((e) => (
                        <button
                          key={e.id}
                          type="button"
                          className="btn"
                          style={{ padding: '2px 6px', fontSize: 10 }}
                          onClick={() => onSelectId(e.source)}
                        >
                          {e.source} ×{e.qtyPerRun}{' '}
                          <span style={{ color: e.mixFit?.awkward ? '#f59e0b' : 'var(--ink-400)' }}>
                            [{e.mixFit?.ratioLabel}]
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {outgoingEdges.length > 0 && (
                  <div>
                    <div style={{ fontSize: 10, color: 'var(--ink-400)', marginBottom: 3 }}>
                      DIRECT RECIPE CONSUMERS ({outgoingEdges.length})
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {outgoingEdges.map((e) => (
                        <button
                          key={e.id}
                          type="button"
                          className="btn"
                          style={{ padding: '2px 6px', fontSize: 10 }}
                          onClick={() => onSelectId(e.target)}
                        >
                          <ArrowRight size={9} /> {e.target}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="panel-card" style={{ fontSize: 12, color: 'var(--ink-400)' }}>
            <Crosshair size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            Select any material node or table row to inspect its recipe stoichiometry, upkeep
            footprint, equilibrium cost, and consumption sinks.
          </div>
        )}

        {/* Solver Health Warning if Feedback Loop Explodes */}
        {!comparison.proposed.solverHealth.demandOk && (
          <div
            className="panel-card"
            style={{
              borderColor: 'var(--bad)',
              background: 'rgba(244, 63, 94, 0.12)',
              fontSize: 11,
              color: '#fecdd3',
            }}
          >
            <strong>Unproductive Feedback Loop Detected:</strong>{' '}
            {comparison.proposed.solverHealth.reason}
          </div>
        )}

        {/* Blast Radius: Top Impacted Materials */}
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h3 className="section-title" style={{ marginBottom: 0 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <TrendingUp size={12} color="#38bdf8" /> Change Blast Radius ({comparison.affectedRows.length})
            </span>
          </h3>

          {comparison.affectedRows.length === 0 ? (
            <div style={{ fontSize: 11, color: 'var(--ink-400)' }}>
              No active recipe or sink deltas yet. Edit a recipe or load a scenario on the left to
              measure downstream cost &amp; profitability ripples.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 280, overflowY: 'auto' }}>
              {comparison.affectedRows.slice(0, 35).map((r) => {
                const netDelta =
                  costMode === 'scarcity'
                    ? r.deltas.scarcityNetCentsPerHour
                    : costMode === 'ripple'
                      ? r.deltas.rippleNetCentsPerHour
                      : r.deltas.stickyNetCentsPerHour;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onSelectId(r.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      padding: '5px 7px',
                      borderRadius: 6,
                      border: '1px solid var(--border-subtle)',
                      background: r.id === selectedId ? 'var(--bg-800)' : 'var(--bg-950)',
                      cursor: 'pointer',
                      fontSize: 11,
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {r.name}{' '}
                        {r.isEdited ? (
                          <span className="pill pill-ember">edit</span>
                        ) : r.hopDistance !== null ? (
                          <span className="pill">+{r.hopDistance}h</span>
                        ) : null}
                      </div>
                      <div className="stat-num" style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                        Mkt {formatPct(r.deltas.simMarketPricePct)} · Lvls{' '}
                        {formatSignedRate(r.deltas.demandLevels, 'L')}
                      </div>
                    </div>

                    <div
                      className="stat-num"
                      style={{
                        fontWeight: 700,
                        fontSize: 11,
                        color:
                          Math.abs(netDelta) < 50
                            ? 'var(--ink-400)'
                            : netDelta > 0
                              ? 'var(--good)'
                              : 'var(--bad)',
                      }}
                    >
                      {formatSignedMoneyCents(Math.round(netDelta / 100) * 100)}/h
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Balance Lints & Structural Diagnostics */}
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h3 className="section-title" style={{ marginBottom: 0 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <AlertTriangle size={12} color="#f59e0b" /> Balance Diagnostics ({comparison.lints.length})
            </span>
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 210, overflowY: 'auto' }}>
            {comparison.lints.slice(0, 25).map((lint, i) => (
              <button
                key={`${lint.materialId}-${lint.kind}-${i}`}
                type="button"
                onClick={() => onSelectId(lint.materialId)}
                style={{
                  textAlign: 'left',
                  padding: '5px 7px',
                  borderRadius: 6,
                  background: 'var(--bg-950)',
                  border: '1px solid var(--border-subtle)',
                  cursor: 'pointer',
                  fontSize: 11,
                }}
              >
                <div
                  style={{
                    fontWeight: 600,
                    color:
                      lint.severity === 'error'
                        ? 'var(--bad)'
                        : lint.severity === 'warn'
                          ? '#fbbf24'
                          : '#38bdf8',
                  }}
                >
                  {lint.title}
                </div>
                <div style={{ fontSize: 10, color: 'var(--ink-400)', marginTop: 1 }}>
                  {lint.detail}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}
