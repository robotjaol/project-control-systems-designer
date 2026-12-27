<p align="center">
  <img src="public/favicon.svg" width="72" height="72" alt="Control Systems Designer icon" />
</p>

<h1 align="center">Control Systems Designer</h1>

<p align="center">
  A browser-based, MATLAB/Simulink-inspired control systems engineering, real-time simulation, analysis, and code compilation workstation.
</p>

---

## Screenshots

### Entrance Loading Animation
![Entrance Splash Screen with Animated Step Response](docs/screenshots/splash.png)

### Modeling Canvas & Real-World Templates (Light Mode)
![Modeling Canvas with Real-World Templates](docs/screenshots/canvas.png)

### Real-Time Continuous Run & Live Disturbance Injection
![Live Oscilloscope with Injected Disturbance Pulse](docs/screenshots/live-disturbance.png)

### Documented Real-Time Frames & Observation Notes
![Documented Frames with Sparklines and Export](docs/screenshots/live-frames.png)

### Modeling Canvas (Dark Mode)
![Modeling Canvas in Dark Mode](docs/screenshots/dark-mode.png)

### System Analysis — Bode, Nyquist, Root Locus & Pole-Zero
![System Analysis Workspace](docs/screenshots/analysis.png)

### Equations, Discretization, PID Auto-Tuning & Compilation
![Equations and Compilation Workspace](docs/screenshots/equations.png)

### Experiments & Pre-Seeded Baseline Comparison
![Experiments and Baseline Comparison Suite](docs/screenshots/experiments.png)

### Real-Case Synthetic Bench Datasets (CSV)
![Downloadable Synthetic Bench CSV Datasets](docs/screenshots/synthetic-datasets.png)

### Smooth Parameter Sliders & Loading Skeletons
![Block Inspector with Tactile Sliders](docs/screenshots/inspector-sliders.png)
![Loading Bar and Shimmer Skeleton State](docs/screenshots/loading-skeleton.png)

---

## Key Features

### 1. Real-Time Continuous Runner & Frame Documentation
- Click **Live** in the top header (or switch to the **Live** console tab) to run a continuous closed-loop RK4 simulation in real time until you explicitly click **Stop**.
- Adjust **Setpoint ($r$)** and **Load Disturbance ($d$)** mid-flight using tactile sliders, inject one-click disturbance pulses (**`+6 Spike`**, **`-6 Drop`**, **`Load +3.5`**), or toggle live measurement **Noise ON/OFF**.
- Click **Capture Frame** (or press `F`) at any moment to snapshot the rolling oscilloscope curve, dashed setpoint reference, state values (`r`, `y`, `e`, `u`, `d`), PID gains, and an optional engineering observation note.
- Pre-seeded with **3 documented reference frames** on first load (steady state, `+6V` spike peak, and integral recovery), editable inline, persisted to `localStorage`, and exportable to **CSV** or **JSON**.

### 2. Interactive Block-Diagram Canvas & 57-Block Library
- Drag-and-drop placement, **20 px grid snapping**, **zoom/pan/fit-to-view**, **multi-selection**, **alignment**, **group frames**, **annotations**, **undo/redo / copy/paste** (`⌘Z`, `⌘⇧Z`, `⌘C`, `⌘V`, `⌫`, `R` run, `F` capture frame, `⌘K` command palette, `Esc` dismiss).
- All **57 functional blocks** organized across **10 categories**:
  - **Sources (8):** Step, Impulse, Ramp, Sine Wave, Square Wave, Pulse Generator, Constant, Custom Signal `f(t)`
  - **Controllers (4):** PID (filtered derivative + anti-windup + limits + Auto/Manual), PI, PD, Lead-Lag Compensator
  - **Continuous Systems (7):** Transfer Function `G(s)`, ZPK, State-Space `(A, B, C, D)`, Integrator `1/s`, Filtered Derivative, Transport Delay `e⁻τs`, First-Order Lag
  - **Discrete Systems (6):** Discrete TF `G(z)`, Unit Delay `z⁻¹`, Discrete Integrator, Discrete Derivative, ZOH, Rate Transition
  - **Math Operations (9):** Sum, Gain, Product, Divide, Abs, Math Function, Bias, Min/Max, Weighted Sum
  - **Nonlinear (5):** Saturation, Dead Zone, Backlash, Relay (Hysteresis), Rate Limiter
  - **Signal Processing (5):** Low-Pass Filter, High-Pass Filter, Moving Average, RMS / Energy Probe, Signal Combiner
  - **Logic & Comparison (6):** Relational Operator, Logical Operator, Switch, Multiport Switch, Edge Detector, S-R Flip-Flop
  - **Sinks (4):** Scope, Numeric Display, To Workspace, XY Graph
  - **Utilities (3):** 1-D Lookup Table, Inport, Outport

### 3. Motion, Spring Micro-Interactions & Skeleton Loaders
- Full-viewport **entrance splash loader** animating a closed-loop underdamped step response with progress phases and `prefers-reduced-motion` support.
- Framer Motion **spring cards (`SpringCard`)** with cursor-tracking radial spotlight and illuminated border rims, spring-animated sidebar rows and `⌘K` command palette, shared-layout `layoutId` tab indicators, and Radix tactile **`SmoothSlider`** controls.
- Indeterminate top `LoadingBar`, inline button spinners, and geometry-matched dual-theme **shimmer skeletons** (`PlotSkeleton`, `MetricsSkeleton`, `TableSkeleton`, `CardSkeleton`, `PanelSkeleton`) on simulation, sweep, and workspace transitions.

### 4. Real Numerical Simulation, Analysis & Compilation
- **Continuous & Discrete Solver:** Classical **RK4**, **Heun (RK2)**, and **Forward Euler** integration alongside discrete `Ts` execution and **Tarjan SCC algebraic loop detection**.
- **Analysis Suite:** Aberth-Ehrlich polynomial roots, `TF ↔ ZPK ↔ State-Space` conversions, Bode magnitude/phase, gain & phase margins, Nyquist contour, Root Locus, Pole-Zero map (`s`/`z` planes), Step response, and numerical Impulse approximation.
- **Tuning & Discretization:** Automated FOPDT fitting with one-click **Apply** for IMC/Lambda, Ziegler-Nichols, and Cohen-Coon rules; exact **ZOH** (Padé `[6/6]` matrix exponential) and **Tustin** `c2d` discretization.
- **Model Compilation:** Compiles linear SISO loops into closed-loop transfer functions, state-space matrices, standalone **Python (`numpy`/`scipy`/`matplotlib`)**, **MATLAB/Octave (`.m`)**, and **JSON**. Explicitly flags nonlinear/logical/delay blocks when uncompilable.

---

## Real-World Project Templates (8)

Open **Models** in the left sidebar (or press `⌘K`) to load any physically grounded template:

| # | Template | Domain | Plant Model / Key Setup | Solver / Duration |
| :- | :--- | :--- | :--- | :--- |
| 1 | **DC Motor Speed Control** | Electro-mechanical servo | `1.5 / (0.04s² + 0.32s + 1)`, PID + ±24 V anti-windup, tachometer | RK4 · 3.5 s |
| 2 | **DC Motor Position Control** | Servo angular position | `1 / (0.2s² + s)`, Type-1 `π/2 rad` step tracking | RK4 · 4.5 s |
| 3 | **Temperature Regulation** | Thermal process (`°C`) | First-order chamber `0.8 / (3.2s + 1)`, PI with `0–120 W` limit | RK4 · 18 s |
| 4 | **Tank-Level Control** | Hydraulic coupled tanks | `1.2 / (2.4s² + 3.1s + 1)`, overdamped PI inflow control | RK4 · 14 s |
| 5 | **Mass-Spring-Damper** | Mechanical dynamics | `1 / (s² + 1.2s + 4)`, `m = 1 kg`, `c = 1.2`, `k = 4` | RK4 · 6 s |
| 6 | **EV Cruise Control** | Automotive powertrain | `10 / (14.5s + 1)`, 1,450 kg sedan, `100 km/h` (`27.8 m/s`), `±6 kN` | RK4 · 28 s |
| 7 | **Quadcopter Altitude Hold** | Aerospace UAV hover | `1 / (1.2s² + 0.6s)`, 1.2 kg vertical axis, `5.0 m` climb | RK4 · 6 s |
| 8 | **Active Car Suspension** | Automotive ride control | `1 / (2.5s² + 9s + 25)`, sprung-mass heave damping | RK4 · 5 s |

---

## Pre-Seeded Data & Synthetic Bench Datasets

The **Experiments** workspace ships immediately populated with deterministic, solver-executed data:
- **3 Baseline Comparison Runs** generated by running the real RK4 solver on *DC Motor Speed Control* across **Baseline PID (Balanced)**, **Aggressive PID (High Gain)**, and **Conservative PI (Zero Deriv)**.
- **3 Pre-Documented Real-Time Frames** capturing steady state, `+6V` load spike peak, and PID integral recovery.
- **3 Downloadable Real-Case Synthetic Bench Logs (CSV)** with reproducible Box-Muller Gaussian sensor noise and external disturbances:

| Dataset File | Domain | Rows | Sensor Noise | Scenario |
| :--- | :--- | :---: | :--- | :--- |
| `dc_motor_bench_log.csv` | Electro-Mechanical Servo | 175 | `σ = 0.12 rad/s` | `10 rad/s` step test + `1.8 s` torque load drop |
| `thermal_chamber_log.csv` | Thermal Process Control | 180 | `σ = 0.35 °C` | `60 °C` warm-up + door-open heat loss pulse |
| `ev_cruise_telemetry.csv` | Automotive Powertrain | 160 | `σ = 0.18 m/s` | `100 km/h` cruise trace + 3% highway grade drag |

---

## Project Architecture

```text
src/
├── engine/
│   ├── math.ts          # Complex, polynomial, Aberth-Ehrlich roots, Padé expm, TF/ZPK/SS, ZOH & Tustin
│   ├── analysis.ts      # Step metrics, Bode, GM/PM, Nyquist, Root Locus, stability, PID tuning
│   ├── blocks.ts        # All 57 functional blocks across 10 categories with equations & validation
│   ├── simulation.ts    # RK4/Heun/Euler solver, discrete scheduling, Tarjan algebraic loops
│   ├── realtime.ts      # Continuous state-space RK4 runner, disturbance pulses, CSV frame export
│   ├── compiler.ts      # Loop reduction, symbolic equations, Python/MATLAB/JSON codegen
│   ├── presets.ts       # 8 physically grounded real-world engineering templates
│   ├── sampleData.ts    # Deterministic seed experiments, seed frames & synthetic bench CSV logs
│   └── engine.test.ts   # Automated node:test verification suite (18 tests)
├── components/
│   ├── canvas/          # Interactive block-diagram canvas & orthogonal wire router
│   ├── panels/          # Block Library/Templates, Property Inspector, Bottom & Live Console
│   ├── plots/           # Precision interactive SVG engineering plots (CSV/PNG export)
│   ├── views/           # Analysis, Equations/Compilation, and Experiments/Synthetic Data views
│   ├── ui/              # SplashLoader, MotionPrimitives (SpringCard, SmoothSlider, Skeletons), Radix UI
│   └── CommandPalette.tsx
├── types/control.ts     # Shared TypeScript interfaces
└── App.tsx              # Workstation shell, real-time rAF loop, shortcuts & persistence
```

---

## Development & Verification

```bash
# Install dependencies
npm install

# Run the development server
npm run dev

# Run mathematical, solver, real-time & dataset unit tests (18 tests)
npx tsx --test src/engine/engine.test.ts

# Type-check and build for production
npm run lint
npm run build
```

---

## License

Apache-2.0
