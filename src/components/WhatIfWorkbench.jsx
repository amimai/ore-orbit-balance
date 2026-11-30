import React, { useMemo, useState } from 'react';
import {
  Flame,
  Plus,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';

import { SINK_PRESETS } from '../engine/sinks.js';
import { INDUSTRY_META, buildPresetWhatIfScenarios } from '../format.js';

function RecipeEditorCard({
  recipeEdit,
  baseRecipe,
  baseMaterial,
  buildingsForIndustry,
  allMaterials,
  onUpdate,
  onRemove,
  onSelectMat,
}) {
  const usedInputs = new Set(Object.keys(recipeEdit.inputs || {}));
  const availableToAdd = allMaterials.filter(
    (m) => m.id !== baseMaterial?.id && !usedInputs.has(m.id)
  );

  const scaleBatch = (factor) => {
    const nextMinutes = Math.max(1, Math.round(recipeEdit.minutes * factor));
    const nextQty = Math.max(1, Math.round(recipeEdit.qty * factor * 100) / 100);
    const nextInputs = {};
    for (const [k, v] of Object.entries(recipeEdit.inputs || {})) {
      nextInputs[k] = Math.max(0.5, Math.round(v * factor * 100) / 100);
    }
    onUpdate({ ...recipeEdit, minutes: nextMinutes, qty: nextQty, inputs: nextInputs });
  };

  return (
    <div className="panel-card edited" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <button
          type="button"
          onClick={() => baseMaterial && onSelectMat(baseMaterial.id)}
          style={{
            background: 'none',
            border: 'none',
            padding: 0,
            textAlign: 'left',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: 13,
            color: 'var(--ink-100)',
          }}
        >
          T{baseMaterial?.tier} {baseMaterial?.name || recipeEdit.id}
        </button>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className="btn"
            style={{ padding: '2px 6px', fontSize: 10 }}
            onClick={() => scaleBatch(2)}
            title="Multiply minutes, output qty, and all inputs by 2×"
          >
            2× Batch
          </button>
          <button
            type="button"
            className="btn"
            style={{ padding: '2px 6px', fontSize: 10 }}
            onClick={() => scaleBatch(0.5)}
            title="Halve minutes, output qty, and all inputs"
          >
            ½×
          </button>
          <button
            type="button"
            className="btn btn-danger"
            style={{ padding: '2px 6px' }}
            onClick={onRemove}
            title="Revert recipe to baseline game-data"
          >
            <RotateCcw size={11} />
          </button>
        </div>
      </div>

      {/* Building, Minutes, Output Qty */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.9fr 0.9fr', gap: 6 }}>
        <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
          Building
          <select
            className="select-field"
            style={{ marginTop: 2 }}
            value={recipeEdit.building}
            onChange={(e) => onUpdate({ ...recipeEdit, building: e.target.value })}
          >
            {buildingsForIndustry.map((b) => (
              <option key={b.id} value={b.id}>
                {b.id}
              </option>
            ))}
          </select>
        </label>

        <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
          Minutes {baseRecipe && recipeEdit.minutes !== baseRecipe.minutes ? `(was ${baseRecipe.minutes})` : ''}
          <input
            type="number"
            min="1"
            step="5"
            className="input-field stat-num"
            style={{ marginTop: 2 }}
            value={recipeEdit.minutes}
            onChange={(e) =>
              onUpdate({ ...recipeEdit, minutes: Math.max(1, Number(e.target.value) || 1) })
            }
          />
        </label>

        <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
          Output Qty {baseRecipe && recipeEdit.qty !== baseRecipe.qty ? `(was ${baseRecipe.qty})` : ''}
          <input
            type="number"
            min="0.1"
            step="1"
            className="input-field stat-num"
            style={{ marginTop: 2 }}
            value={recipeEdit.qty}
            onChange={(e) =>
              onUpdate({ ...recipeEdit, qty: Math.max(0.1, Number(e.target.value) || 1) })
            }
          />
        </label>
      </div>

      {/* Optional Material Ref Price & Mass Override */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
          Ref Price (₡)
          <input
            type="number"
            min="0.1"
            step="1"
            className="input-field stat-num"
            style={{ marginTop: 2 }}
            value={
              ((recipeEdit.ref_cents ?? baseMaterial?.ref_cents ?? 100) / 100)
            }
            onChange={(e) =>
              onUpdate({
                ...recipeEdit,
                ref_cents: Math.max(10, Math.round((Number(e.target.value) || 0.1) * 100)),
              })
            }
          />
        </label>

        <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
          Unit Mass (kg)
          <input
            type="number"
            min="0"
            step="1"
            className="input-field stat-num"
            style={{ marginTop: 2 }}
            value={recipeEdit.mass_kg ?? baseMaterial?.mass_kg ?? 1}
            onChange={(e) =>
              onUpdate({
                ...recipeEdit,
                mass_kg: Math.max(0, Number(e.target.value) || 0),
              })
            }
          />
        </label>
      </div>

      {/* Inputs per Run */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 10,
            color: 'var(--ink-400)',
            textTransform: 'uppercase',
          }}
        >
          <span>Inputs per Run</span>
          {availableToAdd.length > 0 && (
            <button
              type="button"
              className="btn"
              style={{ padding: '1px 6px', fontSize: 10 }}
              onClick={() => {
                const pick = availableToAdd[0];
                onUpdate({
                  ...recipeEdit,
                  inputs: { ...(recipeEdit.inputs || {}), [pick.id]: 1 },
                });
              }}
            >
              <Plus size={10} /> Add Input
            </button>
          )}
        </div>

        {Object.entries(recipeEdit.inputs || {}).map(([inpId, qty]) => {
          const baseQty = baseRecipe?.inputs?.[inpId];
          return (
            <div key={inpId} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <select
                className="select-field"
                style={{ flex: 1 }}
                value={inpId}
                onChange={(e) => {
                  const newId = e.target.value;
                  const next = {};
                  for (const [k, v] of Object.entries(recipeEdit.inputs)) {
                    next[k === inpId ? newId : k] = v;
                  }
                  onUpdate({ ...recipeEdit, inputs: next });
                }}
              >
                {allMaterials
                  .filter((m) => m.id === inpId || (!usedInputs.has(m.id) && m.id !== baseMaterial?.id))
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      T{m.tier} {m.name}
                    </option>
                  ))}
              </select>

              <input
                type="number"
                min="0.1"
                step="1"
                className="input-field stat-num"
                style={{ width: 68, textAlign: 'right' }}
                value={qty}
                title={baseQty !== undefined && baseQty !== qty ? `Was ${baseQty}` : undefined}
                onChange={(e) =>
                  onUpdate({
                    ...recipeEdit,
                    inputs: {
                      ...recipeEdit.inputs,
                      [inpId]: Math.max(0.1, Number(e.target.value) || 0.1),
                    },
                  })
                }
              />

              <button
                type="button"
                className="btn"
                style={{ padding: '4px 5px' }}
                title="Remove input"
                onClick={() => {
                  const next = { ...recipeEdit.inputs };
                  delete next[inpId];
                  onUpdate({ ...recipeEdit, inputs: next });
                }}
              >
                <Trash2 size={11} />
              </button>
            </div>
          );
        })}

        {Object.keys(recipeEdit.inputs || {}).length === 0 && (
          <div style={{ fontSize: 11, color: 'var(--ink-400)', fontStyle: 'italic' }}>
            No recipe inputs (raw extraction)
          </div>
        )}
      </div>
    </div>
  );
}

export function WhatIfWorkbench({
  gameData,
  draft,
  onChangeDraft,
  sinkConfig,
  onChangeSinkConfig,
  compareSinksDelta,
  onToggleCompareSinksDelta,
  selectedId,
  onSelectId,
}) {
  const [tab, setTab] = useState('recipes'); // 'recipes' | 'sinks'
  const [addSearch, setAddSearch] = useState('');

  const matById = useMemo(
    () => new Map(gameData.materials.map((m) => [m.id, m])),
    [gameData.materials]
  );
  const recipeById = useMemo(
    () => new Map(gameData.recipes.map((r) => [r.id, r])),
    [gameData.recipes]
  );
  const recipeByOutput = useMemo(
    () => new Map(gameData.recipes.map((r) => [r.output, r])),
    [gameData.recipes]
  );

  const sortedMaterials = useMemo(
    () =>
      [...gameData.materials].sort(
        (a, b) => a.tier - b.tier || a.name.localeCompare(b.name)
      ),
    [gameData.materials]
  );

  const scenarios = useMemo(() => buildPresetWhatIfScenarios(gameData), [gameData]);

  const startEditingRecipe = (recipeId) => {
    const r = recipeById.get(recipeId);
    if (!r) return;
    if (draft.recipes[r.id]) return;
    onChangeDraft({
      ...draft,
      recipes: {
        [r.id]: {
          id: r.id,
          building: r.building,
          minutes: r.minutes,
          qty: r.qty,
          inputs: { ...(r.inputs || {}) },
        },
        ...draft.recipes,
      },
    });
  };

  const addDraftMaterial = () => {
    const idx = (draft.materials?.length || 0) + 1;
    const id = `draft_item_${idx}_${Date.now().toString(36).slice(-3)}`;
    const defaultInd = 'fabrication';
    const defaultBld =
      gameData.buildings.find((b) => b.kind === 'production' && b.industry === defaultInd)?.id ||
      'workshop';

    onChangeDraft({
      ...draft,
      materials: [
        {
          id,
          name: `Draft Material ${idx}`,
          industry: defaultInd,
          tier: 2,
          mass_kg: 10,
          ref_cents: 12000,
          draft: true,
          recipe: {
            id,
            building: defaultBld,
            minutes: 60,
            qty: 4,
            output: id,
            inputs: { steel: 2 },
          },
        },
        ...(draft.materials || []),
      ],
    });
    onSelectId(id);
  };

  const selectedBaseRecipe = selectedId ? recipeByOutput.get(selectedId) : null;
  const isSelectedAlreadyEdited = selectedBaseRecipe && Boolean(draft.recipes[selectedBaseRecipe.id]);

  const editCount =
    Object.keys(draft.recipes || {}).length + (draft.materials?.length || 0);

  const filteredPickRecipes = useMemo(() => {
    const q = addSearch.trim().toLowerCase();
    return gameData.recipes
      .filter((r) => !draft.recipes[r.id])
      .map((r) => ({ r, m: matById.get(r.output) }))
      .filter(
        ({ r, m }) =>
          !q ||
          (m?.name || '').toLowerCase().includes(q) ||
          r.output.toLowerCase().includes(q) ||
          r.building.toLowerCase().includes(q)
      )
      .sort((a, b) => (a.m?.tier || 1) - (b.m?.tier || 1) || (a.m?.name || '').localeCompare(b.m?.name || ''));
  }, [gameData.recipes, draft.recipes, matById, addSearch]);

  const updateSinkGroup = (groupKey, patch) => {
    onChangeSinkConfig({
      ...sinkConfig,
      presetId: 'custom',
      [groupKey]: {
        ...(sinkConfig[groupKey] || {}),
        ...patch,
      },
    });
  };

  return (
    <aside className="side-rail left">
      {/* Sub-navigation Tabs */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 4,
          padding: '8px 10px',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <button
          type="button"
          className={`seg-btn ${tab === 'recipes' ? 'active' : ''}`}
          style={{ justifyContent: 'center' }}
          onClick={() => setTab('recipes')}
        >
          <Wrench size={13} /> Recipes {editCount > 0 ? `(${editCount})` : ''}
        </button>
        <button
          type="button"
          className={`seg-btn ${tab === 'sinks' ? 'active' : ''}`}
          style={{ justifyContent: 'center' }}
          onClick={() => setTab('sinks')}
        >
          <Flame size={13} /> Demand Sinks
        </button>
      </div>

      {tab === 'recipes' ? (
        <div className="rail-scroll">
          {/* Quick Preset Scenarios */}
          <div className="panel-card">
            <h3 className="section-title">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Sparkles size={12} color="#f59e0b" /> 1-Click Balance Scenarios
              </span>
              {editCount > 0 && (
                <button
                  type="button"
                  className="btn btn-danger"
                  style={{ padding: '2px 7px', fontSize: 10 }}
                  onClick={() => onChangeDraft({ materials: [], recipes: {} })}
                >
                  Clear All
                </button>
              )}
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {scenarios.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  className="btn"
                  style={{ justifyContent: 'space-between', textAlign: 'left', padding: '6px 8px' }}
                  title={sc.description}
                  onClick={() => onChangeDraft(sc.buildDraft())}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{sc.label}</span>
                  <span style={{ fontSize: 10, color: 'var(--accent)' }}>Load</span>
                </button>
              ))}
            </div>
          </div>

          {/* Add Recipe / Draft Material Picker */}
          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <h3 className="section-title" style={{ marginBottom: 2 }}>
              <span>What-If Recipe Overrides</span>
              <button
                type="button"
                className="btn"
                style={{ padding: '2px 7px', fontSize: 10 }}
                onClick={addDraftMaterial}
              >
                <Plus size={11} /> New Material
              </button>
            </h3>

            {selectedBaseRecipe && !isSelectedAlreadyEdited && (
              <button
                type="button"
                className="btn btn-ember"
                style={{ width: '100%' }}
                onClick={() => startEditingRecipe(selectedBaseRecipe.id)}
              >
                <Wrench size={12} /> Edit Selected: {matById.get(selectedId)?.name}
              </button>
            )}

            <input
              className="input-field"
              placeholder="Filter recipe list to edit..."
              value={addSearch}
              onChange={(e) => setAddSearch(e.target.value)}
            />
            <select
              className="select-field"
              value=""
              onChange={(e) => {
                if (e.target.value) {
                  startEditingRecipe(e.target.value);
                  const out = recipeById.get(e.target.value)?.output;
                  if (out) onSelectId(out);
                }
              }}
            >
              <option value="">+ Pick a recipe ({filteredPickRecipes.length} available)...</option>
              {filteredPickRecipes.map(({ r, m }) => (
                <option key={r.id} value={r.id}>
                  T{m?.tier} {m?.name || r.output} ({r.building})
                </option>
              ))}
            </select>
          </div>

          {/* Draft New Materials */}
          {(draft.materials || []).map((dm) => {
            const blds = gameData.buildings.filter(
              (b) => b.kind === 'production' && b.industry === dm.industry
            );
            return (
              <div key={dm.id} className="panel-card edited" style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="pill pill-ember">NEW</span>
                  <input
                    className="input-field"
                    style={{ fontWeight: 600 }}
                    value={dm.name}
                    onChange={(e) =>
                      onChangeDraft({
                        ...draft,
                        materials: draft.materials.map((x) =>
                          x.id === dm.id ? { ...x, name: e.target.value } : x
                        ),
                      })
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-danger"
                    style={{ padding: '4px 6px' }}
                    onClick={() =>
                      onChangeDraft({
                        ...draft,
                        materials: draft.materials.filter((x) => x.id !== dm.id),
                      })
                    }
                  >
                    <Trash2 size={12} />
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 0.7fr', gap: 6 }}>
                  <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                    Industry
                    <select
                      className="select-field"
                      value={dm.industry}
                      onChange={(e) => {
                        const ind = e.target.value;
                        const defBld =
                          gameData.buildings.find((b) => b.kind === 'production' && b.industry === ind)?.id ||
                          dm.recipe.building;
                        onChangeDraft({
                          ...draft,
                          materials: draft.materials.map((x) =>
                            x.id === dm.id
                              ? { ...x, industry: ind, recipe: { ...x.recipe, building: defBld } }
                              : x
                          ),
                        });
                      }}
                    >
                      {Object.entries(INDUSTRY_META).map(([id, meta]) => (
                        <option key={id} value={id}>
                          {meta.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                    Tier
                    <select
                      className="select-field"
                      value={dm.tier}
                      onChange={(e) =>
                        onChangeDraft({
                          ...draft,
                          materials: draft.materials.map((x) =>
                            x.id === dm.id ? { ...x, tier: Number(e.target.value) } : x
                          ),
                        })
                      }
                    >
                      {[1, 2, 3, 4, 5].map((t) => (
                        <option key={t} value={t}>
                          T{t}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <RecipeEditorCard
                  recipeEdit={{
                    ...dm.recipe,
                    ref_cents: dm.ref_cents,
                    mass_kg: dm.mass_kg,
                  }}
                  baseRecipe={null}
                  baseMaterial={dm}
                  buildingsForIndustry={blds}
                  allMaterials={[...sortedMaterials, ...draft.materials]}
                  onSelectMat={onSelectId}
                  onRemove={() =>
                    onChangeDraft({
                      ...draft,
                      materials: draft.materials.filter((x) => x.id !== dm.id),
                    })
                  }
                  onUpdate={(updated) =>
                    onChangeDraft({
                      ...draft,
                      materials: draft.materials.map((x) =>
                        x.id === dm.id
                          ? {
                              ...x,
                              ref_cents: updated.ref_cents ?? x.ref_cents,
                              mass_kg: updated.mass_kg ?? x.mass_kg,
                              recipe: {
                                id: x.id,
                                output: x.id,
                                building: updated.building,
                                minutes: updated.minutes,
                                qty: updated.qty,
                                inputs: updated.inputs,
                              },
                            }
                          : x
                      ),
                    })
                  }
                />
              </div>
            );
          })}

          {/* Edited Existing Recipes */}
          {Object.values(draft.recipes || {}).map((rEdit) => {
            const baseR = recipeById.get(rEdit.id);
            const baseM = baseR ? matById.get(baseR.output) : null;
            const blds = gameData.buildings.filter(
              (b) => b.kind === 'production' && b.industry === baseM?.industry
            );
            return (
              <RecipeEditorCard
                key={rEdit.id}
                recipeEdit={rEdit}
                baseRecipe={baseR}
                baseMaterial={baseM}
                buildingsForIndustry={blds}
                allMaterials={[...sortedMaterials, ...(draft.materials || [])]}
                onSelectMat={onSelectId}
                onUpdate={(updated) =>
                  onChangeDraft({
                    ...draft,
                    recipes: { ...draft.recipes, [rEdit.id]: updated },
                  })
                }
                onRemove={() => {
                  const next = { ...draft.recipes };
                  delete next[rEdit.id];
                  onChangeDraft({ ...draft, recipes: next });
                }}
              />
            );
          })}

          {editCount === 0 && (
            <div
              className="panel-card"
              style={{ color: 'var(--ink-400)', fontSize: 11, lineHeight: 1.5 }}
            >
              Click any node in the graph and press <strong>Edit Selected</strong>, or load a
              1-click scenario above. All 150 materials will immediately recompute direct{' '}
              <code>$/h</code>, endogenous cost pass-through, and Leontief consumption demand.
            </div>
          )}
        </div>
      ) : (
        /* Consumption Sinks & Macro Economy Drivers Tab */
        <div className="rail-scroll">
          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h3 className="section-title" style={{ marginBottom: 0 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Sliders size={12} color="#38bdf8" /> Macro Consumption Preset
              </span>
            </h3>

            <select
              className="select-field"
              value={sinkConfig.presetId || 'custom'}
              onChange={(e) => {
                const preset = SINK_PRESETS[e.target.value];
                if (preset) {
                  onChangeSinkConfig({
                    ...sinkConfig,
                    ...preset.patch,
                    customDemand: sinkConfig.customDemand || {},
                  });
                }
              }}
            >
              {Object.entries(SINK_PRESETS).map(([id, p]) => (
                <option key={id} value={id}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Custom Tuned Sinks</option>
            </select>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 11,
                color: 'var(--ink-200)',
                cursor: 'pointer',
              }}
              title="Include crew food, generator fuel, kit wear, and ship haul in the Leontief (I - A)^-1 demand multiplier"
            >
              <input
                type="checkbox"
                checked={sinkConfig.includeUpkeepInDemandLoop !== false}
                onChange={(e) =>
                  onChangeSinkConfig({
                    ...sinkConfig,
                    includeUpkeepInDemandLoop: e.target.checked,
                  })
                }
              />
              Solve Upkeep Feedback Loops Endogenously
            </label>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 11,
                color: 'var(--ink-300)',
                cursor: 'pointer',
              }}
              title="Compare current sink sliders against the default Mature Galaxy sink baseline"
            >
              <input
                type="checkbox"
                checked={compareSinksDelta}
                onChange={(e) => onToggleCompareSinksDelta(e.target.checked)}
              />
              Show Δ vs Baseline When Tweaking Sinks
            </label>
          </div>

          {/* Market Scarcity & Source-Material Price Elasticity */}
          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <h3 className="section-title" style={{ marginBottom: 0 }}>
              Source Price Elasticity &amp; Output Mode
            </h3>

            <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
              Output-Maintenance Assumption
              <select
                className="select-field"
                style={{ marginTop: 2 }}
                value={sinkConfig.scarcity?.outputMaintenanceMode || 'maintain_final_sinks'}
                onChange={(e) =>
                  updateSinkGroup('scarcity', { outputMaintenanceMode: e.target.value })
                }
              >
                <option value="maintain_final_sinks">
                  Maintain Final Output Levels (Leontief)
                </option>
                <option value="fixed_building_levels">
                  Hold Current Building Levels Fixed (Day-1 Shock)
                </option>
              </select>
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <label
                style={{ fontSize: 10, color: 'var(--ink-400)' }}
                title="0 = infinite elastic supply (no scarcity price spikes); 0.65 = medium-run scarcity; 1.2 = acute fixed-mine bottleneck"
              >
                Scarcity Elasticity (0–1.5)
                <input
                  type="number"
                  min="0"
                  max="2"
                  step="0.05"
                  className="input-field stat-num"
                  style={{ marginTop: 2 }}
                  value={sinkConfig.scarcity?.elasticityStrength ?? 0.65}
                  onChange={(e) =>
                    updateSinkGroup('scarcity', {
                      elasticityStrength: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>

              <label
                style={{ fontSize: 10, color: 'var(--ink-400)' }}
                title="Fraction (0..1) of upstream input/upkeep price changes passed onto downstream buyers; the remainder squeezes sibling margins"
              >
                Cost Pass-Through (0–1)
                <input
                  type="number"
                  min="0"
                  max="1"
                  step="0.05"
                  className="input-field stat-num"
                  style={{ marginTop: 2 }}
                  value={sinkConfig.scarcity?.costPassThrough ?? 0.55}
                  onChange={(e) =>
                    updateSinkGroup('scarcity', {
                      costPassThrough: Math.min(1, Math.max(0, Number(e.target.value) || 0)),
                    })
                  }
                />
              </label>
            </div>
          </div>

          {/* Operational Environment & Hauling */}
          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <h3 className="section-title" style={{ marginBottom: 0 }}>
              Operational &amp; Upkeep Parameters
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
              <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                Haul Dist (LY)
                <input
                  type="number"
                  min="0"
                  max="120"
                  className="input-field stat-num"
                  value={sinkConfig.haulLy}
                  onChange={(e) =>
                    onChangeSinkConfig({
                      ...sinkConfig,
                      presetId: 'custom',
                      haulLy: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
              <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                Planet Wear %
                <input
                  type="number"
                  min="0"
                  max="50"
                  className="input-field stat-num"
                  value={sinkConfig.planetWearPct}
                  onChange={(e) =>
                    onChangeSinkConfig({
                      ...sinkConfig,
                      presetId: 'custom',
                      planetWearPct: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
              <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                Crew Strain %
                <input
                  type="number"
                  min="0"
                  max="150"
                  className="input-field stat-num"
                  value={sinkConfig.strainPct}
                  onChange={(e) =>
                    onChangeSinkConfig({
                      ...sinkConfig,
                      presetId: 'custom',
                      strainPct: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
            </div>

            <div style={{ fontSize: 10, color: 'var(--ink-400)', marginTop: 2 }}>
              Power Grid Mix (T1 Gen / Fission / Fusion weights)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
              {['generator', 'fission_plant', 'fusion_reactor'].map((gId) => (
                <input
                  key={gId}
                  type="number"
                  min="0"
                  className="input-field stat-num"
                  title={gId}
                  value={sinkConfig.powerMix?.[gId] ?? 0}
                  onChange={(e) =>
                    updateSinkGroup('powerMix', { [gId]: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
              ))}
            </div>
          </div>

          {/* Base Construction & HQ Sinks */}
          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <h3 className="section-title" style={{ marginBottom: 0 }}>
              Construction &amp; Base Expansion (/day)
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
              <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                Active HQs
                <input
                  type="number"
                  min="0"
                  className="input-field stat-num"
                  value={sinkConfig.activeHqCount}
                  onChange={(e) =>
                    onChangeSinkConfig({
                      ...sinkConfig,
                      presetId: 'custom',
                      activeHqCount: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
              {['tier1', 'tier2', 'tier3', 'tier4', 'tier5'].map((tk, i) => (
                <label key={tk} style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                  T{i + 1} Lvls/d
                  <input
                    type="number"
                    min="0"
                    className="input-field stat-num"
                    value={sinkConfig.newBuildingLevelsPerDay?.[tk] ?? 0}
                    onChange={(e) =>
                      updateSinkGroup('newBuildingLevelsPerDay', {
                        [tk]: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Fleet & Shipbuilding Sinks */}
          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <h3 className="section-title" style={{ marginBottom: 0 }}>
              Shipbuilding &amp; Fleet Patrols
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                Light Ships/day
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  className="input-field stat-num"
                  value={sinkConfig.fleet?.lightShipsBuiltPerDay ?? 0}
                  onChange={(e) =>
                    updateSinkGroup('fleet', {
                      lightShipsBuiltPerDay: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
              <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                Heavy Ships/day
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  className="input-field stat-num"
                  value={sinkConfig.fleet?.heavyShipsBuiltPerDay ?? 0}
                  onChange={(e) =>
                    updateSinkGroup('fleet', {
                      heavyShipsBuiltPerDay: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
              <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                Patrol kt·LY/h
                <input
                  type="number"
                  min="0"
                  step="10"
                  className="input-field stat-num"
                  value={sinkConfig.fleet?.extraPatrolKtLyPerHour ?? 0}
                  onChange={(e) =>
                    updateSinkGroup('fleet', {
                      extraPatrolKtLyPerHour: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
              <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                Slot Unlocks/day
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  className="input-field stat-num"
                  value={sinkConfig.fleet?.slotUnlocksPerDay ?? 0}
                  onChange={(e) =>
                    updateSinkGroup('fleet', {
                      slotUnlocksPerDay: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
            </div>
          </div>

          {/* Research, Amenities, Projects & Factions */}
          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <h3 className="section-title" style={{ marginBottom: 0 }}>
              Research, Amenities, Projects &amp; Fronts
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                Res. Data Lvls/d
                <input
                  type="number"
                  min="0"
                  className="input-field stat-num"
                  value={sinkConfig.research?.tier1LevelsPerDay ?? 0}
                  onChange={(e) =>
                    updateSinkGroup('research', {
                      tier1LevelsPerDay: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
              <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                Data Vault Lvls/d
                <input
                  type="number"
                  min="0"
                  className="input-field stat-num"
                  value={sinkConfig.research?.tier4LevelsPerDay ?? 0}
                  onChange={(e) =>
                    updateSinkGroup('research', {
                      tier4LevelsPerDay: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
              <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                Cantina / Clinic Lvls
                <input
                  type="number"
                  min="0"
                  className="input-field stat-num"
                  value={sinkConfig.amenities?.cantinaLevels ?? 0}
                  onChange={(e) => {
                    const v = Math.max(0, Number(e.target.value) || 0);
                    updateSinkGroup('amenities', {
                      cantinaLevels: v,
                      clinicLevels: Math.round(v * 0.5),
                      holoTheatreLevels: Math.round(v * 0.25),
                    });
                  }}
                />
              </label>
              <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                Active Jump Gates
                <input
                  type="number"
                  min="0"
                  className="input-field stat-num"
                  value={sinkConfig.projects?.activeJumpGates ?? 0}
                  onChange={(e) =>
                    updateSinkGroup('projects', {
                      activeJumpGates: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
              <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                Front Units/h
                <input
                  type="number"
                  min="0"
                  className="input-field stat-num"
                  value={sinkConfig.factions?.frontDeliveriesUnitsPerHour ?? 0}
                  onChange={(e) =>
                    updateSinkGroup('factions', {
                      frontDeliveriesUnitsPerHour: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
              <label style={{ fontSize: 10, color: 'var(--ink-400)' }}>
                Colony Chickens
                <input
                  type="number"
                  min="0"
                  className="input-field stat-num"
                  value={sinkConfig.factions?.activeChickens ?? 0}
                  onChange={(e) =>
                    updateSinkGroup('factions', {
                      activeChickens: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
