import { App } from "./scholarship-page.js";

const studentFields = {
  course: {
    type: "string",
    enum: ["B.E.", "B.Tech", "diploma", "degree", "masters"],
    description: "The course the student selected.",
  },
  study: {
    type: "string",
    enum: ["India", "Abroad"],
    description: "Where the student will study.",
  },
  gender: {
    type: "string",
    enum: ["Female", "Male", "Other"],
    description: "The student's gender, as supplied by the student.",
  },
  year: {
    type: "string",
    enum: ["1st year", "2nd year (lateral entry)", "Other year"],
    description: "The student's year of study.",
  },
  marks: {
    type: "number",
    minimum: 0,
    maximum: 100,
    description: "The student's last exam marks as a percentage.",
  },
  income: {
    type: "number",
    minimum: 0,
    description: "The student's family income per year in rupees.",
  },
  category: {
    type: "string",
    enum: ["General", "OBC", "SC", "ST"],
    description: "The student's category, as supplied by the student.",
  },
};

export function registerActions(actions) {
  actions.register({
    name: "check_eligibility",
    description: "Check every listed scholarship after the student has supplied all seven required details. Pass those details exactly as given; do not infer missing values. The site's problems() function decides matches. Returns each scholarship, its result status, whether the student may be eligible, manual-review flag, reasons, and note. Read results only; this does not apply.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: studentFields,
      required: ["course", "study", "gender", "year", "marks", "income", "category"],
      additionalProperties: false,
    },
    execute: args => App.page.checkEligibility(args),
  });

  actions.register({
    name: "list_scholarships",
    description: "List the full scholarship records, including study location, criteria, dates/status, documents when listed, award type or summary, source links, and exact notes such as 'Also requires:'. Call before answering general questions about studying abroad or preparing scholarship documents; use records with study='Abroad' for abroad questions. Missing fields are not confirmed. Read only; it does not verify eligibility or apply for an award.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    execute: async () => ({scholarships: await App.page.getScholarships()}),
  });
}
