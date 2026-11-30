import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_SINK_CONFIG,
  buildUpkeepCoefficients,
  computeExogenousSinkDemand,
  catalogMaterialSinkTags,
} from '../src/engine/sinks.js';
import {
  buildProductionGraph,
  findStronglyConnectedComponents,
  getLineageCone,
} from '../src/engine/graph.js';
import {
  evaluateScenario,
  compareBalanceChange,
  exportOreOrbitDraft,
  importOreOrbitDraft,
} from '../src/engine/solver.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const gameData = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../public/snapshots/game-data.json'), 'utf8')
);
const marketPayload = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../public/snapshots/market.json'), 'utf8')
);
const market = marketPayload.data;

describe('Production Chain Graph & Cycle Handling', () => {
  it('detects feedback SCCs in live game-data and guarantees forward edges form a strict DAG', () => {
    const upkeep = buildUpkeepCoefficients(gameData, DEFAULT_SINK_CONFIG);
    const graph = buildProductionGraph(gameData, upkeep, { includeUpkeepEdges: false });

    assert.equal(graph.nodes.length, 150);
    assert.ok(graph.edges.length > 250, 'Expected >250 direct recipe input edges');
    assert.ok(graph.nonTrivialSccs.length >= 1, 'Expected cyclic SCCs (iron_ore <-> drill_bits, algae <-> fertiliser)');
    assert.ok(graph.feedbackCycles.length >= 2, 'Expected extracted feedback cycles');

    // Removing feedback edges MUST yield zero non-trivial SCCs (a strict DAG for left-to-right layout)
    const forwardEdges = graph.edges.filter((e) => !e.isFeedback);
    const forwardSccs = findStronglyConnectedComponents(
      graph.nodes.map((n) => n.id),
      forwardEdges
    ).filter((c) => c.length > 1);
    assert.equal(forwardSccs.length, 0, 'Forward edges after feedback arc breaking must be strictly acyclic');
  });

  it('extracts accurate upstream and downstream lineage cones', () => {
    const upkeep = buildUpkeepCoefficients(gameData, DEFAULT_SINK_CONFIG);
    const graph = buildProductionGraph(gameData, upkeep);

    const cone = getLineageCone(graph, 'light_frame', { direction: 'upstream' });
    assert.ok(cone.nodeIds.has('light_frame'));
    assert.ok(cone.nodeIds.has('hull_plate'));
    assert.ok(cone.nodeIds.has('steel'));
    assert.ok(cone.nodeIds.has('iron_ingot'));
    assert.ok(cone.nodeIds.has('iron_ore'));
    assert.ok(!cone.nodeIds.has('jump_coil'), 'Unrelated T5 item should not be upstream of light_frame');
  });
});

describe('Consumption Sinks & Leontief Economy Conservation', () => {
  it('maps terminal materials to consumption sinks and conserves (I - A)*x = d_final', () => {
    const sinkTags = catalogMaterialSinkTags(gameData);
    assert.ok(sinkTags.fuel.includes('power_fuel') && sinkTags.fuel.includes('ship_fuel'));
    assert.ok(sinkTags.basic_kit.includes('construction_kit'));
    assert.ok(sinkTags.ion_engine.includes('shipbuilding'));
    assert.ok(sinkTags.data_vault.includes('research'));
    assert.ok(sinkTags.bio_gel.includes('amenity'));
    assert.ok(sinkTags.jump_coil.includes('project'));

    const exo = computeExogenousSinkDemand(gameData, DEFAULT_SINK_CONFIG);
    assert.ok(exo.basic_kit.total > 0);
    assert.ok(exo.light_frame.total > 0);
    assert.ok(exo.research_data.total > 0);

    const scenario = evaluateScenario(gameData, market, {
      priceBasis: 'reference',
      sinkConfig: DEFAULT_SINK_CONFIG,
    });

    assert.equal(scenario.solverHealth.demandOk, true);
    assert.equal(scenario.solverHealth.equilibriumOk, true);

    // Conservation check: totalUnits = recipeIntermediate + upkeep + finalSink for every material!
    for (const m of gameData.materials) {
      const d = scenario.demandByMat.get(m.id);
      const sumParts =
        d.recipeIntermediateUnitsPerHour + d.upkeepUnitsPerHour + d.finalSinkUnitsPerHour;
      assert.ok(
        Math.abs(d.totalUnitsPerHour - sumParts) < 1e-5,
        `Conservation mismatch on ${m.id}: total=${d.totalUnitsPerHour} vs parts=${sumParts}`
      );
    }
  });
});

describe('What-If Recipe Balance & Cost Ripple Simulation', () => {
  it('keeps unit costs invariant when proportionally doubling a recipe batch (like Nov 14 :flux)', () => {
    const fluxRecipe = gameData.recipes.find((r) => r.output === 'flux');
    assert.ok(fluxRecipe);

    const doubledInputs = Object.fromEntries(
      Object.entries(fluxRecipe.inputs).map(([k, v]) => [k, v * 2])
    );
    const draft = {
      materials: [],
      recipes: {
        [fluxRecipe.id]: {
          id: fluxRecipe.id,
          building: fluxRecipe.building,
          minutes: fluxRecipe.minutes * 2,
          qty: fluxRecipe.qty * 2,
          inputs: doubledInputs,
        },
      },
    };

    const cmp = compareBalanceChange(gameData, market, draft, { priceBasis: 'reference' });
    const fluxRow = cmp.rowsById.get('flux');
    assert.ok(Math.abs(fluxRow.deltas.stickyNetCentsPerHour) < 1e-4);
    assert.ok(Math.abs(fluxRow.deltas.eqPriceCents) < 1e-4);
    assert.ok(Math.abs(fluxRow.deltas.demandUnitsPerHour) < 1e-4);
  });

  it('propagates multi-hop cost and demand ripples when steel input requirements increase', () => {
    const steelRecipe = gameData.recipes.find((r) => r.output === 'steel');
    const increasedInputs = {
      ...steelRecipe.inputs,
      iron_ingot: (steelRecipe.inputs.iron_ingot || 1) * 2,
    };

    const draft = {
      materials: [],
      recipes: {
        [steelRecipe.id]: {
          id: steelRecipe.id,
          building: steelRecipe.building,
          minutes: steelRecipe.minutes,
          qty: steelRecipe.qty,
          inputs: increasedInputs,
        },
      },
    };

    const cmp = compareBalanceChange(gameData, market, draft, { priceBasis: 'reference' });
    const steelRow = cmp.rowsById.get('steel');
    const hullPlateRow = cmp.rowsById.get('hull_plate');
    const lightFrameRow = cmp.rowsById.get('light_frame');
    const heavyFrameRow = cmp.rowsById.get('heavy_frame');
    const ironOreRow = cmp.rowsById.get('iron_ore');

    // 1. Direct profitability of steel drops
    assert.ok(steelRow.deltas.stickyNetCentsPerHour < -5000, 'Steel direct $/h must drop');
    assert.ok(steelRow.deltas.eqPriceCents > 0, 'Steel equilibrium price must rise');

    // 2. Multi-hop downstream ripple: hull_plate (hop 1), light_frame (hop 1), heavy_frame (hop >= 2)
    assert.equal(hullPlateRow.hopDistance, 1);
    assert.equal(lightFrameRow.hopDistance, 1);
    assert.ok(heavyFrameRow.hopDistance >= 2, 'Heavy frame is >= 2 hops downstream from steel');
    assert.ok(hullPlateRow.deltas.eqPriceCents > 0, 'Hull plate equilibrium cost must rise');
    assert.ok(lightFrameRow.deltas.eqPriceCents > 0, 'Light frame equilibrium cost must rise');
    assert.ok(heavyFrameRow.deltas.eqPriceCents > 0, 'Heavy frame equilibrium cost must rise');
    assert.ok(lightFrameRow.deltas.rippleNetCentsPerHour < 0, 'Light frame ripple $/h must drop');

    // 3. Economy-wide upkeep ripple: basic_kit uses steel/iron chain, so even water pump feels upkeep ripple!
    const waterRow = cmp.rowsById.get('water');
    assert.ok(waterRow.deltas.eqPriceCents > 0, 'Upkeep loop propagates steel cost into basic_kit / haul wear');

    // 4. Upstream consumption ripple: iron_ore demand increases across the galaxy!
    assert.ok(ironOreRow.deltas.demandUnitsPerHour > 0, 'Upstream iron_ore demand must increase');
    assert.ok(ironOreRow.deltas.demandLevels > 0, 'More mine levels needed for iron_ore');

    // 5. Draft round-trip compatibility with /api/balance/drafts format
    const exported = exportOreOrbitDraft(draft, 'Double Iron in Steel');
    const reimported = importOreOrbitDraft(exported);
    assert.deepEqual(reimported.recipes[steelRecipe.id].inputs, increasedInputs);
  });
});
