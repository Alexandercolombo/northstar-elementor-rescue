# Northstar Dental Studio: Elementor Pro Rescue & Core Web Vitals Lab

> **Reference Specimen Notice:** Northstar Dental Studio is a fictional modern dental and wellness studio created as a reference engineering specimen and local staging lab benchmark. All before/after metrics represent controlled staging lab modeling built to demonstrate Elementor Pro refactoring methodology and deliverable quality.

## Overview

Many WordPress business websites built with legacy Elementor sections and multiple third-party addon packs suffer from mobile horizontal overflow, bloated DOM trees, render-blocking stylesheets, and slow hero Largest Contentful Paint (LCP).

This specimen demonstrates a complete staging-first Elementor Pro rescue workflow:

1. **Legacy vs. Refactored Elementor JSON Fixtures (`elementor-kit/`)**
   - `elementor-kit/before-legacy-sections.json`: Bloated legacy `section` / `column` / `isInner` page structure (55 Elementor nodes, 11 legacy inner sections, max depth 5) with negative mobile margins (`-42px`), widget-level `_element_custom_width` (`458px`) and `_margin_mobile` overrides, duplicate `<h1>` tags, unoptimized custom hero image sizing, and 4 third-party addon widgets (`eael-dual-color-header`, `uael-infotable`, `jet-elements-slider`, `happy-addons-accordion`).
   - `elementor-kit/after-flexbox-containers.json`: Clean refactored `elType: "container"` Flexbox structure (23 Elementor nodes, max depth 4, zero legacy `section`/`column` wrappers) using `"isInner": true` on nested containers, literal `#14362B` heading colors, zero negative horizontal margins, single `<h1>`, registered `"image_size": "full"` hero media, `#booking` CTA anchor, and native `nested-accordion` with child answer containers in `elements[]`.
2. **PHP 8.1+ Speed & Asset Hygiene MU-Plugin (`elementor-kit/mu-plugin/northstar-elementor-hygiene.php`)**
   - Strict PHP 8.1+ (`declare(strict_types=1);`) with `ABSPATH` guard and explicit opt-in `is_rescued_page()` gate (`_northstar_flexbox_rescued === '1'`, frontend singular only, skipping admin and Elementor editor/preview).
   - Conditionally dequeues and deregisters confirmed unused legacy third-party addon CSS/JS at `wp_enqueue_scripts` priority `100`, returning early before both loops if the template requires forms or sliders, and never deregistering shared core handles like `swiper` or `wp-block-library`.
   - Filters `wp_get_attachment_image_attributes` on the rescued hero attachment ID to set `loading="eager"` and `fetchpriority="high"`, and emits a clean `<link rel="preload" as="image" ... fetchpriority="high">` in `wp_head` (pairing `imagesrcset` and `imagesizes` only when attachment srcset exists) with strict `esc_url()` / `esc_attr()` escaping.
   - Scopes `elementor/frontend/print_google_fonts` disabling to rescued pages, forces `font-display: swap`, and strips frontend-only emoji and oEmbed head tags on the `wp` hook without touching admin, feeds, or `wp_mail`.
3. **Interactive Before/After Rescue & Viewport Inspector (`preview/index.html`)**
   - Switch between **After: Clean Flexbox**, **Before: Legacy Elementor**, and **DOM & CWV Lab Dossier** (with interactive JSON/PHP diff viewer and staging handoff checklist).
   - Verified zero horizontal overflow (`scrollWidth === 390`) at `390x844` mobile emulation across all three tabs.
4. **Upwork Portfolio Slides & Rendered Assets (`slides/`, `dist/`)**
   - Three editorial `1600x1200` gallery slides (`slide-1.html` through `slide-3.html`) rendered alongside `1440x900` and `390x844` interactive preview captures in `dist/`.

## Modeled Local Staging Lab Benchmark

| Metric | Legacy Sections Fixture (Before) | Flexbox + MU-Plugin Rescue (After) | Delta |
| --- | --- | --- | --- |
| Rendered DOM Nodes (Local Lab Model) | 2,480 | 410 | -83.5% |
| Unused Legacy Addon CSS | 312 KB | 0 KB | -312 KB |
| 390px Mobile Horizontal Overflow | 68 px | 0 px | Resolved |
| Elementor JSON Nodes (Parsed Fixture) | 55 nodes (depth 5) | 23 nodes (depth 4) | -58.2% nodes |
| Legacy `section` / `column` Wrappers | 37 wrappers (11 inner sections) | 0 wrappers | Removed |
| Hero Image LCP Strategy | Unsized custom crop | `image_size: "full"` + eager/high filter + preload | Fixed |

## Verification

Run the zero-dependency automated verification suite:

```bash
node tests/verify.mjs
```

This validates Elementor JSON parsing, real widget/container schema conformance (`eael-dual-color-header`, `isInner: true`, `nested-accordion` child containers), PHP 8.1+ `is_rescued_page()` scoping and hero LCP filters, HTML craft rules, `noindex` headers, local photography, slide canvas dimensions, rendered PNG outputs in `dist/`, and Upwork copy character limits.
