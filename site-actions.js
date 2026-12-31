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
    description: "Check the current values in the visible About you form. Call with an empty object after required details are filled and any converted monthly income is confirmed. It rereads the form so hand edits are used, runs the site's problems() rules, replaces the Scholarship results cards, and scrolls to them. Returns the results and their counts. It does not apply for scholarships.",
    effect: "write",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    execute: () => App.page.checkCurrentEligibility(),
  });

  actions.register({
    name: "fill_student_details",
    description: "Fill only the student fields explicitly supplied by the student in About you. Any subset is allowed; leave unstated fields out. Returns updated field names, all fields still missing, and whether a converted monthly income needs confirmation. Pair income with income_period: monthly or yearly; monthly amounts are multiplied by 12 and filled as annual income. Set confirm_income=true only after the student explicitly confirms the returned annual amount. Invalid input changes nothing.",
    effect: "write",
    inputSchema: {
      type: "object",
      properties: {
        ...studentFields,
        income_period: {
          type: "string",
          enum: ["monthly", "yearly"],
          description: "Whether the supplied income amount is monthly or yearly, as explicitly stated by the student.",
        },
        confirm_income: {
          type: "boolean",
          description: "Set true only after the student explicitly confirms the annual amount returned for a monthly income.",
        },
      },
      additionalProperties: false,
    },
    execute: args => App.page.fillStudentDetails(args),
  });

  actions.register({
    name: "list_scholarships",
    description: "List the full scholarship records, including study location, criteria, dates/status, documents when listed, award type or summary, source links, and exact notes such as 'Also requires:'. Also returns the Documents Guide page link. Call before answering general questions about studying abroad or preparing scholarship documents; use records with study='Abroad' for abroad questions. Missing fields are not confirmed. Read only; it does not verify eligibility or apply for an award.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    execute: async () => ({
      scholarships: await App.page.getScholarships(),
      document_guide_url: "https://tourmaline-flan-9bdc7e.netlify.app/",
    }),
  });
}
