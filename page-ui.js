const STEP_DETAILS = [
  {
    fields: ["course", "study"],
    title: "Your course and study place",
    message: {
      course: "Please choose your course.",
      study: "Please choose where you will study.",
    },
  },
  {
    fields: ["gender", "year"],
    title: "Your study details",
    message: {
      gender: "Please choose an answer for gender.",
      year: "Please choose your year of study.",
    },
  },
];
const FORM_STEP_BY_FIELD = {
  course: 0,
  study: 0,
  gender: 1,
  year: 1,
  marks: 2,
  income: 2,
  category: 2,
};
const STEP_TITLES = [
  "Your course and study place",
  "Your study details",
  "Your marks and income",
];

export function hasSavedModelSetup(engine) {
  return Boolean(engine.publisherFundedLLM
    || (!engine.mockLLM && engine.byokKey && engine.byokKey !== "demo"));
}

function showField(field) {
  const step = FORM_STEP_BY_FIELD[field];
  if (step === undefined) return false;
  showStep(step, false);
  return true;
}

if (typeof window !== "undefined") {
  window.ScholarPathForm = {showField};
}

if (typeof document !== "undefined") {
  const form = document.getElementById("student-form");
  const stepCount = document.getElementById("step-count");
  const progress = document.getElementById("step-progress");
  const backButton = document.getElementById("step-back");
  const nextButton = document.getElementById("step-next");
  const checkButton = document.getElementById("check");
  const errorMessage = document.getElementById("step-error");
  const steps = [
    document.getElementById("form-step-1"),
    document.getElementById("form-step-2"),
    document.getElementById("form-step-3"),
  ];
  let currentStep = 0;

  function showStep(index, moveFocus) {
    currentStep = index;
    for (let step = 0; step < steps.length; step += 1) {
      steps[step].hidden = step !== currentStep;
    }
    stepCount.textContent = `Step ${currentStep + 1} of 3: ${STEP_TITLES[currentStep]}`;
    progress.value = currentStep + 1;
    backButton.hidden = currentStep === 0;
    nextButton.hidden = currentStep === steps.length - 1;
    checkButton.hidden = currentStep !== steps.length - 1;
    errorMessage.textContent = "";

    if (moveFocus) {
      const firstField = STEP_DETAILS[currentStep]?.fields[0] || "marks";
      document.getElementById(firstField).focus();
    }
  }

  nextButton.addEventListener("click", () => {
    const step = STEP_DETAILS[currentStep];
    if (step) {
      const missingField = step.fields.find(field => !document.getElementById(field).value.trim());
      if (missingField) {
        errorMessage.textContent = step.message[missingField];
        document.getElementById(missingField).focus();
        return;
      }
    }
    showStep(Math.min(currentStep + 1, steps.length - 1), true);
  });

  backButton.addEventListener("click", () => {
    showStep(Math.max(currentStep - 1, 0), true);
  });

  form.addEventListener("submit", () => {
    errorMessage.textContent = "";
  });

  showStep(0, false);

  const assistant = document.getElementById("assistant");
  const openButton = document.getElementById("assistant-open");
  const closeButton = document.getElementById("assistant-close");
  const viewResultsButton = document.getElementById("assistant-view-results");
  const historyButton = document.getElementById("chat-history-toggle");
  const newChatButton = document.getElementById("chat-history-new");
  const settingsButton = document.getElementById("assistant-settings");
  const backToChatButton = document.getElementById("assistant-back-chat");
  const setupView = document.getElementById("assistant-setup");
  const chatView = document.getElementById("assistant-chat-view");
  const pageHeader = document.getElementById("site-header");
  const pageContent = document.getElementById("main-content");
  const mediaQuery = typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(max-width: 880px)")
    : {matches: false};
  let isMobile = mediaQuery.matches;
  let chatIsOpen = !isMobile;
  let modelConfigured = false;

  function setView(view, moveFocus) {
    assistant.dataset.view = view;
    const setupVisible = view !== "chat";
    setupView.setAttribute("aria-hidden", String(!setupVisible));
    chatView.setAttribute("aria-hidden", String(setupVisible));
    chatView.inert = setupVisible;
    historyButton.hidden = view !== "chat";
    newChatButton.hidden = view !== "chat";
    settingsButton.hidden = view !== "chat";
    backToChatButton.hidden = !modelConfigured || view !== "settings";

    const settings = document.querySelector("#agent-app details.ns-settings");
    if (settings) settings.open = setupVisible;
    if (moveFocus) {
      if (view === "chat") {
        document.getElementById("ns-input")?.focus();
      } else {
        const key = document.getElementById("ns-key");
        const saveButton = document.getElementById("ns-apply");
        (key?.value ? saveButton : key)?.focus();
      }
    }
  }

  function configureModel(engine) {
    modelConfigured = hasSavedModelSetup(engine);
    setView(modelConfigured ? "chat" : "setup", false);
    if (!modelConfigured) {
      const settings = document.querySelector("#agent-app details.ns-settings");
      if (settings) settings.open = true;
    }
    return modelConfigured;
  }

  function showSettings() {
    setView(modelConfigured ? "settings" : "setup", true);
  }

  if (typeof window !== "undefined") {
    window.ScholarPathChat = {configureModel, showSettings};
  }

  function setChatOpen(open, moveFocus) {
    chatIsOpen = open;
    assistant.hidden = !open;
    assistant.setAttribute("data-open", String(open));
    assistant.setAttribute("aria-hidden", String(!open));
    assistant.setAttribute("role", isMobile && open ? "dialog" : "complementary");
    assistant.setAttribute("aria-modal", String(isMobile && open));
    openButton.hidden = open;
    openButton.setAttribute("aria-expanded", String(open));
    document.body.style.paddingRight = !isMobile && open ? "var(--panel-width)" : "0";
    document.body.style.overflow = isMobile && open ? "hidden" : "";
    pageHeader.inert = isMobile && open;
    pageContent.inert = isMobile && open;

    if (moveFocus) {
      if (open) {
        closeButton.focus();
      } else {
        openButton.focus();
      }
    }
  }

  openButton.addEventListener("click", () => setChatOpen(true, true));
  closeButton.addEventListener("click", () => setChatOpen(false, true));
  viewResultsButton.addEventListener("click", () => {
    setChatOpen(false, false);
    const resultsHeading = document.getElementById("results-heading");
    resultsHeading.scrollIntoView?.({behavior: "smooth", block: "start"});
    resultsHeading.focus({preventScroll: true});
  });
  settingsButton.addEventListener("click", showSettings);
  backToChatButton.addEventListener("click", () => setView("chat", true));

  document.addEventListener("keydown", event => {
    if (!chatIsOpen) return;
    if (event.key === "Escape") {
      setChatOpen(false, true);
      return;
    }
    if (!isMobile || event.key !== "Tab") return;

    const focusable = [...assistant.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])',
    )].filter(element =>
      !element.hidden
      && element.getAttribute("aria-hidden") !== "true"
      && !element.closest("[hidden], [inert], [aria-hidden='true']")
      && element.getClientRects().length > 0);
    if (!focusable.length) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("resize", () => {
      const nextMobile = typeof window.matchMedia === "function"
        ? window.matchMedia("(max-width: 880px)").matches
        : isMobile;
      if (nextMobile !== isMobile) {
        isMobile = nextMobile;
        setChatOpen(!isMobile, false);
      }
    });
  }

  if (typeof MutationObserver !== "undefined") {
    const agentApp = document.getElementById("agent-app");
    const settingsObserver = new MutationObserver(() => {
      const settings = agentApp.querySelector("details.ns-settings");
      if (settings) {
        settings.open = !modelConfigured;
        settingsObserver.disconnect();
      }
    });
    settingsObserver.observe(agentApp, {childList: true, subtree: true});

    const attachErrorObserver = () => {
      const messages = document.getElementById("ns-msgs");
      if (!messages) return false;
      const errorObserver = new MutationObserver(records => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (!(node instanceof Element) || !node.matches(".ns-msg.bot")) continue;
            if (!node.textContent.startsWith("⚠️") || node.querySelector(".ns-error-settings")) continue;
            node.classList.add("ns-page-error");
            const button = document.createElement("button");
            button.className = "ns-error-settings";
            button.type = "button";
            button.textContent = "AI settings";
            button.addEventListener("click", showSettings);
            node.append(button);
          }
        }
      });
      errorObserver.observe(messages, {childList: true});
      return true;
    };
    if (!attachErrorObserver()) {
      const chatObserver = new MutationObserver(() => {
        if (attachErrorObserver()) chatObserver.disconnect();
      });
      chatObserver.observe(agentApp, {childList: true, subtree: true});
    }
  }

  setChatOpen(chatIsOpen, false);
}
