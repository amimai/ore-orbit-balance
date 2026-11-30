import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Download,
  GitFork,
  Grid,
  RefreshCw,
  Upload,
} from 'lucide-react';

import { loadInitialData, loadLiveData } from './api.js';
import { DEFAULT_SINK_CONFIG } from './engine/sinks.js';
import {
  compareBalanceChange,
  exportOreOrbitDraft,
  importOreOrbitDraft,
} from './engine/solver.js';
import { GraphCanvas } from './components/GraphCanvas.jsx';
import { WhatIfWorkbench } from './components/WhatIfWorkbench.jsx';
import { InspectorPanel } from './components/InspectorPanel.jsx';
import { DemandSinksView } from './components/DemandSinksView.jsx';
import { ProfitMatrixView } from './components/ProfitMatrixView.jsx';

export function App() {
  const [dataset, setDataset] = useState(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMessage, setSyncMessage] = useState(null);

  const [mainView, setMainView] = useState('graph'); // 'graph' | 'demand' | 'matrix'
  const [priceBasis, setPriceBasis] = useState('average'); // 'average' | 'ask' | 'reference' | 'max'
  const [costMode, setCostMode] = useState('scarcity'); // 'scarcity' | 'ripple' | 'sticky'
  const [selectedId, setSelectedId] = useState('steel');

  const [draft, setDraft] = useState({ materials: [], recipes: {} });
  const [sinkConfig, setSinkConfig] = useState(() => ({
    ...DEFAULT_SINK_CONFIG,
    showUpkeepEdgesInGraph: false,
  }));
  const [compareSinksDelta, setCompareSinksDelta] = useState(false);

  const fileInputRef = useRef(null);

  useEffect(() => {
    loadInitialData({ preferLive: true })
      .then((res) => setDataset(res))
      .catch((err) => setSyncMessage(`Load error: ${err.message}`));
  }, []);

  const handleRefreshLive = async () => {
    setSyncBusy(true);
    setSyncMessage(null);
    try {
      const fresh = await loadLiveData();
      setDataset(fresh);
      setSyncMessage(`Synced live market (tick ${fresh.marketMeta?.tick ?? 'latest'})`);
    } catch (err) {
      setSyncMessage(`Live sync unavailable (${err.message}); using snapshot`);
    } finally {
      setSyncBusy(false);
    }
  };

  const comparison = useMemo(() => {
    if (!dataset?.gameData) return null;
    return compareBalanceChange(dataset.gameData, dataset.market, draft, {
      priceBasis,
      sinkConfig,
      baselineSinkConfig: compareSinksDelta
        ? { ...DEFAULT_SINK_CONFIG, showUpkeepEdgesInGraph: sinkConfig.showUpkeepEdgesInGraph }
        : sinkConfig,
    });
  }, [dataset, draft, priceBasis, sinkConfig, compareSinksDelta]);

  const handleQuickEditMaterial = (matId) => {
    if (!dataset?.gameData) return;
    const r = dataset.gameData.recipes.find((x) => x.output === matId);
    if (!r) return;
    if (!draft.recipes[r.id]) {
      setDraft({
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
    }
    setSelectedId(matId);
  };

  const handleExportDraft = () => {
    const payload = exportOreOrbitDraft(draft, 'Ore & Orbit Balance Lab Draft');
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ore-orbit-balance-draft.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportDraftFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt);
      const imported = importOreOrbitDraft(parsed);
      setDraft(imported);
      setSyncMessage(`Imported draft (${Object.keys(imported.recipes).length} recipe edits)`);
    } catch (err) {
      setSyncMessage(`Invalid draft JSON: ${err.message}`);
    } finally {
      e.target.value = '';
    }
  };

  if (!dataset || !comparison) {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          color: 'var(--ink-300)',
          fontSize: 14,
        }}
      >
        Loading Ore &amp; Orbit production chains &amp; market data...
      </div>
    );
  }

  const editCount =
    Object.keys(draft.recipes || {}).length + (draft.materials?.length || 0);

  return (
    <div className="app-shell">
      {/* Top Global Navigation & Simulation Controls */}
      <header className="topbar">
        <div className="brand">
          <span className="brand-dot" />
          <span>Ore &amp; Orbit · Balance &amp; Demand Lab</span>
        </div>

        {/* Main Workspace Switcher */}
        <div className="seg-group">
          <button
            type="button"
            className={`seg-btn ${mainView === 'graph' ? 'active' : ''}`}
            onClick={() => setMainView('graph')}
          >
            <GitFork size={13} /> Chain Graph
          </button>
          <button
            type="button"
            className={`seg-btn ${mainView === 'demand' ? 'active' : ''}`}
            onClick={() => setMainView('demand')}
          >
            <Activity size={13} /> Demand &amp; Sinks
          </button>
          <button
            type="button"
            className={`seg-btn ${mainView === 'matrix' ? 'active' : ''}`}
            onClick={() => setMainView('matrix')}
          >
            <Grid size={13} /> Profit Matrix
          </button>
        </div>

        {/* Price Basis Switcher */}
        <div className="seg-group" title="Market price basis for inputs & outputs">
          {[
            { id: 'average', label: '24h Avg' },
            { id: 'ask', label: 'Best Ask' },
            { id: 'reference', label: 'Reference' },
            { id: 'max', label: 'Max Cap' },
          ].map((b) => (
            <button
              key={b.id}
              type="button"
              className={`seg-btn ${priceBasis === b.id ? 'active' : ''}`}
              onClick={() => setPriceBasis(b.id)}
            >
              {b.label}
            </button>
          ))}
        </div>

        {/* Cost & Market Price Propagation Mode */}
        <div
          className="seg-group"
          title="Scarcity reprices source materials from demand surges (with T1 Hub & 4x caps) + cross-chain crowding out; Eq. Ripple assumes infinite elastic supply + 100% cost pass-through; Sticky freezes all prices"
        >
          <button
            type="button"
            className={`seg-btn ${costMode === 'scarcity' ? 'active' : ''}`}
            onClick={() => setCostMode('scarcity')}
          >
            Market Scarcity $/h
          </button>
          <button
            type="button"
            className={`seg-btn ${costMode === 'ripple' ? 'active' : ''}`}
            onClick={() => setCostMode('ripple')}
          >
            Long-Run Eq. $/h
          </button>
          <button
            type="button"
            className={`seg-btn ${costMode === 'sticky' ? 'active' : ''}`}
            onClick={() => setCostMode('sticky')}
          >
            Sticky $/h
          </button>
        </div>

        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
          {syncMessage ? (
            <span style={{ fontSize: 11, color: 'var(--ink-300)' }}>{syncMessage}</span>
          ) : (
            <span className={`pill ${dataset.source === 'live' ? 'pill-good' : ''}`}>
              {dataset.source === 'live'
                ? `Live API · Tick ${dataset.marketMeta?.tick ?? 'ok'}`
                : 'Bundled Snapshot'}
            </span>
          )}

          <button
            type="button"
            className="btn"
            disabled={syncBusy}
            onClick={handleRefreshLive}
            title="Fetch latest /api/game-data?rules=1 and /api/v1/market from oreandorbit.com"
          >
            <RefreshCw size={12} /> {syncBusy ? 'Syncing...' : 'Sync Live'}
          </button>

          <button
            type="button"
            className="btn"
            disabled={editCount === 0}
            onClick={handleExportDraft}
            title="Export draft JSON compatible with Ore & Orbit /docs/balance"
          >
            <Download size={12} /> Export Draft
          </button>

          <button
            type="button"
            className="btn"
            onClick={() => fileInputRef.current?.click()}
            title="Import a saved draft JSON"
          >
            <Upload size={12} /> Import
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={handleImportDraftFile}
          />
        </div>
      </header>

      {/* 3-Column Interactive Lab */}
      <div className="workspace">
        <WhatIfWorkbench
          gameData={dataset.gameData}
          draft={draft}
          onChangeDraft={setDraft}
          sinkConfig={sinkConfig}
          onChangeSinkConfig={setSinkConfig}
          compareSinksDelta={compareSinksDelta}
          onToggleCompareSinksDelta={setCompareSinksDelta}
          selectedId={selectedId}
          onSelectId={setSelectedId}
        />

        <main className="center-stage">
          {mainView === 'graph' && (
            <GraphCanvas
              comparison={comparison}
              costMode={costMode}
              selectedId={selectedId}
              onSelectId={setSelectedId}
              showUpkeepEdges={Boolean(sinkConfig.showUpkeepEdgesInGraph)}
              onToggleUpkeepEdges={(val) =>
                setSinkConfig({ ...sinkConfig, showUpkeepEdgesInGraph: val })
              }
            />
          )}

          {mainView === 'demand' && (
            <DemandSinksView
              comparison={comparison}
              selectedId={selectedId}
              onSelectId={setSelectedId}
            />
          )}

          {mainView === 'matrix' && (
            <ProfitMatrixView
              comparison={comparison}
              costMode={costMode}
              selectedId={selectedId}
              onSelectId={setSelectedId}
            />
          )}
        </main>

        <InspectorPanel
          comparison={comparison}
          costMode={costMode}
          selectedId={selectedId}
          onSelectId={setSelectedId}
          onQuickEditMaterial={handleQuickEditMaterial}
          customDemand={sinkConfig.customDemand}
          onSetCustomDemand={(matId, unitsHr) => {
            const nextCustom = { ...(sinkConfig.customDemand || {}) };
            if (unitsHr <= 0) delete nextCustom[matId];
            else nextCustom[matId] = unitsHr;
            setSinkConfig({ ...sinkConfig, customDemand: nextCustom });
          }}
        />
      </div>
    </div>
  );
}
