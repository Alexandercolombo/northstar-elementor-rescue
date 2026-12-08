#!/usr/bin/env node
/**
 * Zero-dependency verification suite for Northstar Dental Studio
 * Elementor Pro Rescue & Core Web Vitals Lab (Reference Specimen).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

let passed = 0;
let failed = 0;

function check(label, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`PASS  ${label}${detail ? ` (${detail})` : ''}`);
  } else {
    failed += 1;
    console.error(`FAIL  ${label}${detail ? ` -> ${detail}` : ''}`);
  }
}

function readUtf8(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function fileExists(relPath) {
  return fs.existsSync(path.join(ROOT, relPath));
}

function findNodeById(nodes, id) {
  for (const node of nodes) {
    if (node.id === id) return node;
    if (Array.isArray(node.elements)) {
      const found = findNodeById(node.elements, id);
      if (found) return found;
    }
  }
  return null;
}

function inspectElementorTree(nodes, depth = 1, stats = null, insideInnerSection = false) {
  const s = stats ?? {
    totalNodes: 0,
    maxDepth: 0,
    sections: 0,
    columns: 0,
    innerSections: 0,
    nestedInnerSections: 0,
    containers: 0,
    nestedContainersMissingIsInner: 0,
    widgets: 0,
    h1Count: 0,
    negativeHorizontalMargins: 0,
    addonWidgets: new Set(),
    undefinedGlobalRefs: 0
  };

  for (const node of nodes) {
    s.totalNodes += 1;
    if (depth > s.maxDepth) s.maxDepth = depth;

    let nextInsideInnerSection = insideInnerSection;
    if (node.elType === 'section') {
      s.sections += 1;
      if (node.isInner) {
        s.innerSections += 1;
        if (insideInnerSection) s.nestedInnerSections += 1;
        nextInsideInnerSection = true;
      }
    }
    if (node.elType === 'column') s.columns += 1;
    if (node.elType === 'container') {
      s.containers += 1;
      if (depth > 1 && node.isInner !== true) {
        s.nestedContainersMissingIsInner += 1;
      }
    }
    if (node.elType === 'widget') s.widgets += 1;

    const settings = node.settings ?? {};
    for (const marginKey of ['margin', 'margin_tablet', 'margin_mobile', '_margin', '_margin_tablet', '_margin_mobile']) {
      const m = settings[marginKey];
      if (m && (Number(m.left) < 0 || Number(m.right) < 0)) {
        s.negativeHorizontalMargins += 1;
      }
    }

    if (settings.header_size === 'h1' || settings.title_tag === 'h1') {
      s.h1Count += 1;
    }

    if (settings.__globals__) {
      s.undefinedGlobalRefs += 1;
    }

    if (node.widgetType && /^(eael-|uael-|jet-|happy-)/.test(node.widgetType)) {
      s.addonWidgets.add(node.widgetType);
    }

    if (Array.isArray(node.elements) && node.elements.length > 0) {
      inspectElementorTree(node.elements, depth + 1, s, nextInsideInnerSection);
    }
  }
  return s;
}

function readPngDimensions(relPath) {
  const buf = fs.readFileSync(path.join(ROOT, relPath));
  const sig = buf.subarray(0, 8).toString('hex');
  if (sig !== '89504e470d0a1a0a') return null;
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20)
  };
}

// 1. Elementor JSON Before vs. After verification
const beforeJson = JSON.parse(readUtf8('elementor-kit/before-legacy-sections.json'));
const afterJson = JSON.parse(readUtf8('elementor-kit/after-flexbox-containers.json'));

const beforeStats = inspectElementorTree(beforeJson.content);
const afterStats = inspectElementorTree(afterJson.content);

check(
  'Elementor JSON node reduction (before > after)',
  beforeStats.totalNodes > afterStats.totalNodes,
  `${beforeStats.totalNodes} -> ${afterStats.totalNodes} nodes`
);
check(
  'Elementor JSON nesting depth reduced',
  beforeStats.maxDepth > afterStats.maxDepth,
  `depth ${beforeStats.maxDepth} -> ${afterStats.maxDepth}`
);
check(
  'Before fixture has zero illegal Inner-Section-inside-Inner-Section nesting',
  beforeStats.nestedInnerSections === 0,
  `nestedInnerSections=${beforeStats.nestedInnerSections}`
);

const eaelHead = findNodeById(beforeJson.content, 'leg_w_eael_dual_head');
const wideCta = findNodeById(beforeJson.content, 'leg_w_cta_wide');
const heroBtn1 = findNodeById(beforeJson.content, 'leg_w_hero_btn1');

check(
  'Before fixture uses real Essential Addons slug eael-dual-color-header with title_tag h1',
  Boolean(eaelHead && eaelHead.widgetType === 'eael-dual-color-header' && eaelHead.settings.title_tag === 'h1')
);
check(
  'Before fixture uses real Elementor widget controls (_element_width, _element_custom_width, _margin_mobile)',
  Boolean(
    wideCta?.settings?._element_width === 'initial' &&
      wideCta?.settings?._element_custom_width?.size === 438 &&
      wideCta?.settings?._margin_mobile?.right === '-48' &&
      heroBtn1?.settings?._element_width === 'initial' &&
      heroBtn1?.settings?._element_custom_width?.size === 458 &&
      heroBtn1?.settings?._margin_mobile?.right === '-36'
  )
);
check(
  'Before fixture models 4 legacy addon packs & negative horizontal margins',
  beforeStats.sections > 0 &&
    beforeStats.innerSections >= 5 &&
    beforeStats.negativeHorizontalMargins >= 6 &&
    beforeStats.addonWidgets.size === 4,
  `sections=${beforeStats.sections}, isInner=${beforeStats.innerSections}, negMargins=${beforeStats.negativeHorizontalMargins}, addons=${beforeStats.addonWidgets.size}`
);

const heroH1 = findNodeById(afterJson.content, 'ns_w_hero_h1');
const heroCta = findNodeById(afterJson.content, 'ns_w_hero_cta');
const heroImg = findNodeById(afterJson.content, 'ns_w_hero_img');
const faqAcc = findNodeById(afterJson.content, 'ns_w_faq_acc');

check(
  'After fixture uses pure Flexbox containers, 0 legacy sections/columns, 0 negative margins, 1 H1',
  afterStats.sections === 0 &&
    afterStats.columns === 0 &&
    afterStats.innerSections === 0 &&
    afterStats.containers >= 7 &&
    afterStats.negativeHorizontalMargins === 0 &&
    afterStats.addonWidgets.size === 0 &&
    afterStats.h1Count === 1 &&
    afterStats.undefinedGlobalRefs === 0,
  `containers=${afterStats.containers}, h1=${afterStats.h1Count}`
);
check(
  'After fixture sets isInner: true on every nested container',
  afterStats.nestedContainersMissingIsInner === 0,
  `missingIsInner=${afterStats.nestedContainersMissingIsInner}`
);
check(
  'After hero widgets use registered image_size full, #booking anchor, and literal #14362B heading color',
  Boolean(
    heroImg?.settings?.image_size === 'full' &&
      !heroImg?.settings?.image_custom_dimension &&
      heroCta?.settings?.link?.url === '#booking' &&
      heroH1?.settings?.title_color === '#14362B'
  )
);
check(
  'After nested-accordion renders answers via child containers in elements[] (not items[].item_content)',
  Boolean(
    faqAcc &&
      faqAcc.widgetType === 'nested-accordion' &&
      Array.isArray(faqAcc.settings?.items) &&
      faqAcc.settings.items.length === 3 &&
      faqAcc.settings.items.every((it) => !('item_content' in it)) &&
      Array.isArray(faqAcc.elements) &&
      faqAcc.elements.length === faqAcc.settings.items.length &&
      faqAcc.elements.every(
        (child) =>
          child.elType === 'container' &&
          child.isInner === true &&
          Array.isArray(child.elements) &&
          child.elements.some((w) => w.widgetType === 'text-editor')
      )
  ),
  `${faqAcc?.elements?.length ?? 0} child answer containers`
);
check(
  'Modeled staging DOM telemetry reduced (before > after)',
  beforeJson.meta.simulated_dom_nodes > afterJson.meta.simulated_dom_nodes,
  `${beforeJson.meta.simulated_dom_nodes} -> ${afterJson.meta.simulated_dom_nodes}`
);

// 2. PHP 8.1+ MU-Plugin verification
const phpSrc = readUtf8('elementor-kit/mu-plugin/northstar-elementor-hygiene.php');
const openBraces = (phpSrc.match(/\{/g) || []).length;
const closeBraces = (phpSrc.match(/\}/g) || []).length;

check('PHP 8.1+ strict_types declaration present', /declare\s*\(\s*strict_types\s*=\s*1\s*\)\s*;/.test(phpSrc));
check('WordPress ABSPATH direct-access guard present', /defined\s*\(\s*'ABSPATH'\s*\)/.test(phpSrc));
check('Explicit rescued-page opt-in helper is_rescued_page() checks _northstar_flexbox_rescued', phpSrc.includes('function is_rescued_page') && phpSrc.includes('_northstar_flexbox_rescued') && phpSrc.includes('is_singular()'));
check('wp_enqueue_scripts hooked at priority 100', /add_action\s*\(\s*'wp_enqueue_scripts'[\s\S]*?,\s*100\s*\)/.test(phpSrc));
check('Dequeue returns early before both loops on forms/sliders and skips shared core handles', phpSrc.includes('template_requires_form( $post_id ) || self::template_requires_slider( $post_id )') && !/'swiper'|'wp-block-library'|'elementor-pro-notes-frontend'/.test(phpSrc));
check('Hero <img> attribute filter wp_get_attachment_image_attributes sets eager & high fetchpriority', phpSrc.includes('wp_get_attachment_image_attributes') && phpSrc.includes("= 'eager'") && phpSrc.includes("= 'high'"));
const preloadTags = [...phpSrc.matchAll(/<link\s+rel="preload"[^>]+>/g)].map((m) => m[0]);
const preloadValid =
  preloadTags.length > 0 &&
  preloadTags.every((tag) => !tag.includes('imagesizes=') || tag.includes('imagesrcset='));
check('Hero LCP preload uses esc_url/esc_attr and pairs imagesrcset + imagesizes cleanly', phpSrc.includes('fetchpriority="high"') && phpSrc.includes('esc_url(') && phpSrc.includes('esc_attr(') && preloadValid);
check('Frontend-only overhead cleanup hooked on wp (not init, no admin/feed/wp_mail strips)', /add_action\s*\(\s*'wp'\s*,/.test(phpSrc) && !/add_action\s*\(\s*'init'/.test(phpSrc) && !/remove_(action|filter)\s*\([^)]*(admin_print_scripts|admin_print_styles|the_content_feed|comment_text_rss|wp_mail)/.test(phpSrc));
check('Elementor Google Fonts filter scoped via is_rescued_page() & font-display swap set', phpSrc.includes('maybe_disable_elementor_google_fonts') && phpSrc.includes('elementor/frontend/print_google_fonts') && phpSrc.includes('elementor_pro/custom_fonts/font_display'));
check('PHP braces balanced', openBraces > 0 && openBraces === closeBraces, `${openBraces} pairs`);

// 3. Local photography existence
const requiredPhotos = [
  'northstar-dental-studio.jpg',
  'northstar-consultation.jpg',
  'northstar-treatment-suite.jpg',
  'northstar-details.jpg'
];
for (const photo of requiredPhotos) {
  check(`Preview local photo exists (${photo})`, fileExists(`preview/assets/${photo}`));
  check(`Slides local photo exists (${photo})`, fileExists(`slides/assets/${photo}`));
}

// 4. HTML craft-floor, noindex, no pure #FFFFFF, no forbidden patterns, slide dimensions
const htmlFiles = [
  'preview/index.html',
  'slides/slide-1.html',
  'slides/slide-2.html',
  'slides/slide-3.html'
];

for (const rel of htmlFiles) {
  const html = readUtf8(rel);
  check(`${rel} has strict noindex meta`, /<meta\s+name="robots"\s+content="noindex,\s*nofollow,\s*noarchive,\s*nosnippet">/i.test(html));
  check(`${rel} avoids pure #FFFFFF / #fff`, !/#(?:ffffff|fff)\b/i.test(html));
  check(`${rel} avoids glassmorphism and CSS gradients`, !/backdrop-filter|linear-gradient|radial-gradient/i.test(html));
  check(`${rel} avoids figcaption under photographs`, !/<figcaption\b/i.test(html));
  check(`${rel} defines global [hidden] rule`, /\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/.test(html));
  check(`${rel} disables ligatures on monospace code`, /font-variant-ligatures:\s*none/.test(html));
}

const previewHtml = readUtf8('preview/index.html');
check('preview/index.html enforces max-width 100% & overflow-x: clip', /html,\s*body\s*\{[\s\S]*?max-width:\s*100%;[\s\S]*?overflow-x:\s*clip;/.test(previewHtml));
check('preview/index.html includes ::selection, :focus-visible & prefers-reduced-motion', previewHtml.includes('::selection') && previewHtml.includes(':focus-visible') && previewHtml.includes('prefers-reduced-motion'));

const slide1Html = readUtf8('slides/slide-1.html');
check(
  'slides/slide-1.html locks 1600x1200 full-bleed cover canvas with overflow: hidden',
  /width:\s*1600px;[\s\S]*?height:\s*1200px;[\s\S]*?overflow:\s*hidden;/.test(slide1Html)
);

for (const slideRel of ['slides/slide-2.html', 'slides/slide-3.html']) {
  const slideHtml = readUtf8(slideRel);
  check(
    `${slideRel} locks 1600x1200 canvas with overflow: hidden and 72px padding`,
    /width:\s*1600px;[\s\S]*?height:\s*1200px;[\s\S]*?overflow:\s*hidden;/.test(slideHtml) &&
      /padding:\s*72px;/.test(slideHtml)
  );
}

// 5. Global text hygiene: zero em dashes, zero AI mentions, zero contact/GitHub leaks
const allTextFiles = [
  'elementor-kit/before-legacy-sections.json',
  'elementor-kit/after-flexbox-containers.json',
  'elementor-kit/mu-plugin/northstar-elementor-hygiene.php',
  'preview/index.html',
  'slides/slide-1.html',
  'slides/slide-2.html',
  'slides/slide-3.html',
  'README.md',
  'UPWORK-COPY.md'
];

const aiPattern = /\b(claude|codex|gemini|chatgpt|openai|anthropic|llm|ai-generated|ai-powered|agentic)\b/i;
const contactPattern = /(mailto:|tel:|github\.com|@\w+\.\w+)/i;

for (const rel of allTextFiles) {
  const content = readUtf8(rel);
  check(`${rel} contains zero em dashes`, !/(\u2014|&mdash;|&#8212;)/i.test(content));
  check(`${rel} contains zero AI/LLM mentions`, !aiPattern.test(content));
  check(`${rel} contains zero contact or GitHub links`, !contactPattern.test(content));
}

// 6. Upwork copy constraints
const upworkMd = readUtf8('UPWORK-COPY.md');
const titleMatch = upworkMd.match(/## Title[^\n]*\n([^\n]+)/);
const descMatch = upworkMd.match(/## Description[^\n]*\n([\s\S]*?)\n\n## Skills/);
const titleText = titleMatch ? titleMatch[1].trim() : '';
const descText = descMatch ? descMatch[1].trim() : '';

check('UPWORK-COPY.md title <= 70 chars', titleText.length > 0 && titleText.length <= 70, `${titleText.length} chars`);
check('UPWORK-COPY.md description <= 580 chars', descText.length > 0 && descText.length <= 580, `${descText.length} chars`);
check('UPWORK-COPY.md frames modeled lab numbers explicitly', /The lab models DOM nodes \(2,480 to 410\), unused addon CSS \(312 KB to 0\), and horizontal overflow at a 390px viewport \(68px to 0\)\./.test(descText));

const requiredSkills = ['Elementor', 'WordPress', 'Page Speed Optimization', 'CSS', 'PHP'];
const skillsBlock = upworkMd.split('## Skills')[1] ?? '';
const listedSkills = [...skillsBlock.matchAll(/^- (.+)$/gm)].map((m) => m[1].trim());
check(
  'UPWORK-COPY.md has exact 5 required Upwork skills',
  listedSkills.length === 5 && requiredSkills.every((skill) => listedSkills.includes(skill)),
  listedSkills.join(', ')
);

// 7. Rendered PNG artifacts in dist/
const expectedPngs = [
  { file: 'dist/slide-1.png', width: 1600, height: 1200 },
  { file: 'dist/slide-2.png', width: 1600, height: 1200 },
  { file: 'dist/slide-3.png', width: 1600, height: 1200 },
  { file: 'dist/preview-1440.png', width: 1440, height: 900 },
  { file: 'dist/preview-390.png', width: 780, height: 1688 }
];

for (const item of expectedPngs) {
  const exists = fileExists(item.file);
  const dims = exists ? readPngDimensions(item.file) : null;
  check(
    `${item.file} rendered with expected PNG dimensions`,
    Boolean(dims && dims.width === item.width && dims.height === item.height),
    dims ? `${dims.width}x${dims.height}` : 'missing'
  );
}

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
process.exit(failed === 0 ? 0 : 1);
