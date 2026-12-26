// Contemporary Culture × Modern Minimal × Spatial Utility.
// Native platform sans-serif defaults; no editorial serif or image tinting.
export const ui = {
  bg: "#FAFAFA",
  surface: "#FFFFFF",
  ink: "#161616",
  muted: "#595959",
  // Fine print only (sources, lookup times); still 4.5:1 on subtle.
  faint: "#6B6B6B",
  line: "#E5E5E5",
  // Softer than line: card edges, tracks and dividers that should read as a layer, not a box.
  hair: "#EEEEEE",
  // Progress fill: softer than ink.
  charcoal: "#3D3D3A",
  subtle: "#F1F1F1",
  // Point colour (12-19 user pick: pale lemon butter, from their reference). "blue" keeps its old name
  // for text/icons/dark fills, which are now ink; lemon is for fills only.
  // Lemon always means something (12-22 user rule). Use it for exactly three things:
  //   1. a tip, a recommendation or an AI suggestion  2. what is selected now  3. an empty slot to plan.
  // Never for ordinary cards, buttons, tags or backgrounds: those are surface, subtle and line.
  blue: "#161616",
  lemon: "#FEF9DC",
  // The number of a place already visited, in the footprints list (12-25 user pick).
  footprint: "#FDF3C6",
  // Heart pins on the footprints map only, with white numbers (12-26 user pick).
  heart: "#E0383E",
  lemonInk: "#6E5A00",
  // Faint dashes around an empty slot.
  slotLine: "#D9CFA3",
  warm: "#F3F3F3",
  successSoft: "#F1F1F1",
  danger: "#B42318",
  dangerSoft: "#FFF0EE",
  accent: "#161616",
} as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, section: 32 } as const;
// One set of corners (12-24 user rule): chips and filters 20, buttons and inputs 16, cards 22.
export const radius = { chip: 20, control: 16, card: 22, media: 8, sheet: 24 } as const;
// A card is a white layer: a barely visible edge and a very soft shadow instead of a drawn box.
export const cardLayer = {
  borderRadius: radius.card,
  borderWidth: 1,
  borderColor: ui.hair,
  backgroundColor: ui.surface,
  shadowColor: "#000",
  shadowOpacity: 0.04,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 3 },
  elevation: 1,
} as const;
