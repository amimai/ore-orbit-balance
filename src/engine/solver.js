/**
 * Balance, Cost-Ripple & Demand Simulation Solver for Ore & Orbit.
 *
 * Combines:
 * 1. Draft application & `/api/balance/drafts` JSON compatibility
 * 2. Building-level unit economics ($/h, cost breakdown, capex payback, % vs Target)
 * 3. Leontief multi-hop Embodied Cost & Fair-Value Equilibrium Price solver: (I - A^T) * p = v
 * 4. Leontief total Consumption & Demand solver: (I - A_total) * x = d_final
 * 5. Baseline vs What-If comparison (blast radius, sticky vs cost-ripple profitability, demand deltas, lints)
 */

import { solveLeontief } from './linear.js';
import {
  DEFAULT_SINK_CONFIG,
  buildUpkeepCoefficients,
  computeRecipeUpkeepPerLevelHour,
  computeExogenousSinkDemand,
} from './sinks.js';
import { buildProductionGraph } from './graph.js';

// Empirical design payback targets (hours to pay back reference building + habitat + power capex)
// Verified against all 149 recipes in /api/game-data?rules=1:
// T1 ≈ 166h, T2 ≈ 85h, T3 ≈ 86.5h, T4 ≈ 101.4h, T5 ≈ 51.3h
export const TIER_PAYBACK_HOURS = {
  1: 166.0,
  2: 85.0,
  3: 86.5,
  4: 101.4,
  5: 51.3,
};

export const BALANCED_BAND = 0.15; // ±15% vs target counts as balanced (grey) on /docs/balance

/**
 * Normalize recipe inputs from either `{ iron_ore: 2 }` or `[{ id: 'iron_ore', qty: 2 }]`
 * into `{ iron_ore: 2 }`.
 */
export function normalizeInputsMap(inputs) {
  if (!inputs) return {};
  if (Array.isArray(inputs)) {
    const out = {};
    for (const item of inputs) {
      if (item?.id && Number(item.qty) > 0) {
        out[item.id] = Number(item.qty);
      }
    }
    return out;
  }
  const out = {};
  for (const [k, v] of Object.entries(inputs)) {
    if (Number(v) > 0) out[k] = Number(v);
  }
  return out;
}

/**
 * Convert internal draft `{ materials, recipes, priceOverrides }` to Ore & Orbit's `/api/balance/drafts` JSON shape.
 */
export function exportOreOrbitDraft(draft, name = 'Balance Lab Draft') {
  return {
    name,
    materials: (draft?.materials || []).map((m) => ({
      id: m.id,
      name: m.name,
      industry: m.industry,
      tier: Number(m.tier) || 2,
      mass_kg: Number(m.mass_kg) || 10,
      ref_cents: Number(m.ref_cents) || 1000,
      levels: m.levels ?? null,
      recipe: {
        building: m.recipe.building,
        minutes: Number(m.recipe.minutes) || 60,
        qty: Number(m.recipe.qty) || 1,
        inputs: Object.entries(normalizeInputsMap(m.recipe.inputs)).map(([id, qty]) => ({ id, qty })),
      },
    })),
    recipes: Object.values(draft?.recipes || {}).map((r) => ({
      id: r.id,
      building: r.building,
      minutes: Number(r.minutes) || 60,
      qty: Number(r.qty) || 1,
      inputs: Object.entries(normalizeInputsMap(r.inputs)).map(([id, qty]) => ({ id, qty })),
      ...(r.ref_cents !== undefined ? { ref_cents: Number(r.ref_cents) } : {}),
      ...(r.mass_kg !== undefined ? { mass_kg: Number(r.mass_kg) } : {}),
    })),
  };
}

/**
 * Import an Ore & Orbit `/api/balance/drafts` JSON object (or array/wrapper) into our internal draft state.
 */
export function importOreOrbitDraft(rawPayload) {
  const payload = rawPayload?.draft ? rawPayload.draft : rawPayload;
  const materials = (payload?.materials || []).map((m) => ({
    id: m.id,
    name: m.name || m.id,
    industry: m.industry || 'fabrication',
    tier: Number(m.tier) || 2,
    mass_kg: Number(m.mass_kg) || 10,
    ref_cents: Number(m.ref_cents) || 10000,
    levels: m.levels ?? null,
    draft: true,
    recipe: {
      id: m.id,
      building: m.recipe?.building || 'workshop',
      minutes: Number(m.recipe?.minutes) || 60,
      qty: Number(m.recipe?.qty) || 1,
      output: m.id,
      inputs: normalizeInputsMap(m.recipe?.inputs),
    },
  }));

  const recipes = {};
  const rawRecipes = Array.isArray(payload?.recipes)
    ? payload.recipes
    : Object.values(payload?.recipes || {});
  for (const r of rawRecipes) {
    if (!r?.id) continue;
    recipes[r.id] = {
      id: r.id,
      building: r.building,
      minutes: Number(r.minutes),
      qty: Number(r.qty),
      inputs: normalizeInputsMap(r.inputs),
      ...(r.ref_cents !== undefined ? { ref_cents: Number(r.ref_cents) } : {}),
      ...(r.mass_kg !== undefined ? { mass_kg: Number(r.mass_kg) } : {}),
    };
  }

  return { materials, recipes };
}

/**
 * Apply draft material additions & recipe/material edits onto a base gameData object immutably.
 */
export function applyDraftToGameData(baseGameData, draft = { materials: [], recipes: {} }) {
  const recipeOverrides = draft?.recipes || {};
  const draftMaterials = draft?.materials || [];

  // Map output material overrides (ref_cents / mass_kg) attached to edited recipes
  const matOverrideByOutput = new Map();
  for (const rBase of baseGameData.recipes) {
    const ov = recipeOverrides[rBase.id];
    if (ov && (ov.ref_cents !== undefined || ov.mass_kg !== undefined)) {
      matOverrideByOutput.set(rBase.output, ov);
    }
  }

  const materials = [
    ...baseGameData.materials.map((m) => {
      const ov = matOverrideByOutput.get(m.id);
      if (!ov) return m;
      const refCents = ov.ref_cents !== undefined ? Number(ov.ref_cents) : m.ref_cents;
      return {
        ...m,
        ref_cents: refCents,
        ref_price: refCents / 100,
        mass_kg: ov.mass_kg !== undefined ? Number(ov.mass_kg) : m.mass_kg,
      };
    }),
    ...draftMaterials.map((dm) => ({
      id: dm.id,
      name: dm.name || dm.id,
      industry: dm.industry,
      tier: Number(dm.tier) || 2,
      mass_kg: Number(dm.mass_kg) || 10,
      ref_cents: Number(dm.ref_cents) || 10000,
      ref_price: (Number(dm.ref_cents) || 10000) / 100,
      ask_cents: Number(dm.ref_cents) || 10000,
      draft: true,
    })),
  ];

  const validMatIds = new Set(materials.map((m) => m.id));
  const cleanInputs = (inp) => {
    const norm = normalizeInputsMap(inp);
    return Object.fromEntries(Object.entries(norm).filter(([id, q]) => validMatIds.has(id) && q > 0));
  };

  const recipes = [
    ...baseGameData.recipes.map((r) => {
      const ov = recipeOverrides[r.id];
      if (!ov) return r;
      return {
        ...r,
        building: ov.building || r.building,
        minutes: Math.max(1, Number(ov.minutes) || r.minutes),
        qty: Math.max(0.01, Number(ov.qty) || r.qty),
        inputs: ov.inputs !== undefined ? cleanInputs(ov.inputs) : r.inputs,
      };
    }),
    ...draftMaterials.map((dm) => ({
      id: dm.id,
      building: dm.recipe?.building || 'workshop',
      minutes: Math.max(1, Number(dm.recipe?.minutes) || 60),
      qty: Math.max(0.01, Number(dm.recipe?.qty) || 1),
      output: dm.id,
      inputs: cleanInputs(dm.recipe?.inputs),
      draft: true,
    })),
  ];

  return {
    ...baseGameData,
    materials,
    recipes,
  };
}

/**
 * Resolve unit price in integer cents for every material under the selected priceBasis.
 * Modes match /docs/balance:
 *  - 'average': 24h market avg_cents (fallback ref_cents)
 *  - 'ask': live cheapest ask_cents (fallback avg_cents, then ref_cents)
 *  - 'reference': game-data ref_cents
 *  - 'max': Hub ask_cents on T1, 4 * ref_cents on T2–T5
 */
export function resolvePriceMap(gameData, market = {}, priceBasis = 'average') {
  const prices = new Map();
  for (const m of gameData.materials) {
    const mkt = market?.[m.id];
    const ref = m.ref_cents || Math.round((m.ref_price || 1) * 100);
    let cents = ref;

    if (priceBasis === 'reference') {
      cents = ref;
    } else if (priceBasis === 'ask') {
      cents = mkt?.ask_cents ?? m.ask_cents ?? mkt?.avg_cents ?? ref;
    } else if (priceBasis === 'max') {
      if (m.tier === 1) {
        cents = m.ask_cents ?? mkt?.ask_cents ?? ref;
      } else {
        cents = ref * 4;
      }
    } else {
      // 'average' (24h market average)
      cents = mkt?.avg_cents ?? ref;
    }

    prices.set(m.id, Math.max(1, Math.round(cents)));
  }
  return prices;
}

/**
 * Evaluate a single scenario (unit economics, embodied/equilibrium costs, and Leontief consumption demand).
 */
export function evaluateScenario(
  gameData,
  market = {},
  { priceBasis = 'average', sinkConfig = DEFAULT_SINK_CONFIG, baseRefPrices = null } = {}
) {
  const n = gameData.materials.length;
  const matIndex = new Map(gameData.materials.map((m, idx) => [m.id, idx]));
  const matById = new Map(gameData.materials.map((m) => [m.id, m]));
  const bldById = new Map(gameData.buildings.map((b) => [b.id, b]));
  const recipeByOutput = new Map(gameData.recipes.map((r) => [r.output, r]));

  const prices = resolvePriceMap(gameData, market, priceBasis);
  const refPrices = baseRefPrices || resolvePriceMap(gameData, market, 'reference');
  const feeRate = Number(gameData.rules?.fee ?? 0.02);

  const upkeepCoeffs = buildUpkeepCoefficients(gameData, sinkConfig);
  // Baseline T1-gen / 0-strain upkeep reference for building capex target calculation
  const refUpkeepCoeffs = buildUpkeepCoefficients(gameData, {
    ...DEFAULT_SINK_CONFIG,
    powerMix: { generator: 100, fission_plant: 0, fusion_reactor: 0 },
    planetWearPct: 0,
    strainPct: 0,
  });

  // Matrices (row i = input material i, col j = output material j, units of i per 1 unit of j)
  const ARecipe = new Float64Array(n * n);
  const AUpkeep = new Float64Array(n * n);
  const ACostCoeff = new Float64Array(n * n);
  const ATotal = new Float64Array(n * n);

  // Per-unit non-recipe-input opex vector & fair-value value-added vector
  const unitDirectUpkeepCents = new Float64Array(n);
  const unitFairAddedCents = new Float64Array(n);
  const APricePassThrough = new Float64Array(n * n);

  const unitEconomicsByMat = new Map();
  const upkeepDetailByMat = new Map();

  for (let j = 0; j < n; j++) {
    const m = gameData.materials[j];
    const r = recipeByOutput.get(m.id);
    const unitPrice = prices.get(m.id) || m.ref_cents || 100;

    if (!r) {
      // Non-recipe item (e.g. eggs from pet chicken): anchor embodied cost at its active/ref price
      unitDirectUpkeepCents[j] = unitPrice;
      unitFairAddedCents[j] = unitPrice;
      unitEconomicsByMat.set(m.id, {
        material: m.id,
        recipeId: null,
        buildingId: null,
        hasRecipe: false,
        unitPriceCents: unitPrice,
        runsPerHour: 0,
        outputPerHour: 0,
        salesCentsPerHour: 0,
        feeCentsPerHour: 0,
        partsCentsPerHour: { inputs: 0, crew: 0, power: 0, kits: 0, haul: 0 },
        netCentsPerHour: 0,
        marginPct: 0,
        capexCents: 0,
        targetCentsPerHour: 0,
        vsTarget: 0,
        paybackHours: Infinity,
        inputMixByIndustry: {},
        massTonsPerHour: 0,
        totalMw: 0,
      });
      continue;
    }

    const b = bldById.get(r.building);
    const runsPerHour = 60 / Math.max(1, r.minutes);
    const outQty = Math.max(1e-9, r.qty || 1);
    const outputPerHour = outQty * runsPerHour;
    const grossSales = outputPerHour * unitPrice;
    const feeCents = grossSales * feeRate;
    const netSalesAfterFee = grossSales - feeCents;

    // Recipe inputs
    let inputsCostHr = 0;
    const inputMixByIndustry = {};
    for (const [inpId, inpQty] of Object.entries(r.inputs || {})) {
      const i = matIndex.get(inpId);
      if (i === undefined || inpQty <= 0) continue;
      const coeff = inpQty / outQty;
      ARecipe[i * n + j] += coeff;
      ACostCoeff[i * n + j] += coeff;
      ATotal[i * n + j] += coeff;
      APricePassThrough[i * n + j] += coeff / Math.max(0.1, 1 - feeRate);

      const inpCost = inpQty * runsPerHour * (prices.get(inpId) || 0);
      inputsCostHr += inpCost;
      const ind = matById.get(inpId)?.industry || 'other';
      inputMixByIndustry[ind] = (inputMixByIndustry[ind] || 0) + inpCost;
    }

    // Operational upkeep items (crew, power, kits, haul)
    const upkeep = computeRecipeUpkeepPerLevelHour(r, b, matById, upkeepCoeffs);
    upkeepDetailByMat.set(m.id, upkeep);

    const sumCost = (itemsObj) =>
      Object.entries(itemsObj).reduce((acc, [id, rateHr]) => acc + rateHr * (prices.get(id) || 0), 0);

    const crewCostHr = sumCost(upkeep.crewItems);
    const powerCostHr = sumCost(upkeep.powerItems);
    const kitsCostHr = sumCost(upkeep.kitItems);
    const haulCostHr = sumCost(upkeep.haulItems);

    for (const mapObj of [upkeep.crewItems, upkeep.powerItems, upkeep.kitItems, upkeep.haulItems]) {
      for (const [upkId, rateHr] of Object.entries(mapObj)) {
        const i = matIndex.get(upkId);
        if (i === undefined || rateHr <= 0) continue;
        const coeff = rateHr / outputPerHour;
        AUpkeep[i * n + j] += coeff;
        ACostCoeff[i * n + j] += coeff;
        if (sinkConfig.includeUpkeepInDemandLoop !== false) {
          ATotal[i * n + j] += coeff;
          APricePassThrough[i * n + j] += coeff / Math.max(0.1, 1 - feeRate);
        }
      }
    }

    // Reference Capex & Target $/h per building level
    let capexRefCents = 0;
    if (b) {
      for (const [kitId, qty] of Object.entries(b.build || {})) {
        capexRefCents += qty * (refPrices.get(kitId) || 0);
      }
      for (const [wType, count] of Object.entries(b.workers || {})) {
        const prof = refUpkeepCoeffs.workerProfile[wType];
        if (!prof) continue;
        for (const [kitId, kPerW] of Object.entries(prof.buildKitsPerWorker)) {
          capexRefCents += count * kPerW * (refPrices.get(kitId) || 0);
        }
      }
      const mw = Math.abs(b.power_mw || 0);
      for (const [kitId, kPerMw] of Object.entries(refUpkeepCoeffs.buildKitsPerMw)) {
        capexRefCents += mw * kPerMw * (refPrices.get(kitId) || 0);
      }
    }

    const targetPaybackHrs = TIER_PAYBACK_HOURS[m.tier] || 90;
    const targetCentsPerHour = capexRefCents > 0 ? capexRefCents / targetPaybackHrs : 15000;

    const totalCostHr = inputsCostHr + crewCostHr + powerCostHr + kitsCostHr + haulCostHr;
    const netCentsPerHour = netSalesAfterFee - totalCostHr;
    const marginPct = grossSales > 0 ? netCentsPerHour / grossSales : 0;
    const vsTarget = targetCentsPerHour > 0 ? netCentsPerHour / targetCentsPerHour - 1 : 0;
    const paybackHours = netCentsPerHour > 0 ? capexRefCents / netCentsPerHour : Infinity;

    const nonInputOpexHr = crewCostHr + powerCostHr + kitsCostHr + haulCostHr;
    unitDirectUpkeepCents[j] = nonInputOpexHr / outputPerHour;
    // When includeUpkeepInDemandLoop is enabled, APricePassThrough already prices crew/power/kits/haul endogenously!
    unitFairAddedCents[j] =
      ((sinkConfig.includeUpkeepInDemandLoop !== false ? 0 : nonInputOpexHr) + targetCentsPerHour) /
      outputPerHour /
      Math.max(0.1, 1 - feeRate);

    unitEconomicsByMat.set(m.id, {
      material: m.id,
      recipeId: r.id,
      buildingId: r.building,
      hasRecipe: true,
      unitPriceCents: unitPrice,
      runsPerHour,
      outputPerHour,
      salesCentsPerHour: netSalesAfterFee,
      grossSalesCentsPerHour: grossSales,
      feeCentsPerHour: feeCents,
      partsCentsPerHour: {
        inputs: inputsCostHr,
        crew: crewCostHr,
        power: powerCostHr,
        kits: kitsCostHr,
        haul: haulCostHr,
      },
      netCentsPerHour,
      marginPct,
      capexCents: capexRefCents,
      targetCentsPerHour,
      vsTarget,
      paybackHours,
      inputMixByIndustry,
      massTonsPerHour: upkeep.massTonsPerHour,
      totalMw: upkeep.totalMw,
    });
  }

  // Solve Embodied Opex Cost: (I - (A_recipe + A_upkeep)^T) * c_opex = small raw anchor or direct upkeep
  // If A_total includes all upkeep items endogenously, then direct upkeep items shouldn't be double-counted!
  // Let's solve two crystal-clear price systems:
  // 1) Embodied Direct+Upkeep Cost via ARecipe^T + unitDirectUpkeepCents (propagates market upkeep costs through all recipe hops & loops)
  const embodiedSolve = solveLeontief(ARecipe, unitDirectUpkeepCents, n, { transpose: true });
  // 2) Fair-Value Equilibrium Price via APricePassThrough^T + unitFairAddedCents (price needed at every hop so every building hits 100% of its Target $/h after 2% exchange fee!)
  const equilibriumSolve = solveLeontief(APricePassThrough, unitFairAddedCents, n, { transpose: true });

  // Solve Economy-Wide Consumption & Demand: (I - ATotal) * x = d_final
  const exoSinksByMat = computeExogenousSinkDemand(gameData, sinkConfig);
  const dFinalVec = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const id = gameData.materials[i].id;
    dFinalVec[i] = exoSinksByMat[id]?.total || 0;
  }

  const demandSolve = solveLeontief(ATotal, dFinalVec, n, { transpose: false });

  // Decompose solved total production x_i into:
  //  - recipeIntermediateUnits (sum_j ARecipe[i,j] * x_j)
  //  - upkeepUnits (sum_j AUpkeep[i,j] * x_j, broken down into crew / power / kits / haul!)
  //  - finalSinkUnits (dFinalVec[i], broken down by sink category)
  const demandByMat = new Map();
  let totalEconomyLevels = 0;
  let totalEconomyMw = 0;
  const totalWorkers = { labourer: 0, technician: 0, engineer: 0, scientist: 0 };
  let totalMarketTurnoverCentsHr = 0;

  // First compute required building levels L_j for each recipe
  const levelsVec = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    const m = gameData.materials[j];
    const ue = unitEconomicsByMat.get(m.id);
    const totalOutHr = demandSolve.ok ? demandSolve.x[j] : dFinalVec[j];
    const lvls = ue?.outputPerHour > 0 ? totalOutHr / ue.outputPerHour : 0;
    levelsVec[j] = lvls;
    totalEconomyLevels += lvls;
    totalEconomyMw += lvls * (ue?.totalMw || 0);
    totalMarketTurnoverCentsHr += totalOutHr * (prices.get(m.id) || 0);

    const r = recipeByOutput.get(m.id);
    const b = r ? bldById.get(r.building) : null;
    if (b?.workers) {
      for (const [wType, cnt] of Object.entries(b.workers)) {
        totalWorkers[wType] = (totalWorkers[wType] || 0) + lvls * cnt;
      }
    }
  }

  // Accumulate exact upkeep breakdown per material across all active building levels L_j
  const upkeepBreakdownByMat = new Map(
    gameData.materials.map((m) => [m.id, { crew: 0, power: 0, kits: 0, haul: 0 }])
  );
  if (sinkConfig.includeUpkeepInDemandLoop !== false) {
    for (let j = 0; j < n; j++) {
      const lvls = levelsVec[j];
      if (lvls <= 0) continue;
      const mId = gameData.materials[j].id;
      const upk = upkeepDetailByMat.get(mId);
      if (!upk) continue;
      for (const [kId, rHr] of Object.entries(upk.crewItems)) {
        if (upkeepBreakdownByMat.has(kId)) upkeepBreakdownByMat.get(kId).crew += lvls * rHr;
      }
      for (const [kId, rHr] of Object.entries(upk.powerItems)) {
        if (upkeepBreakdownByMat.has(kId)) upkeepBreakdownByMat.get(kId).power += lvls * rHr;
      }
      for (const [kId, rHr] of Object.entries(upk.kitItems)) {
        if (upkeepBreakdownByMat.has(kId)) upkeepBreakdownByMat.get(kId).kits += lvls * rHr;
      }
      for (const [kId, rHr] of Object.entries(upk.haulItems)) {
        if (upkeepBreakdownByMat.has(kId)) upkeepBreakdownByMat.get(kId).haul += lvls * rHr;
      }
    }
  }

  for (let i = 0; i < n; i++) {
    const m = gameData.materials[i];
    const totalUnitsHr = demandSolve.ok ? demandSolve.x[i] : dFinalVec[i];
    let recipeIntermHr = 0;
    for (let j = 0; j < n; j++) {
      if (ARecipe[i * n + j] > 0) {
        recipeIntermHr += ARecipe[i * n + j] * (demandSolve.ok ? demandSolve.x[j] : dFinalVec[j]);
      }
    }
    const upkBreak = upkeepBreakdownByMat.get(m.id) || { crew: 0, power: 0, kits: 0, haul: 0 };
    const upkeepHr = upkBreak.crew + upkBreak.power + upkBreak.kits + upkBreak.haul;
    const finalHr = dFinalVec[i];
    const unitPrice = prices.get(m.id) || 0;

    demandByMat.set(m.id, {
      material: m.id,
      totalUnitsPerHour: totalUnitsHr,
      recipeIntermediateUnitsPerHour: recipeIntermHr,
      upkeepUnitsPerHour: upkeepHr,
      upkeepBreakdown: upkBreak,
      finalSinkUnitsPerHour: finalHr,
      finalSinkBreakdown: exoSinksByMat[m.id]?.byCategory || {},
      requiredLevels: levelsVec[i],
      turnoverCentsPerHour: totalUnitsHr * unitPrice,
    });
  }

  // Flow along each edge in units/h and $/h
  const graph = buildProductionGraph(gameData, upkeepCoeffs, {
    includeUpkeepEdges: Boolean(sinkConfig.showUpkeepEdgesInGraph),
  });

  for (const edge of graph.edges) {
    const targetIdx = matIndex.get(edge.target);
    const targetLevels = targetIdx !== undefined ? levelsVec[targetIdx] : 0;
    const sourcePrice = prices.get(edge.source) || 0;
    edge.economyUnitsPerHour = edge.unitsPerLevelHour * targetLevels;
    edge.economyCentsPerHour = edge.economyUnitsPerHour * sourcePrice;
    edge.levelCostCentsPerHour = edge.unitsPerLevelHour * sourcePrice;
  }

  return {
    gameData,
    prices,
    refPrices,
    upkeepCoeffs,
    ACostCoeff,
    ATotal,
    dFinalVec,
    unitEconomicsByMat,
    embodiedOpexByMat: new Map(
      gameData.materials.map((m, idx) => [m.id, embodiedSolve.ok ? embodiedSolve.x[idx] : 0])
    ),
    equilibriumPriceByMat: new Map(
      gameData.materials.map((m, idx) => [m.id, equilibriumSolve.ok ? equilibriumSolve.x[idx] : 0])
    ),
    demandByMat,
    solverHealth: {
      embodiedOk: embodiedSolve.ok && embodiedSolve.productive,
      equilibriumOk: equilibriumSolve.ok && equilibriumSolve.productive,
      demandOk: demandSolve.ok && demandSolve.productive,
      reason: demandSolve.reason || equilibriumSolve.reason || embodiedSolve.reason || null,
    },
    economySummary: {
      totalLevels: totalEconomyLevels,
      totalMw: totalEconomyMw,
      totalWorkers,
      totalCrewCount: Object.values(totalWorkers).reduce((a, b) => a + b, 0),
      totalMarketTurnoverCentsHr,
    },
    graph,
  };
}

/**
 * Simulate demand-driven source material & intermediate market price shifts + bounds:
 * - Tier 1 bounded by NPC Hub Reserve [bid_cents, ask_cents]
 * - Tier 2–5 bounded by [0.25× ref, 4× ref]
 * - Propagates both direct capacity scarcity (θ_i^ε_i) and partial upstream cost pass-through (γ)
 */
function simulateMarketScarcityPrices(
  baseline,
  proposed,
  modifiedGameData,
  market,
  sinkConfig,
  draft
) {
  const n = modifiedGameData.materials.length;
  const feeRate = Number(modifiedGameData.rules?.fee ?? 0.02);
  const scarcityCfg = {
    outputMaintenanceMode: 'maintain_final_sinks',
    elasticityStrength: 0.65,
    costPassThrough: 0.55,
    ...(sinkConfig?.scarcity || {}),
  };

  const strength = Math.max(0, Number(scarcityCfg.elasticityStrength) || 0);
  const passThrough = Math.min(1, Math.max(0, Number(scarcityCfg.costPassThrough ?? 0.55)));
  const draftLevelsByMat = new Map(
    (draft?.materials || []).map((dm) => [dm.id, dm.levels != null ? Number(dm.levels) : 0])
  );

  const basePriceVec = new Float64Array(n);
  const minCents = new Float64Array(n);
  const maxCents = new Float64Array(n);
  const baseLevels = new Float64Array(n);
  const installedSupplyHr = new Float64Array(n);
  const baseUnitCost = new Float64Array(n);

  for (let j = 0; j < n; j++) {
    const m = modifiedGameData.materials[j];
    const pBase = proposed.prices.get(m.id) || m.ref_cents || 100;
    basePriceVec[j] = pBase;
    const ref = m.ref_cents || pBase;
    const mkt = market?.[m.id];

    if (m.tier === 1) {
      const bid = mkt?.bid_cents ?? Math.round(ref * 0.5);
      const hubAsk = m.ask_cents ?? mkt?.ask_cents ?? Math.round(ref * 1.25);
      minCents[j] = Math.min(pBase, Math.max(1, Math.round(bid)));
      maxCents[j] = Math.max(pBase, Math.round(hubAsk));
    } else {
      minCents[j] = Math.min(pBase, Math.max(1, Math.round(ref * 0.25)));
      maxCents[j] = Math.max(pBase, Math.round(ref * 4));
    }

    const bDem = baseline.demandByMat.get(m.id);
    const bLvl = bDem ? bDem.requiredLevels : (draftLevelsByMat.get(m.id) || 0);
    baseLevels[j] = bLvl;

    const propUe = proposed.unitEconomicsByMat.get(m.id);
    installedSupplyHr[j] = bLvl * (propUe?.outputPerHour || 0);

    const baseUe = baseline.unitEconomicsByMat.get(m.id);
    if (baseUe && baseUe.hasRecipe && baseUe.outputPerHour > 0) {
      const p = baseUe.partsCentsPerHour;
      baseUnitCost[j] =
        (p.inputs + p.crew + p.power + p.kits + p.haul) / baseUe.outputPerHour;
    } else {
      let c = 0;
      for (let i = 0; i < n; i++) {
        c += proposed.ACostCoeff[i * n + j] * (proposed.prices.get(modifiedGameData.materials[i].id) || 0);
      }
      baseUnitCost[j] = c;
    }
  }

  // Day-1 demand if all existing buildings keep running their baseline levels L_base
  const day1DemandHr = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = proposed.dFinalVec[i];
    for (let j = 0; j < n; j++) {
      sum += proposed.ATotal[i * n + j] * installedSupplyHr[j];
    }
    day1DemandHr[i] = sum;
  }

  const pressureRatio = new Float64Array(n);
  const exponent = new Float64Array(n);
  const targetDemandHr = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const m = modifiedGameData.materials[i];
    const propDem = proposed.demandByMat.get(m.id);
    const activeDem =
      scarcityCfg.outputMaintenanceMode === 'fixed_building_levels'
        ? day1DemandHr[i]
        : (propDem?.totalUnitsPerHour || 0);
    targetDemandHr[i] = activeDem;

    if (activeDem < 1e-6 && installedSupplyHr[i] < 1e-6) {
      pressureRatio[i] = 1.0;
    } else if (installedSupplyHr[i] < 1e-6) {
      pressureRatio[i] = 8.0;
    } else {
      pressureRatio[i] = Math.min(20.0, Math.max(0.15, activeDem / installedSupplyHr[i]));
    }

    const r = proposed.graph.nodesById.get(m.id)?.recipe;
    if (!r) {
      exponent[i] = 0.5 * strength;
    } else if (r.deposit || r.needs) {
      exponent[i] = (m.tier >= 3 ? 0.85 : 0.65) * strength;
    } else if (
      m.industry === 'extraction' ||
      m.industry === 'agriculture' ||
      Object.keys(r.inputs || {}).length === 0
    ) {
      exponent[i] = (m.tier === 1 ? 0.38 : 0.60) * strength;
    } else {
      exponent[i] = 0.25 * strength;
    }
  }

  // Damped fixed-point solver for bounded market-clearing prices
  const simP = Float64Array.from(basePriceVec);
  const rawUnclamped = Float64Array.from(basePriceVec);
  const nextP = new Float64Array(n);

  for (let iter = 0; iter < 24; iter++) {
    for (let j = 0; j < n; j++) {
      const m = modifiedGameData.materials[j];
      const propUe = proposed.unitEconomicsByMat.get(m.id);
      const scarcityShift = basePriceVec[j] * Math.pow(pressureRatio[j], exponent[j]);

      let targetP = scarcityShift;
      if (propUe?.hasRecipe) {
        let propUnitCost = 0;
        for (let i = 0; i < n; i++) {
          const coeff = proposed.ACostCoeff[i * n + j];
          if (coeff > 0) propUnitCost += coeff * simP[i];
        }
        const deltaUnitCost = propUnitCost - baseUnitCost[j];
        targetP = scarcityShift + passThrough * (deltaUnitCost / Math.max(0.1, 1 - feeRate));
      }

      rawUnclamped[j] = targetP;
      const clamped = Math.min(maxCents[j], Math.max(minCents[j], targetP));
      nextP[j] = simP[j] + 0.7 * (clamped - simP[j]);
    }
    simP.set(nextP);
  }

  const byMat = new Map();
  for (let j = 0; j < n; j++) {
    const m = modifiedGameData.materials[j];
    const propUe = proposed.unitEconomicsByMat.get(m.id);
    const priceCents = simP[j];
    let scarcityNetHr = 0;
    let scarcityInputUpkeepHr = 0;
    let scarcitySalesHr = 0;

    if (propUe?.hasRecipe) {
      let unitCost = 0;
      for (let i = 0; i < n; i++) {
        const coeff = proposed.ACostCoeff[i * n + j];
        if (coeff > 0) unitCost += coeff * simP[i];
      }
      scarcitySalesHr = propUe.outputPerHour * priceCents * (1 - feeRate);
      scarcityInputUpkeepHr = propUe.outputPerHour * unitCost;
      scarcityNetHr = scarcitySalesHr - scarcityInputUpkeepHr;
    }

    const cappedAtHubAsk = m.tier === 1 && rawUnclamped[j] > maxCents[j] + 0.5;
    const flooredAtHubBid = m.tier === 1 && rawUnclamped[j] < minCents[j] - 0.5;
    const cappedAt4xRef = m.tier >= 2 && rawUnclamped[j] > maxCents[j] + 0.5;

    byMat.set(m.id, {
      simMarketPriceCents: priceCents,
      minPriceCents: minCents[j],
      maxPriceCents: maxCents[j],
      pressureRatio: pressureRatio[j],
      installedSupplyHr: installedSupplyHr[j],
      day1DemandHr: day1DemandHr[j],
      activeTargetDemandHr: targetDemandHr[j],
      scarcityNetCentsPerHour: scarcityNetHr,
      scarcityVsTarget:
        propUe?.targetCentsPerHour > 0 ? scarcityNetHr / propUe.targetCentsPerHour - 1 : 0,
      cappedAtHubAsk,
      flooredAtHubBid,
      cappedAt4xRef,
    });
  }

  return byMat;
}

/**
 * Full Baseline vs Proposed Balance & Demand Comparison.
 */
export function compareBalanceChange(
  baseGameData,
  market = {},
  draft = { materials: [], recipes: {} },
  { priceBasis = 'average', sinkConfig = DEFAULT_SINK_CONFIG, baselineSinkConfig = null } = {}
) {
  const baseRefPrices = resolvePriceMap(baseGameData, market, 'reference');
  const baseline = evaluateScenario(baseGameData, market, {
    priceBasis,
    sinkConfig: baselineSinkConfig || sinkConfig,
    baseRefPrices,
  });

  const modifiedGameData = applyDraftToGameData(baseGameData, draft);
  const proposed = evaluateScenario(modifiedGameData, market, {
    priceBasis,
    sinkConfig,
    baseRefPrices: resolvePriceMap(modifiedGameData, market, 'reference'),
  });

  // Identify edited / added material IDs
  const editedMaterialIds = new Set();
  for (const dm of draft?.materials || []) editedMaterialIds.add(dm.id);
  for (const rId of Object.keys(draft?.recipes || {})) {
    const r = modifiedGameData.recipes.find((x) => x.id === rId);
    if (r) editedMaterialIds.add(r.output);
  }

  // Compute hop distance downstream from edited materials on the proposed graph
  const hopDistanceFromEdits = new Map();
  if (editedMaterialIds.size > 0) {
    const outAdj = new Map();
    for (const e of proposed.graph.edges) {
      if (!outAdj.has(e.source)) outAdj.set(e.source, []);
      outAdj.get(e.source).push(e.target);
    }
    const q = [];
    for (const id of editedMaterialIds) {
      hopDistanceFromEdits.set(id, 0);
      q.push([id, 0]);
    }
    while (q.length > 0) {
      const [u, d] = q.shift();
      for (const v of outAdj.get(u) || []) {
        if (!hopDistanceFromEdits.has(v)) {
          hopDistanceFromEdits.set(v, d + 1);
          q.push([v, d + 1]);
        }
      }
    }
  }

  // Compute Cost-Ripple Pass-Through Net $/h:
  // If upstream equilibrium prices shift by ΔeqPrice[inp], how much does each downstream recipe's
  // hourly input + upkeep cost change if its own output market price stays sticky?
  const eqDeltaByMat = new Map();
  for (const m of modifiedGameData.materials) {
    const nowEq = proposed.equilibriumPriceByMat.get(m.id) ?? 0;
    const wasEq = baseline.equilibriumPriceByMat.get(m.id) ?? nowEq;
    eqDeltaByMat.set(m.id, nowEq - wasEq);
  }

  const scarcityByMat = simulateMarketScarcityPrices(
    baseline,
    proposed,
    modifiedGameData,
    market,
    sinkConfig,
    draft
  );

  const modMatById = new Map(modifiedGameData.materials.map((x) => [x.id, x]));
  const rows = [];
  const rowsById = new Map();
  const lints = [];

  for (const m of modifiedGameData.materials) {
    const baseUe = baseline.unitEconomicsByMat.get(m.id) || null;
    const propUe = proposed.unitEconomicsByMat.get(m.id);
    const baseDem = baseline.demandByMat.get(m.id) || null;
    const propDem = proposed.demandByMat.get(m.id);
    const sc = scarcityByMat.get(m.id);

    const baseOpex = baseline.embodiedOpexByMat.get(m.id) ?? null;
    const propOpex = proposed.embodiedOpexByMat.get(m.id) ?? 0;
    const baseEq = baseline.equilibriumPriceByMat.get(m.id) ?? null;
    const propEq = proposed.equilibriumPriceByMat.get(m.id) ?? 0;

    // Upstream cost-squeeze delta on this recipe's inputs + upkeep items per hour
    const node = proposed.graph.nodesById.get(m.id);
    const r = node?.recipe;
    let upstreamCostRippleHr = 0;
    if (r) {
      const runsHr = 60 / Math.max(1, r.minutes);
      for (const [inpId, inpQty] of Object.entries(r.inputs || {})) {
        upstreamCostRippleHr += inpQty * runsHr * (eqDeltaByMat.get(inpId) || 0);
      }
      if (sinkConfig.includeUpkeepInDemandLoop !== false && node?.building) {
        const upk = computeRecipeUpkeepPerLevelHour(
          r,
          node.building,
          modMatById,
          proposed.upkeepCoeffs
        );
        for (const mapObj of [upk.crewItems, upk.powerItems, upk.kitItems, upk.haulItems]) {
          for (const [upkId, rateHr] of Object.entries(mapObj)) {
            upstreamCostRippleHr += rateHr * (eqDeltaByMat.get(upkId) || 0);
          }
        }
      }
    }
    const rippleNetCentsPerHour = propUe.netCentsPerHour - upstreamCostRippleHr;
    const rippleVsTarget =
      propUe.targetCentsPerHour > 0 ? rippleNetCentsPerHour / propUe.targetCentsPerHour - 1 : 0;

    const stickyNetDelta = baseUe ? propUe.netCentsPerHour - baseUe.netCentsPerHour : propUe.netCentsPerHour;
    const rippleNetDelta = baseUe ? rippleNetCentsPerHour - baseUe.netCentsPerHour : rippleNetCentsPerHour;
    const scarcityNetDelta = baseUe
      ? sc.scarcityNetCentsPerHour - baseUe.netCentsPerHour
      : sc.scarcityNetCentsPerHour;
    const simPriceDelta = sc.simMarketPriceCents - propUe.unitPriceCents;
    const simPriceDeltaPct = propUe.unitPriceCents > 0 ? simPriceDelta / propUe.unitPriceCents : 0;

    const eqPriceDelta = baseEq !== null ? propEq - baseEq : 0;
    const eqPriceDeltaPct = baseEq && baseEq > 0 ? eqPriceDelta / baseEq : 0;
    const demandUnitsDelta = baseDem ? propDem.totalUnitsPerHour - baseDem.totalUnitsPerHour : propDem.totalUnitsPerHour;
    const demandLevelsDelta = baseDem ? propDem.requiredLevels - baseDem.requiredLevels : propDem.requiredLevels;

    const hopDist = hopDistanceFromEdits.has(m.id) ? hopDistanceFromEdits.get(m.id) : null;

    const row = {
      id: m.id,
      name: m.name,
      industry: m.industry,
      tier: m.tier,
      massKg: m.mass_kg,
      draft: Boolean(m.draft),
      isEdited: editedMaterialIds.has(m.id),
      hopDistance: hopDist,
      node,
      was: baseUe
        ? {
            netCentsPerHour: baseUe.netCentsPerHour,
            vsTarget: baseUe.vsTarget,
            unitPriceCents: baseUe.unitPriceCents,
            embodiedOpexCents: baseOpex,
            equilibriumPriceCents: baseEq,
            totalUnitsPerHour: baseDem?.totalUnitsPerHour ?? 0,
            requiredLevels: baseDem?.requiredLevels ?? 0,
          }
        : null,
      now: {
        ...propUe,
        embodiedOpexCents: propOpex,
        equilibriumPriceCents: propEq,
        rippleNetCentsPerHour,
        rippleVsTarget,
        upstreamCostRippleHr,
        simMarketPriceCents: sc.simMarketPriceCents,
        minPriceCents: sc.minPriceCents,
        maxPriceCents: sc.maxPriceCents,
        pressureRatio: sc.pressureRatio,
        installedSupplyHr: sc.installedSupplyHr,
        day1DemandHr: sc.day1DemandHr,
        scarcityNetCentsPerHour: sc.scarcityNetCentsPerHour,
        scarcityVsTarget: sc.scarcityVsTarget,
        cappedAtHubAsk: sc.cappedAtHubAsk,
        flooredAtHubBid: sc.flooredAtHubBid,
        cappedAt4xRef: sc.cappedAt4xRef,
        demand: propDem,
      },
      deltas: {
        stickyNetCentsPerHour: stickyNetDelta,
        rippleNetCentsPerHour: rippleNetDelta,
        scarcityNetCentsPerHour: scarcityNetDelta,
        simMarketPriceCents: simPriceDelta,
        simMarketPricePct: simPriceDeltaPct,
        eqPriceCents: eqPriceDelta,
        eqPricePct: eqPriceDeltaPct,
        demandUnitsPerHour: demandUnitsDelta,
        demandLevels: demandLevelsDelta,
      },
    };

    rows.push(row);
    rowsById.set(m.id, row);

    // Generate automated balance, scarcity & production chain lints
    if (sc.cappedAtHubAsk) {
      lints.push({
        severity: 'info',
        kind: 'hub_cap_hit',
        materialId: m.id,
        title: `${m.name} hits Tier 1 Hub Ask Cap (₡${(sc.maxPriceCents / 100).toFixed(2)})`,
        detail: `Demand surged ${(sc.pressureRatio * 100 - 100).toFixed(0)}% above installed mines; excess demand spills into NPC Hub reserve.`,
      });
    } else if (sc.cappedAt4xRef) {
      lints.push({
        severity: 'error',
        kind: 'ceiling_4x_hit',
        materialId: m.id,
        title: `${m.name} hits 4× Max Listing Cap (₡${(sc.maxPriceCents / 100).toFixed(2)})`,
        detail: `Severe T${m.tier} bottleneck (${sc.pressureRatio.toFixed(2)}× installed capacity) with no NPC Hub buffer.`,
      });
    }

    if (propUe.hasRecipe) {
      if (propUe.netCentsPerHour < 0) {
        lints.push({
          severity: 'error',
          kind: 'negative_profit',
          materialId: m.id,
          title: `${m.name} loses money (${(propUe.netCentsPerHour / 100).toFixed(0)} $/h)`,
          detail: `Inputs + upkeep exceed sale price at ${priceBasis} prices.`,
        });
      } else if (Math.abs(propUe.vsTarget) > 0.35) {
        lints.push({
          severity: 'warn',
          kind: 'target_outlier',
          materialId: m.id,
          title: `${m.name} is ${propUe.vsTarget > 0 ? '+' : ''}${Math.round(propUe.vsTarget * 100)}% vs Tier ${m.tier} target`,
          detail: `Earns ${(propUe.netCentsPerHour / 100).toFixed(0)} $/h vs ${(propUe.targetCentsPerHour / 100).toFixed(0)} $/h target.`,
        });
      }

      if (r?.needs) {
        for (const inpId of Object.keys(r.inputs || {})) {
          const inpNeeds = proposed.graph.nodesById.get(inpId)?.planetNeeds;
          if (!inpNeeds) continue;
          for (const [condKey, condVal] of Object.entries(r.needs)) {
            if (inpNeeds[condKey] && inpNeeds[condKey] !== condVal) {
              lints.push({
                severity: 'info',
                kind: 'planet_split',
                materialId: m.id,
                title: `Interplanetary lock: ${inpId} (${inpNeeds[condKey]}) → ${m.id} (${condVal})`,
                detail: `Cannot co-locate ${m.name} and ${inpId} on the same planet due to ${condKey} requirement.`,
              });
            }
          }
        }
      }
    }
  }

  // Annotate graph edges with baseline vs proposed flow deltas
  const baseEdgeMap = new Map(baseline.graph.edges.map((e) => [e.id, e]));
  for (const edge of proposed.graph.edges) {
    const bEdge = baseEdgeMap.get(edge.id);
    edge.deltaUnitsPerHour = edge.economyUnitsPerHour - (bEdge?.economyUnitsPerHour ?? 0);
    edge.deltaCentsPerHour = edge.economyCentsPerHour - (bEdge?.economyCentsPerHour ?? 0);
    edge.isNewEdge = !bEdge;
    if (edge.mixFit?.awkward && (editedMaterialIds.has(edge.source) || editedMaterialIds.has(edge.target))) {
      lints.push({
        severity: 'warn',
        kind: 'awkward_mix_ratio',
        materialId: edge.target,
        title: `Awkward base-mix ratio ${edge.mixFit.ratioLabel} (${edge.source} → ${edge.target})`,
        detail: `Needs ${edge.mixFit.prodLevels} levels of ${edge.source} to cleanly feed ${edge.mixFit.consLevels} levels of ${edge.target}.`,
      });
    }
  }

  // Build Industry × Tier Matrix (matching /docs/balance)
  const industries = modifiedGameData.industries.map((ind) => ind.id);
  const tiers = [1, 2, 3, 4, 5];
  const matrix = {};
  for (const ind of industries) {
    matrix[ind] = {};
    for (const t of tiers) {
      const cellRows = rows.filter((r) => r.industry === ind && r.tier === t && r.now.hasRecipe);
      if (cellRows.length === 0) {
        matrix[ind][t] = null;
        continue;
      }
      const meanStickyNet = cellRows.reduce((a, r) => a + r.now.netCentsPerHour, 0) / cellRows.length;
      const meanRippleNet = cellRows.reduce((a, r) => a + r.now.rippleNetCentsPerHour, 0) / cellRows.length;
      const meanScarcityNet =
        cellRows.reduce((a, r) => a + r.now.scarcityNetCentsPerHour, 0) / cellRows.length;
      const meanVsTarget = cellRows.reduce((a, r) => a + r.now.vsTarget, 0) / cellRows.length;
      const meanRippleVs = cellRows.reduce((a, r) => a + r.now.rippleVsTarget, 0) / cellRows.length;
      const meanScarcityVs =
        cellRows.reduce((a, r) => a + r.now.scarcityVsTarget, 0) / cellRows.length;
      const wasRows = cellRows.filter((r) => r.was);
      const wasMeanNet =
        wasRows.length > 0 ? wasRows.reduce((a, r) => a + r.was.netCentsPerHour, 0) / wasRows.length : undefined;
      const totalTurnoverHr = cellRows.reduce((a, r) => a + r.now.demand.turnoverCentsPerHour, 0);

      matrix[ind][t] = {
        industry: ind,
        tier: t,
        count: cellRows.length,
        meanStickyNetCents: meanStickyNet,
        meanRippleNetCents: meanRippleNet,
        meanScarcityNetCents: meanScarcityNet,
        meanVsTarget,
        meanRippleVsTarget: meanRippleVs,
        meanScarcityVsTarget: meanScarcityVs,
        wasMeanNetCents: wasMeanNet,
        totalTurnoverCentsHr: totalTurnoverHr,
      };
    }
  }

  // Affected rows ("Blast Radius") sorted by combined impact magnitude (including source price shifts & crowding out!)
  const affectedRows = rows
    .filter(
      (r) =>
        r.isEdited ||
        Math.abs(r.deltas.scarcityNetCentsPerHour) >= 50 ||
        Math.abs(r.deltas.stickyNetCentsPerHour) >= 50 ||
        Math.abs(r.deltas.rippleNetCentsPerHour) >= 50 ||
        Math.abs(r.deltas.simMarketPricePct) >= 0.005 ||
        Math.abs(r.deltas.eqPricePct) >= 0.005 ||
        Math.abs(r.deltas.demandLevels) >= 0.05
    )
    .sort((a, b) => {
      if (a.isEdited !== b.isEdited) return a.isEdited ? -1 : 1;
      const scoreA =
        Math.abs(a.deltas.scarcityNetCentsPerHour) +
        Math.abs(a.deltas.rippleNetCentsPerHour) +
        Math.abs(a.deltas.simMarketPricePct) * 25000 +
        Math.abs(a.deltas.demandLevels) * 5000;
      const scoreB =
        Math.abs(b.deltas.scarcityNetCentsPerHour) +
        Math.abs(b.deltas.rippleNetCentsPerHour) +
        Math.abs(b.deltas.simMarketPricePct) * 25000 +
        Math.abs(b.deltas.demandLevels) * 5000;
      return scoreB - scoreA;
    });

  return {
    priceBasis,
    hasChanges:
      editedMaterialIds.size > 0 ||
      Boolean(baselineSinkConfig && JSON.stringify(baselineSinkConfig) !== JSON.stringify(sinkConfig)),
    editedMaterialIds,
    baseline,
    proposed,
    rows,
    rowsById,
    affectedRows,
    matrix,
    lints,
  };
}
