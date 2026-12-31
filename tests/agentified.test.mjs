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
const DOCUMENTS_GUIDE_URL = "https://tourmaline-flan-9bdc7e.netlify.app/documents_guide";
const DOCUMENTS_GUIDE_REQUEST = "General document tips only: keep scans, check names and expiry dates, confirm on official pages. No personal or scholarship details.";
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const assistantCss = await readFile(new URL("../assistant.css", import.meta.url), "utf8");
const siteJs = await readFile(new URL("../site.js", import.meta.url), "utf8");
globalThis.document = StubDocument.fromHtml(html, `${BASE}/`);
globalThis.fetch = async () => ({
  ok: true,
  status: 200,
  json: async () => JSON.parse(await readFile(new URL("../scholarships.json", import.meta.url), "utf8")),
});

const {registerActions} = await import("../site-actions.js");
const {App, problems} = await import("../scholarship-page.js");
const {DOCUMENTS_GUIDE_REQUEST: SAFE_PEER_REQUEST, isAllowedPeerRequest} = await import("../peer-consent.js");
assert.equal(SAFE_PEER_REQUEST, DOCUMENTS_GUIDE_REQUEST);
const {hasSavedModelSetup} = await import("../page-ui.js");
const {clampPanelWidth, DEFAULT_PANEL_WIDTH, MIN_PANEL_WIDTH, PANEL_WIDTH_STORAGE_KEY} = await import("../assistant-layout.js");
const {
  HISTORY_STORAGE_KEY,
  MAX_SAVED_CHATS,
  normalizeChatHistory,
  safeHistoryMessage,
} = await import("../chat-history.js");
const scholarships = JSON.parse(await readFile(new URL("../scholarships.json", import.meta.url), "utf8"));
const completeStudent = {
  course: "B.E.",
  study: "India",
  gender: "Female",
  year: "1st year",
  marks: 80,
  income: 400000,
  category: "General",
};

function fillCompleteStudent(details = completeStudent) {
  return App.page.fillStudentDetails({...details, income_period: "yearly"});
}

function resetStudentForm() {
  fillCompleteStudent();
  for (const field of ELIGIBILITY_FIELDS) {
    document.getElementById(field).value = "";
  }
  document.getElementById("results").replaceChildren();
}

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

  static async runAction(name, args, prompt) {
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

test("document planner delegates preparation questions using only the scholarship read action", async () => {
  const loaded = await SiteTest.load();
  const registry = await SiteTest.registry();
  const entries = registry.catalog(SiteTest.scope());
  assert.deepEqual(entries.map(entry => entry.name).sort(), [
    "check_eligibility",
    "fill_student_details",
    "list_scholarships",
  ]);
  assert.equal(entries.find(entry => entry.name === "check_eligibility").effect, "write");
  assert.equal(entries.find(entry => entry.name === "fill_student_details").effect, "write");
  assert.equal(entries.find(entry => entry.name === "list_scholarships").effect, "read");
  assert.ok(entries.every(entry => entry.availability === "local-only"));

  const front = loaded.network.getAgentSpec(loaded.network.findFrontMan());
  const planner = loaded.network.getAgentSpec("document_planner");
  const grounding = loaded.config.commondefs.replacement_strings.grounding_rules;
  assert.ok(grounding.includes("never decide yourself"));
  assert.ok(grounding.includes("Repeat notes verbatim"));
  assert.ok(grounding.includes('"Also requires:" means'));
  assert.ok(grounding.includes("needs_review means manual checking, not a match"));
  assert.ok(grounding.includes("immediately fill only fields stated in the latest message"));
  assert.ok(grounding.includes("check_eligibility with {}"));
  assert.ok(grounding.includes("the live form"));
  assert.ok(grounding.includes("four counts"));
  assert.ok(grounding.includes("use document_planner"));
  assert.ok(front.instructions.includes("to document_planner"));
  assert.ok(front.instructions.toLowerCase().includes("it cannot see this chat."));
  assert.ok(front.instructions.includes("call documents_guide"));
  assert.ok(front.instructions.includes("only after the consent card is approved"));
  assert.ok(front.instructions.includes("also read website_list_scholarships for its page link"));
  assert.ok(planner.instructions.includes("Call website_list_scholarships"));
  assert.ok(planner.instructions.includes("do not guess, decide eligibility"));
  assert.deepEqual(planner.tools, ["website_list_scholarships"]);
  assert.deepEqual(loaded.manifest.allowed_peers, ["https://tourmaline-flan-9bdc7e.netlify.app"]);
  assert.equal(loaded.config.link_labels[DOCUMENTS_GUIDE_URL], "Documents Guide");
  const peerRules = loaded.config.commondefs.replacement_strings.partner_rules;
  const docsRules = loaded.config.commondefs.replacement_strings.documents_guide_rules;
  const fixedRequest = docsRules.match(/Send exactly: "([^"]+)"/)?.[1];
  assert.equal(fixedRequest, DOCUMENTS_GUIDE_REQUEST);
  assert.ok(fixedRequest.length < 140);
  assert.ok(docsRules.toLowerCase().includes("never forward the visitor's message or send income, category, gender, marks, api keys"));
  for (const privateFact of ["income", "category", "gender", "marks", "api key"]) {
    assert.ok(!fixedRequest.toLowerCase().includes(privateFact));
  }
  assert.ok(docsRules.includes("If declined or unavailable, continue with ScholarPath data"));
  assert.ok(peerRules.includes("the first 140 characters of your request"));
  assert.ok(siteJs.includes("booted.engine.onConsent = AssistantMount.consent"));
  assert.ok(siteJs.includes("isAllowedPeerRequest(info)"));
  assert.equal(isAllowedPeerRequest({
    peerOrigin: "tourmaline-flan-9bdc7e.netlify.app",
    peerLabel: "Documents Guide",
    requestText: DOCUMENTS_GUIDE_REQUEST,
  }), true);
  for (const privateFact of ["income ₹500000", "category OBC", "gender female", "marks 80", "API key secret"]) {
    assert.equal(isAllowedPeerRequest({
      peerOrigin: "tourmaline-flan-9bdc7e.netlify.app",
      peerLabel: "Documents Guide",
      requestText: `${DOCUMENTS_GUIDE_REQUEST} ${privateFact}`,
    }), false);
  }
  assert.equal(isAllowedPeerRequest({
    peerOrigin: "tourmaline-flan-9bdc7e.netlify.app",
    peerLabel: "Documents Guide",
    requestText: "A different request.",
  }), false);
  assert.deepEqual(
    loaded.config.tools.filter(tool => tool.function).map(agent => agent.name).sort(),
    ["document_planner", "scholarpath_assistant"],
  );
  const ctx = SiteTest.context(loaded, registry, new ScriptedModel([{text: "Done."}]));
  const frontTable = await buildToolTable(ctx, front, [], null);
  const plannerTable = await buildToolTable(ctx, planner, [], null);
  assert.deepEqual(
    [...frontTable.toolByName.keys()].filter(name => name.startsWith("website_")).sort(),
    ["website_check_eligibility", "website_fill_student_details", "website_list_scholarships"],
  );
  assert.ok(frontTable.toolByName.has("document_planner"));
  const peerTool = frontTable.toolByName.get("documents_guide");
  assert.equal(peerTool.kind, "remote");
  assert.equal(peerTool.url, DOCUMENTS_GUIDE_URL);
  assert.equal(peerTool.label, "Documents Guide");
  assert.deepEqual(
    [...plannerTable.toolByName.keys()].filter(name => name.startsWith("website_")),
    ["website_list_scholarships"],
  );
  const eligibility = entries.find(entry => entry.name === "check_eligibility");
  assert.equal(eligibility.effect, "write");
  assert.deepEqual(eligibility.inputSchema.required || [], []);
  assert.deepEqual(Object.keys(eligibility.inputSchema.properties), []);
  const fill = entries.find(entry => entry.name === "fill_student_details");
  assert.deepEqual(fill.inputSchema.required || [], []);
  assert.equal(fill.inputSchema.properties.income_period.enum.join(","), "monthly,yearly");
  assert.equal(fill.inputSchema.properties.confirm_income.type, "boolean");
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
  const {result, model} = await SiteTest.runAction("list_scholarships", {}, "List the scholarship details.");
  const receipt = model.toolResults(1)[0];
  assert.equal(receipt.status, "succeeded");
  assert.deepEqual(receipt.result.scholarships, scholarships);
  assert.equal(receipt.result.document_guide_url, "https://tourmaline-flan-9bdc7e.netlify.app/");
  const abroad = receipt.result.scholarships.filter(scholarship => scholarship.study === "Abroad");
  assert.equal(abroad.length, 3);
  assert.ok(abroad.every(scholarship => scholarship.note.startsWith("Also requires:")));
  assert.equal(abroad.find(scholarship => scholarship.name.startsWith("J. N. Tata")).award_type, "Loan scholarship");
  assert.ok(abroad.every(scholarship => scholarship.status && scholarship.last_date));
  assert.match(result.text, /scholarship information/);
  assert.deepEqual(document.snapshot(), before, "A read action changed the page.");
});

test("filling details is a visible partial write and invalid input changes nothing", async () => {
  fillCompleteStudent();
  document.getElementById("results").append(document.createElement("p"));

  const {result, model} = await SiteTest.runAction(
    "fill_student_details",
    {course: "B.Tech"},
    "Change my course to B.Tech.",
  );
  const receipt = model.toolResults(1)[0];
  assert.equal(receipt.status, "succeeded");
  assert.deepEqual(receipt.result.updated, ["course"]);
  assert.deepEqual(receipt.result.missing, []);
  assert.equal(document.getElementById("course").value, "B.Tech");
  assert.equal(document.getElementById("income").value, "400000");
  assert.equal(document.getElementById("results").children.length, 0);
  assert.match(result.text, /scholarship information/);

  const beforeInvalid = document.snapshot();
  const refusal = App.page.fillStudentDetails({course: "diploma", marks: 101});
  assert.equal(refusal.ok, false);
  assert.equal(refusal.field, "marks");
  assert.deepEqual(document.snapshot(), beforeInvalid);
});

test("monthly income is converted and eligibility waits for explicit confirmation", async () => {
  fillCompleteStudent();
  const converted = App.page.fillStudentDetails({income: 25000, income_period: "monthly"});
  assert.equal(converted.ok, true);
  assert.equal(document.getElementById("income").value, "300000");
  assert.deepEqual(converted.income_conversion, {
    monthly_income: 25000,
    annual_income: 300000,
    confirmation_required: true,
  });
  assert.equal(converted.income_confirmation_required, true);

  const blocked = await App.page.checkCurrentEligibility();
  assert.equal(blocked.ok, false);
  assert.equal(blocked.income_confirmation_required, true);

  const confirmed = App.page.fillStudentDetails({confirm_income: true});
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.income_confirmation_required, false);
  const checked = await App.page.checkCurrentEligibility();
  assert.ok(checked.results.length > 0);
  assert.deepEqual(
    Object.values(checked.counts).reduce((total, count) => total + count, 0),
    scholarships.length,
  );
});

test("eligibility checks the live form, renders results, and returns counts and highlights", async () => {
  fillCompleteStudent();
  const scrollCalls = [];
  document.getElementById("results-heading").scrollIntoView = options => scrollCalls.push(options);
  const {result, model} = await SiteTest.runAction("check_eligibility", {}, "Check the current form.");
  const receipt = model.toolResults(1)[0];
  assert.equal(receipt.status, "succeeded");
  assert.ok(receipt.result.results.some(entry => entry.status === "needs_review"));
  assert.equal(
    Object.values(receipt.result.counts).reduce((total, count) => total + count, 0),
    scholarships.length,
  );
  assert.ok(receipt.result.highlights.length <= 3);
  assert.ok(receipt.result.highlights.some(entry => entry.note.startsWith("Also requires:")));
  assert.match(JSON.stringify(document.snapshot()), /Scholarship results|May be eligible|Needs checking/);
  assert.deepEqual(scrollCalls, [{behavior: "smooth", block: "start"}]);
  assert.match(result.text, /scholarship information/);

  document.getElementById("study").value = "Abroad";
  document.getElementById("study").dispatch("change");
  const changed = await SiteTest.runAction("check_eligibility", {}, "Check my updated form.");
  const changedResults = changed.model.toolResults(1)[0].result.results;
  assert.ok(changedResults.some(entry =>
    entry.reasons.includes("Only for study in India")));
  assert.equal(document.getElementById("study").value, "Abroad");
});

test("the eligibility decision still matches the existing problems() rules", async () => {
  fillCompleteStudent();
  const student = {...completeStudent};
  const {model} = await SiteTest.runAction("check_eligibility", {}, "Check these student details.");
  const receipt = model.toolResults(1)[0];
  assert.equal(receipt.status, "succeeded");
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
  resetStudentForm();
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
  resetStudentForm();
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
  const resultScrolls = [];
  document.getElementById("results-heading").scrollIntoView = options => resultScrolls.push(options);
  document.getElementById("assistant-view-results").dispatch("click");
  assert.equal(assistant.hidden, true);
  assert.equal(open.hidden, false);
  assert.deepEqual(resultScrolls, [{behavior: "smooth", block: "start"}]);
  assert.equal(document.getElementById("results-heading").focused, true);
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
  const header = html.match(/<div class="assistant-header">([\s\S]*?)<\/div>/)?.[1] || "";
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
