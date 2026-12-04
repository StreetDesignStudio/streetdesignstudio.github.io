# Existing-conditions drafting profile

This kit is a separate profile for new plan drafting. Its template, rule book and checker came
from the additive base-map portion of PR 53. The handed-sign renaming changes are excluded.

## Scope and units

`BASEMAP-EXISTING.dwt` is an AutoCAD 2000 template with `INSUNITS=2`, international feet. The
checker evaluates the profile's drafting rules; it does not certify survey accuracy, map-source
completeness, or a coordinate reference system.

The separately delivered LA pavement basemap uses EPSG:2229, US survey feet, and `INSUNITS=21`.
Keep those source exports and their own QA intact. Do not rescale their coordinates, change their
native layers, or replace fitted geometry merely to satisfy this drafting profile.

## Important differences from the LA mapping outputs

| Item | Drafting profile | LA mapping package |
|---|---|---|
| CAD units | International feet, `INSUNITS=2` | US survey feet, `INSUNITS=21` |
| Metadata | `SSS_BASEMAP` XDATA with source and H/M/L confidence | `LA_PVMT` provenance plus entity mapping and derivation audit |
| Default curb color | ACI 8 | ACI 4 |
| Driveway roles | `E-DRWY` | Separate diagonal and side-leg layers |
| Curb angle check | HALT above 0.05 degrees at any vertex | Certified fitting accepts tangency up to 3 degrees; source spans remain when a fit fails |
| Source geometry | Approved designer geometry and new drafting | Mapped polygons, inferred boundaries and separately identified review geometry |

Use a deliberate layer and metadata adapter for new drafting work. Do not label inferred mapped
geometry as high-confidence approved design merely to make Q1 pass. Road centerlines, pavement
boundaries and physical curb faces remain distinct roles.

The checker currently identifies baseline entities by their CAD handles. A changed entity that
retains an earlier handle is excluded when `--baseline` is supplied. For audits that must detect
edits to existing entities, compare geometry and metadata independently or omit that shortcut.
Its G4 prose describes a 2-degree kink threshold, while the code flags the narrower 0.05-to-0.5
degree band. Retain this known limitation until the drafting rule is reconciled explicitly.

The included synthetic test verifies a clean approach and 15 planted faults. It does not validate
an entire citywide map, every rule, the DWG converter, or AutoCAD engine behavior.
