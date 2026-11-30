import React, { useEffect, useMemo, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  MarkerType,
  useReactFlow,
  ReactFlowProvider,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { GitBranch, Layers, RefreshCw, Search, Sparkles } from 'lucide-react';

import { MaterialNode } from './MaterialNode.jsx';
import { computeSwimlanePositions, computeElkPositions } from '../layout.js';
import { getLineageCone } from '../engine/graph.js';
import { INDUSTRY_META, formatMoneyCents, formatRate } from '../format.js';

const nodeTypes = { material: MaterialNode };

function InnerGraphCanvas({
  comparison,
  costMode,
  selectedId,
  onSelectId,
  showUpkeepEdges,
  onToggleUpkeepEdges,
}) {
  const { fitView, setCenter } = useReactFlow();

  const [coneMode, setConeMode] = useState('all'); // 'all' | 'selected_both' | 'selected_up' | 'selected_down' | 'blast_radius' | 'sinks_only'
  const [layoutMode, setLayoutMode] = useState('swimlane'); // 'swimlane' | 'elk'
  const [industryFilter, setIndustryFilter] = useState('all');
  const [tierFilter, setTierFilter] = useState('all');
  const [showFeedbackEdges, setShowFeedbackEdges] = useState(true);
  const [edgeMetric, setEdgeMetric] = useState('value'); // 'value' | 'units' | 'delta'
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedCycleIdx, setHighlightedCycleIdx] = useState(null);
  const [positions, setPositions] = useState(() => new Map());
  const [layoutBusy, setLayoutBusy] = useState(false);

  const graph = comparison.proposed.graph;

  // Automatically switch to ELK layered layout when focusing a lineage cone, or swimlane for all 150 nodes
  const handleConeChange = (nextCone) => {
    setConeMode(nextCone);
    if (nextCone !== 'all' && layoutMode === 'swimlane') {
      setLayoutMode('elk');
    } else if (nextCone === 'all' && layoutMode === 'elk') {
      setLayoutMode('swimlane');
    }
  };

  const highlightedCycleSet = useMemo(() => {
    if (highlightedCycleIdx === null) return null;
    const cyc = graph.feedbackCycles[highlightedCycleIdx];
    if (!cyc) return null;
    const nodes = new Set(cyc);
    const pairs = new Set();
    for (let i = 0; i < cyc.length - 1; i++) {
      pairs.add(`${cyc[i]}->${cyc[i + 1]}`);
    }
    return { nodes, pairs };
  }, [graph.feedbackCycles, highlightedCycleIdx]);

  // Determine visible/focused nodes & edges
  const { visibleNodes, visibleEdges, coneNodeIds } = useMemo(() => {
    let cone = null;
    if (coneMode === 'selected_both' && selectedId) {
      cone = getLineageCone(graph, selectedId, {
        direction: 'both',
        includeFeedback: showFeedbackEdges,
        includeUpkeep: showUpkeepEdges,
      });
    } else if (coneMode === 'selected_up' && selectedId) {
      cone = getLineageCone(graph, selectedId, {
        direction: 'upstream',
        includeFeedback: showFeedbackEdges,
        includeUpkeep: showUpkeepEdges,
      });
    } else if (coneMode === 'selected_down' && selectedId) {
      cone = getLineageCone(graph, selectedId, {
        direction: 'downstream',
        includeFeedback: showFeedbackEdges,
        includeUpkeep: showUpkeepEdges,
      });
    } else if (coneMode === 'blast_radius' && comparison.editedMaterialIds.size > 0) {
      cone = getLineageCone(graph, [...comparison.editedMaterialIds], {
        direction: 'both',
        maxHops: 4,
        includeFeedback: showFeedbackEdges,
        includeUpkeep: showUpkeepEdges,
      });
    }

    const q = searchQuery.trim().toLowerCase();
    const filteredNodes = graph.nodes.filter((n) => {
      if (cone && !cone.nodeIds.has(n.id)) return false;
      if (coneMode === 'sinks_only' && !n.isTerminalSinkItem && n.sinkTags.length === 0) {
        return false;
      }
      if (industryFilter !== 'all' && n.industry !== industryFilter) return false;
      if (tierFilter !== 'all' && n.tier !== Number(tierFilter)) return false;
      if (q && !n.name.toLowerCase().includes(q) && !n.id.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    const nodeSet = new Set(filteredNodes.map((n) => n.id));
    const filteredEdges = graph.edges.filter((e) => {
      if (!nodeSet.has(e.source) || !nodeSet.has(e.target)) return false;
      if (!showFeedbackEdges && e.isFeedback) return false;
      if (!showUpkeepEdges && e.kind === 'upkeep') return false;
      return true;
    });

    // When a node is selected in 'all' mode, softly highlight its 1-hop / lineage neighbors without hiding others
    let highlightConeIds = null;
    if (coneMode === 'all' && selectedId && nodeSet.has(selectedId)) {
      highlightConeIds = getLineageCone(graph, selectedId, {
        direction: 'both',
        includeFeedback: showFeedbackEdges,
        includeUpkeep: showUpkeepEdges,
      }).nodeIds;
    }

    return {
      visibleNodes: filteredNodes,
      visibleEdges: filteredEdges,
      coneNodeIds: highlightConeIds,
    };
  }, [
    graph,
    coneMode,
    selectedId,
    comparison.editedMaterialIds,
    industryFilter,
    tierFilter,
    showFeedbackEdges,
    showUpkeepEdges,
    searchQuery,
  ]);

  // Compute node positions whenever visible node/edge topology or layoutMode changes
  const topologyKey = useMemo(
    () =>
      `${layoutMode}|${visibleNodes.map((n) => n.id).join(',')}|${visibleEdges.length}`,
    [layoutMode, visibleNodes, visibleEdges.length]
  );

  useEffect(() => {
    let cancelled = false;
    if (layoutMode === 'swimlane') {
      const pos = computeSwimlanePositions(visibleNodes);
      setPositions(pos);
      requestAnimationFrame(() => {
        if (!cancelled) fitView({ padding: 0.12, duration: 220 });
      });
      return () => {
        cancelled = true;
      };
    }

    setLayoutBusy(true);
    computeElkPositions(visibleNodes, visibleEdges)
      .then((pos) => {
        if (cancelled) return;
        setPositions(pos);
        requestAnimationFrame(() => {
          if (!cancelled) fitView({ padding: 0.15, duration: 260 });
        });
      })
      .finally(() => {
        if (!cancelled) setLayoutBusy(false);
      });

    return () => {
      cancelled = true;
    };
  }, [topologyKey, fitView]);

  // Build ReactFlow nodes & edges
  const rfNodes = useMemo(() => {
    return visibleNodes.map((n) => {
      const row = comparison.rowsById.get(n.id);
      const pos = positions.get(n.id) || { x: (n.tier - 1) * 320, y: 0 };
      const inCycle = highlightedCycleSet ? highlightedCycleSet.nodes.has(n.id) : false;
      const dimmed = highlightedCycleSet
        ? !inCycle
        : coneNodeIds
          ? !coneNodeIds.has(n.id)
          : false;

      return {
        id: n.id,
        type: 'material',
        position: pos,
        data: {
          row,
          costMode,
          isSelected: n.id === selectedId,
          isDimmed: dimmed,
          inHighlightedCycle: inCycle,
        },
      };
    });
  }, [visibleNodes, comparison.rowsById, positions, costMode, selectedId, coneNodeIds, highlightedCycleSet]);

  const rfEdges = useMemo(() => {
    const maxVal = Math.max(
      1,
      ...visibleEdges.map((e) =>
        edgeMetric === 'units'
          ? e.economyUnitsPerHour || 0
          : edgeMetric === 'delta'
            ? Math.abs(e.deltaUnitsPerHour || 0)
            : e.economyCentsPerHour || 0
      )
    );

    return visibleEdges.map((e) => {
      const inCycle = highlightedCycleSet
        ? highlightedCycleSet.pairs.has(`${e.source}->${e.target}`)
        : false;
      const connectedToSelected = selectedId && (e.source === selectedId || e.target === selectedId);
      const inFocus = highlightedCycleSet
        ? inCycle
        : coneNodeIds
          ? coneNodeIds.has(e.source) && coneNodeIds.has(e.target)
          : true;

      const metricVal =
        edgeMetric === 'units'
          ? e.economyUnitsPerHour || 0
          : edgeMetric === 'delta'
            ? Math.abs(e.deltaUnitsPerHour || 0)
            : e.economyCentsPerHour || 0;

      const normWidth = 1.2 + Math.min(4.2, Math.sqrt(metricVal / maxVal) * 4.2);
      const hasFlowDelta = Math.abs(e.deltaUnitsPerHour || 0) > 0.05;

      let stroke = 'rgba(148, 163, 184, 0.34)';
      if (inCycle) stroke = '#c084fc';
      else if (e.isNewEdge) stroke = '#f59e0b';
      else if (hasFlowDelta) stroke = e.deltaUnitsPerHour > 0 ? '#38bdf8' : '#fb7185';
      else if (e.isFeedback) stroke = '#f59e0b';
      else if (e.kind === 'upkeep') stroke = '#a855f7';
      else if (connectedToSelected) stroke = '#38bdf8';

      const showLabel =
        connectedToSelected ||
        inCycle ||
        visibleNodes.length <= 28;

      let label;
      if (showLabel) {
        if (e.kind === 'upkeep') {
          label = `${e.upkeepSubkind}: ${formatRate(e.unitsPerLevelHour)}`;
        } else if (edgeMetric === 'value') {
          label = `${e.qtyPerRun}× (${formatMoneyCents(e.economyCentsPerHour, { compact: true })}/h)`;
        } else {
          label = `${e.qtyPerRun}× (${formatRate(e.economyUnitsPerHour)})`;
        }
      }

      return {
        id: e.id,
        source: e.source,
        target: e.target,
        animated: Boolean(inCycle || hasFlowDelta || e.isFeedback),
        label,
        labelStyle: { fill: '#e2e8f0', fontSize: 9, fontWeight: 600 },
        labelBgStyle: { fill: 'rgba(11, 17, 32, 0.88)', fillOpacity: 0.9 },
        labelBgPadding: [4, 2],
        labelBgBorderRadius: 4,
        style: {
          stroke,
          strokeWidth: connectedToSelected || inCycle ? Math.max(2.4, normWidth) : normWidth,
          strokeDasharray: e.isFeedback ? '6 4' : e.kind === 'upkeep' ? '3 3' : undefined,
          opacity: inFocus ? 0.92 : 0.1,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: stroke,
          width: 14,
          height: 14,
        },
      };
    });
  }, [visibleEdges, visibleNodes.length, edgeMetric, selectedId, coneNodeIds, highlightedCycleSet]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%' }}>
      {/* Graph Controls Toolbar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 8,
          padding: '7px 12px',
          background: 'var(--bg-900)',
          borderBottom: '1px solid var(--border-subtle)',
          fontSize: 12,
        }}
      >
        <div style={{ position: 'relative', width: 165 }}>
          <Search
            size={13}
            style={{
              position: 'absolute',
              left: 8,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--ink-400)',
            }}
          />
          <input
            className="input-field"
            style={{ paddingLeft: 26, height: 28 }}
            placeholder="Filter nodes..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <select
          className="select-field"
          style={{ width: 'auto', height: 28 }}
          value={coneMode}
          onChange={(e) => handleConeChange(e.target.value)}
          title="Subgraph Focus Mode"
        >
          <option value="all">View: All Chains (150)</option>
          <option value="selected_both" disabled={!selectedId}>
            Focus: Selected Lineage (Up + Down)
          </option>
          <option value="selected_up" disabled={!selectedId}>
            Focus: Upstream Recipe Tree
          </option>
          <option value="selected_down" disabled={!selectedId}>
            Focus: Downstream Consumers
          </option>
          <option value="blast_radius" disabled={comparison.editedMaterialIds.size === 0}>
            Focus: Edited Blast Radius
          </option>
          <option value="sinks_only">Filter: Consumption Sink Items</option>
        </select>

        <select
          className="select-field"
          style={{ width: 'auto', height: 28 }}
          value={industryFilter}
          onChange={(e) => setIndustryFilter(e.target.value)}
        >
          <option value="all">All Industries</option>
          {Object.entries(INDUSTRY_META).map(([id, meta]) => (
            <option key={id} value={id}>
              {meta.label}
            </option>
          ))}
        </select>

        <select
          className="select-field"
          style={{ width: 'auto', height: 28 }}
          value={tierFilter}
          onChange={(e) => setTierFilter(e.target.value)}
        >
          <option value="all">All Tiers</option>
          {[1, 2, 3, 4, 5].map((t) => (
            <option key={t} value={t}>
              Tier {t}
            </option>
          ))}
        </select>

        <div className="seg-group">
          <button
            type="button"
            className={`seg-btn ${layoutMode === 'swimlane' ? 'active' : ''}`}
            onClick={() => setLayoutMode('swimlane')}
            title="Structured Tier × Industry swimlane grid"
          >
            <Layers size={12} /> Swimlane
          </button>
          <button
            type="button"
            className={`seg-btn ${layoutMode === 'elk' ? 'active' : ''}`}
            onClick={() => setLayoutMode('elk')}
            title="ELK Sugiyama layered flow layout"
          >
            <GitBranch size={12} /> {layoutBusy ? 'Layout...' : 'ELK Flow'}
          </button>
        </div>

        <select
          className="select-field"
          style={{ width: 'auto', height: 28 }}
          value={edgeMetric}
          onChange={(e) => setEdgeMetric(e.target.value)}
          title="Edge thickness encoding"
        >
          <option value="value">Edges: ₡ Flow/h</option>
          <option value="units">Edges: Units/h</option>
          <option value="delta">Edges: Δ Demand</option>
        </select>

        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            fontSize: 11,
            color: 'var(--ink-300)',
            cursor: 'pointer',
          }}
          title="Show dashed feedback loop back-edges (e.g. drill_bits -> iron_ore, algae <-> fertiliser)"
        >
          <input
            type="checkbox"
            checked={showFeedbackEdges}
            onChange={(e) => setShowFeedbackEdges(e.target.checked)}
          />
          Loops ({graph.feedbackCycles.length})
        </label>

        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            fontSize: 11,
            color: 'var(--ink-300)',
            cursor: 'pointer',
          }}
          title="Overlay crew food, power fuel, kit wear, and ship haul edges directly on the graph"
        >
          <input
            type="checkbox"
            checked={showUpkeepEdges}
            onChange={(e) => onToggleUpkeepEdges(e.target.checked)}
          />
          Upkeep Edges
        </label>
      </div>

      {/* Feedback Cycles Quick-Highlight Strip */}
      {showFeedbackEdges && graph.feedbackCycles.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '5px 12px',
            background: 'rgba(15, 23, 42, 0.85)',
            borderBottom: '1px solid var(--border-subtle)',
            overflowX: 'auto',
            fontSize: 11,
          }}
        >
          <span style={{ color: '#c084fc', fontWeight: 600, flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <RefreshCw size={11} /> Feedback Loops:
          </span>
          {highlightedCycleIdx !== null && (
            <button
              type="button"
              className="btn"
              style={{ padding: '2px 7px', fontSize: 10 }}
              onClick={() => setHighlightedCycleIdx(null)}
            >
              Clear
            </button>
          )}
          {graph.feedbackCycles.slice(0, 10).map((cyc, idx) => {
            const active = highlightedCycleIdx === idx;
            const shortLabel = `${cyc[0]} ↻ ${cyc[cyc.length - 2]} (${cyc.length - 1} hops)`;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  const next = active ? null : idx;
                  setHighlightedCycleIdx(next);
                  if (next !== null) {
                    onSelectId(cyc[0]);
                    const p = positions.get(cyc[0]);
                    if (p) setCenter(p.x + 120, p.y + 60, { zoom: 0.9, duration: 300 });
                  }
                }}
                style={{
                  padding: '2px 8px',
                  borderRadius: 999,
                  fontSize: 10,
                  border: active ? '1px solid #c084fc' : '1px solid var(--border-subtle)',
                  background: active ? 'rgba(192, 132, 252, 0.22)' : 'var(--bg-850)',
                  color: active ? '#f3e8ff' : 'var(--ink-300)',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
                title={cyc.join(' → ')}
              >
                {shortLabel}
              </button>
            );
          })}
        </div>
      )}

      {/* Main Interactive Graph Canvas */}
      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        <ReactFlow
          nodes={rfNodes}
          edges={rfEdges}
          nodeTypes={nodeTypes}
          onNodeClick={(_evt, node) => onSelectId(node.id)}
          onPaneClick={() => {
            if (highlightedCycleIdx !== null) setHighlightedCycleIdx(null);
          }}
          minZoom={0.12}
          maxZoom={1.8}
          fitView
          proOptions={{ hideAttribution: true }}
        >
          <Background color="rgba(148, 163, 184, 0.12)" gap={24} size={1} />
          <Controls />
          <MiniMap
            pannable
            zoomable
            nodeColor={(n) => {
              const r = n.data?.row;
              if (!r) return '#475569';
              if (r.isEdited) return '#f59e0b';
              return INDUSTRY_META[r.industry]?.color || '#64748b';
            }}
          />
        </ReactFlow>

        {/* Bottom-left Legend Overlay */}
        <div
          style={{
            position: 'absolute',
            left: 54,
            bottom: 12,
            background: 'rgba(11, 17, 32, 0.9)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 7,
            padding: '5px 10px',
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
            fontSize: 10,
            color: 'var(--ink-300)',
            pointerEvents: 'none',
          }}
        >
          <span>
            Showing <strong style={{ color: 'var(--ink-100)' }}>{visibleNodes.length}</strong> nodes ·{' '}
            <strong style={{ color: 'var(--ink-100)' }}>{visibleEdges.length}</strong> edges
          </span>
          <span style={{ color: '#38bdf8' }}>── Forward Recipe</span>
          <span style={{ color: '#f59e0b' }}>- - Feedback Loop</span>
          {showUpkeepEdges && <span style={{ color: '#a855f7' }}>··· Upkeep Sink Loop</span>}
        </div>
      </div>
    </div>
  );
}

export function GraphCanvas(props) {
  return (
    <ReactFlowProvider>
      <InnerGraphCanvas {...props} />
    </ReactFlowProvider>
  );
}
