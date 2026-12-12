---
name: Cinematic Prestige
colors:
  surface: '#131317'
  surface-dim: '#131317'
  surface-bright: '#39393d'
  surface-container-lowest: '#0e0e12'
  surface-container-low: '#1b1b1f'
  surface-container: '#1f1f23'
  surface-container-high: '#2a292e'
  surface-container-highest: '#353439'
  on-surface: '#e4e1e7'
  on-surface-variant: '#d1c5ac'
  inverse-surface: '#e4e1e7'
  inverse-on-surface: '#303034'
  outline: '#9a9078'
  outline-variant: '#4e4633'
  surface-tint: '#f0c110'
  primary: '#ffe5a0'
  on-primary: '#3d2f00'
  primary-container: '#f5c518'
  on-primary-container: '#695200'
  inverse-primary: '#745b00'
  secondary: '#f2c034'
  on-secondary: '#3e2e00'
  secondary-container: '#c89a00'
  on-secondary-container: '#473500'
  tertiary: '#e8e5ef'
  on-tertiary: '#303037'
  tertiary-container: '#cbc9d3'
  on-tertiary-container: '#55545c'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#ffe08b'
  primary-fixed-dim: '#f0c110'
  on-primary-fixed: '#241a00'
  on-primary-fixed-variant: '#584400'
  secondary-fixed: '#ffdf96'
  secondary-fixed-dim: '#f2c034'
  on-secondary-fixed: '#251a00'
  on-secondary-fixed-variant: '#5a4400'
  tertiary-fixed: '#e4e1eb'
  tertiary-fixed-dim: '#c7c5ce'
  on-tertiary-fixed: '#1b1b22'
  on-tertiary-fixed-variant: '#46464e'
  background: '#131317'
  on-background: '#e4e1e7'
  surface-variant: '#353439'
typography:
  headline-xl:
    fontFamily: Space Grotesk
    fontSize: 48px
    fontWeight: '700'
    lineHeight: 56px
    letterSpacing: -0.02em
  headline-xl-mobile:
    fontFamily: Space Grotesk
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 40px
    letterSpacing: -0.01em
  headline-lg:
    fontFamily: Space Grotesk
    fontSize: 36px
    fontWeight: '700'
    lineHeight: 44px
    letterSpacing: -0.02em
  headline-lg-mobile:
    fontFamily: Space Grotesk
    fontSize: 26px
    fontWeight: '600'
    lineHeight: 34px
    letterSpacing: -0.01em
  headline-md:
    fontFamily: Space Grotesk
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Space Grotesk
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: 0em
  title-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 26px
  body-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 26px
  body-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 22px
  body-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 18px
  label-lg:
    fontFamily: Space Grotesk
    fontSize: 14px
    fontWeight: '600'
    lineHeight: 20px
    letterSpacing: 0.04em
  label-md:
    fontFamily: Space Grotesk
    fontSize: 12px
    fontWeight: '600'
    lineHeight: 16px
    letterSpacing: 0.06em
  label-sm:
    fontFamily: Space Grotesk
    fontSize: 10px
    fontWeight: '700'
    lineHeight: 14px
    letterSpacing: 0.08em
rounded:
  sm: 0.5rem
  DEFAULT: 1rem
  md: 1.5rem
  lg: 2rem
  xl: 3rem
  full: 9999px
spacing:
  gutter: 1.5rem
  gutter-sm: 1rem
  margin: 2rem
  margin-mobile: 1rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2.5rem
---

## Brand & Style

This design system delivers an elite, immersive ticketing and hospitality experience tailored for cinephiles, festival attendees, and luxury theater patrons. The aesthetic marries the deep, focused darkness of a private screening room with the luminous, high-energy accents of premiere gala typography and warm projection lighting.

The visual direction blends **Modern Dark Mode** with **Cinematic Glassmorphism** and subtle tactile glow effects:
- **Atmosphere:** Deep midnight environments that dissolve screen clutter, channeling direct focus toward key visuals, seat selection maps, and film preview imagery.
- **Personality:** Decadent, precise, exclusive, frictionless.
- **Visual Expression:** Razor-thin luminescent borders (`rgba(255, 255, 255, 0.1)`), restrained gold rim lights (`rgba(245, 197, 24, 0.15)` to `0.35`), and high-end pill-shaped interactive signifiers mimicking physical premiere passes and curved theater architecture.

## Colors

The palette establishes an authentic cinema auditorium tone, keeping ocular fatigue low while providing distinct contrast for real-time seat pickers and dynamic schedule ribbons.

- **Primary (`#F5C518`):** The signature cinema gold. Reserved for primary calls-to-action (e.g., "Confirm Seats", "Book Premiere"), active seat selections, and VIP badges.
- **Primary Hover (`#D4A514`):** Deep burnished gold for hover states and active pressed button feedback.
- **Background (`#0B0B0F`):** Deep Midnight Black, the canvas floor representing the pitch-black theater envelope.
- **Surface (`#18181F`):** Raised panels, seat section backdrops, modal windows, and navigational headers.
- **Secondary Surface (`#292930`):** Inset containers, toggle pill tracks, unselected seat nodes, and secondary cards.
- **Typography & Content:**
  - High Contrast / Primary Text: `#FFFFFF` (100% white for titles, active icons, seat numbers).
  - Secondary / Muted Text: `#A1A1AA` (neutral zinc for metadata, runtimes, ratings, and subheaders).
- **Feedback & Semantics:**
  - Success: `#22C55E` (Booking confirmation, available seats, verified screening status).
  - Danger: `#EF4444` (Sold out status, timeout warnings, cancellation notices).

## Typography

The typographic hierarchy fuses the futuristic, architectural precision of **Space Grotesk** with the fluid, ultra-legible geometry of **Plus Jakarta Sans**.

- **Display & Headings (Space Grotesk):** Features crisp, geometric proportions reminiscent of widescreen aspect ratio marks, film stock metadata, and high-end marquee billings. Uppercase treatment is standard for tags, technical formats (e.g., `IMAX LASER`, `DOLBY CINEMA`), and labels.
- **Editorial & Body (Plus Jakarta Sans):** Smooth, neutral, and readable against dark backgrounds. Its balanced x-height ensures synopsis descriptions, terms, and runtime logs remain readable without straining dark-adapted eyes.
- **Tracking:** Headlines feature subtle negative tracking for a punchy, poster-like impact. Micro-labels and pill text use expanded letter spacing (`0.04em` to `0.08em`) to guarantee immediate legibility across compact badges and seat tags.

## Layout & Spacing

The layout model adopts a responsive 12-column fluid grid system bounded by a max container width of `1440px` for high-resolution displays, ensuring large-format poster art and interactive seating layouts scale harmoniously.

- **Breakpoints:**
  - **Mobile (< 768px):** 4 columns, `margin-mobile` (`1rem`), `gutter-sm` (`1rem`). Seat pickers shift to horizontal drag-and-pinch zones; navigation cascades into a floating bottom dock.
  - **Tablet (768px - 1024px):** 8 columns, `margin` (`2rem`), `gutter` (`1.5rem`). Split-pane browsing for movie details and screening time chips.
  - **Desktop (> 1024px):** 12 columns, `margin` (`2rem`), `gutter` (`1.5rem`). Film art, screening matrix, and booking summaries display in dedicated, multi-tier sidebars and master viewing canvases.
- **Spacing Rhythm:** Based on a strict 4px/8px structural scale (`space-xs` = 4px, `space-sm` = 8px, `space-md` = 16px, `space-lg` = 24px, `space-xl` = 40px) to govern uniform micro-rhythms between showtime chips, metadata rows, and card borders.

## Elevation & Depth

Visual hierarchy uses tonal surface layering combined with ambient optical glow and hairline glassy boundaries:

1. **Base Layer (`#0B0B0F`):** Canvas floor behind all interactive surfaces.
2. **Surface Tier (`#18181F`):** Elevated cards, floating navigation headers, and modal overlays. Separated from the base layer via a translucent border: `border: 1px solid rgba(255, 255, 255, 0.1)`.
3. **Floating & Active Elements (`#292930`):** Secondary controls, unselected chips, and flyouts with a diffuse drop shadow: `box-shadow: 0 12px 32px -4px rgba(0, 0, 0, 0.6)`.
4. **Cinematic Gold Luminescence:** Primary interactive focal points (e.g., selected seats, VIP highlights, primary buttons) cast an ambient gold halo:
   - Default Gold Glow: `box-shadow: 0 0 20px rgba(245, 197, 24, 0.25)`
   - Hover / Active Glow: `box-shadow: 0 0 32px rgba(212, 165, 20, 0.45)`
5. **Backdrop Blur:** Glass overlays (modals, bottom sheets, navigation bar) incorporate `backdrop-filter: blur(16px)` over a `rgba(24, 24, 31, 0.85)` fill.

## Shapes

The design uses a pill-shaped aesthetic (`roundedness: 3`) to echo the swooping curves of IMAX auditoriums, architectural prosceniums, and tactile physical cinema passes.

- **Pills (`rounded-full` / 9999px):** Standard for buttons, showtime chips, tags, format badges, and search bars.
- **Card Containers (`rounded-xl` / 3rem desktop, 1.5rem mobile):** Curved outer containers for movie cards, seating section outlines, and order summary drawers.
- **Interactive Nodes:** Cinema seats use softened squircle geometry (`rounded-md` / 8px) with curved backs, translating physical loungers into legible digital seating charts.

## Components

### Buttons
- **Primary:** Full pill shape, `#F5C518` background, `#0B0B0F` bold uppercase Space Grotesk text. On hover, background shifts to `#D4A514` with a gold glow (`box-shadow: 0 0 24px rgba(245, 197, 24, 0.35)`).
- **Secondary / Glass:** Full pill shape, transparent background with `border: 1px solid rgba(255, 255, 255, 0.15)`, `#FFFFFF` text. On hover, background transitions to `rgba(255, 255, 255, 0.08)` and border brightens to `rgba(255, 255, 255, 0.3)`.
- **Destructive:** Surface-level outline with red accent text (`#EF4444`) and subtle red hover halo.

### Chips & Showtime Selectors
- **Format Chips (IMAX, 3D, 70MM):** Pill badges, `padding: 0.25rem 0.75rem`, Space Grotesk `label-sm`, `#A1A1AA` text, `#292930` fill with `border: 1px solid rgba(255, 255, 255, 0.08)`.
- **Time Slots:** Default state has `#18181F` background and `#FFFFFF` text. Selected state takes `#F5C518` fill with `#0B0B0F` text and an active gold ambient shadow.

### Movie & Detail Cards
- **Structure:** `#18181F` surface, `border: 1px solid rgba(255, 255, 255, 0.1)`, `rounded-xl` borders.
- **Art Hover State:** 16:9 or 2:3 key art zooms smoothly (`scale: 1.03`), and the card container emits a subtle upward gold-tinted rim highlight: `box-shadow: inset 0 1px 0 rgba(245, 197, 24, 0.4)`.

### Cinema Seating Matrix
- **Available Seat:** Small squircle, `#292930` surface with faint border (`rgba(255, 255, 255, 0.1)`). Hover triggers subtle gold outline.
- **Selected Seat:** `#F5C518` fill, dark check icon, elevated with a `0 0 12px rgba(245, 197, 24, 0.5)` glow.
- **Occupied / Reserved Seat:** Deep background tint (`rgba(255, 255, 255, 0.05)`), non-interactive, cursor not-allowed.
- **Screen Curve:** Subtle upward parabolic SVG line rendered in glowing gold-to-transparent gradient with "SCREEN" label centered in tracking-widest typography.

### Input Fields & Controls
- **Search & Text Fields:** Fully rounded or `rounded-lg`, `#18181F` base fill, inset `1px solid rgba(255, 255, 255, 0.1)`. Focus state illuminates the border to `#F5C518` with an accompanying gold focus ring (`0 0 0 2px rgba(245, 197, 24, 0.2)`).
- **Checkboxes & Radios:** Rounded pill indicators; checked state fills with `#F5C518` and high-contrast dark glyphs.