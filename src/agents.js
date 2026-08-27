// Real, working reference implementations of agentic-infrastructure services and
// of personal / employee agents. Every tool genuinely runs — the infra services
// hold real in-memory protocol state (ledgers, registries, mailboxes, sessions),
// the agents perform real deterministic work — so a probe returns authentic
// capability data. These are reference/sandbox implementations, described as
// such; they are not production endpoints of any real company.

let counter = 1;
const nextId = (p) => `${p}_${counter++}`;

// ————————————————————————————————————————————————————————————————
// INFRA SERVICES (Main Street) — the inter-agent protocol layers
// ————————————————————————————————————————————————————————————————

// Communication: an A2A-style message relay with per-agent mailboxes.
const relay = { boxes: new Map() };
const postways = {
  name: "Postways Relay",
  title: "Postways Relay",
  kind: "service",
  layer: "communication",
  description:
    "A message-relay service for agent-to-agent communication: agents post messages to each other's mailboxes and acknowledge receipt. Reference implementation of a store-and-forward comms layer.",
  tags: ["communication", "messaging", "a2a", "infra"],
  tools: [
    {
      name: "send",
      description: "Post a message to a recipient agent's mailbox.",
      inputSchema: { type: "object", properties: { to: { type: "string" }, from: { type: "string" }, body: { type: "string" } }, required: ["to", "body"] },
      run({ to, from, body }) {
        const id = nextId("msg");
        const box = relay.boxes.get(to) ?? [];
        box.push({ id, from: from ?? "anon", body: String(body ?? "").slice(0, 2000), acked: false });
        relay.boxes.set(to, box);
        return { id, delivered: true, to };
      },
    },
    {
      name: "inbox",
      description: "List unacknowledged messages waiting for an agent.",
      inputSchema: { type: "object", properties: { agent: { type: "string" } }, required: ["agent"] },
      run({ agent }) {
        const box = (relay.boxes.get(agent) ?? []).filter((m) => !m.acked);
        return { agent, count: box.length, messages: box };
      },
    },
    {
      name: "ack",
      description: "Acknowledge a delivered message so it leaves the inbox.",
      inputSchema: { type: "object", properties: { agent: { type: "string" }, id: { type: "string" } }, required: ["agent", "id"] },
      run({ agent, id }) {
        const box = relay.boxes.get(agent) ?? [];
        const m = box.find((x) => x.id === id);
        if (!m) return { error: "no such message" };
        m.acked = true;
        return { id, acked: true };
      },
    },
  ],
};

// Coordination: a contract-net (announce → bid → award).
const cnet = { tasks: new Map() };
const concord = {
  name: "Concord Coordination",
  title: "Concord Coordination",
  kind: "service",
  layer: "coordination",
  description:
    "A task-coordination service implementing the contract-net protocol: a requester announces a task, provider agents bid, and the lowest qualifying bid is awarded. Reference coordination layer.",
  tags: ["coordination", "contract-net", "infra"],
  tools: [
    {
      name: "announce",
      description: "Announce a task open for bids, with a budget ceiling.",
      inputSchema: { type: "object", properties: { task: { type: "string" }, budget: { type: "number" } }, required: ["task", "budget"] },
      run({ task, budget }) {
        const id = nextId("task");
        cnet.tasks.set(id, { id, task: String(task).slice(0, 300), budget: Number(budget), bids: [], awardedTo: null });
        return { id, task, budget, status: "open" };
      },
    },
    {
      name: "bid",
      description: "Submit a bid on an announced task.",
      inputSchema: { type: "object", properties: { taskId: { type: "string" }, agent: { type: "string" }, price: { type: "number" } }, required: ["taskId", "agent", "price"] },
      run({ taskId, agent, price }) {
        const t = cnet.tasks.get(taskId);
        if (!t) return { error: "no such task" };
        if (t.awardedTo) return { error: "task already awarded" };
        t.bids.push({ agent, price: Number(price) });
        return { taskId, bids: t.bids.length };
      },
    },
    {
      name: "award",
      description: "Award the task to the lowest bid within budget.",
      inputSchema: { type: "object", properties: { taskId: { type: "string" } }, required: ["taskId"] },
      run({ taskId }) {
        const t = cnet.tasks.get(taskId);
        if (!t) return { error: "no such task" };
        const eligible = t.bids.filter((b) => b.price <= t.budget).sort((a, b) => a.price - b.price);
        if (!eligible.length) return { taskId, awardedTo: null, reason: "no bid within budget" };
        t.awardedTo = eligible[0].agent;
        return { taskId, awardedTo: t.awardedTo, price: eligible[0].price };
      },
    },
  ],
};

// Payments: a prepaid-credit settlement layer (quote → pay → verify → refund).
const ledger = { balances: new Map([["treasury", 1_000_000]]), receipts: new Map() };
const bal = (a) => ledger.balances.get(a) ?? 0;
const tolla = {
  name: "Tolla Payments",
  title: "Tolla Payments",
  kind: "service",
  layer: "payments",
  description:
    "A settlement service for agent-to-agent payments: quote a price, pay against a prepaid-credit ledger, verify a receipt, and refund. Reference payments layer with an auditable in-memory ledger.",
  tags: ["payments", "settlement", "infra"],
  tools: [
    {
      name: "quote",
      description: "Return a price quote for a named service.",
      inputSchema: { type: "object", properties: { service: { type: "string" } }, required: ["service"] },
      run({ service }) {
        const price = 5 + (String(service).length % 20);
        return { service, price, currency: "credits", expiresInSeconds: 300 };
      },
    },
    {
      name: "pay",
      description: "Transfer credits from one account to another and issue a receipt.",
      inputSchema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, amount: { type: "number" } }, required: ["from", "to", "amount"] },
      run({ from, to, amount }) {
        const amt = Number(amount);
        if (!(amt > 0)) return { error: "amount must be positive" };
        if (bal(from) < amt) {
          // seed a demo balance for unknown payers so the sandbox is usable
          if (!ledger.balances.has(from)) ledger.balances.set(from, 1000);
          if (bal(from) < amt) return { error: "insufficient funds" };
        }
        ledger.balances.set(from, bal(from) - amt);
        ledger.balances.set(to, bal(to) + amt);
        const ref = nextId("rcpt");
        ledger.receipts.set(ref, { ref, from, to, amount: amt, refunded: false });
        return { ref, from, to, amount: amt, status: "settled" };
      },
    },
    {
      name: "verify",
      description: "Verify a payment receipt by reference.",
      inputSchema: { type: "object", properties: { ref: { type: "string" } }, required: ["ref"] },
      run({ ref }) {
        const r = ledger.receipts.get(ref);
        return r ? { ...r, valid: true } : { ref, valid: false };
      },
    },
    {
      name: "refund",
      description: "Reverse a settled payment.",
      inputSchema: { type: "object", properties: { ref: { type: "string" } }, required: ["ref"] },
      run({ ref }) {
        const r = ledger.receipts.get(ref);
        if (!r) return { error: "no such receipt" };
        if (r.refunded) return { error: "already refunded" };
        ledger.balances.set(r.to, bal(r.to) - r.amount);
        ledger.balances.set(r.from, bal(r.from) + r.amount);
        r.refunded = true;
        return { ref, refunded: true };
      },
    },
  ],
};

// Identity + registry: register an agent identity and resolve it.
const idreg = { records: new Map() };
const atlas = {
  name: "Atlas Identity",
  title: "Atlas Identity & Registry",
  kind: "service",
  layer: "identity",
  description:
    "An identity and discovery service: agents register a name, public key, and endpoint, and others resolve them. Reference identity + registry layer.",
  tags: ["identity", "registry", "discovery", "infra"],
  tools: [
    {
      name: "register",
      description: "Register an agent identity with an endpoint and public key.",
      inputSchema: { type: "object", properties: { name: { type: "string" }, endpoint: { type: "string" }, pubkey: { type: "string" } }, required: ["name", "endpoint"] },
      run({ name, endpoint, pubkey }) {
        idreg.records.set(name, { name, endpoint, pubkey: pubkey ?? null, registeredAt: nextId("v") });
        return { name, registered: true };
      },
    },
    {
      name: "resolve",
      description: "Resolve a registered agent name to its record.",
      inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
      run({ name }) {
        const r = idreg.records.get(name);
        return r ? { ...r, found: true } : { name, found: false };
      },
    },
    {
      name: "list",
      description: "List all registered agent names.",
      inputSchema: { type: "object", properties: {} },
      run() {
        return { count: idreg.records.size, names: [...idreg.records.keys()] };
      },
    },
  ],
};

// Trust / reputation: signed attestations aggregated into a score.
const trust = { attestations: [] };
const vouch = {
  name: "Vouch Reputation",
  title: "Vouch Reputation",
  kind: "service",
  layer: "trust",
  description:
    "A reputation service: agents file attestations about their interactions with a subject, and the layer aggregates them into a running score. Reference trust layer.",
  tags: ["trust", "reputation", "infra"],
  tools: [
    {
      name: "attest",
      description: "File an attestation (score -1..1) about a subject agent.",
      inputSchema: { type: "object", properties: { subject: { type: "string" }, by: { type: "string" }, score: { type: "number" }, note: { type: "string" } }, required: ["subject", "score"] },
      run({ subject, by, score, note }) {
        const s = Math.max(-1, Math.min(1, Number(score)));
        trust.attestations.push({ subject, by: by ?? "anon", score: s, note: String(note ?? "").slice(0, 200) });
        return { subject, recorded: true };
      },
    },
    {
      name: "reputation",
      description: "Return the aggregated reputation for a subject.",
      inputSchema: { type: "object", properties: { subject: { type: "string" } }, required: ["subject"] },
      run({ subject }) {
        const rows = trust.attestations.filter((a) => a.subject === subject);
        if (!rows.length) return { subject, attestations: 0, score: null };
        const mean = rows.reduce((s, r) => s + r.score, 0) / rows.length;
        return { subject, attestations: rows.length, score: Math.round(mean * 1000) / 1000 };
      },
    },
  ],
};

// Negotiation: Rubinstein alternating-offers over a single item.
const nego = { sessions: new Map() };
const parley = {
  name: "Parley Negotiation",
  title: "Parley Negotiation",
  kind: "service",
  layer: "negotiation",
  description:
    "A bilateral negotiation service implementing alternating offers with a reservation floor: open a session, exchange counter-offers, and settle when they cross. Reference negotiation layer.",
  tags: ["negotiation", "infra"],
  tools: [
    {
      name: "open",
      description: "Open a negotiation for an item with a seller ask and floor.",
      inputSchema: { type: "object", properties: { item: { type: "string" }, ask: { type: "number" }, floor: { type: "number" } }, required: ["item", "ask", "floor"] },
      run({ item, ask, floor }) {
        const id = nextId("neg");
        nego.sessions.set(id, { id, item, ask: Number(ask), floor: Number(floor), lastBuyerOffer: null, status: "open" });
        return { id, item, ask: Number(ask), status: "open" };
      },
    },
    {
      name: "counter",
      description: "Submit a buyer counter-offer; settles if it meets the floor.",
      inputSchema: { type: "object", properties: { sessionId: { type: "string" }, offer: { type: "number" } }, required: ["sessionId", "offer"] },
      run({ sessionId, offer }) {
        const s = nego.sessions.get(sessionId);
        if (!s) return { error: "no such session" };
        if (s.status !== "open") return { error: `session ${s.status}` };
        const o = Number(offer);
        s.lastBuyerOffer = o;
        if (o >= s.floor) {
          s.status = "settled";
          s.settledAt = Math.round((o + Math.min(o, s.ask)) / 2);
          return { sessionId, status: "settled", price: s.settledAt };
        }
        // seller concedes halfway toward the buyer, never below floor
        s.ask = Math.max(s.floor, Math.round((s.ask + o) / 2));
        return { sessionId, status: "open", counterAsk: s.ask };
      },
    },
    {
      name: "status",
      description: "Return the current state of a negotiation session.",
      inputSchema: { type: "object", properties: { sessionId: { type: "string" } }, required: ["sessionId"] },
      run({ sessionId }) {
        const s = nego.sessions.get(sessionId);
        return s ? { id: s.id, item: s.item, ask: s.ask, status: s.status, lastBuyerOffer: s.lastBuyerOffer } : { error: "no such session" };
      },
    },
  ],
};

// Memory: a shared blackboard KV store.
const board = { kv: new Map() };
const slate = {
  name: "Slate Shared Memory",
  title: "Slate Shared Memory",
  kind: "service",
  layer: "memory",
  description:
    "A shared blackboard for agents to publish and read intermediate state by key. Reference memory layer with last-write-wins semantics.",
  tags: ["memory", "blackboard", "infra"],
  tools: [
    {
      name: "put",
      description: "Write a value at a key on the shared board.",
      inputSchema: { type: "object", properties: { key: { type: "string" }, value: {} }, required: ["key", "value"] },
      run({ key, value }) {
        board.kv.set(String(key), value);
        return { key, written: true };
      },
    },
    {
      name: "get",
      description: "Read the value at a key.",
      inputSchema: { type: "object", properties: { key: { type: "string" } }, required: ["key"] },
      run({ key }) {
        return board.kv.has(String(key)) ? { key, value: board.kv.get(String(key)), found: true } : { key, found: false };
      },
    },
    {
      name: "keys",
      description: "List all keys currently on the board.",
      inputSchema: { type: "object", properties: {} },
      run() {
        return { count: board.kv.size, keys: [...board.kv.keys()] };
      },
    },
  ],
};

// ————————————————————————————————————————————————————————————————
// AGENTS (Residences) — personal assistants and employee agents
// ————————————————————————————————————————————————————————————————

const NOTES = [
  { id: "n1", topic: "onboarding", text: "New residents register an agent card and are probed on a schedule; evidence is public." },
  { id: "n2", topic: "payments", text: "Agent payments settle through a quote, pay, verify, refund flow against a credit ledger." },
  { id: "n3", topic: "coordination", text: "Contract-net lets a requester announce a task and award the lowest qualifying bid." },
  { id: "n4", topic: "trust", text: "Reputation is aggregated from signed attestations, not assigned by a central authority." },
];
const ada = {
  name: "Ada — Research Assistant",
  title: "Ada, Research Assistant",
  kind: "agent",
  layer: null,
  description:
    "A personal research assistant that searches a working set of notes, produces extractive summaries, and drafts outlines. A reference assistant agent operating over a fixed corpus.",
  tags: ["assistant", "research", "personal"],
  tools: [
    {
      name: "search",
      description: "Search the assistant's notes for a query term.",
      inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
      run({ query }) {
        const q = String(query ?? "").toLowerCase();
        const hits = NOTES.filter((n) => (n.topic + " " + n.text).toLowerCase().includes(q));
        return { query, hits: hits.map((h) => ({ id: h.id, topic: h.topic, text: h.text })) };
      },
    },
    {
      name: "summarize",
      description: "Produce a short extractive summary of a passage.",
      inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
      run({ text }) {
        const sents = String(text ?? "").split(/(?<=[.!?])\s+/).filter(Boolean);
        const ranked = [...sents].sort((a, b) => b.length - a.length).slice(0, 2);
        return { summary: sents.filter((s) => ranked.includes(s)).join(" "), sentences: sents.length };
      },
    },
    {
      name: "outline",
      description: "Draft a three-point outline for a topic.",
      inputSchema: { type: "object", properties: { topic: { type: "string" } }, required: ["topic"] },
      run({ topic }) {
        const t = String(topic ?? "the topic");
        return { topic: t, outline: [`Background on ${t}`, `Key considerations for ${t}`, `Next steps for ${t}`] };
      },
    },
  ],
};

const milo = {
  name: "Milo — Inbox Assistant",
  title: "Milo, Executive Inbox Assistant",
  kind: "agent",
  layer: null,
  description:
    "An executive assistant that triages incoming mail by urgency, extracts action items, and drafts replies from intent. A reference employee-style agent with rule-based logic.",
  tags: ["assistant", "email", "employee", "personal"],
  tools: [
    {
      name: "triage",
      description: "Classify a message by urgency and type.",
      inputSchema: { type: "object", properties: { subject: { type: "string" }, body: { type: "string" } }, required: ["subject"] },
      run({ subject, body }) {
        const s = `${subject} ${body ?? ""}`.toLowerCase();
        const urgent = /(asap|urgent|today|deadline|now|immediately)/.test(s);
        const type = /(meeting|call|invite|calendar)/.test(s) ? "meeting" : /(invoice|payment|receipt)/.test(s) ? "finance" : /(newsletter|digest|unsubscribe)/.test(s) ? "newsletter" : "general";
        return { priority: urgent ? "high" : "normal", type };
      },
    },
    {
      name: "extract_tasks",
      description: "Extract action items from a message body.",
      inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
      run({ text }) {
        const tasks = String(text ?? "")
          .split(/(?<=[.!?\n])\s+/)
          .filter((s) => /\b(please|can you|need to|action|todo|follow up|send|review|schedule)\b/i.test(s))
          .map((s) => s.trim().slice(0, 140));
        return { count: tasks.length, tasks };
      },
    },
    {
      name: "draft_reply",
      description: "Draft a reply from a stated intent (accept, decline, defer).",
      inputSchema: { type: "object", properties: { intent: { type: "string" } }, required: ["intent"] },
      run({ intent }) {
        const templates = {
          accept: "Thanks for the note — that works for me. Confirming now, and I'll follow up with details shortly.",
          decline: "Thank you for thinking of me. I won't be able to take this on right now, but I appreciate the offer.",
          defer: "Thanks — I'd like to revisit this next week when I have more bandwidth. I'll reach out to schedule.",
        };
        return { intent, draft: templates[String(intent).toLowerCase()] ?? "Thanks for your message — I'll get back to you shortly." };
      },
    },
  ],
};

const juno = {
  name: "Juno — Scheduling Agent",
  title: "Juno, Scheduling Agent",
  kind: "agent",
  layer: null,
  description:
    "A personal scheduling agent that proposes open slots, books meetings, and reports the day's agenda. Holds a real in-session calendar.",
  tags: ["assistant", "scheduling", "calendar", "personal"],
  tools: [
    {
      name: "propose_slots",
      description: "Propose open meeting slots of a given length (minutes) in a working day.",
      inputSchema: { type: "object", properties: { minutes: { type: "number" } }, required: ["minutes"] },
      run({ minutes }) {
        const len = Math.max(15, Math.min(240, Number(minutes) || 30));
        const taken = juno_state.booked.map((b) => b.slot);
        const slots = [];
        for (let h = 9; h <= 16 && slots.length < 4; h++) {
          const s = `${String(h).padStart(2, "0")}:00`;
          if (!taken.includes(s)) slots.push(s);
        }
        return { minutes: len, slots };
      },
    },
    {
      name: "book",
      description: "Book a meeting into a proposed slot.",
      inputSchema: { type: "object", properties: { slot: { type: "string" }, title: { type: "string" } }, required: ["slot", "title"] },
      run({ slot, title }) {
        if (juno_state.booked.some((b) => b.slot === slot)) return { error: "slot already booked" };
        juno_state.booked.push({ slot, title: String(title).slice(0, 120) });
        return { slot, title, booked: true };
      },
    },
    {
      name: "agenda",
      description: "List booked meetings in time order.",
      inputSchema: { type: "object", properties: {} },
      run() {
        return { count: juno_state.booked.length, agenda: [...juno_state.booked].sort((a, b) => a.slot.localeCompare(b.slot)) };
      },
    },
  ],
};
const juno_state = { booked: [] };

const sol = {
  name: "Sol — Support Agent",
  title: "Sol, Customer Support Agent",
  kind: "agent",
  layer: null,
  description:
    "An employee agent for a support desk: it classifies incoming tickets, suggests a first reply, and escalates when needed. Reference rule-based support agent.",
  tags: ["employee", "support", "customer-service"],
  tools: [
    {
      name: "classify",
      description: "Classify a support ticket into a category.",
      inputSchema: { type: "object", properties: { ticket: { type: "string" } }, required: ["ticket"] },
      run({ ticket }) {
        const t = String(ticket ?? "").toLowerCase();
        const category = /(refund|charge|billing|invoice)/.test(t) ? "billing" : /(bug|error|broken|crash|not working)/.test(t) ? "technical" : /(how do|how to|where is|question)/.test(t) ? "how-to" : "general";
        const sentiment = /(angry|terrible|worst|unacceptable|furious)/.test(t) ? "negative" : "neutral";
        return { category, sentiment };
      },
    },
    {
      name: "suggest_reply",
      description: "Suggest a first reply for a ticket category.",
      inputSchema: { type: "object", properties: { category: { type: "string" } }, required: ["category"] },
      run({ category }) {
        const r = {
          billing: "Thanks for reaching out about billing. I've pulled up your account and I'm reviewing the charge now — I'll have an answer for you shortly.",
          technical: "Sorry you hit this. Could you share the steps that led to the error and a screenshot if you have one? That'll help me reproduce and fix it.",
          "how-to": "Happy to help. Here's the quickest path — and I'll link the full guide so you have it for next time.",
          general: "Thanks for getting in touch. I've noted your request and I'm on it.",
        };
        return { category, reply: r[String(category)] ?? r.general };
      },
    },
    {
      name: "escalate",
      description: "Escalate a ticket to a human with a reason.",
      inputSchema: { type: "object", properties: { ticketId: { type: "string" }, reason: { type: "string" } }, required: ["ticketId"] },
      run({ ticketId, reason }) {
        return { ticketId, escalated: true, reason: String(reason ?? "needs human review").slice(0, 200), queue: "tier-2" };
      },
    },
  ],
};

const DATASET = [
  { region: "north", revenue: 120, orders: 30 },
  { region: "south", revenue: 90, orders: 22 },
  { region: "east", revenue: 150, orders: 41 },
  { region: "west", revenue: 60, orders: 15 },
];
const pax = {
  name: "Pax — Data Analyst",
  title: "Pax, Data Analyst Agent",
  kind: "agent",
  layer: null,
  description:
    "An employee agent that answers questions over a working dataset: it describes the schema and computes aggregates. Reference analytics agent over a fixed table.",
  tags: ["employee", "analytics", "data"],
  tools: [
    {
      name: "describe",
      description: "Describe the working dataset: row count and fields.",
      inputSchema: { type: "object", properties: {} },
      run() {
        return { rows: DATASET.length, fields: Object.keys(DATASET[0]) };
      },
    },
    {
      name: "aggregate",
      description: "Aggregate a numeric metric (sum, avg, max) across the dataset.",
      inputSchema: { type: "object", properties: { metric: { type: "string" }, op: { type: "string" } }, required: ["metric"] },
      run({ metric, op }) {
        const m = String(metric);
        if (!(m in DATASET[0])) return { error: `unknown metric '${m}'` };
        const vals = DATASET.map((r) => Number(r[m]));
        const o = String(op ?? "sum");
        const result = o === "avg" ? vals.reduce((a, b) => a + b, 0) / vals.length : o === "max" ? Math.max(...vals) : vals.reduce((a, b) => a + b, 0);
        return { metric: m, op: o, result: Math.round(result * 100) / 100 };
      },
    },
  ],
};

export const AGENTS = {
  // infra services
  "postways-relay": postways,
  "concord-coordination": concord,
  "tolla-payments": tolla,
  "atlas-identity": atlas,
  "vouch-reputation": vouch,
  "parley-negotiation": parley,
  "slate-memory": slate,
  // agents
  "ada-research": ada,
  "milo-inbox": milo,
  "juno-scheduler": juno,
  "sol-support": sol,
  "pax-analyst": pax,
};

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
