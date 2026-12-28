import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {ActionRegistry} from "../runtime/actions.js";
import {AgentNetwork} from "../runtime/kernel.js";
import {buildToolTable, runAgent} from "../runtime/runner.js";
import {TraceBus} from "../runtime/trace.js";
import {StubDocument} from "./stub_document.mjs";
import {ScriptedModel} from "./scripted_model.mjs";

const NETWORK_NAME = "scholarpath";
const BASE = "http://localhost:8080";
const ELIGIBILITY_FIELDS = ["course", "study", "gender", "year", "marks", "income", "category"];
const MANUAL_REVIEW_REASON = "Additional eligibility criteria need manual checking; see the scholarship note.";
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const assistantCss = await readFile(new URL("../assistant.css", import.meta.url), "utf8");
globalThis.document = StubDocument.fromHtml(html, `${BASE}/`);
globalThis.fetch = async () => ({
  ok: true,
  status: 200,
  json: async () => JSON.parse(await readFile(new URL("../scholarships.json", import.meta.url), "utf8")),
});

const {registerActions} = await import("../site-actions.js");
const {App, problems} = await import("../scholarship-page.js");
const {hasSavedModelSetup} = await import("../page-ui.js");
const {clampPanelWidth, DEFAULT_PANEL_WIDTH, MIN_PANEL_WIDTH, PANEL_WIDTH_STORAGE_KEY} = await import("../assistant-layout.js");
const {
  HISTORY_STORAGE_KEY,
  MAX_SAVED_CHATS,
  normalizeChatHistory,
  safeHistoryMessage,
} = await import("../chat-history.js");
const scholarships = JSON.parse(await readFile(new URL("../scholarships.json", import.meta.url), "utf8"));

class SiteTest {
  static scope() {
    return {base: BASE, network: NETWORK_NAME};
  }

  static async load() {
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    const config = JSON.parse(await readFile(new URL("../scholarpath.network.json", import.meta.url), "utf8"));
    return {manifest, config, network: new AgentNetwork(config, NETWORK_NAME)};
  }

  static async registry() {
    const registry = new ActionRegistry();
    await registerActions({
      register: registry.register.bind(registry, SiteTest.scope()),
    });
    return registry;
  }

  static context(loaded, registry, model) {
    return {
      network: loaded.network,
      manifest: loaded.manifest,
      actions: registry,
      baseOrigin: BASE,
      displayOrigin: new URL(BASE).host,
      trace: new TraceBus(),
      isTop: true,
      frontMan: loaded.network.findFrontMan(),
      history: [],
      llm: model,
    };
  }

  static async runRead(name, args, prompt) {
    const loaded = await SiteTest.load();
    const registry = await SiteTest.registry();
    const model = new ScriptedModel([
      {tool: `website_${name}`, arguments: args},
      {text: "I found the requested scholarship information."},
    ]);
    const ctx = SiteTest.context(loaded, registry, model);
    const result = await runAgent(ctx, ctx.frontMan, prompt, null, []);
    return {result, model};
  }
}

test("both registered site actions are read-only and listed for the single agent", async () => {
  const loaded = await SiteTest.load();
  const registry = await SiteTest.registry();
  const entries = registry.catalog(SiteTest.scope());
  assert.deepEqual(entries.map(entry => entry.name).sort(), ["check_eligibility", "list_scholarships"]);
  assert.ok(entries.every(entry => entry.effect === "read"));
  assert.ok(entries.every(entry => entry.availability === "local-only"));

  const spec = loaded.network.getAgentSpec(loaded.network.findFrontMan());
  const grounding = loaded.config.commondefs.replacement_strings.grounding_rules;
  assert.ok(grounding.includes("Never decide or calculate eligibility yourself."));
  assert.ok(grounding.includes("Repeat each scholarship note verbatim"));
  assert.ok(grounding.includes('A note beginning "Also requires:"'));
  assert.ok(grounding.includes("not an eligibility decision"));
  assert.ok(spec.instructions.includes("For general questions about studying abroad"));
  assert.ok(spec.instructions.includes("do not ask for profile details"));
  assert.ok(spec.instructions.includes("personal eligibility check"));
  assert.ok(spec.instructions.includes("Status (tool value)"));
  assert.ok(spec.instructions.includes("Documents, Last date and Official link"));
  assert.ok(spec.instructions.includes("answer simple questions in a few sentences"));
  const ctx = SiteTest.context(loaded, registry, new ScriptedModel([{text: "Done."}]));
  const table = await buildToolTable(ctx, spec, [], null);
  assert.deepEqual(
    [...table.toolByName.keys()].filter(name => name.startsWith("website_")).sort(),
    ["website_check_eligibility", "website_list_scholarships"],
  );
  const eligibility = entries.find(entry => entry.name === "check_eligibility");
  assert.deepEqual(eligibility.inputSchema.required, ELIGIBILITY_FIELDS);
  assert.match(entries.find(entry => entry.name === "list_scholarships").description, /study location/);
  assert.match(entries.find(entry => entry.name === "list_scholarships").description, /exact notes such as 'Also requires:'/);
});

test("real scholarship records have official sources and no sample entries", async () => {
  assert.equal(scholarships.length, 9);
  assert.ok(scholarships.every(scholarship =>
    !scholarship.name.startsWith("Sample")
    && scholarship.official_link
    && scholarship.checked_date === "2026-12-28"
    && scholarship.source_pages.length > 0
    && scholarship.source_pages.every(source => source.title && source.url)));
  const tata = scholarships.find(scholarship => scholarship.name.startsWith("J. N. Tata"));
  assert.equal(tata.award_type, "Loan scholarship");
  assert.match(tata.note, /^Also requires:/);
  const hdfc = scholarships.find(scholarship => scholarship.name.startsWith("HDFC"));
  assert.equal(hdfc.max_income, 250000);
  assert.equal(hdfc.status, "closed");
  assert.match(hdfc.note, /Buddy4Study/);
});

test("listing scholarships runs through the agent and returns the unchanged records", async () => {
  const before = document.snapshot();
  const {result, model} = await SiteTest.runRead("list_scholarships", {}, "List the scholarship details.");
  const receipt = model.toolResults(1)[0];
  assert.equal(receipt.status, "succeeded");
  assert.deepEqual(receipt.result.scholarships, scholarships);
  const abroad = receipt.result.scholarships.filter(scholarship => scholarship.study === "Abroad");
  assert.equal(abroad.length, 3);
  assert.ok(abroad.every(scholarship => scholarship.note.startsWith("Also requires:")));
  assert.equal(abroad.find(scholarship => scholarship.name.startsWith("J. N. Tata")).award_type, "Loan scholarship");
  assert.ok(abroad.every(scholarship => scholarship.status && scholarship.last_date));
  assert.match(result.text, /scholarship information/);
  assert.deepEqual(document.snapshot(), before, "A read action changed the page.");
});

test("eligibility runs through the existing problems() rules and preserves notes", async () => {
  const student = {
    course: "B.E.",
    study: "India",
    gender: "Female",
    year: "1st year",
    marks: 80,
    income: 400000,
    category: "General",
  };
  const before = document.snapshot();
  const {result, model} = await SiteTest.runRead("check_eligibility", student, "Check these student details.");
  const receipt = model.toolResults(1)[0];
  assert.equal(receipt.status, "succeeded");
  assert.ok(receipt.result.results.some(entry => entry.status === "needs_review"));
  assert.deepEqual(
    receipt.result.results.map(entry => ({
      scholarship: entry.scholarship,
      mayBeEligible: entry.mayBeEligible,
      needsReview: entry.needsReview,
      status: entry.status,
      reasons: entry.reasons,
    })),
    scholarships.map(scholarship => {
      const reasons = problems(scholarship, student);
      const needsReview = reasons.some(reason =>
        reason === MANUAL_REVIEW_REASON || reason === "Application dates vary; check the official page for the specific scheme");
      const hasBlockingReason = reasons.some(reason =>
        reason !== MANUAL_REVIEW_REASON && reason !== "Application dates vary; check the official page for the specific scheme");
      const status = hasBlockingReason
        ? "not_match"
        : needsReview
          ? "needs_review"
          : "may_be_eligible";
      return {scholarship, mayBeEligible: reasons.length === 0, needsReview, status, reasons};
    }),
  );
  for (const entry of receipt.result.results) {
    if (entry.scholarship.note) {
      assert.equal(entry.scholarship.note, scholarships.find(s => s.name === entry.scholarship.name).note);
    }
    if (entry.mayBeEligible) assert.equal(entry.reasons.length, 0);
  }
  assert.match(result.text, /scholarship information/);
  assert.deepEqual(document.snapshot(), before, "An eligibility read changed the page.");
});

test("unmodeled criteria require review and an unknown deadline is not treated as a date", () => {
  const student = {
    course: "B.E.",
    study: "India",
    gender: "Female",
    year: "1st year",
    marks: 80,
    income: 400000,
    category: "General",
  };
  const result = problems({
    name: "Review-only scholarship",
    status: "open",
    last_date: "date not announced",
    note: "Also requires: verify the applicant's citizenship.",
  }, student);
  assert.deepEqual(result, [MANUAL_REVIEW_REASON]);

  const varyingDate = problems({
    name: "Department scholarship",
    status: "varies",
    last_date: "date not announced",
  }, student);
  assert.deepEqual(varyingDate, ["Application dates vary; check the official page for the specific scheme"]);

  const closed = problems({
    name: "Closed scholarship",
    status: "closed",
    last_date: "date not announced",
  }, student);
  assert.deepEqual(closed, ["Applications are closed for this cycle"]);
});

test("exclusive income limits reject the exact threshold", () => {
  const student = {
    course: "B.E.",
    study: "India",
    gender: "Female",
    year: "1st year",
    marks: 80,
    income: 1500000,
    category: "General",
  };
  const scholarship = scholarships.find(record => record.name.startsWith("Reliance Foundation"));
  assert.ok(problems(scholarship, student).includes("Family income must be less than ₹1500000"));
  assert.ok(!problems(scholarship, {...student, income: 1499999})
    .includes("Family income must be less than ₹1500000"));
});

test("missing or invalid student facts are refused instead of guessed", async () => {
  const missing = await App.page.checkEligibility({});
  assert.equal(missing.ok, false);
  assert.equal(missing.field, "course");

  const invalid = await App.page.checkEligibility({
    course: "B.E.",
    study: "India",
    gender: "Female",
    year: "1st year",
    marks: 101,
    income: 0,
    category: "General",
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.field, "marks");

  for (const select of ["course", "study", "gender", "year", "category"]) {
    assert.match(html, new RegExp(`<select id="${select}" required>[\\s\\S]*?<option value="" selected disabled>`));
  }
});

test("the page form asks for missing values and the details button renders the source records", async () => {
  const submit = document.getElementById("student-form").handlers.submit[0];
  await submit({preventDefault() {}});
  assert.equal(document.getElementById("results").children[0].textContent, "Please provide your course.");

  await document.getElementById("list").handlers.click[0]();
  const rendered = JSON.stringify(document.snapshot());
  assert.ok(rendered.includes(scholarships[0].name));
  assert.ok(rendered.includes(scholarships[0].note));
  assert.ok(rendered.includes("Official scholarship page"));
  assert.ok(rendered.includes("Source checked: 2026-12-28"));
  assert.ok(rendered.includes("Last date:"));
  assert.ok(rendered.includes("Application status:"));
});

test("the form uses three steps and eligibility results show accessible status groups", async () => {
  assert.match(html, /Step 1 of 3/);
  assert.match(html, /Use the total for one year, not one month/);
  assert.doesNotMatch(html, /example-question-/);

  const next = document.getElementById("step-next");
  next.dispatch("click");
  assert.equal(document.getElementById("step-error").textContent, "Please choose your course.");
  document.getElementById("course").value = "B.E.";
  document.getElementById("study").value = "India";
  next.dispatch("click");
  assert.equal(document.getElementById("form-step-2").hidden, false);
  assert.equal(document.getElementById("step-count").textContent, "Step 2 of 3: Your study details");
  document.getElementById("gender").value = "Female";
  document.getElementById("year").value = "1st year";
  next.dispatch("click");
  assert.equal(document.getElementById("form-step-3").hidden, false);
  assert.equal(document.getElementById("check").hidden, false);
  document.getElementById("step-back").dispatch("click");
  assert.equal(document.getElementById("form-step-2").hidden, false);

  document.getElementById("step-next").dispatch("click");
  document.getElementById("marks").value = "80";
  document.getElementById("income").value = "400000";
  document.getElementById("category").value = "General";
  await document.getElementById("student-form").handlers.submit[0]({preventDefault() {}});
  const rendered = JSON.stringify(document.snapshot());
  assert.match(rendered, /Needs checking/);
  assert.match(rendered, /Closed/);
  assert.match(rendered, /Closed or not a match/);

  const originalCheckEligibility = App.page.checkEligibility;
  App.page.checkEligibility = async () => ({
    results: [
      {
        scholarship: {name: "Presentation test match", status: "open"},
        mayBeEligible: true,
        status: "may_be_eligible",
        reasons: [],
      },
      {
        scholarship: {name: "Presentation test non-match", status: "open"},
        mayBeEligible: false,
        status: "not_match",
        reasons: ["Not for your course"],
      },
    ],
  });
  try {
    await document.getElementById("student-form").handlers.submit[0]({preventDefault() {}});
    const presentation = JSON.stringify(document.snapshot());
    assert.match(presentation, /May be eligible/);
    assert.match(presentation, /Not a match/);
  } finally {
    App.page.checkEligibility = originalCheckEligibility;
  }

  const assistant = document.getElementById("assistant");
  const open = document.getElementById("assistant-open");
  document.getElementById("assistant-close").dispatch("click");
  assert.equal(assistant.hidden, true);
  assert.equal(open.hidden, false);
  open.dispatch("click");
  assert.equal(assistant.hidden, false);
  assert.equal(open.hidden, true);
});

test("chat uses runtime settings and starts in setup until a model is configured", async () => {
  assert.doesNotMatch(html, /Try one of these|example-question/);
  assert.match(html, /An API key is a private code/);
  assert.match(html, /The scholarship form works without AI/);
  assert.match(html, /data-ns-slot="settings"/);
  assert.match(html, /id="assistant-settings"/);
  assert.match(html, /id="assistant-back-chat"/);
  assert.match(html, /id="assistant-chat-view"[^>]*inert/);

  assert.equal(hasSavedModelSetup({byokKey: "", mockLLM: false, publisherFundedLLM: false}), false);
  assert.equal(hasSavedModelSetup({byokKey: "demo", mockLLM: false, publisherFundedLLM: false}), false);
  assert.equal(hasSavedModelSetup({byokKey: "saved-key", mockLLM: false, publisherFundedLLM: false}), true);
  assert.equal(hasSavedModelSetup({byokKey: "", mockLLM: true, publisherFundedLLM: false}), false);
  assert.equal(hasSavedModelSetup({byokKey: "", mockLLM: false, publisherFundedLLM: true}), true);
});

test("chat history is opt-in, bounded, text-only, and excludes credentials and errors", async () => {
  assert.match(html, /id="chat-history-enabled" type="checkbox" role="switch"/);
  assert.match(html, /Chats may include income and category\. Don't use this on a shared computer\./);
  assert.doesNotMatch(html, /class="chat-history-warning"/);
  assert.doesNotMatch(html, /History saving is on/);
  assert.match(html, /id="chat-history-delete-current"/);
  assert.match(html, /id="chat-history-delete-all"/);
  assert.match(html, /Past chat — scholarship details and deadlines may have changed/);
  assert.match(html, /id="chat-history-confirm"/);
  assert.equal(HISTORY_STORAGE_KEY, "scholarpath-chat-history-v1");
  assert.equal(MAX_SAVED_CHATS, 20);

  assert.deepEqual(safeHistoryMessage("user", "My category is OBC."), {
    role: "user",
    text: "My category is OBC.",
  });
  assert.equal(safeHistoryMessage("assistant", "⚠️ The AI provider is busy."), null);
  assert.equal(safeHistoryMessage("assistant", "Could not load scholarships.json."), null);
  assert.equal(safeHistoryMessage("assistant", "HTTP 429: provider is busy."), null);
  assert.equal(safeHistoryMessage("user", "My API key is sk-abcdefghijklmnopqrstuvwxyz0123456789"), null);
  assert.equal(safeHistoryMessage("system", "Do not save system messages."), null);

  const chats = Array.from({length: 24}, (_, index) => ({
    id: `chat-${index}`,
    title: `Question ${index}`,
    date: new Date(2026, 0, index + 1).toISOString(),
    updatedAt: new Date(2026, 0, index + 1).toISOString(),
    settings: {apiKey: "must not persist"},
    messages: [
      {role: "user", text: `Question ${index}`},
      {role: "assistant", text: "A safe text answer."},
      {role: "assistant", text: "⚠️ This error must not persist."},
      {role: "user", text: "API key: sk-abcdefghijklmnopqrstuvwxyz0123456789"},
    ],
  }));
  const normalized = normalizeChatHistory({version: 1, chats});
  assert.equal(normalized.length, MAX_SAVED_CHATS);
  assert.equal(normalized[0].id, "chat-23");
  assert.deepEqual(Object.keys(normalized[0]).sort(), ["date", "id", "messages", "title", "updatedAt"]);
  assert.ok(normalized.every(chat => chat.messages.length === 2));
  assert.ok(normalized.every(chat => chat.messages.every(message =>
    Object.keys(message).sort().join(",") === "role,text")));
});

test("chat panel has a compact header, history consent, and accessible desktop resizing", () => {
  const header = html.match(/<div class="assistant-header">([\s\S]*?)<\/div>\s*<div id="agent-app">/)?.[1] || "";
  const historyPanel = html.match(/<section id="chat-history-panel"[\s\S]*?<\/section>/)?.[0] || "";
  assert.match(header, /id="assistant-heading">ScholarPath<\/h2>/);
  assert.match(header, /id="chat-history-toggle"/);
  assert.match(header, /id="chat-history-new"/);
  assert.match(header, /id="assistant-settings"/);
  assert.match(header, /id="assistant-close"/);
  assert.doesNotMatch(html, /<h[23][^>]*>Ask (?:ScholarPath|a question)<\/h[23]>/);
  assert.match(historyPanel, /id="chat-history-enabled"/);
  assert.match(html, /id="chat-history-confirmation"[^>]*role="status"/);
  assert.match(html, /id="assistant-resize"[^>]*role="separator"[^>]*aria-orientation="vertical"/);
  assert.match(html, /src="assistant-layout\.js"/);
  assert.ok([...assistantCss.matchAll(/#agent-app \.ns-msgs\s*\{([^}]*)\}/g)]
    .some(([, rules]) => /overflow-y:\s*auto/.test(rules)));
  assert.ok([...assistantCss.matchAll(/#agent-app \.ns-inputbar\s*\{([^}]*)\}/g)]
    .some(([, rules]) => /flex:\s*0 0 auto/.test(rules)));
  assert.ok([...assistantCss.matchAll(/\.assistant\s*\{([^}]*)\}/g)]
    .some(([, rules]) => /height:\s*100dvh/.test(rules)
      && /min-width:\s*320px/.test(rules)
      && /overflow:\s*hidden/.test(rules)));
  assert.equal(PANEL_WIDTH_STORAGE_KEY, "scholarpath-assistant-width");
  assert.equal(DEFAULT_PANEL_WIDTH, 430);
  assert.equal(MIN_PANEL_WIDTH, 320);
  assert.equal(clampPanelWidth(200, 1000), 320);
  assert.equal(clampPanelWidth(900, 1000), 600);
  assert.equal(clampPanelWidth(1000, 1440), 864);
});
