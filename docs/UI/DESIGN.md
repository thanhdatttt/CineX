---
name: "cineX Midnight Violet"
description: "A dark-mode-first cinema booking design system built on Midnight Dark (#171329 / #27213A) and Electric Violet (#7C3AED) with geometric display typography."
---

## Overview

**cineX** is a modern, premium movie ticket booking platform designed for effortless film discovery, showtime comparison, interactive seat selection, and frictionless checkout. The interface evokes the atmosphere of an upscale midnight screening room: deep indigo-violet surfaces keep movie posters and seat maps legible without eye strain, while electric violet accents guide the user's eye along the booking journey.

The design style blends **Corporate / Modern** clarity with **Midnight Cinema** depth—relying on tonal surface layering, crisp 1px borders, generous whitespace, and tabular numerals for showtimes, pricing, and seat coordinates.

## Colors

The palette uses the user-specified **Purple + Midnight Dark** color scheme exclusively, eliminating all legacy blue tones. Every surface and foreground pair meets WCAG AA contrast (4.5:1 for body text, 3:1 for large text and UI controls).

- **Primary (`#7C3AED`) & Primary Hover (`#6D28D9`):** Used for primary CTAs ("Book Tickets", "Continue to Checkout", "Confirm Payment"), active navigation indicators, and selected seat states. Paired with `#FFFFFF` (`on-primary`) for crisp legibility.
- **Secondary (`#A78BFA`) & Accent (`#C4B5FD`):** Used for secondary highlights, active filter pills, subtle icon accents, and interactive focus rings. Paired with `#171329` when used as a badge or chip fill.
- **Background (`#171329`) & Surface (`#27213A`):** Midnight Dark canvas and elevated card surfaces, complemented by tonal container tiers (`#1C182F`, `#322D45`, `#48435C`) for modals, dropdowns, and seat-map legends.
- **Text Primary (`#F5F3FF`) & Text Secondary (`#A1A1AA`):** Soft violet-tinted white for headlines and primary copy; muted zinc-gray for metadata, ratings, and secondary labels.
- **Semantic Status Colors:** Reserved strictly for state communication—Emerald (`#10B981`) for confirmed bookings and available/success states, Amber (`#F59E0B`) for held seats, expiring timers, and warnings, and Red (`#EF4444`) for booked/unavailable states, cancellations, and payment failures.

```yaml
colors:
  primary: "#7C3AED"
  primary-hover: "#6D28D9"
  on-primary: "#FFFFFF"
  primary-container: "#3F008E"
  on-primary-container: "#EADDFF"
  secondary: "#A78BFA"
  on-secondary: "#171329"
  accent: "#C4B5FD"
  on-accent: "#171329"
  background: "#171329"
  on-background: "#F5F3FF"
  surface: "#27213A"
  on-surface: "#F5F3FF"
  surface-container-low: "#1C182F"
  surface-container-high: "#322D45"
  surface-container-highest: "#48435C"
  text-primary: "#F5F3FF"
  text-secondary: "#A1A1AA"
  outline: "#605B75"
  outline-variant: "#322D45"
  success: "#10B981"
  on-success: "#002113"
  success-container: "#003824"
  on-success-container: "#6FFBBE"
  warning: "#F59E0B"
  on-warning: "#2A1700"
  warning-container: "#472A00"
  on-warning-container: "#FFDDB8"
  error: "#EF4444"
  on-error: "#1C1C1C"
  error-container: "#68000A"
  on-error-container: "#FFDAD7"
```

## Typography

- **Plus Jakarta Sans** is the shared family for display, headings, body copy, forms, and navigation. Use 400 for regular copy, 600 for labels and smaller titles, and 700 for display and major headings.
- **JetBrains Mono** is used for showtimes, ticket references, seat coordinates, and countdowns. Use tabular numerals for numeric data.

```yaml
typography:
  display-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 48px
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: -0.035em
  display-lg-mobile:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: -0.035em
  headline-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: -0.02em
  headline-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.02em
  headline-sm:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.02em
  title-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: 0px
  title-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: 0px
  body-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0px
  label-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.02em
  label-sm:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.3px
  mono-md:
    fontFamily: "JetBrains Mono"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: 0px
  mono-sm:
    fontFamily: "JetBrains Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

The application uses a **Fixed-Max-Width Responsive Grid** (`max-w-7xl` / `1280px` container) with a 12-column grid on desktop (`lg:`), 8-column grid on tablet (`md:`), and 4-column fluid grid on mobile. A strict 4px/8px spacing scale governs all padding and gaps.

- **Desktop (`>=1024px`):** Persistent top navigation bar (`72px` height), `24px` horizontal page padding, `24px` grid gutters, `48px` vertical section rhythm.
- **Tablet (`768px–1023px`):** Condensed top navigation with collapsible drawer trigger, 2–3 column movie/cinema grids, `20px` gutters.
- **Mobile (`<768px`):** Compact top bar with slide-over menu toggle, single-column or 2-column poster grids, sticky bottom booking summary bars on Seat Selection and Checkout.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 48px
  page-margin: 24px
```

### Home and movie listing header

Above 64rem, the header displays inline navigation and account actions on the right. At 64rem and below, the hamburger menu centers the navigation links and account actions in a panel below the header. Signed-out visitors see **Đăng nhập** and **Đăng ký**. Signed-in visitors see **Hồ sơ của tôi**.

The open panel uses a 55% black backdrop with a 6px blur. Tapping the backdrop, pressing Escape, or selecting a menu link closes the panel.

## Elevation & Depth

Hierarchy is established through **Tonal Layers** and **Low-Contrast Outlines** rather than heavy drop shadows:
- Base canvas sits at `background` (`#171329`).
- Interactive cards, sidebars, and panels sit at `surface` (`#27213A`) with a crisp `1px` `outline-variant` (`#322D45`) border.
- Elevated popovers, active seat tooltips, and summary panels step up to `surface-container-high` (`#322D45`) with a subtle violet-tinted ambient shadow (`0 12px 32px -8px rgba(12, 8, 28, 0.65)`).
- Primary interactive elements use a restrained `primary` (`#7C3AED`) ring on focus (`ring-2 ring-accent/60`) for keyboard accessibility.

## Shapes

Modern rounded geometry balances approachable consumer warmth with precision:
- Buttons, inputs, and showtime pills use `DEFAULT` (`8px`) or `md` (`12px`).
- Movie poster cards, cinema cards, and checkout panels use `lg` (`16px`).
- Hero banners and modal containers use `xl` (`24px`).
- Filter chips, status badges, and avatars use `full` (`9999px`).

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp, purposeful, and restrained—never distracting from movie artwork or seat selection:
- Interactive hover/focus transitions (buttons, seat cells, showtime pills) land in `150ms` with `ease-out`, animating only `transform`, `opacity`, `background-color`, and `border-color`.
- Modals, drawers, and filter panels enter over `250ms` with `cubic-bezier(0.2, 0, 0, 1)` and exit in `150ms`.
- All animations respect `prefers-reduced-motion: reduce`.

```yaml
motion:
  state-change:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 250ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Confident, helpful, and concise—like a knowledgeable cinema concierge. Avoids marketing fluff ("Reimagine cinema") in favor of clear, actionable facts ("IMAX Laser · Dolby Atmos · 142 min").
- **Capitalisation:** Title Case for navigation items, movie titles, and primary CTAs (`Select Seats`, `Confirm Booking`). Sentence case for descriptions, alerts, and empty states.
- **Button and action labels:** Action-oriented verb phrases (`Browse Showtimes`, `Apply Promo Code`, `Download QR Ticket`, `Cancel Booking`).
- **States:** Empty states explain what is missing and offer a clear reset action (`No screenings match your filters — Clear all filters`). Error states identify the issue and provide a direct retry (`Payment declined by card issuer — Try another method`).
- **Numbers, dates, and units:** Currency in `$XX.XX`, runtime in `2h 18m` or `138 min`, dates as `Sun, Dec 20`, times in `19:30` or `7:30 PM` consistently with `tabular-nums`.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Chip** → `@components/chip.html` — `chip-action`, `chip-input`, `chip-with-icon`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
