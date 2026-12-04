# SDS — User needs, journey and launch QA

Audience: Transportation engineers and CAD technicians in private firms who already have AutoCAD, access to standards, project folders, and established production conventions. SDS is an **efficiency layer**, not a replacement for those systems.

## Research questions (use for interviews and usability tests)
1. What concrete output are you trying to deliver in the next 10 minutes (DWG, plotted PDF, reference, quantity, figure)?
2. Which repeated AutoCAD operations consume the most time per plan set?
3. What is the last standards lookup that forced you to search multiple agency websites?
4. When you encounter a modified sign or marking, how do you locate the correct geometry?
5. Where does the work slow down: finding a source, checking applicability, drawing, reviewing, or file handoff?
6. Which standards would you refuse to use without the original sheet/edition displayed?
7. How often do you have project-specific CAD libraries or blocks you need to adapt rather than replace?
8. How do you currently prepare a sign legend and reconcile it with sheets?
9. Do you need to inspect a location, export geometry, or carry map data into CAD?
10. What is the minimum acceptable proof that a dynamic DWG works (grips, AutoCAD version, dimensions, layers)?
11. What must stay visible on a full-screen drafting canvas, and what can be collapsed?
12. What should happen when an import, export, or lookup fails?
13. How do you distinguish a source drawing, a derived schematic and a user-generated concept?
14. What do you need to copy/paste or batch-download most frequently?
15. On a first visit, would you start with a task, code, agency, or product name?
16. On a repeat visit, what should be one click from the homepage?
17. Which advanced controls are worth displaying only after a user opts in?
18. How important are keyboard shortcuts and retaining selections/filters when switching views?

## Assumptions used for design
- Prioritize **open workspace**, **make block**, **check criterion**, and **inspect/export map** over generic navigation.
- Keep source provenance, dimensional verification, and CAD export availability adjacent to claims.
- Never imply that a reference image is an official CAD file or that a browser preview proves grips work.
- Show one primary action per card and make technical options progressive.
- Support keyboard navigation, small screens, and reduced motion.
- Preserve source directories for users who know exactly what they need.

## Functional acceptance checklist
- [ ] Homepage search accepts code and free text and submits to /search/ with q parameter.
- [ ] Quick sample searches populate the existing search component.
- [ ] Each task card reaches the named tool without a dead intermediate landing page.
- [ ] CAD Workspace deep link opens the workspace view, not a separate marketing home.
- [ ] Map renders after full-width resize and keeps its filters and exports.
- [ ] All 2nd-level landing links go to real routes.
- [ ] Standard/agency names and edition claims are checked against source catalog.
- [ ] BlockLab full-screen works on capable desktop browsers and has a safe mobile fallback.
- [ ] Full-screen Escape/exit is discoverable and controls remain reachable.
- [ ] Layer 0/ByLayer/DWG assertions remain grounded in actual exported files.
- [ ] Page has no horizontal overflow at 375, 768, 1280 and 1920 px widths.
- [ ] Full-width pages retain focus indicators and readable controls.
- [ ] Document reader pages outside Map/CAD keep normal reading width.
- [ ] Browser console has no new errors; all assets return 200; no duplicate IDs.

## Required post-deployment QA
Run Astro build; inspect main/secondary routes; test header Search + Settings; test BlockLab mode switching, search, full screen, return to site; test map features, filters and export UI; check responsive screenshots and file download validity. Publishing code is not equivalent to completing browser QA.

- [ ] LineLab and CTB Studio retain native .LIN/.CTB exports after common full-screen/focus controls are injected.
- [ ] Focus mode restores both palettes without losing editor values.
 
## Section-level context QA
- [ ] No indexed sheet stranded outside its parent source, sequence or treatment.
- [ ] Every text-only reference to a figure, formula or dimension identifies and links the correct nearby visual.
- [ ] No orphan OCR callouts, generic figure captions, or drawing notes detached from their original sheet.
- [ ] Every drawing-heavy section passes the six-point test in [Context Integrity](../quality/context-integrity.md).
- [ ] Desktop and mobile rendering preserve the prose/figure and sheet-set relationships.
