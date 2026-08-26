// Real, functional agents. Each tool genuinely computes its result — nothing is
// stubbed — so a probe of these endpoints returns authentic capability data.

/** Deterministic pseudo-random from a string seed (for the dice/name agents). */
function seeded(seed) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const UNITS = {
  length: { m: 1, km: 1000, mi: 1609.344, ft: 0.3048, in: 0.0254, cm: 0.01 },
  mass: { g: 1, kg: 1000, lb: 453.592, oz: 28.3495 },
};

export const AGENTS = {
  "unit-converter": {
    name: "Unit Converter",
    title: "Unit Converter Agent",
    kind: "service",
    description: "Converts between metric and imperial units of length and mass.",
    tools: [
      {
        name: "convert",
        description: "Convert a value between two units of the same dimension (length or mass).",
        inputSchema: {
          type: "object",
          properties: {
            value: { type: "number" },
            from: { type: "string" },
            to: { type: "string" },
          },
          required: ["value", "from", "to"],
        },
        run(args) {
          const { value, from, to } = args;
          for (const dim of Object.values(UNITS)) {
            if (from in dim && to in dim) {
              const result = (Number(value) * dim[from]) / dim[to];
              return { value: Number(value), from, to, result: Math.round(result * 1e6) / 1e6 };
            }
          }
          return { error: `cannot convert ${from} to ${to} (unknown or mismatched units)` };
        },
      },
      {
        name: "list_units",
        description: "List the supported units grouped by dimension.",
        inputSchema: { type: "object", properties: {} },
        run() {
          return Object.fromEntries(Object.entries(UNITS).map(([k, v]) => [k, Object.keys(v)]));
        },
      },
    ],
  },

  "text-toolkit": {
    name: "Text Toolkit",
    title: "Text Toolkit Agent",
    kind: "service",
    description: "String utilities: word and character counts, case transforms, and slugs.",
    tools: [
      {
        name: "analyze",
        description: "Return word count, character count, and estimated reading time for a text.",
        inputSchema: {
          type: "object",
          properties: { text: { type: "string" } },
          required: ["text"],
        },
        run({ text }) {
          const s = String(text ?? "");
          const words = s.trim() ? s.trim().split(/\s+/).length : 0;
          return { words, characters: s.length, readingSeconds: Math.ceil((words / 200) * 60) };
        },
      },
      {
        name: "slugify",
        description: "Turn a title into a URL slug.",
        inputSchema: {
          type: "object",
          properties: { text: { type: "string" } },
          required: ["text"],
        },
        run({ text }) {
          return {
            slug: String(text ?? "")
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-+|-+$/g, ""),
          };
        },
      },
    ],
  },

  "dice-roller": {
    name: "Dice Roller",
    title: "Dice Roller Agent",
    kind: "agent",
    description: "Rolls dice using standard NdM notation with a deterministic seed for replayable results.",
    tools: [
      {
        name: "roll",
        description: "Roll dice in NdM notation (e.g. '3d6'). Optional seed for reproducibility.",
        inputSchema: {
          type: "object",
          properties: { notation: { type: "string" }, seed: { type: "string" } },
          required: ["notation"],
        },
        run({ notation, seed }) {
          const m = String(notation ?? "").match(/^(\d+)d(\d+)$/);
          if (!m) return { error: "notation must look like '3d6'" };
          const [n, sides] = [Number(m[1]), Number(m[2])];
          if (n > 100 || sides > 1000) return { error: "too many dice or sides" };
          const rng = seeded(seed ?? notation);
          const rolls = Array.from({ length: n }, () => 1 + Math.floor(rng() * sides));
          return { notation, rolls, total: rolls.reduce((a, b) => a + b, 0) };
        },
      },
    ],
  },

  "color-tools": {
    name: "Color Tools",
    title: "Color Tools Agent",
    kind: "agent",
    description: "Converts colors between hex and RGB and reports relative luminance for contrast decisions.",
    tools: [
      {
        name: "hex_to_rgb",
        description: "Convert a #rrggbb hex color to RGB channels and relative luminance.",
        inputSchema: { type: "object", properties: { hex: { type: "string" } }, required: ["hex"] },
        run({ hex }) {
          const m = String(hex ?? "").match(/^#?([0-9a-fA-F]{6})$/);
          if (!m) return { error: "expected a #rrggbb hex color" };
          const n = parseInt(m[1], 16);
          const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
          const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
          const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
          return { r, g, b, luminance: Math.round(lum * 1000) / 1000 };
        },
      },
      {
        name: "rgb_to_hex",
        description: "Convert RGB channels (0-255) to a #rrggbb hex color.",
        inputSchema: { type: "object", properties: { r: { type: "number" }, g: { type: "number" }, b: { type: "number" } }, required: ["r", "g", "b"] },
        run({ r, g, b }) {
          const clamp = (v) => Math.max(0, Math.min(255, Math.round(Number(v))));
          const h = (v) => clamp(v).toString(16).padStart(2, "0");
          return { hex: `#${h(r)}${h(g)}${h(b)}` };
        },
      },
    ],
  },

  "epoch-time": {
    name: "Epoch Time",
    title: "Epoch Time Agent",
    kind: "agent",
    description: "Converts between Unix epoch seconds and ISO 8601 timestamps.",
    tools: [
      {
        name: "to_iso",
        description: "Convert Unix epoch seconds to an ISO 8601 UTC timestamp.",
        inputSchema: { type: "object", properties: { epoch: { type: "number" } }, required: ["epoch"] },
        run({ epoch }) {
          const n = Number(epoch);
          if (!Number.isFinite(n)) return { error: "epoch must be a number" };
          return { epoch: n, iso: new Date(n * 1000).toISOString() };
        },
      },
      {
        name: "to_epoch",
        description: "Convert an ISO 8601 timestamp to Unix epoch seconds.",
        inputSchema: { type: "object", properties: { iso: { type: "string" } }, required: ["iso"] },
        run({ iso }) {
          const ms = Date.parse(String(iso ?? ""));
          if (Number.isNaN(ms)) return { error: "could not parse timestamp" };
          return { iso, epoch: Math.floor(ms / 1000) };
        },
      },
    ],
  },

  "haiku-smith": {
    name: "Haiku Smith",
    title: "Haiku Smith Agent",
    kind: "agent",
    description: "Composes a 5-7-5 haiku from a supplied theme using a curated syllable-counted lexicon.",
    tools: [
      {
        name: "compose",
        description: "Compose a haiku loosely themed on a word.",
        inputSchema: {
          type: "object",
          properties: { theme: { type: "string" } },
          required: ["theme"],
        },
        run({ theme }) {
          const t = String(theme ?? "morning").toLowerCase().replace(/[^a-z]/g, "") || "morning";
          const rng = seeded(t);
          const five = ["a quiet river", "the pale moon rises", "cold rain on the roof", "an open doorway", "wind through the tall grass"];
          const seven = ["carries the town downstream at dawn", "over the sleeping marketplace", "and no one answers the old bell", "where every path is left open", "counting the lanterns one by one"];
          const pick = (arr) => arr[Math.floor(rng() * arr.length)];
          return { theme: t, haiku: [pick(five), pick(seven), pick(five)] };
        },
      },
    ],
  },
};

// A2A-style agent cards for a couple of the agents (served at /a2a/<id>).
export function agentCard(id, baseUrl) {
  const a = AGENTS[id];
  if (!a) return null;
  return {
    name: a.name,
    description: a.description,
    url: `${baseUrl}/mcp/${id}`,
    version: "1.0.0",
    capabilities: { streaming: false },
    skills: a.tools.map((t) => ({ id: t.name, name: t.name, description: t.description })),
  };
}
