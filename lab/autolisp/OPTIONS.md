# Architecture Decisions & Cloud Execution Options

## 1. Open-Source AutoLISP Interpreter Evaluation

Before implementing a new engine, existing open-source AutoLISP and JavaScript Lisp projects were evaluated against the lab's constraints (plain JavaScript modules, no DOM dependency, identical execution in browser Web Workers and Node.js, real AutoLISP dynamic scope + DXF database + ActiveX/VLA + DCL + command state machines, permissive license, zero downloaded binaries):

| Project | Language | License | Activity / Scope | Verdict |
|---|---|---|---|---|
| **VeLisp** (`ten0s/velisp`) | TypeScript / JS + Node-Gtk | GPL-3.0-or-later (`0BSD` for examples/lib) | Standalone AutoLISP + DCL runtime for desktop Node.js; no AutoCAD DXF entity database, no `ssget`/`entmod`/`vla-*`/`vlax-curve-*` or CAD command machines. | **Rejected:** GPL-3.0 copyleft, Node-Gtk desktop coupling, lacks CAD drawing DB and ActiveX layer. |
| **ClAutoLISP** (`ogamita/clautolisp`) | Common Lisp | AGPL-3.0 | Specification & Common Lisp implementation/conformance tests. | **Rejected:** Common Lisp runtime (not browser/Node JS) and AGPL-3.0 license. |
| **holg/acadlisp** | Rust (WASM) | Open source | Mini CAD subset (basic primitives + DXF export); lacks Visual LISP, ActiveX, DCL, and full command state machines. | **Rejected:** Requires Rust/WASM toolchain and misses core SDS corpus APIs (131 `vla-*`/`vlax-*` calls, 41 CAD commands, DCL). |
| **LIPS** (`jcubic/lips`) / **miniMAL** | JavaScript | MIT | Mature Scheme / pedagogical Lisp engines in JS. | **Rejected:** Lexical scoping, Scheme `#f` vs `'()` semantics, and non-AutoLISP arithmetic/string semantics require more glue than a native AutoLISP evaluator. |

**Choice:** Implement a clean, zero-dependency ES module AutoLISP engine (`lab/autolisp/engine/`) written specifically for AutoLISP/Visual LISP semantics (dynamic scope, `/` locals, integer vs real arithmetic, dotted pairs, `*error*`, `vl-catch-all-*`, DXF database, `ssget`, `vla-*`/`vlax-curve-*`, command state machines, DCL parser/renderer, and virtual filesystem). Zero npm dependencies, runs identically offline in Node.js, browser Web Workers, GitHub Actions, and static HTML packages.

---

## 2. Emulator vs. Autodesk Cloud Execution (APS Design Automation API)

This lab is designed to run statically in any browser and headless in GitHub Actions with **zero server, zero accounts, and zero per-run cost**. However, an emulator cannot substitute for native AutoCAD binary DWG internals (such as ObjectDBX `.dwg` I/O, proprietary Dynamic Block `BEDIT`/`BPARAMETER` authoring graphs, or Windows COM automation).

For a later stage requiring true AutoCAD execution in CI, Autodesk offers the **Autodesk Platform Services (APS) Automation API (formerly Design Automation API for AutoCAD)**, which runs headless `accoreconsole.exe` engines in Autodesk's cloud:

| Dimension | Local / Static JS Emulator (This Lab) | APS Design Automation for AutoCAD |
|---|---|---|
| **Fidelity** | High-fidelity emulation of AutoLISP, DXF database, curve math, `ssget`, ActiveX, DCL, and CAD commands. Honestly marks ObjectDBX, `BEDIT`, and Windows COM as `UNSUPPORTED`. | True native AutoCAD core engine (`accoreconsole`) with real binary DWG, ObjectDBX, and Autodesk DXF/DWG internals. Still **no GUI** (DCL dialogs and interactive `grread` cannot run interactively; scripts must be non-interactive). |
| **Interactivity** | Live browser canvas, interactive prompts, `grread` rubber-banding, DCL HTML dialogs, breakpoints, variable watch, zero latency. | Asynchronous batch WorkItems only (upload DWG + `.scr`/`.lsp` → queue → download output). No live interactive CAD user session. |
| **Pricing (Autodesk published model)** | **$0** (free forever, static HTML + GitHub Actions, works offline in air-gapped enterprise environments). | Two-tier model on Autodesk Platform Services: a limited free monthly allowance for testing/PoC, then metered via **Autodesk Flex tokens** (prepaid or Pay-As-You-Go). Autodesk's published SRP baseline is ~$3 USD per Flex token; Design Automation bills proportionally by the exact second of compute time (including input download, execution, and output upload), at roughly **1–2 Flex tokens per processing hour** depending on the current APS rate sheet (~$0.05–$0.10 per active minute). |
| **CI Cost Estimate (143 scripts)** | **$0 / run**. Full suite runs in seconds locally or on free GitHub Actions runners. | At ~10–15 seconds per WorkItem (download + core startup + script + upload), running 143 separate isolated drawings consumes ~0.4–0.6 processing hours (~0.5–1.2 Flex tokens, roughly **$1.50–$3.60 USD per full run**), or much less if batched into a handful of drawings per WorkItem (~$0.10–$0.30/run). |
| **Operational Requirements** | None. Zero accounts, zero API keys, zero cloud uploads, works with zero internet. | Requires an Autodesk developer account, OAuth app credentials, cloud object storage for WorkItem inputs/outputs, and paid Flex token management once past free-tier limits. |

**Recommendation:** Use this emulator as the fast, free, interactive frontend and per-commit CI gate (catching logic errors, DXF mistakes, selection filter bugs, system-variable leaks, and curve math regressions immediately), and reserve optional APS Design Automation only for periodic release-candidate verification of binary DWG and ObjectDBX routines if native AutoCAD for Windows is unavailable.
