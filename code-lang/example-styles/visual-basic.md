# Visual Basic — Style Reference
> classic Windows beige under a navy title bar

**Theme:** light

Visual Basic 5 / Access 97-era desktop business software, as reproduced by the ProyMAT 2009 mock: a classic Windows beige-gray canvas (#c8c6c0) with sunken and raised 1px bevels, a 64px navy-gradient application banner (#081c52 → #1a58a8) carrying a custom-drawn red extinguisher pictogram and a gold date, a row of square tabs, and #1d3f78 title strips capped by a #2f6cb0 accent bar. Data lives in dense white tables with navy header rows, zebra striping, and navy selected rows. Buttons are square (0px radius), beveled, and painted in four kinds — normal gray, primary navy, danger maroon, gold — while status is carried by small 2px-radius pastel badges. Typography is Windows Tahoma in regular and bold only, set small (10.5–15.5px), with no letter-spacing adjustments. There are no shadows anywhere: depth comes entirely from 1px bevel highlights (#ffffff) and shadows (#4a4a4a / #555555), surface color shifts, and hairline borders (#84827c).

*Values are measured from the mock's `app/src/ui.rs` (palette constants, bevel widgets, badges, tables), `app/src/main.rs` (banner, tab row, module strip, status bar), `app/src/modals.rs` (dialog frame, service-card header), `app/src/views_ops.rs` (KPI card, fleet bar, quick actions) and screenshots in `app/shots/`; nothing is invented.*

## Tokens — Colors

| Name | Value | Token | Role |
|------|-------|-------|------|
| Canvas | `#c8c6c0` | `--color-canvas` | Application background around every panel; also the normal/disabled button face and inactive tab face |
| Panel | `#d6d3cb` | `--color-panel` | Declared panel tone constant in the palette; not painted by the current chrome (estimated intent: recessed window/panel fill) |
| White | `#ffffff` | `--color-white` | Data cards, table rows, text inputs, active tab face, header/badge/button text |
| Ink | `#16181c` | `--color-ink` | Primary text: table cells, input text, status bar, normal button labels |
| Muted | `#555960` | `--color-muted` | Form labels, hints, KPI captions, dim table cells, empty-state text |
| Border | `#84827c` | `--color-border` | 1px stroke on cards, tables, KPI tiles and detail panels |
| Soft Card | `#efece4` | `--color-soft-card` | Quick-actions tray and recessed info blocks |
| Soft Border | `#bdbab2` | `--color-soft-border` | 1px stroke paired with Soft Card |
| Chrome Bar | `#b9b7b0` | `--color-chrome-bar` | Tab-row background and status-bar background |
| Navy | `#0a246a` | `--color-navy` | Classic Windows selection navy: primary button, active tab text and underline, dialog titles, view headings, bold totals, selected table row |
| Navy Light | `#1084d0` | `--color-navy-light` | Declared in the palette but not surfaced by the current chrome (estimated role: bright highlight/focus blue) |
| Header Navy | `#1d3f78` | `--color-header-navy` | Section strips, module title strip, and table header rows |
| Header Accent | `#2f6cb0` | `--color-header-accent` | 6–8px left accent block on title strips, section strips, and table headers |
| Banner Top | `#081c52` | `--color-banner-top` | Top stop of the 64px application banner gradient |
| Banner Bottom | `#1a58a8` | `--color-banner-bottom` | Bottom stop of the banner gradient |
| Banner Muted | `#c9dcf6` | `--color-banner-muted` | Subtitle and tagline text on the banner |
| Banner Gold | `#ffe49a` | `--color-banner-gold` | Date text on the banner and the "TARJETA DE SERVICIO" caption |
| Row Alt | `#f3f5f8` | `--color-row-alt` | Zebra alternate table row |
| Row Hover | `#dde8f6` | `--color-row-hover` | Hovered table row |
| Selected | `#0a246a` | `--color-selected` | Selected table row fill (same value as Navy); text flips to white |
| Row Rule | `#e3e5e9` | `--color-row-rule` | 1px bottom separator under unselected table rows |
| Ok | `#0b6b3a` | `--color-ok` | Success text, "Al día" state, fleet-bar "Al día" segment |
| Ok Bg | `#ddf2e4` | `--color-ok-bg` | Success badge fill |
| Warn | `#8a5300` | `--color-warn` | Warning badge text ("En 9 días", "3 próximos (60 días)") |
| Warn Bg | `#fbeecf` | `--color-warn-bg` | Warning badge fill |
| Danger | `#a31d1d` | `--color-danger` | Overdue badges, "Vencidos", red KPI value, "FALTA" state |
| Danger Bg | `#f8dfdf` | `--color-danger-bg` | Danger badge fill |
| Info | `#1c4f8a` | `--color-info` | Info badge text, hyperlinks, "carga y prueba" job text |
| Info Bg | `#dfe9f7` | `--color-info-bg` | Info badge fill |
| Gold | `#f2c24b` | `--color-gold` | Warning-icon disc and 6px stripe on the service-card header; the Gold button uses `#f0bd3c` |

## Tokens — Typography

### Tahoma — Sole UI typeface: Tahoma loaded from the Windows font folder (regular) plus Tahoma Bold as the separate "bold" family; fallback chain Segoe UI → Arial → DejaVu Sans → built-in egui proportional. Every control, table, heading and dialog uses it; because bold is a separate family there is no intermediate weight. · `--font-tahoma`
- **Substitute:** Segoe UI, Arial, DejaVu Sans, system-ui, sans-serif
- **Weights:** 400, 700 (bold family)
- **Sizes:** 10.5px, 11px, 11.5px, 12px, 12.5px, 13px, 13.5px, 14px, 14.5px, 15px, 15.5px, 16px, 24px, 25px
- **Line height:** engine/font-metric default (no explicit line-height set)
- **Letter spacing:** none — no tracking is set anywhere
- **OpenType features:** none
- **Role:** Sole UI typeface — headings, tables, buttons, tabs, inputs, dialogs, badges. Bold is reserved for buttons, tabs, section/table headers, view headings, thin strips, KPI labels and values, dialog titles and bold table cells; regular carries body copy, table cells, inputs, hints and status-bar text.

### Type Scale

| Role | Size | Line Height | Letter Spacing | Token |
|------|------|-------------|----------------|-------|
| table-micro | 10.5px | default | none | `--text-table-micro` |
| badge | 11px | default | none | `--text-badge` |
| caption | 12px | default | none | `--text-caption` |
| label | 12.5px | default | none | `--text-label` |
| body-sm | 13px | default | none | `--text-body-sm` |
| body | 13.5px | default | none | `--text-body` |
| value | 14.5px | default | none | `--text-value` |
| heading-sm | 15.5px | default | none | `--text-heading-sm` |
| dialog-title | 16px | default | none | `--text-dialog-title` |
| kpi-value | 24px | default | none | `--text-kpi-value` |
| display | 25px | default | none | `--text-display` |

## Tokens — Spacing & Shapes

**Base unit:** 2px

**Density:** compact

### Spacing Scale

| Name | Value | Token |
|------|-------|-------|
| 2 | 2px | `--spacing-2` |
| 4 | 4px | `--spacing-4` |
| 6 | 6px | `--spacing-6` |
| 8 | 8px | `--spacing-8` |
| 10 | 10px | `--spacing-10` |
| 12 | 12px | `--spacing-12` |
| 14 | 14px | `--spacing-14` |
| 16 | 16px | `--spacing-16` |
| 18 | 18px | `--spacing-18` |
| 22 | 22px | `--spacing-22` |
| 26 | 26px | `--spacing-26` |
| 30 | 30px | `--spacing-30` |
| 32 | 32px | `--spacing-32` |

### Border Radius

| Element | Value |
|---------|-------|
| buttons | 0px |
| tabs | 0px |
| inputs | 0px |
| cards | 0px |
| dialogs | 0px |
| tables | 0px |
| strips / section headers | 0px |
| badges | 2px |
| banner pictogram body | 3px |

### Fixed Heights

| Element | Value |
|---------|-------|
| Application banner | 64px |
| Tab bar | 32px (tab buttons 30px) |
| Module title strip | 32px |
| Section strip | 26px |
| Table header row | 26px |
| Table data row | 28px |
| Standard button (min) | 28px |
| Quick-action button | 30px |
| KPI card | 86px |
| Fleet bar | 16px |
| Status bar | 26px |

### Bevels (in place of shadows)

| Surface | Highlight (top/left) | Shadow (bottom/right) |
|---------|----------------------|-----------------------|
| Normal button | `#ffffff` | `#555555` |
| Primary button | `#6d96d6` | `#041033` |
| Danger button | `#d97a7a` | `#450707` |
| Gold button | `#ffe9a8` | `#8a6200` |
| Disabled button | `#e8e6e0` | `#9a9894` |
| Sunken field (status bar) | `#4a4a4a` | `#ffffff` |

### Layout

- **Window size:** 1360×860 default, 1120×720 minimum
- **Page max-width:** none (fluid full-window)
- **Section gap:** 8px after the module strip; 10–12px between dashboard panels
- **Card padding:** 12px (detail cards), 10px (soft tray / left list panel), 14px (dialogs)
- **Element gap:** 8px horizontal / 6px vertical (egui item spacing)

## Components

### Application Banner
**Role:** 64px full-width header — brand, date, identity

Vertical gradient `#081c52` (top) → `#1a58a8` (bottom) painted in 32 horizontal bands, overlaid by a diagonal white 5%-alpha shine polygon between ~50–74% of the width, closed by a 2px `#06143c` bottom line. Left: a hand-painted extinguisher pictogram (20×30px red `#d62b2b` body with 3px radius, `#d9dce2` collar, `#9a9fa8` valve, `#202226` hose, `#f4f4f4` label) at x=22. Title "SISTEMA DE MATAFUEGOS" at 25px Tahoma Bold white, offset +9px from the top; subtitle 12.5px regular `#c9dcf6` at +41px ("MATAFUEGOS NECOCHEA · Clientes, equipos, servicios y cobranzas"). Right-aligned: date "Sábado 19/12/2026" 14px bold `#ffe49a` at +22px, tagline "ProyMAT 2009 · reconstrucción nativa" 11.5px `#c9dcf6` at +44px.

### Tab Bar
**Role:** Top-level navigation between the 10 modules

32px strip filled `#b9b7b0` with a 1px `#666666` bottom line; tab buttons inset 8px horizontally. Each tab is a 0-radius button 30px tall, 13px Tahoma Bold, padding 10×4: inactive face `#c8c6c0` with `#16181c` text; active face `#ffffff` with `#0a246a` text, a 3px `#0a246a` bottom bar and a 1px `#909090` top edge; hovered inactive shows a 2px `#657fab` bottom bar. "Ayuda ?" is a normal beveled button pinned to the right.

### Module Title Strip
**Role:** Screen title directly under the tab bar

32px bar filled `#1d3f78`, an 8px `#2f6cb0` block at the far left, 1px `#0d2245` bottom line. Title 15.5px Tahoma Bold white at x=18; right-aligned subtitle 12px regular `#d4e2f7` at right−14 ("Cuentas, datos fiscales y equipos del cliente").

### Section Strip
**Role:** Sub-section header inside cards and panels

26px bar filled `#1d3f78`, 7px `#2f6cb0` left block, title in UPPERCASE 12.5px Tahoma Bold white at x=16.

### Beveled Button
**Role:** Every command — normal, primary, danger, gold, disabled

0 radius, min-height 28px, 13px Tahoma Bold label, no outline stroke. Face by kind: Normal `#ceccc6` / `#16181c` label / highlight `#ffffff` / shadow `#555555`; Primary `#0a246a` / white label / `#6d96d6` / `#041033`; Danger `#8e1b1b` / white label / `#d97a7a` / `#450707`; Gold `#f0bd3c` / `#2a1e00` label / `#ffe9a8` / `#8a6200`; Disabled face `#d0cec8`, label `#868686`, highlight `#e8e6e0`, shadow `#9a9894`. 1px highlight lines on top+left and 1px shadow lines on bottom+right; pressed state inverts the bevel and adds a 1px inner outline at 35% of the shadow color. Hover shows a pointing-hand cursor only (no color change).

### Quick Action Button Pair
**Role:** Dashboard "Accesos rápidos" 2×2 button grid

Inside a soft card (`#efece4`, 1px `#bdbab2`, 10px padding) four 30px-tall square buttons, each half the tray width minus 8px gap: the primary "+ Registrar trabajo" is `#0a246a` with white 13px bold text; the other three ("+ Nuevo cliente", "+ Nuevo matafuego", "$ Registrar pago") use the canvas `#c8c6c0` face with `#16181c` text.

### KPI Card
**Role:** Dashboard and report figures (Clientes, Matafuegos, Trabajos del mes, Saldo pendiente, Facturado del mes)

86px-tall white (`#ffffff`) card with 1px `#84827c` border. A 6px accent bar fills the left edge and a 3px line in the same accent at 55% intensity runs along the top. Label UPPERCASE 11px Tahoma Bold `#555960` at (18,12); value 24px Tahoma Bold at (18,30) — `#16181c` by default, `#a31d1d` for Saldo pendiente when owed; caption 11px regular `#555960` at (18,64). Accents observed: navy `#0a246a` (Clientes), info blue `#1c4f8a` (Matafuegos), ok green `#0b6b3a` (Trabajos del mes), danger `#a31d1d` (Saldo pendiente), warn `#8a5300` (Facturado del mes).

### Data Table
**Role:** Every list — alerts, clients, extinguishers, jobs, payments, reports

Full-width 0-radius table. Header row 26px filled `#1d3f78`, 1px `#0d2245` bottom line, labels UPPERCASE 11px Tahoma Bold `#e8effb` starting 8px from the left; each column reserves its width minus 10px gap. Rows 28px: white face, zebra `#f3f5f8`, hover `#dde8f6`, selected `#0a246a` with white text; a 1px `#e3e5e9` rule closes unselected rows. Cells 13px regular (dim cells 12.5px `#555960`), bold cells 13px bold, left padding 8px with a 12px ink gap; numeric columns right-aligned. Money is bold navy, due-date cells switch between ok green and danger red, and job type "carga y prueba" is info blue. A mono-like footer line under the list shows counts (e.g. "13 de 13 clientes").

### Status Badge
**Role:** Row-level state, alert counters, comparison verdicts

2px-radius squared pill: pastel fill, 1px border at 35% of the foreground color, text in the foreground — Ok `#0b6b3a` on `#ddf2e4`, Warn `#8a5300` on `#fbeecf`, Danger `#a31d1d` on `#f8dfdf`, Info `#1c4f8a` on `#dfe9f7`. Widget form: 11px Tahoma Bold, padding 7px horizontal / 2px vertical. Painted in-row form: 18px tall, 10.5px Tahoma Bold, 6px side padding, width = text + 12px. Examples: "Vencido hace 19 días", "En 32 días", "4 vencidos", "3 próximos (60 días)", "RESP. INSCRIPTO", "CUBIERTO / PARCIAL / FALTA".

### Data Card
**Role:** White panel holding detail dossiers, forms, and tables

0-radius white (`#ffffff`) frame with 1px `#84827c` stroke and 12px inner margin; tables sit flush inside. Card headings ("Datos de la cuenta número: 1001", "Vencimientos y alertas", "Últimos trabajos", "Accesos rápidos") are 15.5px Tahoma Bold `#0a246a`.

### Soft Card
**Role:** Recessed tray for quick actions and hint blocks

0-radius `#efece4` frame with 1px `#bdbab2` stroke and 12px inner margin (10px in the quick-actions tray).

### Form Field & Key-Value Row
**Role:** Data entry in dialogs and detail panels

Inputs are single-line text fields: white face, 0 radius, 1px border (inactive `#808080`, hovered/active `#0a246a`), 13.5px Tahoma regular `#16181c`, padding 6px horizontal / 4px vertical, placeholder text 13px `#8a8a8a`. Combos are square, 13px text, direct value selection. Form rows put a 12.5px `#555960` label in a fixed-width left column with the control to its right; key-value rows pair a 12.5px muted label with a 13.5px ink value (bold variant 14.5px bold in navy). Mandatory fields carry an asterisk ("Apellido y nombre: *").

### Modal Dialog
**Role:** Centered window — Nuevo cliente, Registrar datos de factura, Ayuda, confirmaciones

Centered on the parent window in the foreground layer; fill `#c8c6c0` (canvas, not white), 1px `#24262a` border, 14px inner margin, 0 radius, no shadow. Title bar carries the centered title in 16px Tahoma Bold `#0a246a` with a thin divider below. Body: muted 12.5–13px explanatory lines, form rows, key-value summary inside a soft mini-panel; bottom-left button row with the primary action first ("Agregar cliente", "Registrar datos de factura") and a normal "Cerrar"/"Cancelar" beside it.

### Alert Header & Fleet Status Bar
**Role:** Dashboard "Vencimientos y alertas" header and "ESTADO DE LA CARTERA DE EQUIPOS" stacked bar

Alert header: heading 15.5px Tahoma Bold `#0a246a` followed inline by a Danger badge ("4 vencidos") and a Warn badge ("3 próximos (60 días)"), with a beveled "Ver listados" button right-aligned. Fleet bar: white card with 1px `#84827c` border, heading 12px Tahoma Bold `#1d3f78` at (14,10); a 16px-tall stacked bar spans the card width minus 28px over a `#c8c6c0` track, split into four segments: ok `#0b6b3a` (Al día), amber `#d99a16` (Por vencer, ≤30 days), danger `#a31d1d` (Vencidos), gray `#8a8e96` (Sin servicio). Four legend columns below each carry a 2px colored top rule, a colored bold title (Al día `#0b6b3a`, Por vencer `#a86e00`, Vencidos `#a31d1d`, Sin servicio `#5c6068`) and a 12px `#555960` caption.

### Status Bar
**Role:** Bottom-most 26px bar — last message, record counts, outstanding total

Filled `#b9b7b0` with a 1px `#f4f4f4` top line. Three sunken bevel fields (fill `#c8c6c0`; top+left `#4a4a4a`, bottom+right `#ffffff`), 3px from the top/bottom, 6px gaps and 6px side margins: left 52% shows the status message ("Listo.", toasts), middle 26% shows "Clientes: 13   Matafuegos: 25   Trabajos: 30", right shows "Saldo total pendiente: $ 2.090,00" — the only 12px bold `#0a246a` text in the bar (all bar text 12px Tahoma regular `#16181c`, 8px left inset).

### Help Dialog List
**Role:** F1 / Ayuda reference

Same dialog shell; numbered 1–8 list at 13px `#16181c` with a 12.5px muted intro; closes with 12px italic `#555960` hint "F1 abre esta ayuda en cualquier momento. Escape cierra el cuadro activo." and a primary "Cerrar" button.

### Service Card Preview
**Role:** Printable extinguisher identification card

White card inside a 2px `#0a246a` border. A 42px `#0a246a` header with a 6px `#f2c24b` gold left stripe shows the company name at 17px Tahoma Bold white and a right-aligned 11px bold `#ffe49a` caption "TARJETA DE SERVICIO"; body padded 18×12 with "MATAFUEGO N°" labels 10.5px `#555960` and the number at 26px bold navy, card number at 20px bold `#a31d1d`.

## Do's and Don'ts

### Do
- Keep every button, tab, input, card, dialog, table and strip at 0px radius; reserve 2px for status badges (3px only for the banner pictogram body)
- Build depth with 1px bevel pairs — light highlight on top+left, dark shadow on bottom+right — and invert the pair for pressed and sunken states
- Use `#0a246a` navy as the single action/highlight color: primary button fill, active tab text + 3px underline, dialog titles, view headings, selected rows and bold totals
- Fill section strips, module strips and table headers with `#1d3f78` and cap the left edge with a 6–8px `#2f6cb0` accent block; label in white
- Set Tahoma 13px as the base UI size; bold for buttons, tabs, headers, table headers and badges; regular for table cells, inputs and status-bar text
- Stay compact: 26–32px chrome bars, 26px table header, 28px rows, 28–30px buttons, 8×6px element gap, 10–14px card padding
- Use status colors strictly as foreground + matching pastel fill pairs (Ok/Warn/Danger/Info) on badges, KPI values, the fleet bar and state text
- Right-align money and numbers in tables, bold the money columns, and format amounts as `$ 1.234,56` and dates as `dd/mm/yy` in grids / `dd/mm/yyyy` in forms
- Set labels, table headers, KPI labels and section strip titles in UPPERCASE
- Layer white cards on the beige `#c8c6c0` canvas with 1px `#84827c` borders

### Don't
- Do not add shadows, blurs, or glows to windows, popups, cards, or buttons — window and popup shadows are explicitly off
- Do not round corners beyond 2px: no pills, no 4px+ cards, no floating rounded panels
- Do not use modern web typography (webfont display sans, tight negative tracking, intermediate weights) — the voice is Tahoma regular/bold at small sizes with default spacing
- Do not use gradients outside the 64px application banner (the only gradient in the chrome)
- Do not fill large areas with status colors — Ok/Warn/Danger/Info appear only in badges, KPI values, bar segments, and small state text
- Do not use navy for body paragraphs; navy is headings, actions, strips and selected states
- Do not center body copy or form rows — only dialog titles and empty-state blocks are centered
- Do not stack more than one primary navy button in an action group; pair it with normal gray, danger or gold
- Do not use the `#f2c24b` gold constant as a general button face; it is a stripe/disc accent, while the Gold button kind uses `#f0bd3c`

## Surfaces

| Level | Name | Value | Purpose |
|-------|------|-------|---------|
| 0 | Canvas | `#c8c6c0` | Application background; face of normal buttons and inactive tabs |
| 1 | Soft Card | `#efece4` | Quick-actions tray and recessed panels (border `#bdbab2`) |
| 2 | Card | `#ffffff` | Data cards, tables, KPI tiles, inputs (border `#84827c`) |
| 3 | Chrome Bar | `#b9b7b0` | Tab row and status bar |
| 4 | Panel | `#d6d3cb` | Declared panel tone (not painted by current chrome) |
| 5 | Header Strip | `#1d3f78` | Module strip, section strips, table headers |
| 6 | Banner | `#081c52` → `#1a58a8` gradient | 64px application header |
| Accent | Selected / Active | `#0a246a` | Active tab underline, selected table row, primary button |

## Elevation

There is no shadow-based elevation anywhere: window and popup shadows are set to NONE. Hierarchy comes from 1px bevels (highlight `#ffffff` / `#4a4a4a` depending on raised or sunken, shadows `#555555`–`#041033` on buttons), from surface shifts (canvas `#c8c6c0` → soft card `#efece4` → white card `#ffffff` → strip `#1d3f78`), and from hairline rules (`#84827c` borders, `#06143c` / `#0d2245` strip underlines, `#e3e5e9` row separators). Cards sit flat on the canvas; dialogs sit above the screen in the foreground layer but still draw no shadow — only their 1px `#24262a` border separates them.

## Imagery

No photography, no illustrations, no icon font. The only pictorial elements are hand-painted: the 20×30px extinguisher pictogram in the banner (red `#d62b2b` body, silver collar `#d9dce2`, gray valve `#9a9fa8`, dark hose `#202226`, white label `#f4f4f4`) and a 17px warning disc (gold `#f2c24b` circle, 1.5px `#8a6200` stroke, dark `#4a3300` "!" at 22px bold). Everything else is typography, 1px rules, bevel rectangles and solid color blocks (stacked fleet bar, badge chips, KPI accent bars). Combo chevrons and the radio marks are default egui glyphs.

## Layout

A fixed desktop window (default 1360×860, minimum 1120×720) filled edge to edge, no page max-width. Vertical skeleton: 64px application banner → 32px tab bar → 32px module title strip → 8px gap → content area → 26px status bar pinned to the bottom. Content is dense and split into panels: dashboard uses a two-column layout (left ~62%: alert header, expiring table, load-type summary, fleet status bar; right ~38%: quick actions tray and latest-jobs table); record screens use a master-detail split (e.g. Clientes: 398px left card with search/filter/new and the client list, remaining width right card with the dossier and the client's extinguishers table). Cards use 12px inner padding; tables run flush to card edges. Nothing is centered except dialogs, empty states and badge text.

## Agent Prompt Guide

## Quick Color Reference
- Text primary: #16181c
- Text secondary / muted: #555960
- Background canvas: #c8c6c0
- Soft card surface: #efece4 (border #bdbab2)
- Card surface: #ffffff (border #84827c)
- Chrome bars: #b9b7b0
- Header strip / table header: #1d3f78 (accent #2f6cb0)
- Banner gradient: #081c52 → #1a58a8
- Banner date: #ffe49a
- Active / primary action / selection: #0a246a
- Tab hover underline: #657fab
- Status ok: #0b6b3a on #ddf2e4
- Status warn: #8a5300 on #fbeecf
- Status danger: #a31d1d on #f8dfdf
- Status info: #1c4f8a on #dfe9f7

## Example Component Prompts

1. **Primary beveled button**: 0px radius, min-height 28px, background #0a246a, label 13px Tahoma Bold #ffffff, padding 10px 4px, 1px highlight lines #6d96d6 on top and left, 1px shadow lines #041033 on right and bottom, no outer stroke, no shadow. Pressed state inverts the bevel and adds a 1px inner outline at 35% of #041033.

2. **KPI card**: 86px tall, #ffffff background, 1px solid #84827c border, 0px radius. Left 6px accent bar #0a246a plus a 3px top line in the same accent at 55% intensity. Label "CLIENTES" at 11px Tahoma Bold #555960 at offset (18,12); value "13" at 24px Tahoma Bold #0a246a at (18,30); caption "cuentas activas" at 11px regular #555960 at (18,64).

3. **Data table**: header row 26px #1d3f78 with a 1px #0d2245 bottom line and uppercase 11px Tahoma Bold #e8effb labels starting at 8px; 28px rows alternating #ffffff and #f3f5f8 with #dde8f6 hover, #0a246a selected (white text), 1px #e3e5e9 row rules; cells 13px Tahoma regular #16181c, dim cells 12.5px #555960, bold cells 13px bold, right-aligned currency cells bold #0a246a.

4. **Alert status badge**: 2px radius, display inline, 1px border rgba of the foreground at 35%, background #f8dfdf, text "Vencido hace 19 días" at 11px Tahoma Bold #a31d1d, padding 7px horizontal / 2px vertical. In table rows: 18px tall, 10.5px bold, 6px side padding, text + 12px width.

5. **Modal dialog**: centered overlay window, fill #c8c6c0, 1px solid #24262a border, 0px radius, 14px inner margin, no shadow. Title "Nuevo cliente" centered in 16px Tahoma Bold #0a246a above a thin divider; form rows with 12.5px #555960 labels and white 13.5px inputs with 1px #808080 borders; bottom-left action row with primary #0a246a "Agregar cliente" followed by a normal #ceccc6 "Cerrar" beveled button.

6. **Tab bar + title strip**: 32px #b9b7b0 tab bar with a 1px #666666 bottom line; active tab 30px tall #ffffff face, #0a246a 13px bold label, 3px #0a246a bottom bar, 1px #909090 top edge; inactive tabs #c8c6c0 face with #16181c label. Under it a 32px #1d3f78 module strip with an 8px #2f6cb0 left block, 1px #0d2245 bottom line, 15.5px bold white title at x=18 and a 12px #d4e2f7 right-aligned subtitle.

7. **Status bar**: 26px #b9b7b0 bar with a 1px #f4f4f4 top line; three sunken bevel fields (fill #c8c6c0, top+left #4a4a4a, bottom+right #ffffff) inset 3px vertically and 6px horizontally: left 52% "Listo." 12px #16181c, middle "Clientes: 13   Matafuegos: 25   Trabajos: 30" 12px #16181c, right "Saldo total pendiente: $ 2.090,00" 12px Tahoma Bold #0a246a.

## Similar Brands

- **Windows 95/98 Shell** — Same classic beige-gray window canvas, 1px raised/sunken bevels, navy active title bar, and square zero-radius controls
- **Visual Basic 5 / Access 97 forms** — Same Tahoma small-size type, gray form faces, beveled command buttons, sunken text fields, and record-grid density
- **WinSCP (classic Windows theme)** — Same 26–32px chrome bars, navy selection color on dense zebra grids, and status bar split into beveled fields
- **Classic Windows Explorer** — Same beige chrome, navy selection rows, uppercase bold column headers and no shadows anywhere
- **1990s accounting/ERP desktop software (Sage, QuickBooks Desktop era)** — Same information-dense tables, KPI strips, and bottom outstanding-total status field

## Quick Start

### CSS Custom Properties

```css
:root {
  /* Colors */
  --color-canvas: #c8c6c0;
  --color-panel: #d6d3cb;
  --color-white: #ffffff;
  --color-ink: #16181c;
  --color-muted: #555960;
  --color-border: #84827c;
  --color-soft-card: #efece4;
  --color-soft-border: #bdbab2;
  --color-chrome-bar: #b9b7b0;
  --color-navy: #0a246a;
  --color-navy-light: #1084d0;
  --color-header-navy: #1d3f78;
  --color-header-accent: #2f6cb0;
  --color-banner-top: #081c52;
  --color-banner-bottom: #1a58a8;
  --color-banner-muted: #c9dcf6;
  --color-banner-gold: #ffe49a;
  --color-row-alt: #f3f5f8;
  --color-row-hover: #dde8f6;
  --color-selected: #0a246a;
  --color-row-rule: #e3e5e9;
  --color-ok: #0b6b3a;
  --color-ok-bg: #ddf2e4;
  --color-warn: #8a5300;
  --color-warn-bg: #fbeecf;
  --color-danger: #a31d1d;
  --color-danger-bg: #f8dfdf;
  --color-info: #1c4f8a;
  --color-info-bg: #dfe9f7;
  --color-gold: #f2c24b;

  /* Typography — Font Families */
  --font-tahoma: 'Tahoma', 'Segoe UI', Arial, 'DejaVu Sans', ui-sans-serif, system-ui, sans-serif;

  /* Typography — Scale */
  --text-table-micro: 10.5px;
  --text-badge: 11px;
  --text-caption: 12px;
  --text-label: 12.5px;
  --text-body-sm: 13px;
  --text-body: 13.5px;
  --text-value: 14.5px;
  --text-heading-sm: 15.5px;
  --text-dialog-title: 16px;
  --text-kpi-value: 24px;
  --text-display: 25px;

  /* Typography — Weights */
  --font-weight-regular: 400;
  --font-weight-bold: 700;

  /* Spacing */
  --spacing-unit: 2px;
  --spacing-2: 2px;
  --spacing-4: 4px;
  --spacing-6: 6px;
  --spacing-8: 8px;
  --spacing-10: 10px;
  --spacing-12: 12px;
  --spacing-14: 14px;
  --spacing-16: 16px;
  --spacing-18: 18px;
  --spacing-22: 22px;
  --spacing-26: 26px;
  --spacing-30: 30px;
  --spacing-32: 32px;

  /* Layout & Fixed Heights */
  --window-width: 1360px;
  --window-height: 860px;
  --window-min-width: 1120px;
  --window-min-height: 720px;
  --banner-height: 64px;
  --tabbar-height: 32px;
  --strip-height: 32px;
  --section-height: 26px;
  --row-height: 28px;
  --statusbar-height: 26px;
  --card-padding: 12px;
  --dialog-padding: 14px;
  --element-gap-x: 8px;
  --element-gap-y: 6px;

  /* Border Radius */
  --radius-none: 0px;
  --radius-badge: 2px;
  --radius-pictogram: 3px;

  /* Named Radii */
  --radius-buttons: 0px;
  --radius-tabs: 0px;
  --radius-inputs: 0px;
  --radius-cards: 0px;
  --radius-dialogs: 0px;
  --radius-tables: 0px;
  --radius-badges: 2px;

  /* Shadows — none; depth is drawn with 1px bevels */
  --shadow-none: none;
  --bevel-highlight: #ffffff;
  --bevel-shadow: #555555;
  --bevel-sunken-highlight: #4a4a4a;
  --bevel-sunken-shadow: #ffffff;

  /* Surfaces */
  --surface-canvas: #c8c6c0;
  --surface-soft-card: #efece4;
  --surface-card: #ffffff;
  --surface-chrome-bar: #b9b7b0;
  --surface-panel: #d6d3cb;
  --surface-header-strip: #1d3f78;
  --surface-banner-start: #081c52;
  --surface-banner-end: #1a58a8;
  --surface-selected: #0a246a;
}
```

### Tailwind v4

```css
@theme {
  /* Colors */
  --color-canvas: #c8c6c0;
  --color-panel: #d6d3cb;
  --color-white: #ffffff;
  --color-ink: #16181c;
  --color-muted: #555960;
  --color-border: #84827c;
  --color-soft-card: #efece4;
  --color-soft-border: #bdbab2;
  --color-chrome-bar: #b9b7b0;
  --color-navy: #0a246a;
  --color-navy-light: #1084d0;
  --color-header-navy: #1d3f78;
  --color-header-accent: #2f6cb0;
  --color-banner-top: #081c52;
  --color-banner-bottom: #1a58a8;
  --color-banner-muted: #c9dcf6;
  --color-banner-gold: #ffe49a;
  --color-row-alt: #f3f5f8;
  --color-row-hover: #dde8f6;
  --color-selected: #0a246a;
  --color-row-rule: #e3e5e9;
  --color-ok: #0b6b3a;
  --color-ok-bg: #ddf2e4;
  --color-warn: #8a5300;
  --color-warn-bg: #fbeecf;
  --color-danger: #a31d1d;
  --color-danger-bg: #f8dfdf;
  --color-info: #1c4f8a;
  --color-info-bg: #dfe9f7;
  --color-gold: #f2c24b;

  /* Typography */
  --font-tahoma: 'Tahoma', 'Segoe UI', Arial, 'DejaVu Sans', ui-sans-serif, system-ui, sans-serif;

  /* Typography — Scale */
  --text-table-micro: 10.5px;
  --text-badge: 11px;
  --text-caption: 12px;
  --text-label: 12.5px;
  --text-body-sm: 13px;
  --text-body: 13.5px;
  --text-value: 14.5px;
  --text-heading-sm: 15.5px;
  --text-dialog-title: 16px;
  --text-kpi-value: 24px;
  --text-display: 25px;

  /* Typography — Weights */
  --font-weight-regular: 400;
  --font-weight-bold: 700;

  /* Spacing */
  --spacing-unit: 2px;
  --spacing-2: 2px;
  --spacing-4: 4px;
  --spacing-6: 6px;
  --spacing-8: 8px;
  --spacing-10: 10px;
  --spacing-12: 12px;
  --spacing-14: 14px;
  --spacing-16: 16px;
  --spacing-18: 18px;
  --spacing-22: 22px;
  --spacing-26: 26px;
  --spacing-30: 30px;
  --spacing-32: 32px;

  /* Border Radius */
  --radius-none: 0px;
  --radius-badge: 2px;
  --radius-pictogram: 3px;

  /* Shadows */
  --shadow-none: none;
}
```
