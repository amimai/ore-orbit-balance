/**
 * Consumption Sink & Upkeep Demand Models for Ore & Orbit.
 *
 * Covers both:
 * 1. Endogenous Operational Upkeep Sinks (per active production building level per hour):
 *    - Crew Sustenance (habitat eats_per_hour scaled by worker count / capacity & strain)
 *    - Power Generation (generator / fission_plant / fusion_reactor burns_per_hour + uses_one_per_hours)
 *    - Building Kit Wear (1 / maintain_hours of build kit, scaled by planet kit_wear & strain)
 *    - Fleet Cargo Hauling (fuel / argon / fusion_fuel + repair_kit / heavy_repair_kit per ton-LY)
 *
 * 2. Exogenous Final Economy Sinks (hourly demand from colony growth, fleet, research, projects, amenities, fronts):
 *    - Base Construction & Expansion (kits across T1–T5 + HQ crew rations/water)
 *    - Shipbuilding & Patrol Flights (frames, hull plates/sections, engines, tanks, autopilot, repair kits, fuel)
 *    - Research Queues & Company Slot Unlocks (research_data, data_slate, data_matrix, data_vault, base_slot, fleet_slot, etc.)
 *    - Amenities (cantina, clinic, holo_theatre consumables)
 *    - Guild & Galactic Projects + Jump Gates (survey, beacon, gate, depot + daily jump_coil burn)
 *    - Faction Fronts & Colony Pets (front_basket deliveries + chicken_scratch -> eggs)
 */

export const SINK_CATEGORIES = [
  { id: 'construction', label: 'Base Construction & HQs', color: '#f59e0b' },
  { id: 'ships', label: 'Shipbuilding & Fleet Ops', color: '#3b82f6' },
  { id: 'research', label: 'Research & Slot Unlocks', color: '#a855f7' },
  { id: 'amenities', label: 'Colony Amenities', color: '#ec4899' },
  { id: 'projects', label: 'Guild & Galactic Projects', color: '#14b8a6' },
  { id: 'factions', label: 'Faction Fronts & Pets', color: '#ef4444' },
  { id: 'custom', label: 'Custom Pin Demand', color: '#eab308' },
];

export const DEFAULT_SINK_CONFIG = {
  presetId: 'mid_late_galaxy',
  // Operational / environment parameters (affect both $/h unit economics & endogenous upkeep loops)
  haulLy: 15,
  planetWearPct: 0,
  strainPct: 0,
  includeHabitatPower: false,
  includeUpkeepInDemandLoop: true,

  // Power generation mix (weights normalized automatically)
  powerMix: {
    generator: 55,
    fission_plant: 30,
    fusion_reactor: 15,
  },

  // Hauling fleet engine mix (weights normalized automatically)
  haulEngineMix: {
    chemical_engine: 60,
    ion_engine: 30,
    fusion_engine: 10,
  },
  haulHeavyFrameShare: 0.35,

  // Exogenous Macro Sink Drivers (represented for a reference active sector / 100-company cluster)
  activeHqCount: 120,
  newBuildingLevelsPerDay: {
    tier1: 90,   // basic_kit buildings
    tier2: 65,   // standard_kit buildings
    tier3: 32,   // advanced_kit buildings
    tier4: 14,   // industrial_kit late_build / amenities
    tier5: 6,    // elite_kit buildings / fusion / holo
  },

  fleet: {
    lightShipsBuiltPerDay: 8,
    avgLightCargoTons: 2000,
    heavyShipsBuiltPerDay: 1.5,
    avgHeavyCargoTons: 15000,
    enginesPerLightShip: 14,
    enginesPerHeavyShip: 65,
    tanksPerLightShip: 2,
    tanksPerHeavyShip: 10,
    autopilotShare: 0.85,
    extraPatrolKtLyPerHour: 180, // exploration/survey/empty-reposition kt·LY/h beyond recipe cargo hauling
    slotUnlocksPerDay: 3.5,
  },

  research: {
    tier1LevelsPerDay: 55, // uses research_data
    tier2LevelsPerDay: 30, // uses data_slate (from L13)
    tier3LevelsPerDay: 14, // uses data_matrix (from L25)
    tier4LevelsPerDay: 5,  // uses data_vault (from L40)
  },

  amenities: {
    cantinaLevels: 35,
    clinicLevels: 18,
    holoTheatreLevels: 8,
  },

  projects: {
    longDistanceSurveysPerWeek: 3,
    relayBeaconsPerWeek: 4,
    jumpGatesBuiltPerWeek: 1.5,
    guildDepotsPerWeek: 3,
    activeJumpGates: 12, // burns jump_coil daily (avg ~2 coils/day/gate)
  },

  factions: {
    frontDeliveriesUnitsPerHour: 40, // total units/h split across front_basket
    activeChickens: 45,
  },

  // Optional per-material manual final demand pins: { [materialId]: unitsPerHour }
  customDemand: {},

  // Market Scarcity & Demand -> Source Price Feedback configuration
  scarcity: {
    // 'maintain_final_sinks': solve Leontief (I - A_new)^-1 * d_final to maintain output levels
    // 'fixed_building_levels': hold current building run levels fixed (Day-1 demand/supply shock)
    outputMaintenanceMode: 'maintain_final_sinks',
    // Inverse supply elasticity multiplier (0 = infinite elastic supply, 0.65 = medium-run scarcity, 1.2 = acute fixed capacity)
    elasticityStrength: 0.65,
    // Fraction [0..1] of upstream input/upkeep cost changes passed through into downstream market prices
    costPassThrough: 0.55,
  },
};

export const SINK_PRESETS = {
  balance_baseline: {
    label: 'Docs/Balance Pure Baseline (T1 Gen, 15 LY, Mid Sinks)',
    patch: {
      presetId: 'balance_baseline',
      haulLy: 15,
      planetWearPct: 0,
      strainPct: 0,
      powerMix: { generator: 100, fission_plant: 0, fusion_reactor: 0 },
      haulEngineMix: { chemical_engine: 100, ion_engine: 0, fusion_engine: 0 },
      haulHeavyFrameShare: 0,
    },
  },
  early_colony: {
    label: 'Early Colony Wave (T1–T2 Boom)',
    patch: {
      presetId: 'early_colony',
      haulLy: 10,
      planetWearPct: 5,
      strainPct: 5,
      powerMix: { generator: 90, fission_plant: 10, fusion_reactor: 0 },
      haulEngineMix: { chemical_engine: 90, ion_engine: 10, fusion_engine: 0 },
      haulHeavyFrameShare: 0.1,
      activeHqCount: 180,
      newBuildingLevelsPerDay: { tier1: 180, tier2: 95, tier3: 15, tier4: 2, tier5: 0 },
      fleet: {
        ...DEFAULT_SINK_CONFIG.fleet,
        lightShipsBuiltPerDay: 16,
        heavyShipsBuiltPerDay: 0.2,
        extraPatrolKtLyPerHour: 120,
        slotUnlocksPerDay: 8,
      },
      research: { tier1LevelsPerDay: 110, tier2LevelsPerDay: 25, tier3LevelsPerDay: 3, tier4LevelsPerDay: 0 },
      amenities: { cantinaLevels: 15, clinicLevels: 3, holoTheatreLevels: 0 },
      projects: {
        longDistanceSurveysPerWeek: 5,
        relayBeaconsPerWeek: 2,
        jumpGatesBuiltPerWeek: 0.2,
        guildDepotsPerWeek: 4,
        activeJumpGates: 2,
      },
      factions: { frontDeliveriesUnitsPerHour: 30, activeChickens: 25 },
    },
  },
  mid_late_galaxy: {
    label: 'Mature Galaxy Economy (T1–T5 All Sinks)',
    patch: { ...DEFAULT_SINK_CONFIG, presetId: 'mid_late_galaxy' },
  },
  endgame_rim: {
    label: 'Endgame Rim & Megaprojects (Heavy T4–T5)',
    patch: {
      presetId: 'endgame_rim',
      haulLy: 28,
      planetWearPct: 15,
      strainPct: 12,
      powerMix: { generator: 15, fission_plant: 40, fusion_reactor: 45 },
      haulEngineMix: { chemical_engine: 20, ion_engine: 45, fusion_engine: 35 },
      haulHeavyFrameShare: 0.65,
      activeHqCount: 140,
      newBuildingLevelsPerDay: { tier1: 45, tier2: 55, tier3: 50, tier4: 32, tier5: 18 },
      fleet: {
        ...DEFAULT_SINK_CONFIG.fleet,
        lightShipsBuiltPerDay: 6,
        heavyShipsBuiltPerDay: 4.5,
        extraPatrolKtLyPerHour: 340,
        slotUnlocksPerDay: 2.5,
      },
      research: { tier1LevelsPerDay: 25, tier2LevelsPerDay: 35, tier3LevelsPerDay: 32, tier4LevelsPerDay: 18 },
      amenities: { cantinaLevels: 55, clinicLevels: 40, holoTheatreLevels: 28 },
      projects: {
        longDistanceSurveysPerWeek: 6,
        relayBeaconsPerWeek: 8,
        jumpGatesBuiltPerWeek: 4,
        guildDepotsPerWeek: 5,
        activeJumpGates: 35,
      },
      factions: { frontDeliveriesUnitsPerHour: 85, activeChickens: 80 },
    },
  },
  custom_only: {
    label: 'Isolated Chain Test (Zero Macro Sinks)',
    patch: {
      presetId: 'custom_only',
      activeHqCount: 0,
      newBuildingLevelsPerDay: { tier1: 0, tier2: 0, tier3: 0, tier4: 0, tier5: 0 },
      fleet: {
        ...DEFAULT_SINK_CONFIG.fleet,
        lightShipsBuiltPerDay: 0,
        heavyShipsBuiltPerDay: 0,
        extraPatrolKtLyPerHour: 0,
        slotUnlocksPerDay: 0,
      },
      research: { tier1LevelsPerDay: 0, tier2LevelsPerDay: 0, tier3LevelsPerDay: 0, tier4LevelsPerDay: 0 },
      amenities: { cantinaLevels: 0, clinicLevels: 0, holoTheatreLevels: 0 },
      projects: {
        longDistanceSurveysPerWeek: 0,
        relayBeaconsPerWeek: 0,
        jumpGatesBuiltPerWeek: 0,
        guildDepotsPerWeek: 0,
        activeJumpGates: 0,
      },
      factions: { frontDeliveriesUnitsPerHour: 0, activeChickens: 0 },
    },
  },
};

function normalizeWeights(obj) {
  const entries = Object.entries(obj || {}).map(([k, v]) => [k, Math.max(0, Number(v) || 0)]);
  const total = entries.reduce((acc, [, v]) => acc + v, 0);
  if (total <= 0) {
    const fallbackKey = entries[0]?.[0];
    return Object.fromEntries(entries.map(([k]) => [k, k === fallbackKey ? 1 : 0]));
  }
  return Object.fromEntries(entries.map(([k, v]) => [k, v / total]));
}

/**
 * Compute hourly consumption rates per 1 MW of power, per 1 worker of each type,
 * and per 1 ton-LY of hauling under the active sinkConfig.
 */
export function buildUpkeepCoefficients(gameData, sinkConfig = DEFAULT_SINK_CONFIG) {
  const cfg = { ...DEFAULT_SINK_CONFIG, ...sinkConfig };
  const bldById = new Map(gameData.buildings.map((b) => [b.id, b]));
  const strainMult = 1 + Math.max(0, Number(cfg.strainPct) || 0) / 100;
  const kitWearMult = 1 + (Math.max(0, Number(cfg.planetWearPct) || 0) + Math.max(0, Number(cfg.strainPct) || 0)) / 100;

  // 1. Habitat consumption & capex per worker
  const workerProfile = {};
  for (const b of gameData.buildings) {
    if (b.kind !== 'habitat' || !b.houses) continue;
    const [workerType, capacity] = Object.entries(b.houses)[0] || [];
    if (!workerType || !capacity) continue;
    const itemsPerHour = {};
    for (const [matId, qtyPerHour] of Object.entries(b.eats_per_hour || {})) {
      itemsPerHour[matId] = (qtyPerHour / capacity) * strainMult;
    }
    const buildKitsPerWorker = {};
    for (const [kitId, qty] of Object.entries(b.build || {})) {
      buildKitsPerWorker[kitId] = qty / capacity;
    }
    workerProfile[workerType] = {
      habitatId: b.id,
      capacity,
      powerMwPerWorker: cfg.includeHabitatPower ? Math.abs(b.power_mw || 0) / capacity : 0,
      itemsPerHour,
      buildKitsPerWorker,
    };
  }

  // 2. Power generation consumption & capex per 1 MW
  const genWeights = normalizeWeights(cfg.powerMix);
  const itemsPerMwHour = {};
  const buildKitsPerMw = {};
  for (const [genId, share] of Object.entries(genWeights)) {
    if (share <= 0) continue;
    const gb = bldById.get(genId);
    if (!gb || !gb.power_mw) continue;
    const mw = gb.power_mw;
    for (const [matId, burnHr] of Object.entries(gb.burns_per_hour || {})) {
      // Generator fuel burn scales with strain; cooling water also scales proportionally
      itemsPerMwHour[matId] = (itemsPerMwHour[matId] || 0) + (share * burnHr * strainMult) / mw;
    }
    for (const [matId, everyHours] of Object.entries(gb.uses_one_per_hours || {})) {
      itemsPerMwHour[matId] = (itemsPerMwHour[matId] || 0) + (share * (1 / everyHours)) / mw;
    }
    for (const [kitId, qty] of Object.entries(gb.build || {})) {
      buildKitsPerMw[kitId] = (buildKitsPerMw[kitId] || 0) + (share * qty) / mw;
    }
  }

  // 3. Hauling consumption per 1 metric ton moved over haulLy
  const shipsRule = gameData.rules?.ships || {};
  const engWeights = normalizeWeights(cfg.haulEngineMix);
  const heavyShare = Math.min(1, Math.max(0, Number(cfg.haulHeavyFrameShare) || 0));
  const lightShare = 1 - heavyShare;
  const haulLy = Math.max(0, Number(cfg.haulLy) || 0);

  const tPerEngineAvg =
    lightShare * (shipsRule.t_per_engine?.light_frame || 114) +
    heavyShare * (shipsRule.t_per_engine?.heavy_frame || 228);

  const itemsPerTonMoved = {};
  if (haulLy > 0) {
    for (const [engId, share] of Object.entries(engWeights)) {
      if (share <= 0) continue;
      const eng = shipsRule.engines?.[engId];
      if (!eng) continue;
      // Cargo leg + empty return engine burn per ton per LY
      const fuelPerTonLy =
        ((eng.burn_t_ly || 0) + (1.6 * (eng.burn_engine_ly || 0)) / Math.max(1, tPerEngineAvg)) * strainMult;
      const fuelId = eng.fuel;
      itemsPerTonMoved[fuelId] = (itemsPerTonMoved[fuelId] || 0) + share * fuelPerTonLy * haulLy;
    }

    const repPerTonLy = (shipsRule.repair_kits_per_ly_kt || 0.072) / 1000;
    const lightRep = shipsRule.repair_kits?.light_frame || { repair_kit: 1 };
    const heavyRep = shipsRule.repair_kits?.heavy_frame || { heavy_repair_kit: 1, repair_kit: 2 };
    const heavyNorm = Object.values(heavyRep).reduce((a, b) => a + b, 0) || 1;

    for (const [kitId, w] of Object.entries(lightRep)) {
      itemsPerTonMoved[kitId] = (itemsPerTonMoved[kitId] || 0) + lightShare * w * repPerTonLy * haulLy;
    }
    for (const [kitId, w] of Object.entries(heavyRep)) {
      itemsPerTonMoved[kitId] =
        (itemsPerTonMoved[kitId] || 0) + heavyShare * (w / heavyNorm) * repPerTonLy * haulLy;
    }
  }

  // Warehouse storage capex reference
  const warehouse = bldById.get('warehouse');
  const warehouseKitsPerTon = {};
  if (warehouse && warehouse.storage_t) {
    for (const [kitId, qty] of Object.entries(warehouse.build || {})) {
      warehouseKitsPerTon[kitId] = qty / warehouse.storage_t;
    }
  }

  return {
    strainMult,
    kitWearMult,
    haulLy,
    workerProfile,
    itemsPerMwHour,
    buildKitsPerMw,
    itemsPerTonMoved,
    warehouseKitsPerTon,
  };
}

/**
 * Compute hourly upkeep item consumption for 1 level of a specific recipe.
 */
export function computeRecipeUpkeepPerLevelHour(recipe, building, matById, upkeepCoeffs) {
  const crewItems = {};
  const powerItems = {};
  const kitItems = {};
  const haulItems = {};

  if (!building) {
    return { crewItems, powerItems, kitItems, haulItems, totalMw: 0, massTonsPerHour: 0 };
  }

  let extraHabMw = 0;
  for (const [wType, count] of Object.entries(building.workers || {})) {
    const prof = upkeepCoeffs.workerProfile[wType];
    if (!prof) continue;
    extraHabMw += count * prof.powerMwPerWorker;
    for (const [matId, rate] of Object.entries(prof.itemsPerHour)) {
      crewItems[matId] = (crewItems[matId] || 0) + count * rate;
    }
  }

  const totalMw = Math.abs(building.power_mw || 0) + extraHabMw;
  for (const [matId, ratePerMw] of Object.entries(upkeepCoeffs.itemsPerMwHour)) {
    powerItems[matId] = (powerItems[matId] || 0) + totalMw * ratePerMw;
  }

  if (building.maintain_hours && building.maintain_hours > 0) {
    const effectiveHours = building.maintain_hours / upkeepCoeffs.kitWearMult;
    // Production buildings wear 1 unit of their primary build kit every maintain_hours
    const primaryKit = Object.keys(building.build || {})[0];
    if (primaryKit) {
      kitItems[primaryKit] = (kitItems[primaryKit] || 0) + 1 / effectiveHours;
    }
  }

  const runsPerHour = 60 / Math.max(1, recipe.minutes);
  const outMat = matById.get(recipe.output);
  let massKgPerHour = (recipe.qty || 0) * runsPerHour * (outMat?.mass_kg || 0);
  for (const [inpId, inpQty] of Object.entries(recipe.inputs || {})) {
    const inpMat = matById.get(inpId);
    massKgPerHour += inpQty * runsPerHour * (inpMat?.mass_kg || 0);
  }
  const massTonsPerHour = massKgPerHour / 1000;

  for (const [matId, ratePerTon] of Object.entries(upkeepCoeffs.itemsPerTonMoved)) {
    haulItems[matId] = (haulItems[matId] || 0) + massTonsPerHour * ratePerTon;
  }

  return {
    crewItems,
    powerItems,
    kitItems,
    haulItems,
    totalMw,
    massTonsPerHour,
  };
}

/**
 * Compute exogenous Final Consumption Sinks (units/hour per material, broken down by sink category).
 */
export function computeExogenousSinkDemand(gameData, sinkConfig = DEFAULT_SINK_CONFIG) {
  const cfg = {
    ...DEFAULT_SINK_CONFIG,
    ...sinkConfig,
    newBuildingLevelsPerDay: {
      ...DEFAULT_SINK_CONFIG.newBuildingLevelsPerDay,
      ...(sinkConfig?.newBuildingLevelsPerDay || {}),
    },
    fleet: { ...DEFAULT_SINK_CONFIG.fleet, ...(sinkConfig?.fleet || {}) },
    research: { ...DEFAULT_SINK_CONFIG.research, ...(sinkConfig?.research || {}) },
    amenities: { ...DEFAULT_SINK_CONFIG.amenities, ...(sinkConfig?.amenities || {}) },
    projects: { ...DEFAULT_SINK_CONFIG.projects, ...(sinkConfig?.projects || {}) },
    factions: { ...DEFAULT_SINK_CONFIG.factions, ...(sinkConfig?.factions || {}) },
    customDemand: { ...(sinkConfig?.customDemand || {}) },
  };

  const matIds = new Set(gameData.materials.map((m) => m.id));
  const bldById = new Map(gameData.buildings.map((b) => [b.id, b]));
  const byMaterial = {};
  for (const id of matIds) {
    byMaterial[id] = {
      total: 0,
      byCategory: {
        construction: 0,
        ships: 0,
        research: 0,
        amenities: 0,
        projects: 0,
        factions: 0,
        custom: 0,
      },
    };
  }

  const addSink = (matId, category, unitsPerHour) => {
    if (!matIds.has(matId) || !Number.isFinite(unitsPerHour) || unitsPerHour <= 0) return;
    byMaterial[matId].byCategory[category] += unitsPerHour;
    byMaterial[matId].total += unitsPerHour;
  };

  // 1. Base Construction & Active HQs
  const hq = bldById.get('hq');
  if (hq && cfg.activeHqCount > 0) {
    for (const [matId, perHr] of Object.entries(hq.eats_per_hour || {})) {
      addSink(matId, 'construction', cfg.activeHqCount * perHr);
    }
  }
  const lvls = cfg.newBuildingLevelsPerDay;
  // Average kit quantities from game-data building definitions:
  // T1: ~56 basic_kit, T2: ~94 standard_kit, T3: ~29 advanced_kit, T4: ~7 industrial_kit, T5: ~9 elite_kit
  addSink('basic_kit', 'construction', ((lvls.tier1 || 0) * 56) / 24);
  addSink('standard_kit', 'construction', ((lvls.tier2 || 0) * 94) / 24);
  addSink('advanced_kit', 'construction', ((lvls.tier3 || 0) * 29) / 24);
  addSink('industrial_kit', 'construction', ((lvls.tier4 || 0) * 7) / 24);
  addSink('elite_kit', 'construction', ((lvls.tier5 || 0) * 9) / 24);

  // 2. Shipbuilding, Upgrades & Patrol Fleet Operations
  const shipsRule = gameData.rules?.ships || {};
  const engWeights = normalizeWeights(cfg.haulEngineMix);
  const f = cfg.fleet;

  if (f.lightShipsBuiltPerDay > 0) {
    const rateHr = f.lightShipsBuiltPerDay / 24;
    const perT = shipsRule.per_t?.light_frame || { light_frame: 500, hull_plate: 50 };
    for (const [partId, tonsPerUnit] of Object.entries(perT)) {
      addSink(partId, 'ships', rateHr * Math.ceil(f.avgLightCargoTons / tonsPerUnit));
    }
    for (const [engId, share] of Object.entries(engWeights)) {
      addSink(engId, 'ships', rateHr * f.enginesPerLightShip * share);
    }
    addSink('fuel_tank', 'ships', rateHr * f.tanksPerLightShip);
    addSink('autopilot', 'ships', rateHr * f.autopilotShare);
  }

  if (f.heavyShipsBuiltPerDay > 0) {
    const rateHr = f.heavyShipsBuiltPerDay / 24;
    const perT = shipsRule.per_t?.heavy_frame || {
      heavy_frame: 5000,
      hull_plate: 100,
      cargo_section: 500,
      hull_section: 1000,
      rad_shield: 1000,
    };
    for (const [partId, tonsPerUnit] of Object.entries(perT)) {
      addSink(partId, 'ships', rateHr * Math.ceil(f.avgHeavyCargoTons / tonsPerUnit));
    }
    for (const [engId, share] of Object.entries(engWeights)) {
      addSink(engId, 'ships', rateHr * f.enginesPerHeavyShip * share);
    }
    addSink('fuel_tank', 'ships', rateHr * f.tanksPerHeavyShip);
    addSink('autopilot', 'ships', rateHr * f.autopilotShare);
  }

  if (f.extraPatrolKtLyPerHour > 0) {
    const tonLyHr = f.extraPatrolKtLyPerHour * 1000;
    for (const [engId, share] of Object.entries(engWeights)) {
      const eng = shipsRule.engines?.[engId];
      if (!eng) continue;
      const burnPerTonLy = (eng.burn_t_ly || 0) + (eng.burn_engine_ly || 0) / 150;
      addSink(eng.fuel, 'ships', tonLyHr * share * burnPerTonLy);
    }
    const repUnitsHr = f.extraPatrolKtLyPerHour * (shipsRule.repair_kits_per_ly_kt || 0.072);
    const heavyShare = Math.min(1, Math.max(0, Number(cfg.haulHeavyFrameShare) || 0));
    addSink('repair_kit', 'ships', repUnitsHr * (1 - heavyShare * 0.5));
    addSink('heavy_repair_kit', 'ships', repUnitsHr * heavyShare * 0.5);
  }

  if (f.slotUnlocksPerDay > 0) {
    const unlockHr = f.slotUnlocksPerDay / 24;
    addSink('fleet_slot', 'research', unlockHr * 0.55);
    addSink('base_slot', 'research', unlockHr * 0.25);
    addSink('partitions', 'research', unlockHr * 0.1);
    addSink('holdback', 'research', unlockHr * 0.1);
  }

  // 3. Research Queues (using base_cost & advanced data_each scaling from gameData.research)
  const resDef = gameData.research || { base_cost: 159, growth: 1.15, advanced: [] };
  const baseDataCost = resDef.base_cost || 159;
  // Representative average level data cost in each bracket:
  // L1-12 avg ~ L6 (159 * 1.15^5 ≈ 320 research_data)
  // L13-24 avg ~ L18 (159 * 1.15^17 / 6 ≈ 285 data_slate)
  // L25-39 avg ~ L31 (159 * 1.15^30 / 25 ≈ 420 data_matrix)
  // L40+ avg ~ L44 (159 * 1.15^43 / 72 ≈ 900 data_vault -> scaled to practical batch sizes)
  addSink('research_data', 'research', ((cfg.research.tier1LevelsPerDay || 0) * baseDataCost * 1.8) / 24);
  addSink('data_slate', 'research', ((cfg.research.tier2LevelsPerDay || 0) * 65) / 24);
  addSink('data_matrix', 'research', ((cfg.research.tier3LevelsPerDay || 0) * 48) / 24);
  addSink('data_vault', 'research', ((cfg.research.tier4LevelsPerDay || 0) * 32) / 24);

  // 4. Colony Amenities
  const amenityLevels = {
    cantina: cfg.amenities.cantinaLevels || 0,
    clinic: cfg.amenities.clinicLevels || 0,
    holo_theatre: cfg.amenities.holoTheatreLevels || 0,
  };
  for (const [amId, lv] of Object.entries(amenityLevels)) {
    if (lv <= 0) continue;
    const ab = bldById.get(amId);
    if (!ab) continue;
    for (const [matId, everyHours] of Object.entries(ab.uses_one_per_hours || {})) {
      addSink(matId, 'amenities', lv * (1 / everyHours));
    }
  }

  // 5. Guild & Galactic Projects + Active Jump Gates
  const projKinds = gameData.rules?.projects?.kinds || {};
  const projectRatesPerHour = {
    long_distance_survey: (cfg.projects.longDistanceSurveysPerWeek || 0) / 168,
    relay_beacon: (cfg.projects.relayBeaconsPerWeek || 0) / 168,
    jump_gate: (cfg.projects.jumpGatesBuiltPerWeek || 0) / 168,
    depot: (cfg.projects.guildDepotsPerWeek || 0) / 168,
  };
  const matRefById = new Map(gameData.materials.map((m) => [m.id, m.ref_cents || 1000]));
  // Target ~₡1.5M worth of materials per project contribution batch divided equally by value across listed materials
  const projectBudgetCents = 1_500_000;
  for (const [pKey, buildsPerHr] of Object.entries(projectRatesPerHour)) {
    if (buildsPerHr <= 0) continue;
    const mats = projKinds[pKey]?.materials || [];
    if (!mats.length) continue;
    const shareCents = projectBudgetCents / mats.length;
    for (const mId of mats) {
      const unitCents = Math.max(100, matRefById.get(mId) || 1000);
      addSink(mId, 'projects', buildsPerHr * (shareCents / unitCents));
    }
  }
  if (cfg.projects.activeJumpGates > 0) {
    // Jump gates burn 1, 2, or 4 jump_coils per day by level (avg 2/day)
    addSink('jump_coil', 'projects', (cfg.projects.activeJumpGates * 2) / 24);
  }

  // 6. Faction Front Basket & Colony Pets
  const basket = gameData.rules?.factions?.front_basket || [];
  if (basket.length > 0 && cfg.factions.frontDeliveriesUnitsPerHour > 0) {
    const perItemHr = cfg.factions.frontDeliveriesUnitsPerHour / basket.length;
    for (const mId of basket) {
      addSink(mId, 'factions', perItemHr);
    }
  }
  if (cfg.factions.activeChickens > 0) {
    addSink('chicken_scratch', 'factions', cfg.factions.activeChickens * 0.25);
  }

  // 7. Manual Custom Demand Pins
  for (const [matId, unitsHr] of Object.entries(cfg.customDemand || {})) {
    addSink(matId, 'custom', Number(unitsHr) || 0);
  }

  return byMaterial;
}

/**
 * Map every material to the non-recipe systems that consume it (for UI badges & sink filtering).
 */
export function catalogMaterialSinkTags(gameData) {
  const tagsByMat = new Map(gameData.materials.map((m) => [m.id, new Set()]));
  const add = (id, tag) => {
    if (tagsByMat.has(id)) tagsByMat.get(id).add(tag);
  };

  for (const b of gameData.buildings) {
    if (b.kind === 'habitat' || b.kind === 'hq') {
      for (const k of Object.keys(b.eats_per_hour || {})) add(k, 'crew_food');
    }
    if (b.kind === 'generator') {
      for (const k of Object.keys(b.burns_per_hour || {})) add(k, 'power_fuel');
      for (const k of Object.keys(b.uses_one_per_hours || {})) add(k, 'power_fuel');
    }
    if (b.kind === 'amenity') {
      for (const k of Object.keys(b.uses_one_per_hours || {})) add(k, 'amenity');
    }
    for (const k of Object.keys(b.build || {})) add(k, 'construction_kit');
    for (const lb of b.late_build || []) add(lb.kit, 'construction_kit');
  }

  const ships = gameData.rules?.ships || {};
  for (const k of Object.keys(ships.frames || {})) add(k, 'shipbuilding');
  for (const perT of Object.values(ships.per_t || {})) {
    for (const k of Object.keys(perT)) add(k, 'shipbuilding');
  }
  for (const k of Object.keys(ships.fittings || {})) add(k, 'shipbuilding');
  for (const [engId, eng] of Object.entries(ships.engines || {})) {
    add(engId, 'shipbuilding');
    if (eng.fuel) add(eng.fuel, 'ship_fuel');
  }
  add('fuel_tank', 'shipbuilding');
  add('repair_kit', 'ship_repair');
  add('heavy_repair_kit', 'ship_repair');

  add('research_data', 'research');
  for (const adv of gameData.research?.advanced || []) {
    add(adv.material, 'research');
  }
  for (const u of gameData.company_unlocks || []) {
    if (u.item) add(u.item, 'unlock');
  }
  for (const p of Object.values(gameData.rules?.projects?.kinds || {})) {
    for (const m of p.materials || []) add(m, 'project');
  }
  for (const m of gameData.rules?.factions?.front_basket || []) {
    add(m, 'faction_front');
  }
  add('chicken_scratch', 'pet_upkeep');

  return Object.fromEntries([...tagsByMat.entries()].map(([k, s]) => [k, [...s]]));
}
