/**
 * Shared formatting helpers, color palettes, and preset scenarios for the UI.
 */

export const INDUSTRY_META = {
  extraction: { label: 'Extraction', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.14)' },
  refining: { label: 'Refining', color: '#fb7185', bg: 'rgba(251, 113, 133, 0.14)' },
  chemicals: { label: 'Chemicals', color: '#2dd4bf', bg: 'rgba(45, 212, 191, 0.14)' },
  agriculture: { label: 'Agriculture', color: '#4ade80', bg: 'rgba(74, 222, 128, 0.14)' },
  provisions: { label: 'Provisions', color: '#f472b6', bg: 'rgba(244, 114, 182, 0.14)' },
  fabrication: { label: 'Fabrication', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.14)' },
  science: { label: 'Science', color: '#a78bfa', bg: 'rgba(167, 139, 250, 0.14)' },
  construction: { label: 'Construction', color: '#fb923c', bg: 'rgba(251, 146, 60, 0.14)' },
};

export const COST_PARTS_META = [
  { id: 'inputs', label: 'Inputs', color: '#0891b2', tip: 'Direct recipe input materials' },
  { id: 'crew', label: 'Crew', color: '#a855f7', tip: 'Habitat food, water, and crew consumables' },
  { id: 'power', label: 'Power', color: '#d97706', tip: 'Generator fuel, water, and upkeep kits' },
  { id: 'kits', label: 'Kits', color: '#db2777', tip: 'Building maintenance kit wear' },
  { id: 'haul', label: 'Haul', color: '#2563eb', tip: 'Ship fuel and repair kits to haul inputs & outputs' },
];

export const NET_PROFIT_COLOR = '#22c55e';

export const DEMAND_PARTS_META = [
  { id: 'recipe', label: 'Recipe Inputs', color: '#06b6d4' },
  { id: 'crew', label: 'Crew Upkeep', color: '#a855f7' },
  { id: 'power', label: 'Power Fuel', color: '#f59e0b' },
  { id: 'kits', label: 'Kit Wear', color: '#ec4899' },
  { id: 'haul', label: 'Haul Burn', color: '#3b82f6' },
  { id: 'sink', label: 'Final Sinks', color: '#10b981' },
];

export const SINK_TAG_LABELS = {
  crew_food: 'Crew Sustenance',
  power_fuel: 'Power Gen',
  amenity: 'Amenity',
  construction_kit: 'Build/Maintain Kit',
  shipbuilding: 'Shipbuilding',
  ship_fuel: 'Ship Fuel',
  ship_repair: 'Ship Repair',
  research: 'Research',
  unlock: 'Slot Unlock',
  project: 'Megaproject',
  faction_front: 'Faction Front',
  pet_upkeep: 'Colony Pet',
};

export function formatMoneyCents(cents, { compact = false, decimals = 0 } = {}) {
  if (!Number.isFinite(cents)) return '—';
  const sign = cents < 0 ? '−' : '';
  const dollars = Math.abs(cents) / 100;
  if (compact) {
    if (dollars >= 1_000_000) return `${sign}₡${(dollars / 1_000_000).toFixed(2)}M`;
    if (dollars >= 10_000) return `${sign}₡${(dollars / 1_000).toFixed(1)}k`;
  }
  if (dollars < 10 && decimals === 0) {
    return `${sign}₡${dollars.toFixed(2)}`;
  }
  return `${sign}₡${dollars.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatSignedMoneyCents(cents, opts = {}) {
  if (!Number.isFinite(cents) || Math.abs(cents) < 1) return '0';
  const prefix = cents > 0 ? '+' : '−';
  return `${prefix}${formatMoneyCents(Math.abs(cents), opts)}`;
}

export function formatPct(ratio, { signed = true, digits = 1 } = {}) {
  if (!Number.isFinite(ratio)) return '—';
  const pct = ratio * 100;
  if (Math.abs(pct) < 0.05) return '0%';
  const prefix = signed && pct > 0 ? '+' : pct < 0 ? '−' : '';
  return `${prefix}${Math.abs(pct).toFixed(digits)}%`;
}

export function formatRate(num, suffix = '/h') {
  if (!Number.isFinite(num)) return '—';
  if (Math.abs(num) < 1e-4) return `0${suffix}`;
  const abs = Math.abs(num);
  const sign = num < 0 ? '−' : '';
  if (abs >= 1000) {
    return `${sign}${(abs / 1000).toFixed(1)}k${suffix}`;
  }
  if (abs >= 100) return `${sign}${Math.round(abs)}${suffix}`;
  if (abs >= 10) return `${sign}${abs.toFixed(1)}${suffix}`;
  return `${sign}${abs.toFixed(2)}${suffix}`;
}

export function formatSignedRate(num, suffix = '') {
  if (!Number.isFinite(num) || Math.abs(num) < 1e-3) return '0';
  const prefix = num > 0 ? '+' : '−';
  return `${prefix}${formatRate(Math.abs(num), suffix)}`;
}

export function humanizeId(id) {
  if (!id) return '';
  return id
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Built-in 1-click sample what-if scenarios grounded in real Ore & Orbit recipes.
 */
export function buildPresetWhatIfScenarios(gameData) {
  const byOutput = new Map(gameData.recipes.map((r) => [r.output, r]));
  const scenarios = [];

  const flux = byOutput.get('flux');
  if (flux) {
    scenarios.push({
      id: 'double_flux_batch',
      label: 'Batch Test: 2× Flux Run Size',
      description: 'Doubles flux minutes, qty, and inputs proportionally (keeps unit cost flat while shifting mix ergonomics).',
      buildDraft: () => ({
        materials: [],
        recipes: {
          [flux.id]: {
            id: flux.id,
            building: flux.building,
            minutes: flux.minutes * 2,
            qty: flux.qty * 2,
            inputs: Object.fromEntries(Object.entries(flux.inputs).map(([k, v]) => [k, v * 2])),
          },
        },
      }),
    });
  }

  const steel = byOutput.get('steel');
  if (steel) {
    scenarios.push({
      id: 'steel_iron_hike',
      label: 'Cost Squeeze: +50% Iron in Steel',
      description: 'Increases iron_ingot input in steel by 50%, rippling into kits, hull_plate, ship frames, and upkeep.',
      buildDraft: () => ({
        materials: [],
        recipes: {
          [steel.id]: {
            id: steel.id,
            building: steel.building,
            minutes: steel.minutes,
            qty: steel.qty,
            inputs: {
              ...steel.inputs,
              iron_ingot: Math.max(1, Math.round((steel.inputs.iron_ingot || 2) * 1.5)),
            },
          },
        },
      }),
    });
  }

  const supercond = byOutput.get('superconductor');
  if (supercond) {
    scenarios.push({
      id: 'superconductor_buff',
      label: 'Tech Buff: Superconductor Qty +50%',
      description: 'Boosts superconductor output per run from 2 → 3, lowering T4/T5 ion_engine, quantum_core & jump_coil costs.',
      buildDraft: () => ({
        materials: [],
        recipes: {
          [supercond.id]: {
            id: supercond.id,
            building: supercond.building,
            minutes: supercond.minutes,
            qty: Math.round(supercond.qty * 1.5),
            inputs: { ...supercond.inputs },
          },
        },
      }),
    });
  }

  const fuel = byOutput.get('fuel');
  if (fuel) {
    scenarios.push({
      id: 'fuel_bottleneck',
      label: 'Upkeep Shock: Fuel Takes 2× Time',
      description: 'Doubles fuel run duration, testing generator power & fleet hauling cost ripples across every industry.',
      buildDraft: () => ({
        materials: [],
        recipes: {
          [fuel.id]: {
            id: fuel.id,
            building: fuel.building,
            minutes: fuel.minutes * 2,
            qty: fuel.qty,
            inputs: { ...fuel.inputs },
          },
        },
      }),
    });
  }

  const basicKit = byOutput.get('basic_kit');
  if (basicKit) {
    scenarios.push({
      id: 'copper_crowding_out',
      label: 'Source Scarcity: Add Copper Wire to Basic Kit',
      description: 'Adds copper_wire×4 to basic_kit, spiking copper_ore & copper_wire prices while crowding out circuit_board.',
      buildDraft: () => ({
        materials: [],
        recipes: {
          [basicKit.id]: {
            id: basicKit.id,
            building: basicKit.building,
            minutes: basicKit.minutes,
            qty: basicKit.qty,
            inputs: {
              ...basicKit.inputs,
              copper_wire: 4,
            },
          },
        },
      }),
    });
  }

  return scenarios;
}
