# Ore & Orbit · Production Graph, Consumption Sink & Balance Lab

A standalone interactive production chain visualizer, galaxy consumption sink simulator, and recipe what-if balance workbench for **[Ore & Orbit](https://oreandorbit.com)**.

Designed as a zero-backend static web application that fetches live public game rules (`/api/game-data?rules=1`) and market prices (`/api/v1/market`), with bundled offline snapshots included out of the box.

## Features

- **Interactive 150-Material Production Chain Graph (`@xyflow/react` + `elkjs`)**:
  - **Cycle-Aware Layout**: Automatically detects Strongly Connected Components (Tarjan's SCC) across Ore & Orbit's feedback loops (e.g. `iron_ore → iron_ingot → steel → drill_bits → iron_ore`, `fertiliser ↔ algae`), separating forward `T1 → T5` production edges from dashed feedback back-edges.
  - **Two Layout Engines**: Instant **Tier × Industry Swimlane Grid** for full-economy overview, plus **ELK Sugiyama Layered Flow** for focused subgraphs.
  - **1-Click Lineage Cones**: Isolate upstream input trees, downstream consumer cones, or the multi-hop blast radius of edited recipes.
  - **Toggleable Upkeep Edges**: Overlay crew sustenance, generator power fuel, maintenance kit wear, and fleet hauling consumption loops directly onto the graph.

- **Full Economy Consumption Sink & Leontief Demand Model**:
  - Solves $(I - A_{\text{recipe}} - A_{\text{upkeep}})x = d_{\text{final}}$ across all 150 materials to decompose hourly consumption into:
    1. **Direct Recipe Intermediates**
    2. **Endogenous Operational Upkeep Loops**: Habitat crew rations/water/consumables, power grid fuel/kits (`generator` / `fission_plant` / `fusion_reactor`), building maintenance kit wear (`maintain_hours`), and ship cargo hauling burn (`fuel` / `argon` / `fusion_fuel` + `repair_kit` / `heavy_repair_kit`).
    3. **Exogenous Final Sinks**: Base construction & HQs (`T1`–`T5` kits), shipbuilding & fleet patrols (`light_frame`, `heavy_frame`, hull plates/sections, engines, tanks, `autopilot`), research queues & company unlocks (`research_data`, `data_slate`, `data_matrix`, `data_vault`), colony amenities (`cantina`, `clinic`, `holo_theatre`), guild/galactic projects + active `jump_gate` coil burn, faction front deliveries, colony pets (`chicken_scratch`), and custom per-material demand pins.

- **Triple Profitability & Demand-Scarcity Price Simulator**:
  - **Market Scarcity `$/h` (Demand → Source Price Feedback)**: Reprices upstream source ores and intermediates from output-maintenance capacity pressure (`Maintain Final Output Levels` via Leontief $(I - A)^{-1}d_{\text{final}}$, or `Hold Current Building Levels Fixed` for Day-1 shock), enforcing **Tier 1 NPC Hub `[bid_cents, ask_cents]` corridors** and **Tier 2–5 `4× ref` listing caps**, while modeling **cross-chain crowding out** on sibling consumers.
  - **Long-Run Eq. Ripple `$/h` & Fair Equilibrium Price**: Solves $(I - A^\top)p = v$ before and after recipe edits assuming long-run elastic supply to measure pure structural cost pass-through.
  - **Sticky Market `$/h`**: Matches `/docs/balance` Day-0 single-stage profitability at `24h Avg`, `Best Ask`, `Reference`, or `Max` prices.
  - **Draft JSON Import / Export**: Exports and imports JSON drafts compatible with Ore & Orbit's `/docs/balance` draft schema (`{ materials, recipes }`).

## Quick Start

```bash
npm install
npm test
npm run dev
```

Open `http://localhost:5173` in your browser.

### Refreshing Bundled Snapshots

To pull the latest `game-data.json` and `market.json` from `https://oreandorbit.com` into `public/snapshots/`:

```bash
npm run refresh-snapshots
```

### Production Build

```bash
npm run build
npm run preview
```

Produces a static bundle in `dist/` ready to deploy to GitHub Pages, Cloudflare Pages, Vercel, or Netlify.
