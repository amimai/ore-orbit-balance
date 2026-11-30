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

  it('reprices upstream source materials on demand surges, enforces T1 Hub caps, and models cross-chain crowding out', () => {
    // 0. Baseline with empty draft has zero simulated market price drift
    const noChange = compareBalanceChange(gameData, market, { materials: [], recipes: {} }, { priceBasis: 'average' });
    for (const r of noChange.rows) {
      assert.ok(Math.abs(r.deltas.simMarketPriceCents) < 1e-4, `Expected 0 price drift at baseline for ${r.id}`);
    }

    // 1. Add heavy copper_wire demand onto basic_kit (heavily consumed across economy)
    const basicKitRecipe = gameData.recipes.find((r) => r.output === 'basic_kit');
    const copperDraft = {
      materials: [],
      recipes: {
        [basicKitRecipe.id]: {
          id: basicKitRecipe.id,
          building: basicKitRecipe.building,
          minutes: basicKitRecipe.minutes,
          qty: basicKitRecipe.qty,
          inputs: {
            ...basicKitRecipe.inputs,
            copper_wire: 6,
          },
        },
      },
    };

    const cmpCopper = compareBalanceChange(gameData, market, copperDraft, { priceBasis: 'reference' });
    const copperOre = cmpCopper.rowsById.get('copper_ore');
    const copperWire = cmpCopper.rowsById.get('copper_wire');
    const circuitBoard = cmpCopper.rowsById.get('circuit_board');

    // Maintaining output levels spikes copper_ore & copper_wire demand & market prices
    assert.ok(copperOre.now.pressureRatio > 1.2, 'Copper ore demand/capacity pressure must rise');
    assert.ok(copperOre.deltas.simMarketPricePct > 0.05, 'T2 source material copper_ore market price must rise');
    assert.ok(copperOre.deltas.scarcityNetCentsPerHour > 0, 'Copper ore mine scarcity $/h rises to incentivize supply');
    assert.ok(copperWire.deltas.simMarketPricePct > 0.05, 'Intermediate copper_wire market price must rise');

    // Untouched sibling consumer (circuit_board) suffers cross-chain crowding out!
    assert.equal(circuitBoard.isEdited, false);
    assert.ok(
      circuitBoard.deltas.scarcityNetCentsPerHour < -50,
      `Sibling consumer circuit_board should lose margin from pricier copper_wire (got ${circuitBoard.deltas.scarcityNetCentsPerHour})`
    );

    // 2. Massive Tier 1 iron_ore surge (from terminal light_frame sink) is bounded by the NPC Hub ask_cents ceiling
    const lightFrameRecipe = gameData.recipes.find((r) => r.output === 'light_frame');
    const extremeIronDraft = {
      materials: [],
      recipes: {
        [lightFrameRecipe.id]: {
          id: lightFrameRecipe.id,
          building: lightFrameRecipe.building,
          minutes: lightFrameRecipe.minutes,
          qty: lightFrameRecipe.qty,
          inputs: {
            ...lightFrameRecipe.inputs,
            iron_ore: 25000,
          },
        },
      },
    };
    const cmpIron = compareBalanceChange(gameData, market, extremeIronDraft, { priceBasis: 'average' });
    const ironOre = cmpIron.rowsById.get('iron_ore');
    assert.equal(ironOre.now.cappedAtHubAsk, true, 'Extreme T1 iron_ore surge must hit Hub ask ceiling');
    assert.ok(
      ironOre.now.simMarketPriceCents <= ironOre.now.maxPriceCents + 1e-4,
      'Tier 1 simulated price must never exceed Hub ask_cents'
    );

    // 2b. Unproductive feedback loop stays strictly non-negative via truncated Neumann fallback
    const steelRecipe = gameData.recipes.find((r) => r.output === 'steel');
    const brokenLoopCmp = compareBalanceChange(
      gameData,
      market,
      {
        materials: [],
        recipes: {
          [steelRecipe.id]: {
            ...steelRecipe,
            qty: 1,
            inputs: { ...steelRecipe.inputs, iron_ore: 80 },
          },
        },
      },
      { priceBasis: 'average' }
    );
    assert.equal(brokenLoopCmp.proposed.solverHealth.demandOk, false);
    assert.ok(brokenLoopCmp.rowsById.get('iron_ore').now.demand.totalUnitsPerHour > 0);
    assert.ok(brokenLoopCmp.rowsById.get('iron_ore').now.equilibriumPriceCents > 0);

    // 3. Fixed building levels mode (Day-1 shock) catches output-rate cuts immediately
    const scRecipe = gameData.recipes.find((r) => r.output === 'superconductor');
    const scNerfDraft = {
      materials: [],
      recipes: {
        [scRecipe.id]: {
          id: scRecipe.id,
          building: scRecipe.building,
          minutes: scRecipe.minutes,
          qty: 1, // halved from 2 -> 1
          inputs: { ...scRecipe.inputs },
        },
      },
    };
    const cmpDay1 = compareBalanceChange(gameData, market, scNerfDraft, {
      priceBasis: 'reference',
      sinkConfig: {
        ...DEFAULT_SINK_CONFIG,
        scarcity: {
          outputMaintenanceMode: 'fixed_building_levels',
          elasticityStrength: 0.8,
          costPassThrough: 0.55,
        },
      },
    });
    const scRow = cmpDay1.rowsById.get('superconductor');
    assert.ok(scRow.now.pressureRatio > 1.8, 'Halving qty at fixed building levels creates ~2x Day-1 shortage');
    assert.ok(scRow.deltas.simMarketPricePct > 0.2, 'Day-1 shortage drives superconductor price up');
  });
});
