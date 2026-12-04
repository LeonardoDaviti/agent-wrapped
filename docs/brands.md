# Harness brand references: skins for the Agentic Wrapped card

Collected 2026-12-04. All files sit under `brands/<brand>/`, and paths below are relative to `brands/`.
Downloads are data only: nothing was executed or installed. Fonts were not downloaded.
Sources are official unless a line is marked **third-party**. Confidence: **H** = read from the maker's own file, **M** = maker's image sampled or a consistent inference, **L** = observation or recall.

Each brand gets four kinds of file:
- `logos/` or the brand root: logo files
- `shots/`: official images
- `src/`: the raw CSS, theme and HTML files the hexes come from
- `brandpage/`: Mistral's brand-page renders

---

## 1. Anthropic (company)

**Logo.** Taken from the official press kit, which is `https://www.anthropic.com/press-kit`. That URL redirects to `assets.claude.com/ae59ca4c…8af.zip`, which is 26 MB. Only the logos were kept; the headshots were dropped.
- Wordmark: `anthropic/logos/Anthropic-logo-Slate.svg` (#141413) and `Anthropic-logo-Ivory.svg`, plus PNGs. The `I` in "ANTHROP\C" is drawn as a backslash.
- Symbol: `anthropic/logos/Anthropic-symbol-Slate.svg` and `-Ivory.svg`. This is the "A\" mark, viewBox 92×64.
- Usage rules: the kit includes no logo-usage PDF, so no public rules were found (M).

**Palette.** Source: anthropic.com CSS variables in `anthropic/src/css/*.css`, fetched from `www.anthropic.com/_next/static/chunks/*.css` (H). It matches the official `anthropics/skills` brand-guidelines skill, saved as `anthropic/src/anthropics-skills-brand-guidelines-SKILL.md` (H).

| Role | Name | Hex |
|---|---|---|
| Background (light) | ivory-light / gray-050 | `#FAF9F5` |
| Surface | ivory-medium / ivory-dark | `#F0EEE6` / `#E8E6DC` |
| Text / dark background | slate-dark / gray-950 | `#141413` |
| Primary accent | clay | `#D97757` (interactive `#C6613F`) |
| Secondary accent | sky | `#6A9BCC` |
| Tertiary accent | olive | `#788C5D` |
| Muted | cloud-medium | `#B0AEA5` (cloud-dark `#87867F`) |
| Extra tints | oat, cactus, heather, fig, coral | `#E3DACC`, `#BCD1CA`, `#CBCADB`, `#C46686`, `#EBCECE` |

**Typography.** Source: anthropic.com `@font-face` (H).
- The site uses three custom faces: `anthropicSans`, `anthropicSerif` and `anthropicMono`. It also loads `jetBrainsMono`. All three Anthropic faces are proprietary.
- Free fallbacks, judged by eye (M): Sans → **Inter** or Instrument Sans; Serif → **Source Serif 4** or Newsreader; Mono → **JetBrains Mono** (OFL, which the site already loads).
- The official skill says to use **Poppins** for headings and **Lora** for body text. Both are OFL. They are hosted on Google Fonts, so take the files from Fontsource or GitHub instead.

**Shape language.** Source: CSS radii plus the saved images (H/M).
- Corners are small: `2px` and `4px` on most elements; cards are 8–16 px; pills use `--radius-max 1000px`.
- Colour is flat. There are no gradients in the UI.
- Signature imagery is archival: engravings, a compass rose, grid and graph paper, and line drawings, collaged with flat sky, cactus and kraft colour blocks. See `shots/home-1..3`.
- The ivory paper ground is part of the identity.

**Images.**
- `anthropic/shots/anthropic-og.jpg`: wordmark on ivory.
- `anthropic/shots/home-1.jpg`, `home-2.png`, `home-3.jpg`: homepage editorial art.

**Confidence.** Palette and fonts: H. Free alternatives: M. Usage rules: none found.

---

## 2. Claude Code (product)

**Logo.** From the same official press kit, folder "Claude logos" (H).
- Claude Code lockup: `claude-code/logos/Claude-Code-logo-Slate.svg` (text `#151514`, spark `#D97757`), `-Ivory.svg` and `-One-color.svg`.
- Spark: `claude-code/logos/Claude-Spark-Clay.svg` (`#D97757`).
- App icon: `claude-code/logos/ClaudeIcon-Rounded.svg` and `-Square.svg`. Clay `#D97757` with a gradient to `#DC6038`, and an ivory `#FAF9F5` spark.
- Claude wordmark: `claude-code/logos/Claude-logo-*.svg`.
- Usage rules: none found in the kit.

**Palette. CLI dark theme.** Extracted as text from the locally installed Claude Code v2.1.325 binary (`/usr/lib/node_modules/@anthropic-ai/claude-code/bin/claude.exe`; strings only). The full dump of all four theme objects is in `claude-code/src/cli-themes-extracted-v2.1.325.txt` (H).

| Role | Token | Hex |
|---|---|---|
| Brand / spinner / Clawd mascot | `claude`, `clawd_body` | `#D77757` (shimmer `#EB9F7F`) |
| Text | `text` | `#FFFFFF` on the terminal background (the theme sets no background) |
| Prompt box border | `promptBorder` | `#888888` |
| Dim text | `inactive` / `subtle` | `#999999` / `#505050` |
| Permission / suggestion | `permission` | `#B1B9F9` |
| Auto-accept mode | `autoAccept` | `#AF87FF` |
| Bash mode border | `bashBorder` | `#FD5DB1` |
| Plan mode | `planMode` | `#48968C` |
| Success / error / warning | | `#4EBA65` / `#FF6B80` / `#FFC107` |
| Diff added / removed (line) | | `#225C2B` / `#7A2936` |
| User message background | `userMessageBackground` | `#373737` |

The light theme uses the same `claude` colour, rgb(215,119,87). The `*-daltonized` variants swap the brand colour to rgb(255,153,51).

**Palette. Web.**
- claude.com CSS (`claude-code/src/css/`): `--color-clay #D97757`, `--color-clay-dark #C46849`, `--color-clay-hover #C6613F` (H).
- Docs at code.claude.com use Mintlify with `primary #0E0E0E` and accent `light #D4A27F` (kraft) (H).

**Typography.**
- claude.com loads `anthropicSans`, `anthropicSerif` and `anthropicMono` (H). The docs' Mintlify config sets `"Anthropic Sans"` (H). All are proprietary.
- The "Claude Code" wordmark is set in the serif (seen in the logo SVG and the OG image).
- Free fallbacks: the same as Anthropic, so Source Serif 4 for the wordmark feel, Inter, and JetBrains Mono. In the terminal the face is whatever font the user has set.

**Shape language.**
- Signature: the **Claude spark**, a hand-drawn starburst of uneven rays, in clay.
- In the CLI, the spinner cycles through `· ✢ ✳ ✶ ✻ ✽` with the shimmer colour (L, from use). It sits beside gerund status words such as "Pondering…" and "Simmering…", which are visible in `shots/product-1.webp` and `product-3.webp`.
- The CLI welcome screen shows Clawd, a small pixel creature drawn in block glyphs (L).
- The prompt input is a rounded box drawn with box characters and a grey `#888` border.
- Marketing shots sit on ivory, clay or sky fields with soft rounded panels.

**Images.**
- `claude-code/shots/claude-code-og.jpg`: lockup on ivory.
- `claude-code/shots/product-1.webp`: dark app UI.
- `claude-code/shots/product-2.webp`: web UI on sky blue.
- `claude-code/shots/product-3.webp`: terminal on clay, with "* Welcome to Claude Code!".

**Confidence.** Logos and CLI hexes: H. Spinner glyphs and Clawd: L.

---

## 3. OpenAI Codex

**Logo.**
- OpenAI logo kit, official: `https://cdn.openai.com/brand/openai-logos.zip`. It is linked from `openai.com/brand/` and extracted to `codex/openai-logos/OpenAI-logos/SVGs/`: `OAI_OpenAI_Wordmark_Black.svg` and `_White.svg`, `OAI_OpenAI-Blossom_Black.svg` and `_White.svg`, plus PNGs (H).
- **Codex product mark.** OpenAI publishes no official SVG of it; the brand page covers only the OpenAI wordmark and the Blossom.
  - Third-party stand-in: `codex/third-party/lobehub-codex-color.svg` and `lobehub-codex.svg`, from LobeHub icons (MIT) via unpkg. It is a cloud with a `>_` prompt, with a gradient of `#B1A7FF` → `#7A9DFF` → `#3941FF` (M, third-party).
  - On OG images the product shows "Codex" as plain text in OpenAI Sans.
- Usage rules, from openai.com/brand (H):
  - The 'O' of the wordmark is a perfect circle. Don't put the wordmark together with the Blossom. Keep the prescribed clear space.
  - Don't use it as a mask, don't add effects or textures, and don't put the Blossom over busy images.
  - Don't put it on merchandise, and don't feature it more prominently than your own mark.

**Palette. Codex CLI**, from `codex-rs/tui/src/style.rs` on github.com/openai/codex at main (H).
- The TUI inherits the terminal's own foreground and background.
- Accent: `UI_ACCENT = CHATGPT_BLUE_200` = `#63A8F8` (99,168,248). On a light background the accent becomes `#1C64C8`. `CHATGPT_BLUE_100` = `#A4CDFB`.
- Unread task dot: `#3B82F6`.
- History prompt fallback: text `#EEEEEE` on `#444444`.
- Status lines use ANSI green, red and yellow.
- Opt-in syntax themes are named after OpenAI models (ada, babbage, curie, cushman, dali, davinci). The `davinci` theme uses `codex.accent #D75F00`.

**Palette. Web**, from openai.com CSS in `codex/src/oaicss/` and samples of the OG gradient (H/M).
- Neutrals: `--color-primary-100 #000` on `#FFF`, or `#080808` in dark.
- Codex hero gradient, sampled (M): `#98AFFC`, `#7B7FE5`, `#B5B9F7`, `#DBDFFE` periwinkle-to-lavender.
- App diff colours in the marketing art are green and red on white.

**Typography.**
- **OpenAI Sans** is proprietary, in five weights with italics. The brand page credits it as the wordmark face (H).
- The site's mono stack is `"SF Mono", Consolas, "Liberation Mono"`.
- Free fallbacks: **Inter**, or Albert Sans for the rounder curves (M); mono → JetBrains Mono or Liberation Mono.

**Shape language.**
- Soft blurred mesh gradients in periwinkle and violet.
- White, very rounded floating cards: radii 8, 12 and 999 px; the composer card in `shots/codex-ide.png` is about 24 px.
- Black circular send button.
- In the CLI: a `>_ OpenAI Codex (vX)` header box, `›` prompt markers, and `•` bullets for actions. The splash shot sits on a flat `#6867AF` violet.

**Images.**
- `codex/shots/codex-og-openai.png`: "Codex" over the gradient.
- `codex/shots/codex-ide.png`: app composer card.
- `codex/shots/codex-cli-splash.png`: official CLI screenshot from the repo's `.github/`.

**Confidence.** CLI hexes and OpenAI logos: H. Codex mark: third-party, M. Gradient: sampled, M.

---

## 4. OpenCode (by Anomaly)

**Logo.** From the official brand page at `https://opencode.ai/brand`, files under `/brand/files/` (H).
- Logo, a "tall O" block: `opencode/opencode-logo-dark.svg` and `-light.svg`, `-dark-square.svg`, and `opencode-logo-dark.png` (480×600).
- Wordmark: `opencode/opencode-wordmark-dark.svg` and `-light.svg`. The one-colour versions are `opencode-wordmark-simple-dark.svg` and `-light.svg`.
- Avatar: `opencode/opencode-avatar-dark-1024.png`.
- Repo versions: `opencode/logo-ornate-dark.svg` and `-light.svg` (github.com/anomalyco/opencode `.github/assets/`), and `favicon-v3.svg`.
- Brand-page rules (H):
  - Write the name "OpenCode": capital O, capital C.
  - Use the logo or the wordmark, never both together.
  - Use light versions on light backgrounds and dark versions on dark ones.
  - The logo inks are for the logo only, not for other text.
  - Partner lockups use "×" with 3 strokes of space.
  - OpenCode is a trademark of Anomaly.

**Palette.**

Brand inks, quoted on the brand page (H):
- On light backgrounds: Ink 70% `#1F1F1F` (the letters of "open") and Ink 20% `#626262` (inner shade).
- On dark backgrounds: Dark Ink `#D2D2D2` (outline), Ink 72% `#EEEEEE` and Ink 28% `#AEAEAE`; the inner shade in the dark SVG is `#4B4B4B`.

TUI default theme `opencode`, from `packages/tui/src/theme/assets/opencode.json` (copy in `opencode/src/tui-theme-opencode.json`) (H):

| Role | Dark | Light |
|---|---|---|
| Background | `#0A0A0A` | `#FFFFFF` |
| Panel / element | `#141414` / `#1E1E1E` | `#FAFAFA` / `#F5F5F5` |
| Text / muted | `#EEEEEE` / `#808080` | `#1A1A1A` / `#8A8A8A` |
| **Primary** | **`#FAB283` (peach)** | `#3B7DD8` |
| Secondary | `#5C9CF5` | `#7B5BB6` |
| Accent | `#9D7CD8` | `#D68C27` |
| Border | `#484848` | `#B8B8B8` |
| Error / success / warning | `#E06C75` / `#7FD88F` / `#F5A742` | |

Site, from `opencode/src/shell.css` (H):
- Grey ramp from `--grey-1` (`#FBFBFB` light, `#0C0C0C` dark) to `--grey-11` (`#161616` / `#FAFAFA`).
- Link colour `#3B5CF6` (light) or `#6B8FFF` (dark).
- Radii are tiny: `.1875rem`, `.3125rem` and `.5rem`.

**Typography.**
- **OpenMono** is Anomaly's own typeface, built on Iosevka. It is **OFL**; see `packages/app/public/assets/OpenMono-OFL.txt` (H). It is used for almost all headings and UI.
- **Inter** (OFL) is used for body sans text.
- Free fallback for OpenMono: **Iosevka**, its parent (OFL).

**Shape language.**
- Pixel-block letterforms on a 6-unit grid.
- Two-tone grey inks, with a darker "inner shade" square inside each counter.
- Near-black `#0C0C0C` ground, with thin hairline frame lines on the OG image.
- Monospace-everything, almost square corners, no colour in the brand marks.
- Colour appears only in the TUI, as the peach primary.

**Images.**
- `opencode/shots/og-home.png`: wordmark and "The open source coding agent".
- `opencode/shots/terminal-loop.webp` and `desktop-loop.webp`: the site's card loops, with first frames saved as PNG.

**Confidence.** H throughout.

---

## 5. Pi coding agent (Mario Zechner / Earendil)

The repo `badlogic/pi-mono` now redirects to `github.com/earendil-works/pi`. The site is `pi.dev`, with a press kit at `pi.dev/press-kit`.

**Logo.**
- `pi/logo.svg` and `pi/logo-auto.svg`, both from pi.dev and both "Download SVG" in the press kit (H). The mark is a pixel "P" in three tiles: coral `#F09082`, blue `#4D9ABF` and yellow `#F1BE58`.
- App icon art: `pi/pi-logo-on-dark.svg` and `-on-light.svg` (repo `apps/p3-mac/…`), coloured `#F08F88`, `#4D9ABF` and `#F1BE58`.
- Favicons: `pi/favicon.svg` (4×4 pixel grid) and `pi/favicon-site.svg`.
- In the TUI, the logo is drawn with half-block glyphs in coral `#E48A7A`, blue `#4F8EB3` and yellow `#EAB65D` (`packages/coding-agent/src/modes/interactive/components/pi-logo.ts`). The text fallback is "Pi", with P in coral and i in yellow (H).
- Usage rules: none published. The press kit gives the files plus an editorial summary.

**Palette.**

Site, from `pi/src/style.css` (pi.dev/style.css) (H):

| Role | Var | Hex |
|---|---|---|
| Page background | `--bg-deep` / `--bg-canvas` | `#0D1116` / `#161D27` |
| Panel | `--panel-base` / `--color-evening-blue` | `#212730` / `#252F3D` |
| Text | `--text` (moonstone) | `#EBE7E4` (base `#D5D8DB`) |
| Muted | `--muted-base` | `#9FA4AB` |
| Accent | `--accent` | `#6A9FCC` |
| Lines | `--line-base` | `#495059` |
| Warm extras | terracotta, sunkissed, sage, parchment | `#844F3B`, `#E1B06E`, `#A3A473`, `#DACBC2` |

TUI dark theme, from `packages/coding-agent/src/modes/interactive/theme/dark.json` (H). Values are in **okhsl**:
- accent violet `okhsl(295 50% 67%)`
- blue `okhsl(232 54% 67%)`
- green `okhsl(159 59% 67%)`
- red `okhsl(20 72% 67%)`
- yellow `okhsl(83 88% 67%)`
- text `okhsl(234 3% 89%)`

**Typography.** From pi.dev `@font-face` (H).
- Display serif: **Plantin** (`PlantinNowVariable`), Monotype, proprietary. It is used in italic for headlines. Free alternatives: **Crimson Pro** or EB Garamond italic (M).
- Mono: **Commit Mono**, OFL.
- Accent mono: **Departure Mono**, OFL, pixel style.

**Shape language.**
- Faint blueprint graph-paper grid: a 20 px cell with minor, major and cross lines at about 1–7% alpha.
- Pixel tiles on a 4×4 board; the hero animates on an 8×9 board.
- Mostly square corners (`border-radius:0` 17×), with a two-colour "active stripe" gradient of accent and thread-blue.
- Italic serif headline with one blue word ("yours").

**Images.**
- `pi/shots/social.png`: OG image.
- `pi/shots/tree-view.png` and `doom-extension.png`: the press-kit screenshots.

**Confidence.** H, except the Plantin alternatives (M).

---

## 6. Hermes Agent (Nous Research)

Hermes has **two faces**. The CLI is gold on navy. The web and marketing are Nous "International Klein"-style blue with engravings.

**Logo.** From github.com/NousResearch/hermes-agent `assets/` (H).
- App icon and mark: `hermes/icon-master.svg` and `icon-master-dark.svg`. This is the "Nous girl", a black-and-white manga portrait.
- Mono versions: `hermes/nous-girl-black.svg` and `nous-girl-white.svg`.
- Wing glyph: `hermes/hermes-wing.svg`, from the nousresearch.com asset CDN, in `#0000F2` (H).
- Wordmark: no file is provided. On the web it is set as "HERMES AGENT" in thin, condensed Oswald capitals (`shots/hermes-og.png`).
- CLI banner wordmark: a block-glyph "HERMES-AGENT" with a gold → amber → bronze gradient (`hermes_cli/banner.py`). The repo's raster version is `shots/github-banner.png`.
- The CLI symbol is ☤ (a caduceus), with a braille caduceus hero.
- Usage rules: none published.

**Palette. CLI default skin**, from `hermes_cli/skin_engine.py` (copy in `hermes/src/skin_engine.py.txt`) (H):

| Role | Token | Hex |
|---|---|---|
| Title | banner_title | `#FFD700` (gold) |
| Accent | banner_accent / ui_accent | `#FFBF00` (amber) |
| Border | banner_border | `#CD7F32` (bronze) |
| Dim | banner_dim | `#B8860B` |
| Text | banner_text / prompt | `#FFF8DC` (cornsilk) |
| Status-bar background | status_bar_bg | `#1A1A2E` (navy) |
| Label | ui_label | `#DAA520` |

Other details:
- The README banner background samples to `#141414`.
- The prompt character is `❯`. The tool prefix is `┊`.
- The skin is described as "Classic Hermes — gold and kawaii".

**Palette. Web**, from hermes-agent.nousresearch.com CSS in `hermes/src/css/` (H):
- `--hermes-primary` / `--color-hermes`: **`#0000F2`** (pure blue). The OG background samples to `#0000F2`.
- Paper: `#FDFDFD`.
- Ink: `#1A1A1A`.
- UI brand blue: `--hpv2-brand #0847C4`; lift colour `#6E6EFF` in dark mode.
- Pale fill: `#F2F2F2`.

**Typography.** From site CSS (H).
- **Mona Sans**: OFL, by GitHub. Used in Condensed, Extended and regular widths.
- **Oswald**: OFL, weights 200–700. Used for display.
- **EB Garamond**: OFL.
- **Aeonik Fono Pro**: CoType, proprietary. Referenced as a TRIAL file.
- All of the free ones are self-hosted on web-assets.nousresearch.com.

**Shape language.**
- Engraved classical illustration: a many-armed Hermes, rendered as halftone or line-engraving in monochrome blue.
- Radiating line bursts behind the figure.
- Huge ultra-thin condensed all-caps titles.
- Mostly square corners (`0` 14×, `3px` 8×).
- Dark desktop app with a film-grain or noise portal background (`portal-noise-*.svg` in the repo).
- In the CLI: kawaii emoticons such as `(^_^)?` and box-panel banners.

**Images.**
- `hermes/shots/hermes-og.png`: blue engraving with "HERMES AGENT".
- `hermes/shots/nous-social-card.png`.
- `hermes/shots/redesign-landing.png`, `redesign-conversation.png` and `design-system-tokens.png`: desktop app, from the repo's `apps/desktop/docs/images`.
- `hermes/shots/github-banner.png`.
- `hermes/shots/hermes-hero.webp`.

**Confidence.** H.

---

## 7. Mistral Vibe

**Logo.** Official brand page: `https://mistral.ai/brand/`.
- The kit ZIPs and PNGs on `cms.mistral.ai` sit behind a Cloudflare challenge (403), so they were not downloaded. Get them from the owner's browser: `Mistral_Logos_2026.zip` and `Mistral_Brandkit_2026.zip`.
- Saved instead:
  - `mistral-vibe/mistral-lockup-gradient-header.svg`: the official gradient lockup, extracted from the brand page's inline SVG (H).
  - `mistral-vibe/mistral-icon-gradient-small.svg`: the pixel "M" cat, in gradient.
  - `mistral-vibe/mistral-m-mark-mono.svg`: monochrome M.
  - `mistral-vibe/vibe-page-pixel-art.svg`: Vibe's pixel cat.
  - `mistral-vibe/vibe-page-tile-orange.svg`: the Vibe app-tile, a white pixel M on `#FA500F`.
  - `mistral-vibe/mistral_vibe-zed-icon.svg`: from the repo's `distribution/zed/icons`.
  - `mistral-vibe/Icon-Model-Devstral.png`.
  - Brand-page renders of every lockup, icon and wallpaper: `mistral-vibe/brandpage/*.webp`.
- Rules from the page (H):
  - "Our abstract pixel cat is our emblem."
  - Use the monochrome version on busy backgrounds.
  - Don't put the logo in a frame.
  - The misuse images in `brandpage/Logo-misuse-01..06.webp` show what not to do: don't stack it, don't swap the font, don't recolour it pink, don't put the gradient on orange, don't frame it.
  - Clear space is shown with the icon's own pixel units (`Logo-guidance-01`).

**Palette.**

Brand gradient, from the logo SVG (H), top to bottom: `#FFAF01` → `#FF8204` → `#FA500F` → `#E51300` → `#C4001D`.

Vibe CLI, from `vibe/cli-rust/src/ui/theme/fixed.rs` and `registry.rs` in github.com/mistralai/mistral-vibe (H):

| Role | mistral-dark | mistral-light |
|---|---|---|
| Background | `#1D1D2A` | `#FBFBF8` |
| Foreground | `#F5F4EF` | `#171722` |
| Primary | `#FF8204` (brand Orange Medium) | `#FA500F` |
| Accent | `#FFAF01` (Orange Light) | `#FF8204` |
| Secondary | `#55B3FB` | `#044298` |
| Surface | `#2C2C3C` | `#F5F4EF` |
| Error / success / warning | `#FF6E35` / `#44BA82` / `#FEC63A` | |

Other CLI colours:
- Brand Orange Strong: `#FA500F`.
- Card border, "Black Light": `#343446`.
- The loading gradient ping-pongs `#FFAF01` → `#FF8204` → `#FA500F`.

Site, from mistral.ai CSS (H):
- Orange ramp: `--color-orange-600 #FA500F`, `-400 #FF6529`.
- `--color-yellow-500 #FFAF01`, `--color-red-600 #E51300`.
- Cream surfaces: `#FBFBF8`, `#F5F4EF`, `#EBE9E0`.
- Blue: `#0082E6`.

**Typography.** From mistral.ai CSS (H).
- **ALTMistral**: custom, proprietary, Regular/Italic/Medium. Used for the wordmark and UI.
- **DM Mono**: OFL.
- **Space Mono**: OFL, `--font-mono`.
- Free fallback for ALTMistral: **Inter** or Arimo (M).

**Shape language.**
- Everything is built from square pixels: the pixel cat emblem, pixel model icons, and pixel UI icons on a 4 px grid in a 30×30 viewBox.
- Hot gradient bands from yellow to red, applied row by row.
- Cream paper ground, or black-navy `#1D1D2A`.
- Medium radii: `.375rem`–`1rem`.
- Blurred orange or grey photographic washes behind product shots.
- The CLI banner is an animated "petit chat" (`ui/banner/petit_chat`). The README shows the M as block-glyph ASCII.

**Images.**
- `mistral-vibe/brandpage/cover-Vibe_2d0GxF.webp`: Vibe on an orange wash.
- `mistral-vibe/brandpage/cover-Vibe-for-code_Z2moz4k.webp`: dark.
- `mistral-vibe/brandpage/Cover-Mistral-Wallpaper01_ZVlBy4.webp` and `…02`.

**Confidence.** CLI and web hexes plus the SVG lockup: H. The kit ZIP was not obtained.

---

## Sources (all fetched 2026-12-04)

- Anthropic press kit (redirect from anthropic.com/press-kit): https://assets.claude.com/ae59ca4ca194dac9c9dc3bc78c5829468cb0e8af.zip
- anthropic.com CSS: https://www.anthropic.com/_next/static/chunks/*.css
- Anthropic brand-guidelines skill: https://github.com/anthropics/skills/blob/main/skills/brand-guidelines/SKILL.md
- Claude Code page: https://claude.com/product/claude-code
- Claude Code docs: https://code.claude.com/docs/en/overview
- Claude Code CLI themes: local binary v2.1.325, read as strings only
- OpenAI brand page and logo kit: https://openai.com/brand/ and https://cdn.openai.com/brand/openai-logos.zip
- Codex page: https://openai.com/codex/
- Codex repo files: https://github.com/openai/codex (`codex-rs/tui/src/style.rs`, `codex-rs/tui/assets/themes/`, `.github/codex-cli-splash.png`)
- Codex mark, **third-party**: https://unpkg.com/@lobehub/icons-static-svg@latest/icons/codex-color.svg
- OpenCode brand page: https://opencode.ai/brand
- OpenCode repo: https://github.com/anomalyco/opencode (`packages/tui/src/theme/assets/opencode.json`, `.github/assets/`, `packages/app/public/assets/OpenMono-OFL.txt`)
- Pi site and press kit: https://pi.dev and https://pi.dev/press-kit
- Pi repo: https://github.com/earendil-works/pi (`packages/coding-agent/src/modes/interactive/theme/dark.json`, `…/components/pi-logo.ts`)
- Hermes repo: https://github.com/NousResearch/hermes-agent (`hermes_cli/skin_engine.py`, `hermes_cli/banner.py`, `assets/`, `apps/desktop/docs/images/`)
- Hermes and Nous sites: https://hermes-agent.nousresearch.com and https://nousresearch.com
- Mistral brand page and Vibe page: https://mistral.ai/brand/ and https://mistral.ai/products/vibe/
- Vibe repo: https://github.com/mistralai/mistral-vibe (`vibe/cli-rust/src/ui/theme/fixed.rs`, `registry.rs`)

## Gaps

1. **Codex product mark.** There is no official SVG; the LobeHub stand-in is third-party.
2. **Mistral kit ZIPs.** They are blocked by Cloudflare; download them in the owner's browser.
3. **Fonts not downloaded.** Proprietary faces (Anthropic Sans/Serif/Mono, OpenAI Sans, ALTMistral, Plantin, Aeonik Fono) need the free fallbacks listed above. The OFL faces (OpenMono, Commit Mono, Departure Mono, Mona Sans, Oswald, Inter, DM Mono, Space Mono, JetBrains Mono) can be self-hosted from their GitHub or Fontsource sources once installs are approved.
4. **Claude Code CLI details.** The spinner glyphs and the Clawd mascot shape come from memory of using the CLI, not from source.
