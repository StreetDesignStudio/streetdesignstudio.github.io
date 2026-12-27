# Autodesk Platform Services (APS) Design Automation Adapter (AutoCAD)

This adapter targets **Autodesk Platform Services Automation API v3 for AutoCAD** (formerly Forge Design Automation) and is tested **strictly against a local in-process mock server** (`test-mock.mjs`). No Autodesk account, trial, signup, credit card, or API key is used or requested here.

## Official Autodesk Documentation & Current Limits

- APS Automation API Overview: https://aps.autodesk.com/en/docs/design-automation/v3/developers_guide/overview/
- AutoCAD Engine Reference (`accoreconsole.exe`): https://aps.autodesk.com/en/docs/design-automation/v3/developers_guide/engine-specific/autocad/
- Rate Limits & WorkItem Quotas: https://aps.autodesk.com/en/docs/design-automation/v3/developers_guide/quotas/
- APS Pricing & Token Rates: https://aps.autodesk.com/pricing
- AutoCAD `EXPORTLAYOUT` Command Reference: https://help.autodesk.com/view/ACD/2025/ENU/?guid=GUID-65E8A644-8E97-41AA-AF41-D14262E51E93

### Command Compatibility in Headless `accoreconsole.exe`

APS Design Automation runs **headless `accoreconsole.exe`** (AutoCAD Core Console) with no graphical window or UI palettes:

| Command / Feature | Runs in APS `accoreconsole.exe`? | Technical Reason & Workaround |
|---|---|---|
| **`BEDIT` / `-BEDIT`** | **NO (Unsupported)** | Opens the modal graphical Block Editor workspace; hangs or fails in headless `accoreconsole`. Workaround: author/modify `BlockTableRecord` and `AcDbEvalGraph` programmatically via an AutoCAD `.NET` (`AcDb`/`AcMgd`) AppBundle, or run on licensed desktop AutoCAD via the Calibration Pack. |
| **`BPARAMETER`** | **NO (Unsupported)** | Only available inside the interactive `BEDIT` authoring environment. |
| **`BACTIONTOOL`** | **NO (Unsupported)** | Only available inside the interactive `BEDIT` authoring environment. |
| **`EXPORTLAYOUT`** | **PARTIAL / CAVEATS** | Command exists in AutoCAD core, requires an active Paper Space layout tab (`CTAB` != `Model`, `FILEDIA=0`) and cannot run inside `BEDIT`/`REFEDIT`. Per Autodesk docs and APS developer guidance, blocks crossing viewport boundaries become anonymous blocks and attributes flatten to plain text; for fully reliable cloud automation, Autodesk recommends a `.NET` AppBundle traversing `Layout`/`Viewport` objects directly. |
| **`ObjectDBX.AxDbDocument`** | **PARTIAL (Windows COM / .NET preferred)** | Headless `accoreconsole` supports LISP and `.NET` `Database.ReadDwgFile` / `WblockCloneObjects`; COM `ObjectDBX` works less reliably than `.NET` `Database` APIs in sandboxed cloud workers. |
| **`ADODB.Stream` (`DSTTREE`)** | **NO (COM dependency)** | Requires Windows MDAC/ADO COM registration outside AutoCAD's sandboxed worker policy; pure AutoLISP or `.NET` `System.IO.File.ReadAllBytes` is required in APS workers. |
| **`-XREF _Reload` / `WBLOCK`** | **YES (with bundled input ZIP)** | Supported when all referenced DWGs are uploaded in a single ZIP input argument and paths resolve relative to the WorkItem working directory. |

### Current Cost & Account Requirements (APS Pricing)

- **Free Tier:** 300 AutoCAD processing minutes / month included on an APS account (subject to Autodesk's current APS free tier terms).
- **Pay-As-You-Go Rate:** **1 APS Token per 12 processing minutes** of AutoCAD execution time (~**\$3.00 per token**, i.e., ~**\$0.25 per processing minute** or **\$15.00 per core-hour**, depending on token pack/region).
- **What Is Billed:** Exact wall-clock seconds from `timeDownloadStarted` through `timeUploadEnded` (input download + `accoreconsole` execution + output upload).
- **WorkItem Quotas:** Default processing limit **100 seconds** per WorkItem (configurable via `limitProcessingTimeSec`), up to 60 input/output files (~30 MB typical payload), 1-minute stdout heartbeat timeout.
- **Account Needs (to run live later):** Autodesk Developer account, registered APS application (`client_id` + `client_secret`), and cloud storage (APS OSS bucket or signed S3/Azure URLs) for input/output DWGs.

## Running the Local Mock Test

```bash
node lab/autolisp/da-adapter/test-mock.mjs
```
