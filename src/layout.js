/**
 * Graph Layout Engine for Ore & Orbit Production Chains.
 *
 * Provides two layout strategies:
 * 1. `swimlane`: Deterministic, instant Tier (X) × Industry (Y) swimlane matrix — ideal for viewing all 150 items.
 * 2. `elk`: Sugiyama layered left-to-right DAG layout via `elkjs` (using our cycle-broken forward edges so T1 -> T5 never loops backwards).
 */

import ELK from 'elkjs/lib/elk.bundled.js';

const elk = new ELK();

export const NODE_WIDTH = 236;
export const NODE_HEIGHT = 114;

const INDUSTRY_ORDER = [
  'extraction',
  'refining',
  'chemicals',
  'agriculture',
  'provisions',
  'fabrication',
  'science',
  'construction',
];

/**
 * Instant synchronous Tier × Industry structured layout.
 * Groups nodes into 5 Tier columns (left-to-right), ordered vertically by Industry swimlanes.
 */
export function computeSwimlanePositions(nodes) {
  const colGapX = 330;
  const subColGapX = 262;
  const rowGapY = 132;
  const bandGapY = 44;

  // Group by industry -> tier
  const byIndTier = new Map();
  for (const ind of INDUSTRY_ORDER) {
    byIndTier.set(ind, new Map([[1, []], [2, []], [3, []], [4, []], [5, []]]));
  }

  for (const n of nodes) {
    const ind = byIndTier.has(n.industry) ? n.industry : 'fabrication';
    const t = Math.min(5, Math.max(1, n.tier || 1));
    byIndTier.get(ind).get(t).push(n);
  }

  const positions = new Map();
  let currentBandY = 40;
  const maxSubCols = 2; // Up to 2 sub-columns per tier cell so bands stay compact vertically

  for (const ind of INDUSTRY_ORDER) {
    const tierMap = byIndTier.get(ind);
    let maxRowsInBand = 0;

    for (let t = 1; t <= 5; t++) {
      const list = tierMap.get(t) || [];
      list.sort((a, b) => (a.dagDepth - b.dagDepth) || a.name.localeCompare(b.name));
      const rowsNeeded = Math.ceil(list.length / maxSubCols);
      if (rowsNeeded > maxRowsInBand) maxRowsInBand = rowsNeeded;
    }

    if (maxRowsInBand === 0) continue;

    for (let t = 1; t <= 5; t++) {
      const list = tierMap.get(t) || [];
      const baseX = (t - 1) * (colGapX * maxSubCols - 40) + 40;
      list.forEach((node, idx) => {
        const subCol = idx % maxSubCols;
        const row = Math.floor(idx / maxSubCols);
        positions.set(node.id, {
          x: baseX + subCol * subColGapX,
          y: currentBandY + row * rowGapY,
        });
      });
    }

    currentBandY += maxRowsInBand * rowGapY + bandGapY;
  }

  return positions;
}

/**
 * Asynchronous ELK layered layout on forward (non-feedback) edges.
 */
export async function computeElkPositions(nodes, edges) {
  if (nodes.length === 0) return new Map();

  const nodeIds = new Set(nodes.map((n) => n.id));
  const forwardEdges = edges.filter(
    (e) => !e.isFeedback && nodeIds.has(e.source) && nodeIds.has(e.target) && e.source !== e.target
  );

  const elkGraph = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.layered.spacing.nodeNodeBetweenLayers': '95',
      'elk.spacing.nodeNode': '28',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
      'elk.partitioning.activate': 'true',
    },
    children: nodes.map((n) => ({
      id: n.id,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      layoutOptions: {
        // Partition by tier so T1..T5 stay aligned left-to-right while allowing multi-hop sub-layers!
        'elk.partitioning.partition': String((n.tier || 1) * 10 + Math.min(9, n.dagDepth || 0)),
      },
    })),
    edges: forwardEdges.map((e) => ({
      id: e.id,
      sources: [e.source],
      targets: [e.target],
    })),
  };

  try {
    const laidOut = await elk.layout(elkGraph);
    const positions = new Map();
    for (const child of laidOut.children || []) {
      positions.set(child.id, { x: child.x || 0, y: child.y || 0 });
    }
    return positions;
  } catch {
    return computeSwimlanePositions(nodes);
  }
}
