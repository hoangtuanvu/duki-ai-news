---
name: scientific-ux
description: "Scientific UI/UX design for duki-ai-news. Use when: designing or reviewing news feed layouts, article cards, trust indicators, AI summary displays, multi-angle views, anchor highlights, provenance panels, source health badges, read-catcher interactions, NewsForge editorial UI, or any screen from the PRD. Applies cognitive load theory, F/Z-pattern scanning, readability science, Fogg credibility model, and progressive disclosure to produce evidence-based UI components."
argument-hint: "Describe the screen, component, or interaction to design (e.g., 'article card with trust score', 'multi-angle summary toggle', 'provenance panel')"
---

# Scientific UI/UX — duki-ai-news

## When to Use

- Designing or reviewing any screen or component for the app
- Deciding on layout, typography, color, or information architecture
- Creating trust/credibility indicators (source health score, AI watermarks)
- Designing AI-explainability surfaces (anchor highlights, provenance panels)
- Building feed, article, digest, or editorial (NewsForge) screens
- Evaluating existing designs against evidence-based standards

---

## Core Scientific Principles

### 1. Cognitive Load (Sweller's CLT)

| Load Type | Rule |
|-----------|------|
| **Intrinsic** | Layer complexity via progressive disclosure — show summary first, depth on demand |
| **Extraneous** | Every element must earn its place; decorative pixels are cognitive tax |
| **Germane** | Consistent card anatomy, icon vocabulary, and color semantics — patterns that never switch meaning |

### 2. Scanning Patterns

- **News feed cards → F-pattern**: strong headline top-left → summary left-aligned → metadata (source, time, trust badge) bottom or sub-headline
- **Article page → Z-pattern** above fold: headline (top-left) → summary/hero (top-right) → anchor CTA (bottom-left) → actions/share (bottom-right); F-pattern for body paragraphs
- **NewsForge / Composer → Wizard/form pattern**: one decision per step, never show all stages at once
- Use **visual weight** (size, contrast, spacing) — not color alone — to indicate hierarchy

### 3. Readability Science

| Spec | Desktop | Mobile |
|------|---------|--------|
| Characters per line | 55–75 | 35–50 |
| Body line height | 1.4–1.6× | 1.5–1.7× |
| Headline line height | 1.1–1.2× | 1.1–1.2× |
| Contrast ratio (body) | WCAG AAA: 7:1 | WCAG AA min: 4.5:1 |
| Contrast ratio (UI labels) | WCAG AA: 3:1 | WCAG AA: 3:1 |

- **Body text**: serif typeface improves sustained reading speed; sans-serif for chrome, labels, scores
- **Backgrounds**: off-white `#F7F7F5` (light), dark charcoal `#1A1A1E` (dark) — avoid pure white/black

### 4. Trust & Credibility Design (Fogg's Web Credibility Model)

- **Surface-level trust signals must be visible without scrolling**: source health score, AI watermark badge, provenance metadata
- **Use familiar patterns**: verified checkmark, star/score metaphors, color-coded trust tiers
- **AI origin is never optional**: AI-generated or AI-assisted content carries a persistent, prominent watermark — never a footnote
- **Reduce uncertainty with specificity**: show source count ("from 3 sources"), confidence level, or anchor count inline

### 5. Progressive Disclosure Layers

Each content surface has exactly **three disclosure levels**:

| Level | What's Shown |
|-------|-------------|
| **Default (always visible)** | Headline · 1-line extractive summary · Source name · Trust badge · Timestamp |
| **Expanded (tap/click)** | Full abstractive summary · Multi-angle toggle (Summary / Context / Implications) · Save/share actions |
| **Deep dive (secondary tap)** | Anchor highlights in original snapshot · Provenance panel · Claim list · Raw source link |

### 6. Attention Management

- **Whitespace as structure**: group related elements via spacing, not borders or dividers
- **Motion is high-cost**: use only for new-item arrival in real-time feed (subtle fade-in, ≤150ms); never bounce, spin, or pulse for non-critical events
- **Freshness anchoring**: pin the freshest unseen items at top with a small dot or "NEW" pill — remove automatically after 24 hours
- **Breaking/priority stories**: elevated card weight (slightly larger headline, stronger left border) — not color alone

### 7. Interaction Design

- **Gestures**: swipe-right = mark seen, swipe-left = save to reading list — consistent; reveal hint on first launch only
- **Optimistic UI**: apply mark-seen, save, and archive instantly; silently roll back with a toast on error
- **Undo over confirmation**: for reversible actions (mark seen, archive), offer a 5-second undo snackbar rather than a modal dialog
- **Destructive actions only**: "Mark all seen", "Remove source" and "Delete account" require an explicit confirmation dialog
- **Zero state**: empty unseen feed = positive completion message + high-value suggestion (e.g., "Add a source" or "Review saved articles")
- **Minimum tap targets**: 44×44pt (iOS) / 48×48dp (Android) for all interactive elements

### 8. AI Explainability UX

- **Anchor highlights**: subtle background tint (not bold stroke) — does not interrupt reading flow; paired with a small anchor count chip ("3 sources")
- **Hover/tap anchor behavior**: reveal a popover showing the source snippet, confidence score, and a link to the full snapshot; dismiss on outside tap or Escape
- **Provenance panel**: collapsed by default, expandable; shows model name, prompt template ID, source sections used, token count — presented as a structured card, not raw JSON
- **Low-confidence claim flags**: caution icon + tooltip inline; never suppress the claim, never hide the flag
- **AI watermark badge**: persistent, branded, positioned consistently (top-right of AI-generated cards or below article title) — accessible via `aria-label`

### 9. Semantic Color Vocabulary

Use these consistently — always pair with an icon or label (never color alone):

| Token | Hex (light) | Meaning |
|-------|------------|---------|
| `trust-high` | `#1A7F4B` | Verified / high-score source, confirmed facts |
| `trust-mid` | `#B45309` | Unverified / moderate-score, developing story |
| `trust-low` | `#B91C1C` | Flagged source, low-confidence claim, takedown |
| `ai-accent` | `#2563EB` | AI-generated or AI-assisted content badge |
| `unseen-dot` | `#7C3AED` | Freshness indicator — new unseen item |
| `neutral-bg` | `#F7F7F5` / `#1A1A1E` | Article body background |

### 10. Accessibility Baselines

- All trust badges and AI watermarks have `aria-label` and do not rely on color alone
- Anchor highlights have keyboard focus states with visible focus ring (2px, `trust-high` color)
- Screen reader announcements for real-time feed updates use `aria-live="polite"` (not assertive)
- Reduced-motion media query: disable feed fade-ins and transitions for `prefers-reduced-motion`

---

## Design Procedure

When asked to design a new component or screen:

1. **Identify the PRD screen** (see [§8: UX & Product Flows](../../prd.md)) and its primary user goal
2. **Define the three disclosure levels**: default · expanded · deep dive
3. **Choose the scanning pattern**: F-pattern (feed), Z-pattern (article/source page), or wizard (NewsForge)
4. **Map required trust and AI signals**: which indicators are needed, and which disclosure level do they belong to?
5. **Apply readability specs**: line length, line height, typeface pairing, contrast ratios
6. **Assign semantic colors**: every trust/AI/unseen signal uses a token from the vocabulary above
7. **Specify all interaction states**: default · hover · active · loading · error · empty
8. **Validate the design**: run through the checklist below before finalizing

---

## Design Validation Checklist

- [ ] Every visible element earns its place (no decorative noise)
- [ ] Information hierarchy matches the correct scanning pattern
- [ ] Progressive disclosure: nothing beyond the default layer is shown on load
- [ ] AI-generated content carries a persistent, accessible watermark
- [ ] Trust signals are visible without scrolling, use icon+color (not color alone)
- [ ] Contrast ratios meet WCAG AA minimum (AAA for body text)
- [ ] Tap targets ≥ 44×44pt / 48×48dp
- [ ] All interactive states are specified (hover, active, loading, error, empty)
- [ ] Real-time updates use `aria-live="polite"` and respect `prefers-reduced-motion`
- [ ] Destructive actions have confirmation; reversible actions have undo

---

## Key Screen Reference

| Screen | Scanning Pattern | Primary Trust Signal | AI Signal |
|--------|----------------|---------------------|-----------|
| Home — Unseen Feed | F-pattern | Source trust badge | None (editorial) |
| Article Page | Z → F (body) | Source health score | Watermark if AI-assisted |
| NewsForge Composer | Wizard | Provenance panel | Always-on AI badge |
| Source Page | Z-pattern | Trust gauge + history | None |
| SmartDigest | F-pattern | Per-item trust dots | Digest summary watermark |
| Enterprise Dashboard | Grid/data | Aggregate trust metrics | Generation job status |

---

## References

- [PRD: UX & Product Flows — §8](../../prd.md)
- [PRD: Killer Features — §3](../../prd.md)
- [Design tokens](./references/tokens.md) *(create when design system is implemented)*
