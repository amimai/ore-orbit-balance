/**
 * Production Chain Graph Builder, Cycle / SCC Analyzer, and Lineage Cone Extractor.
 */

import { computeRecipeUpkeepPerLevelHour, catalogMaterialSinkTags } from './sinks.js';

function gcd(a, b) {
  let x = Math.round(Math.abs(a));
  let y = Math.round(Math.abs(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

/**
 * Measure how cleanly 1 building level of producer fits into 1 building level of consumer.
 * Returns { exactLevelsOfProducerPerConsumer, smallIntegerRatio: [prodLvls, consLvls], awkward: boolean }
 */
export function computeMixBatchErgonomics(prodOutPerHr, consInPerHr) {
  if (!prodOutPerHr || !consInPerHr || prodOutPerHr <= 0 || consInPerHr <= 0) {
    return { exactRatio: 0, ratioLabel: '—', lcmComplexity: 1, awkward: false };
  }
  const exactRatio = consInPerHr / prodOutPerHr;
  // Scale by 60 to turn hourly rates (qty * 60 / minutes) into integers when minutes divides 3600
  const scaledCons = Math.round(consInPerHr * 60);
  const scaledProd = Math.round(prodOutPerHr * 60);
  const g = gcd(scaledCons, scaledProd);
  const pLvls = scaledCons / g;
  const cLvls = scaledProd / g;
  const complexity = Math.max(pLvls, cLvls);
  return {
    exactRatio,
    prodLevels: pLvls,
    consLevels: cLvls,
    ratioLabel: `${pLvls}:${cLvls}`,
    lcmComplexity: complexity,
    awkward: complexity > 12,
  };
}

/**
 * Tarjan's Strongly Connected Components algorithm.
 * Returns array of SCC arrays (each containing node IDs).
 */
export function findStronglyConnectedComponents(nodeIds, edges) {
  const adj = new Map(nodeIds.map((id) => [id, []]));
  for (const e of edges) {
    if (adj.has(e.source) && adj.has(e.target)) {
      adj.get(e.source).push(e.target);
    }
  }

  let index = 0;
  const indices = new Map();
  const lowlink = new Map();
  const onStack = new Set();
  const stack = [];
  const sccs = [];

  function strongConnect(v) {
    indices.set(v, index);
    lowlink.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);

    for (const w of adj.get(v) || []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v), lowlink.get(w)));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v), indices.get(w)));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const comp = [];
      while (true) {
        const w = stack.pop();
        onStack.delete(w);
        comp.push(w);
        if (w === v) break;
      }
      sccs.push(comp);
    }
  }

  for (const id of nodeIds) {
    if (!indices.has(id)) strongConnect(id);
  }

  return sccs;
}

/**
 * Extract elementary feedback cycles (bounded count for UI display) within non-trivial SCCs.
 */
export function extractFeedbackCycles(nodeIds, edges, maxCycles = 24) {
  const sccs = findStronglyConnectedComponents(nodeIds, edges);
  const nonTrivial = sccs.filter((c) => c.length > 1);
  const cycles = [];
  const seenKeys = new Set();

  for (const comp of nonTrivial) {
    const compSet = new Set(comp);
    const adj = new Map(comp.map((id) => [id, []]));
    for (const e of edges) {
      if (compSet.has(e.source) && compSet.has(e.target)) {
        adj.get(e.source).push(e.target);
      }
    }

    // Canonicalize cycle key by rotating smallest lexicographical ID first
    const canonicalKey = (loop) => {
      const core = loop.slice(0, -1);
      let minIdx = 0;
      for (let i = 1; i < core.length; i++) {
        if (core[i] < core[minIdx]) minIdx = i;
      }
      return [...core.slice(minIdx), ...core.slice(0, minIdx)].join('->');
    };

    for (const start of comp) {
      if (cycles.length >= maxCycles) break;
      const visited = new Set([start]);
      const dfs = (curr, path) => {
        if (cycles.length >= maxCycles || path.length > 12) return;
        for (const nxt of adj.get(curr) || []) {
          if (nxt === start && path.length >= 2) {
            const full = [...path, start];
            const key = canonicalKey(full);
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              cycles.push(full);
            }
          } else if (!visited.has(nxt)) {
            visited.add(nxt);
            dfs(nxt, [...path, nxt]);
            visited.delete(nxt);
          }
        }
      };
      dfs(start, [start]);
    }
  }

  return { sccs, nonTrivialSccs: nonTrivial, cycles };
}

/**
 * Mark a minimal/natural Feedback Arc Set (`edge.isFeedback = true`) so removing feedback edges
 * yields a strict Directed Acyclic Graph ordered cleanly from Tier 1 (Extraction) -> Tier 5.
 */
function markFeedbackEdges(nodesById, edges) {
  const industryPriority = {
    extraction: 0,
    agriculture: 1,
    refining: 2,
    chemicals: 3,
    provisions: 4,
    fabrication: 5,
    science: 6,
    construction: 7,
  };

  const rankScore = (id) => {
    const n = nodesById.get(id);
    if (!n) return 0;
    const rawBonus = n.isRawExtraction ? -0.5 : 0;
    return (n.tier || 1) * 100 + (industryPriority[n.industry] ?? 4) * 5 + rawBonus;
  };

  const nodeIds = [...nodesById.keys()].sort((a, b) => rankScore(a) - rankScore(b) || a.localeCompare(b));
  const sccs = findStronglyConnectedComponents(nodeIds, edges);
  const sccIdByNode = new Map();
  sccs.forEach((comp, idx) => {
    if (comp.length > 1) {
      comp.forEach((id) => sccIdByNode.set(id, idx));
    }
  });

  // First pass: any edge inside a non-trivial SCC that goes from higher rankScore to lower rankScore
  // (e.g. drill_bits T2 Fabrication -> iron_ore T1 Extraction) is a natural feedback back-edge.
  for (const e of edges) {
    e.isFeedback = false;
    if (e.source === e.target) {
      e.isFeedback = true;
      continue;
    }
    if (e.kind === 'upkeep') {
      // Upkeep edges feeding into equal/lower tier or same SCC act as feedback arcs for layout
      if (rankScore(e.source) >= rankScore(e.target)) {
        e.isFeedback = true;
      }
      continue;
    }
    const sccA = sccIdByNode.get(e.source);
    const sccB = sccIdByNode.get(e.target);
    if (sccA !== undefined && sccA === sccB && rankScore(e.source) > rankScore(e.target)) {
      e.isFeedback = true;
    }
  }

  // Second pass: break any remaining equal-score cycles (e.g. fertiliser <-> algae) via DFS back-edge detection
  const adj = new Map(nodeIds.map((id) => [id, []]));
  for (const e of edges) {
    if (!e.isFeedback) adj.get(e.source)?.push(e);
  }

  const state = new Map(); // 0 = unvisited, 1 = visiting, 2 = done
  function dfsBreak(u) {
    state.set(u, 1);
    for (const edge of adj.get(u) || []) {
      const v = edge.target;
      const st = state.get(v) || 0;
      if (st === 1) {
        edge.isFeedback = true;
      } else if (st === 0) {
        dfsBreak(v);
      }
    }
    state.set(u, 2);
  }

  for (const id of nodeIds) {
    if (!state.get(id)) dfsBreak(id);
  }
}

/**
 * Build the complete Production Chain & Consumption Graph.
 */
export function buildProductionGraph(gameData, upkeepCoeffs, { includeUpkeepEdges = false } = {}) {
  const matById = new Map(gameData.materials.map((m) => [m.id, m]));
  const bldById = new Map(gameData.buildings.map((b) => [b.id, b]));
  const recipeByOutput = new Map();
  for (const r of gameData.recipes) {
    recipeByOutput.set(r.output, r);
  }

  const sinkTagsByMat = catalogMaterialSinkTags(gameData);
  const consumedByRecipeCount = new Map(gameData.materials.map((m) => [m.id, 0]));
  for (const r of gameData.recipes) {
    for (const inpId of Object.keys(r.inputs || {})) {
      consumedByRecipeCount.set(inpId, (consumedByRecipeCount.get(inpId) || 0) + 1);
    }
  }

  const nodesById = new Map();
  for (const m of gameData.materials) {
    const r = recipeByOutput.get(m.id) || null;
    const b = r ? bldById.get(r.building) || null : null;
    const runsPerHour = r ? 60 / Math.max(1, r.minutes) : 0;
    const outputPerHour = r ? (r.qty || 0) * runsPerHour : 0;
    const directConsumers = consumedByRecipeCount.get(m.id) || 0;

    nodesById.set(m.id, {
      id: m.id,
      name: m.name,
      industry: m.industry,
      tier: m.tier,
      massKg: m.mass_kg || 0,
      refCents: m.ref_cents || 0,
      onlyFrom: m.only_from || null,
      draft: Boolean(m.draft),
      recipe: r,
      building: b,
      outputPerLevelHour: outputPerHour,
      directRecipeConsumerCount: directConsumers,
      isTerminalSinkItem: directConsumers === 0,
      isRawExtraction: Boolean(r?.deposit || (m.industry === 'extraction' && m.tier <= 2)),
      planetNeeds: r?.needs || null,
      deposit: r?.deposit || null,
      sinkTags: sinkTagsByMat[m.id] || [],
    });
  }

  const edges = [];

  // Layer 1: Direct recipe input edges
  for (const [targetId, targetNode] of nodesById.entries()) {
    const r = targetNode.recipe;
    if (!r) continue;
    const runsPerHour = 60 / Math.max(1, r.minutes);
    const outQty = Math.max(1e-9, r.qty || 1);

    for (const [sourceId, inQty] of Object.entries(r.inputs || {})) {
      if (!nodesById.has(sourceId) || inQty <= 0) continue;
      const sourceNode = nodesById.get(sourceId);
      const unitsPerLevelHour = inQty * runsPerHour;
      const unitsPerOutputUnit = inQty / outQty;
      const mixFit = computeMixBatchErgonomics(sourceNode.outputPerLevelHour, unitsPerLevelHour);

      edges.push({
        id: `rec:${sourceId}->${targetId}`,
        source: sourceId,
        target: targetId,
        kind: 'recipe',
        qtyPerRun: inQty,
        unitsPerOutputUnit,
        unitsPerLevelHour,
        mixFit,
        isFeedback: false,
      });
    }

    // Layer 2: Optional operational upkeep edges (crew rations, generator fuel, wear kits, haul fuel/repairs)
    if (includeUpkeepEdges && upkeepCoeffs && targetNode.building) {
      const upkeep = computeRecipeUpkeepPerLevelHour(r, targetNode.building, matById, upkeepCoeffs);
      const outPerHr = Math.max(1e-9, targetNode.outputPerLevelHour);
      const buckets = [
        ['crew', upkeep.crewItems],
        ['power', upkeep.powerItems],
        ['kits', upkeep.kitItems],
        ['haul', upkeep.haulItems],
      ];
      for (const [subkind, mapObj] of buckets) {
        for (const [sourceId, rateHr] of Object.entries(mapObj)) {
          if (!nodesById.has(sourceId) || rateHr <= 1e-6 || sourceId === targetId) continue;
          // Skip if already represented as a direct recipe input? Keep separate id with kind='upkeep'
          edges.push({
            id: `upk:${subkind}:${sourceId}->${targetId}`,
            source: sourceId,
            target: targetId,
            kind: 'upkeep',
            upkeepSubkind: subkind,
            qtyPerRun: null,
            unitsPerOutputUnit: rateHr / outPerHr,
            unitsPerLevelHour: rateHr,
            mixFit: null,
            isFeedback: false,
          });
        }
      }
    }
  }

  const recipeOnlyEdges = edges.filter((e) => e.kind === 'recipe');
  const cycleAnalysis = extractFeedbackCycles([...nodesById.keys()], recipeOnlyEdges);
  markFeedbackEdges(nodesById, edges);

  // Compute DAG topological depth on forward (non-feedback) edges for clean layout columns
  const depthByNode = new Map([...nodesById.keys()].map((id) => [id, 0]));
  const inDegree = new Map([...nodesById.keys()].map((id) => [id, 0]));
  const forwardAdj = new Map([...nodesById.keys()].map((id) => [id, []]));

  for (const e of edges) {
    if (e.isFeedback) continue;
    forwardAdj.get(e.source).push(e.target);
    inDegree.set(e.target, (inDegree.get(e.target) || 0) + 1);
  }

  const queue = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  while (queue.length > 0) {
    const u = queue.shift();
    const uDepth = depthByNode.get(u) || 0;
    for (const v of forwardAdj.get(u) || []) {
      if (uDepth + 1 > (depthByNode.get(v) || 0)) {
        depthByNode.set(v, uDepth + 1);
      }
      inDegree.set(v, inDegree.get(v) - 1);
      if (inDegree.get(v) === 0) queue.push(v);
    }
  }

  for (const [id, node] of nodesById.entries()) {
    node.dagDepth = depthByNode.get(id) || 0;
  }

  return {
    nodes: [...nodesById.values()],
    nodesById,
    edges,
    sccs: cycleAnalysis.sccs,
    nonTrivialSccs: cycleAnalysis.nonTrivialSccs,
    feedbackCycles: cycleAnalysis.cycles,
  };
}

/**
 * Extract upstream & downstream lineage cone around one or more focus material IDs.
 */
export function getLineageCone(
  graph,
  focusIds,
  { direction = 'both', maxHops = Infinity, includeFeedback = true, includeUpkeep = false } = {}
) {
  const seeds = (Array.isArray(focusIds) ? focusIds : [focusIds]).filter((id) => graph.nodesById.has(id));
  if (seeds.length === 0) {
    return {
      nodeIds: new Set(graph.nodes.map((n) => n.id)),
      edgeIds: new Set(graph.edges.map((e) => e.id)),
      upstreamHops: new Map(),
      downstreamHops: new Map(),
    };
  }

  const allowedEdges = graph.edges.filter(
    (e) => (includeUpkeep || e.kind === 'recipe') && (includeFeedback || !e.isFeedback)
  );

  const inAdj = new Map();
  const outAdj = new Map();
  for (const e of allowedEdges) {
    if (!outAdj.has(e.source)) outAdj.set(e.source, []);
    if (!inAdj.has(e.target)) inAdj.set(e.target, []);
    outAdj.get(e.source).push(e);
    inAdj.get(e.target).push(e);
  }

  const upstreamHops = new Map();
  const downstreamHops = new Map();
  const activeNodeIds = new Set(seeds);
  const activeEdgeIds = new Set();

  if (direction === 'both' || direction === 'upstream') {
    const q = seeds.map((id) => [id, 0]);
    seeds.forEach((id) => upstreamHops.set(id, 0));
    while (q.length > 0) {
      const [curr, d] = q.shift();
      if (d >= maxHops) continue;
      for (const e of inAdj.get(curr) || []) {
        activeEdgeIds.add(e.id);
        activeNodeIds.add(e.source);
        if (!upstreamHops.has(e.source)) {
          upstreamHops.set(e.source, d + 1);
          q.push([e.source, d + 1]);
        }
      }
    }
  }

  if (direction === 'both' || direction === 'downstream') {
    const q = seeds.map((id) => [id, 0]);
    seeds.forEach((id) => downstreamHops.set(id, 0));
    while (q.length > 0) {
      const [curr, d] = q.shift();
      if (d >= maxHops) continue;
      for (const e of outAdj.get(curr) || []) {
        activeEdgeIds.add(e.id);
        activeNodeIds.add(e.target);
        if (!downstreamHops.has(e.target)) {
          downstreamHops.set(e.target, d + 1);
          q.push([e.target, d + 1]);
        }
      }
    }
  }

  // Also include edges connecting any two nodes within the cone so internal cross-links are visible
  for (const e of allowedEdges) {
    if (activeNodeIds.has(e.source) && activeNodeIds.has(e.target)) {
      activeEdgeIds.add(e.id);
    }
  }

  return {
    nodeIds: activeNodeIds,
    edgeIds: activeEdgeIds,
    upstreamHops,
    downstreamHops,
  };
}
