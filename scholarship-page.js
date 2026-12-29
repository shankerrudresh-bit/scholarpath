const COURSES = ["B.E.", "B.Tech", "diploma", "degree", "masters"];
const STUDY_LOCATIONS = ["India", "Abroad"];
const GENDERS = ["Female", "Male", "Other"];
const YEARS = ["1st year", "2nd year (lateral entry)", "Other year"];
const CATEGORIES = ["General", "OBC", "SC", "ST"];
const STUDENT_FIELDS = ["course", "study", "gender", "year", "marks", "income", "category"];
const MANUAL_REVIEW_REASON = "Additional eligibility criteria need manual checking; see the scholarship note.";
const DATE_VARIANCE_REASON = "Application dates vary; check the official page for the specific scheme";
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
let incomeNeedsConfirmation = false;

export function problems(s, student) {
  const list = [];
  const today = new Date().toISOString().slice(0, 10);
  if (s.status === "closed") {
    list.push(s.last_date && DATE_PATTERN.test(s.last_date)
      ? "Applications closed on " + s.last_date
      : "Applications are closed for this cycle");
  } else if (s.status === "varies") {
    list.push(DATE_VARIANCE_REASON);
  } else if (typeof s.last_date === "string" && DATE_PATTERN.test(s.last_date) && s.last_date < today) {
    list.push("Applications closed on " + s.last_date);
  }
  if (s.study && s.study !== student.study) list.push("Only for study " + (s.study === "India" ? "in India" : "abroad"));
  if (s.girls_only && student.gender !== "Female") list.push("Only for girl students");
  if (s.first_year_only && student.year === "Other year") list.push("Only for 1st year or lateral entry");
  if (Array.isArray(s.courses) && !s.courses.includes(student.course)) list.push("Not for your course");
  if (student.marks < s.min_marks) list.push(`Needs at least ${s.min_marks}% marks`);
  if (s.max_income !== undefined && student.income > s.max_income) {
    list.push(`Family income must be ₹${s.max_income} or less`);
  }
  if (s.max_income_exclusive !== undefined && student.income >= s.max_income_exclusive) {
    list.push(`Family income must be less than ₹${s.max_income_exclusive}`);
  }
  if (Array.isArray(s.categories) && s.categories.length && !s.categories.includes(student.category)) {
    list.push("Only for " + s.categories.join(", "));
  }
  if (typeof s.note === "string" && s.note.startsWith("Also requires:")) {
    list.push(MANUAL_REVIEW_REASON);
  }
  return list;
}

function validateStudentField(field, value) {
  if (field === "course" && !COURSES.includes(value)) return {ok: false, reason: "Choose a listed course.", field};
  if (field === "study" && !STUDY_LOCATIONS.includes(value)) return {ok: false, reason: "Choose India or Abroad.", field};
  if (field === "gender" && !GENDERS.includes(value)) return {ok: false, reason: "Choose a listed gender.", field};
  if (field === "year" && !YEARS.includes(value)) return {ok: false, reason: "Choose a listed year.", field};
  if (field === "category" && !CATEGORIES.includes(value)) return {ok: false, reason: "Choose a listed category.", field};
  if (field === "marks" && (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100)) {
    return {ok: false, reason: "Marks must be a number from 0 to 100.", field};
  }
  if (field === "income" && (typeof value !== "number" || !Number.isFinite(value) || value < 0)) {
    return {ok: false, reason: "Family income must be a non-negative number.", field};
  }
  return null;
}

function missingStudentFields(student) {
  return STUDENT_FIELDS.filter(field => student[field] === undefined
    || student[field] === null
    || student[field] === "");
}

function validateStudent(student) {
  if (!student || typeof student !== "object" || Array.isArray(student)) {
    return {ok: false, reason: "Please provide all seven student details."};
  }
  const missing = missingStudentFields(student);
  if (missing.length) {
    const field = missing[0];
    return {ok: false, reason: `Please provide your ${field}.`, field, missing};
  }
  for (const field of STUDENT_FIELDS) {
    const invalid = validateStudentField(field, student[field]);
    if (invalid) return invalid;
  }
  return null;
}

export const App = {
  page: {
    readStudent() {
      return readStudent();
    },

    fillStudentDetails(input) {
      if (!input || typeof input !== "object" || Array.isArray(input)) {
        return {ok: false, reason: "Provide student details as named fields."};
      }
      const allowed = new Set([...STUDENT_FIELDS, "income_period", "confirm_income"]);
      const unknown = Object.keys(input).find(field => !allowed.has(field));
      if (unknown) return {ok: false, reason: `Unknown student detail: ${unknown}.`, field: unknown};
      if (input.confirm_income !== undefined && typeof input.confirm_income !== "boolean") {
        return {ok: false, reason: "Income confirmation must be true or false.", field: "confirm_income"};
      }
      if (input.income_period !== undefined && !["monthly", "yearly"].includes(input.income_period)) {
        return {ok: false, reason: "Income period must be monthly or yearly.", field: "income_period"};
      }
      if (input.income_period !== undefined && input.income === undefined) {
        return {ok: false, reason: "Provide an income amount with its period.", field: "income"};
      }
      if (input.income !== undefined && input.income_period === undefined) {
        return {ok: false, reason: "Say whether the family income is monthly or yearly.", field: "income_period"};
      }
      if (input.confirm_income === true && input.income_period === "monthly") {
        return {ok: false, reason: "Show the yearly amount and ask the student to confirm it before recording confirmation.", field: "confirm_income"};
      }
      if (input.confirm_income === true && !incomeNeedsConfirmation) {
        return {ok: false, reason: "There is no converted monthly income awaiting confirmation.", field: "confirm_income"};
      }

      const values = {};
      for (const field of STUDENT_FIELDS) {
        if (!Object.hasOwn(input, field)) continue;
        const value = field === "income" && input.income_period === "monthly"
          ? input.income * 12
          : input[field];
        const invalid = validateStudentField(field, value);
        if (invalid) return invalid;
        values[field] = value;
      }

      const changed = [];
      for (const [field, value] of Object.entries(values)) {
        const control = document.getElementById(field);
        const nextValue = String(value);
        if (control.value !== nextValue) changed.push(field);
        control.value = nextValue;
      }
      if (changed.length) {
        document.getElementById("results").replaceChildren();
        const visibleField = changed[changed.length - 1];
        if (typeof window !== "undefined") window.ScholarPathForm?.showField(visibleField);
        document.getElementById("form-heading").scrollIntoView?.({behavior: "smooth", block: "start"});
      }

      let incomeConversion;
      if (input.income_period === "monthly") {
        incomeNeedsConfirmation = true;
        incomeConversion = {
          monthly_income: input.income,
          annual_income: values.income,
          confirmation_required: true,
        };
      } else if (Object.hasOwn(input, "income")) {
        incomeNeedsConfirmation = false;
      }
      if (input.confirm_income === true) incomeNeedsConfirmation = false;

      return {
        ok: true,
        updated: changed,
        missing: missingStudentFields(readStudent()),
        income_confirmation_required: incomeNeedsConfirmation,
        ...(incomeConversion ? {income_conversion: incomeConversion} : {}),
      };
    },

    async getScholarships() {
      const response = await fetch(new URL("scholarships.json", import.meta.url));
      if (!response.ok) {
        throw new Error(`Could not load scholarships.json (HTTP ${response.status}).`);
      }
      const scholarships = await response.json();
      if (!Array.isArray(scholarships)) {
        throw new Error("scholarships.json must contain a list of scholarships.");
      }
      return scholarships;
    },

    async checkEligibility(student = readStudent()) {
      if (incomeNeedsConfirmation) {
        return {
          ok: false,
          reason: "Please confirm the yearly family income shown in About you before checking eligibility.",
          field: "income",
          income_confirmation_required: true,
        };
      }
      const missing = missingStudentFields(student);
      if (missing.length) {
        const field = missing[0];
        return {ok: false, reason: `Please provide your ${field}.`, field, missing};
      }
      const invalid = validateStudent(student);
      if (invalid) return invalid;

      const scholarships = await App.page.getScholarships();
      const results = scholarships.map(scholarship => {
          const issues = problems(scholarship, student);
          const needsReview = issues.some(reason =>
            reason === MANUAL_REVIEW_REASON || reason === DATE_VARIANCE_REASON);
          const hasBlockingReason = issues.some(reason =>
            reason !== MANUAL_REVIEW_REASON && reason !== DATE_VARIANCE_REASON);
          const status = hasBlockingReason
            ? "not_match"
            : needsReview
              ? "needs_review"
              : "may_be_eligible";
          return {
            scholarship,
            mayBeEligible: issues.length === 0,
            needsReview,
            status,
            reasons: issues,
          };
        });
      return {
        results,
        counts: countEligibilityResults(results),
        highlights: highlightEligibilityResults(results),
      };
    },

    async checkCurrentEligibility() {
      const outcome = await App.page.checkEligibility(readStudent());
      if (outcome.ok === false) return outcome;
      renderScholarships(outcome.results, document.getElementById("results"));
      document.getElementById("results-heading").scrollIntoView?.({behavior: "smooth", block: "start"});
      return outcome;
    },
  },
};

function add(parent, tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.append(element);
  return element;
}

function renderDetails(scholarship, card) {
  if (scholarship.study) add(card, "p", "Study: " + scholarship.study);
  if (scholarship.courses) add(card, "p", "Courses: " + scholarship.courses.join(", "));
  if (scholarship.min_marks !== undefined) add(card, "p", "Minimum marks: " + scholarship.min_marks + "%");
  if (scholarship.max_income !== undefined) {
    add(card, "p", "Maximum annual family income: ₹" + scholarship.max_income + " or less");
  }
  if (scholarship.max_income_exclusive !== undefined) {
    add(card, "p", "Annual family income must be less than ₹" + scholarship.max_income_exclusive);
  }
  if (scholarship.categories) {
    add(card, "p", scholarship.categories.length
      ? "Categories: " + scholarship.categories.join(", ")
      : "Category: no restriction listed");
  }
  if (scholarship.girls_only) add(card, "p", "For girl students");
  if (scholarship.first_year_only) add(card, "p", "For 1st year or lateral entry");
  if (scholarship.status) add(card, "p", "Application status: " + scholarship.status);
  if (scholarship.last_date) add(card, "p", "Last date: " + scholarship.last_date);
  if (scholarship.award_type) add(card, "p", "Award type: " + scholarship.award_type);
  if (scholarship.award_summary) add(card, "p", "Award amount: " + scholarship.award_summary);
  if (scholarship.documents) add(card, "p", "Documents: " + scholarship.documents.join(", "));
  if (scholarship.note) add(card, "p", scholarship.note);
  if (scholarship.official_link) {
    const link = add(card, "a", "Official scholarship page");
    link.href = scholarship.official_link;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }
  if (scholarship.source_pages) {
    for (const source of scholarship.source_pages) {
      const link = add(card, "a", source.title);
      link.href = source.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
  }
  if (scholarship.checked_date) add(card, "p", "Source checked: " + scholarship.checked_date);
}

function resultPresentation(record, eligibilityResult) {
  const scholarship = record.scholarship || record;
  if (eligibilityResult) {
    if (record.mayBeEligible) {
      return {label: "May be eligible", className: "status-maybe", icon: "✓", priority: 0};
    }
    const closed = scholarship.status === "closed"
      || record.reasons?.some(reason => reason.startsWith("Applications closed") || reason.startsWith("Applications are closed"));
    if (closed) {
      return {label: "Closed", className: "status-closed", icon: "■", priority: 2};
    }
    if (record.status === "needs_review") {
      return {label: "Needs checking", className: "status-review", icon: "?", priority: 1};
    }
    return {label: "Not a match", className: "status-no-match", icon: "×", priority: 3};
  }

  if (scholarship.status === "closed") {
    return {label: "Closed", className: "status-closed", icon: "■", priority: 2};
  }
  if (scholarship.status === "open") {
    return {label: "Open", className: "status-listed", icon: "•", priority: 0};
  }
  if (scholarship.status === "varies") {
    return {label: "Dates vary", className: "status-listed", icon: "↔", priority: 1};
  }
  return {label: "Status not listed", className: "status-listed", icon: "?", priority: 1};
}

function countEligibilityResults(results) {
  const counts = {may_be_eligible: 0, needs_checking: 0, closed: 0, not_a_match: 0};
  for (const record of results) {
    const presentation = resultPresentation(record, true);
    if (presentation.label === "May be eligible") counts.may_be_eligible += 1;
    else if (presentation.label === "Needs checking") counts.needs_checking += 1;
    else if (presentation.label === "Closed") counts.closed += 1;
    else counts.not_a_match += 1;
  }
  return counts;
}

function highlightEligibilityResults(results) {
  return results
    .map(record => ({
      record,
      presentation: resultPresentation(record, true),
    }))
    .sort((left, right) => left.presentation.priority - right.presentation.priority)
    .slice(0, 3)
    .map(({record, presentation}) => ({
      name: record.scholarship.name,
      status: presentation.label,
      note: record.scholarship.note || "",
      reasons: record.reasons,
    }));
}

function renderScholarshipCard(record, eligibilityResult) {
  const scholarship = record.scholarship || record;
  const presentation = resultPresentation(record, eligibilityResult);
  const card = document.createElement("article");
  card.className = `scholarship-card ${presentation.className}`;
  const badge = add(card, "p", "");
  badge.className = "status-badge";
  const icon = add(badge, "span", presentation.icon);
  icon.className = "status-icon";
  icon.setAttribute("aria-hidden", "true");
  const label = add(badge, "span", presentation.label);
  label.className = "status-label";
  add(card, "h3", scholarship.name);

  if (eligibilityResult) {
    if (presentation.className === "status-maybe") {
      add(card, "p", "You may be eligible under the listed criteria. This is not an award decision.");
    } else if (presentation.className === "status-review") {
      add(card, "p", "The checker cannot confirm every rule. Check the note and official page.");
    } else if (presentation.className === "status-closed") {
      add(card, "p", "This scholarship is marked closed.");
    } else {
      add(card, "p", "The checker found a reason this scholarship does not match.");
    }
    if (record.reasons?.length) {
      add(card, "p", "Why: " + record.reasons.join(". "));
    }
  }
  renderDetails(scholarship, card);
  return {card, priority: presentation.priority};
}

function renderScholarships(records, results) {
  results.replaceChildren();
  const eligibilityResult = records.some(record => typeof record.mayBeEligible === "boolean");
  const rendered = records
    .map(record => ({record, ...renderScholarshipCard(record, eligibilityResult)}))
    .sort((left, right) => left.priority - right.priority);

  if (!eligibilityResult) {
    for (const result of rendered) results.append(result.card);
    return;
  }

  const useful = rendered.filter(result => result.priority < 2);
  const other = rendered.filter(result => result.priority >= 2);
  for (const result of useful) results.append(result.card);

  if (other.length) {
    const disclosure = add(results, "details", "");
    disclosure.className = "other-results";
    add(disclosure, "summary", `Closed or not a match (${other.length})`);
    const list = document.createElement("div");
    list.className = "other-results-list";
    for (const result of other) list.append(result.card);
    disclosure.append(list);
  }
}

function readStudent() {
  const byId = id => document.getElementById(id);
  return {
    course: byId("course").value,
    study: byId("study").value,
    gender: byId("gender").value,
    year: byId("year").value,
    marks: byId("marks").value === "" ? "" : Number(byId("marks").value),
    income: byId("income").value === "" ? "" : Number(byId("income").value),
    category: byId("category").value,
  };
}

function showError(error) {
  console.error("ScholarPath action failed", error);
  const results = document.getElementById("results");
  results.replaceChildren();
  add(results, "p", error.message || "The request could not be completed.");
}

if (typeof document !== "undefined") {
  const form = document.getElementById("student-form");
  const results = document.getElementById("results");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    try {
      const outcome = await App.page.checkCurrentEligibility();
      if (outcome.ok === false) {
        results.replaceChildren();
        add(results, "p", outcome.reason);
        return;
      }
    } catch (error) {
      showError(error);
    }
  });
  for (const field of STUDENT_FIELDS) {
    const control = document.getElementById(field);
    const clearPreviousResults = () => results.replaceChildren();
    control.addEventListener("input", clearPreviousResults);
    control.addEventListener("change", clearPreviousResults);
  }
  document.getElementById("list").addEventListener("click", async () => {
    try {
      renderScholarships(await App.page.getScholarships(), results);
    } catch (error) {
      showError(error);
    }
  });
}
