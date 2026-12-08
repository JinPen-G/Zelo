# Integrations directory

Selected from https://uiarc.dev/components/blocks/integrations on 2026-11-08
after reviewing the public preview and behavior documentation.
Preserved `original.css` / `classes.json` from the user's
UIArc public-preview archive, at its internal path `preview/src/components/integrations`.
CSS SHA-256: `d4ec397f0bbbfaba1be9cd101b5104179a0b6800c6c3b881313cb28ac6a09c71`.

The provided runtime contains demo providers and simulated connections.
TenantIntegrationsPage uses the original directory classes with actual
capability/provider definitions and the existing encrypted-settings form/API.
Search, categories, directory/card views and configuration drawer are business
adaptations; no simulated connection, OAuth or credential display is used.
The source stylesheet is unchanged; IntegrationDirectory.module.css owns
theme, layout variants and editor integration.
