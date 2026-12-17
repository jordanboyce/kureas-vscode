# Third-Party Notices & Upstream Attribution

This project builds a Visual Studio Code extension suite and Model Context Protocol (MCP) workbench on top of the verbatim open-source PRA calculation, compilation, and file-format engines from **KUREAS** and **JADES**.

## KUREAS & JADES

- **Upstream Repository:** https://github.com/curtlsmith/KUREAS
- **Authors / Copyright:** Copyright (c) 2025-2026 Curtis Lee Smith and Aalo Atomics, Inc.
- **License:** MIT License

The following files in this repository are extracted verbatim (with SHA-256 provenance recorded in `packages/kureas-core/vendor/manifest.json`) from upstream KUREAS release bundles under the MIT License:

- `packages/kureas-core/vendor/kureas-quant.js` (KUREAS-QUANT v1.3.0)
- `packages/kureas-core/vendor/kureas-howitworks.js` (KUREAS-HOWITWORKS v0.13.0)
- `packages/kureas-core/vendor/kureas-saphire.js` (KUREAS-SAPHIRE v0.7.2)
- `packages/kureas-core/vendor/kureas-wise.js` (KUREAS-WISE)
- `packages/kureas-core/vendor/kureas-ftdraw.js` and `packages/vscode-kureas/media/kureas-ftdraw.js`
- `packages/kureas-core/jades/rules.js`, `engine.js`, and `mard.js` (JADES v0.3.44)
- `packages/kureas-core/vendor/Three_Generic_Data_Sources.relDB` (public NRC/INL/EG&G generic reliability parameter data compiled by KUREAS)
- Sample model fixtures under `fixtures/` (`Three-module-site.KNOW_PROJECT`, `Example-3-NPP-Cooling.KNOW_SYS`, `SAPHIRE_NUREG_Example.KNOW_FTL`, `JADES-DEMO.zip`)

To re-extract directly from a local checkout of `curtlsmith/KUREAS`, run `npm run extract`.
