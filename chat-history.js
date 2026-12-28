export const HISTORY_STORAGE_KEY = "scholarpath-chat-history-v1";
export const MAX_SAVED_CHATS = 20;

const KEY_PATTERNS = [
  /\bsk-(?:or-v\d+-|proj-)?[A-Za-z0-9_-]{16,}/i,
  /\bgsk_[A-Za-z0-9_-]{16,}/i,
  /\bAIza[A-Za-z0-9_-]{25,}/i,
  /\bAQ\.[A-Za-z0-9_.-]{20,}/i,
  /\botk_v1_[A-Za-z0-9_-]{12,}/i,
  /\btk-[A-Za-z0-9_-]{24,}/i,
  /\b(?:api[\s_-]*key|secret[\s_-]*key|access[\s_-]*token|bearer)\s*(?:is|:|=)?\s*[A-Za-z0-9._~+/-]{16,}/i,
  /\b[a-f\d]{32,}\b/i,
];
const ERROR_PREFIX = /^(?:⚠️|error\b|request failed\b|failed to\b|networkerror\b|typeerror\b|referenceerror\b|could not (?:load|save|read|write|connect|send|fetch|access|delete)\b|unable to (?:load|save|read|write|connect|send|fetch|access|delete)\b|(?:HTTP|MCP error)\s*\d{3}\b|policy:)/i;

function containsCredential(text) {
  if (KEY_PATTERNS.some(pattern => pattern.test(text))) return true;
  const tokens = text.match(/[A-Za-z0-9_-]{36,}/g) || [];
  return tokens.some(token => {
    const kinds = [
      /[a-z]/.test(token),
      /[A-Z]/.test(token),
      /\d/.test(token),
      /[_-]/.test(token),
    ].filter(Boolean).length;
    return kinds >= 3 && new Set(token).size >= 16;
  });
}

export function safeHistoryMessage(role, text) {
  if ((role !== "user" && role !== "assistant") || typeof text !== "string") return null;
  const content = text.trim();
  if (!content || (role === "assistant" && ERROR_PREFIX.test(content)) || containsCredential(content)) return null;
  return {role, text: content};
}

export function normalizeChatHistory(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.chats)) {
    throw new Error("Saved chat history has an unsupported format.");
  }
  return value.chats
    .filter(chat => chat && typeof chat.id === "string" && typeof chat.date === "string" && Array.isArray(chat.messages))
    .map(chat => {
      const messages = chat.messages
        .map(message => safeHistoryMessage(message?.role, message?.text))
        .filter(Boolean);
      const proposedTitle = safeHistoryMessage("user", chat.title);
      return {
        id: chat.id,
        title: proposedTitle?.text.slice(0, 80) || "Saved chat",
        date: chat.date,
        updatedAt: typeof chat.updatedAt === "string" ? chat.updatedAt : chat.date,
        messages,
      };
    })
    .filter(chat => chat.messages.length > 0)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, MAX_SAVED_CHATS);
}

function makeId() {
  return globalThis.crypto?.randomUUID?.()
    || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function formatDate(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, {dateStyle: "medium", timeStyle: "short"}).format(date);
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  window.ScholarPathHistory = {
    connect: connectChatHistory,
  };
}

function connectChatHistory(engine) {
  const toggle = document.getElementById("chat-history-enabled");
  const historyToggle = document.getElementById("chat-history-toggle");
  const newChatButton = document.getElementById("chat-history-new");
  const deleteCurrentButton = document.getElementById("chat-history-delete-current");
  const deleteAllButton = document.getElementById("chat-history-delete-all");
  const panel = document.getElementById("chat-history-panel");
  const liveView = document.getElementById("chat-history-live");
  const listView = document.getElementById("chat-history-list-view");
  const transcriptView = document.getElementById("chat-history-transcript");
  const historyList = document.getElementById("chat-history-list");
  const emptyMessage = document.getElementById("chat-history-empty");
  const transcriptTitle = document.getElementById("chat-history-title");
  const transcriptDate = document.getElementById("chat-history-date");
  const transcriptMessages = document.getElementById("chat-history-messages");
  const historyConfirmation = document.getElementById("chat-history-confirmation");
  const historyConfirmationButton = document.getElementById("chat-history-confirmed");
  const backToHistoryButton = document.getElementById("chat-history-back");
  const backToCurrentButton = document.getElementById("chat-history-current");
  const status = document.getElementById("chat-history-status");
  const dialog = document.getElementById("chat-history-confirm");
  const dialogTitle = document.getElementById("chat-history-confirm-title");
  const dialogMessage = document.getElementById("chat-history-confirm-message");
  const dialogCancel = document.getElementById("chat-history-confirm-cancel");
  const dialogKeep = document.getElementById("chat-history-confirm-keep");
  const dialogDelete = document.getElementById("chat-history-confirm-delete");
  let historyEnabled = false;
  let activeChatId = null;
  let selectedChatId = null;
  let historyOpen = false;
  let lastKnownChats = [];
  let pendingSave = null;

  function setStatus(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function getStorage() {
    try {
      return window.localStorage;
    } catch {
      setStatus("This browser cannot access chat storage. The chat still works, but history is unavailable.");
      return null;
    }
  }

  function readChats() {
    const storage = getStorage();
    if (!storage) return null;
    try {
      const saved = storage.getItem(HISTORY_STORAGE_KEY);
      if (saved === null) {
        lastKnownChats = [];
        return [];
      }
      lastKnownChats = normalizeChatHistory(JSON.parse(saved));
      return lastKnownChats;
    } catch (error) {
      console.error("Could not read ScholarPath chat history", error);
      setStatus("Saved history could not be read. The chat still works; existing storage was left untouched.");
      return null;
    }
  }

  function writeChats(chats) {
    const storage = getStorage();
    if (!storage) return false;
    try {
      const normalized = normalizeChatHistory({version: 1, chats});
      storage.setItem(HISTORY_STORAGE_KEY, JSON.stringify({version: 1, chats: normalized}));
      lastKnownChats = normalized;
      setStatus("");
      return true;
    } catch (error) {
      console.error("Could not save ScholarPath chat history", error);
      setStatus("This browser could not save chat history. Chat still works; storage may be full or unavailable.");
      return false;
    }
  }

  function clearStoredChats() {
    const storage = getStorage();
    if (!storage) return false;
    try {
      storage.removeItem(HISTORY_STORAGE_KEY);
      lastKnownChats = [];
      return true;
    } catch (error) {
      console.error("Could not delete ScholarPath chat history", error);
      setStatus("This browser could not delete the saved history. Please check its storage settings and try again.");
      return false;
    }
  }

  function showNormalStatus() {
    const stored = readChats();
    if (!stored) return;
    setStatus("");
  }

  function visibleMessages() {
    const container = document.getElementById("ns-msgs");
    if (!container) return [];
    return [...container.querySelectorAll(".ns-msg.user, .ns-msg.bot")]
      .filter(node => !node.classList.contains("ns-turn-status")
        && !node.classList.contains("ns-consent")
        && !node.classList.contains("ns-linker")
        && !node.classList.contains("ns-page-error")
        && node.getAttribute("role") !== "status")
      .map(node => safeHistoryMessage(
        node.classList.contains("user") ? "user" : "assistant",
        node.textContent,
      ))
      .filter(Boolean);
  }

  function saveCurrentChat() {
    if (!historyEnabled) return false;
    const messages = visibleMessages();
    const firstUser = messages.find(message => message.role === "user");
    if (!firstUser) return false;

    const now = new Date().toISOString();
    const chats = readChats();
    if (!chats) return false;
    let current = chats.find(chat => chat.id === activeChatId);
    if (!current) {
      current = {
        id: makeId(),
        title: firstUser.text.slice(0, 80),
        date: now,
        updatedAt: now,
        messages: [],
      };
      activeChatId = current.id;
    }
    current.title = firstUser.text.slice(0, 80);
    current.updatedAt = now;
    current.messages = messages;
    const saved = writeChats([current, ...chats.filter(chat => chat.id !== current.id)].slice(0, MAX_SAVED_CHATS));
    updateDeleteButton();
    return saved;
  }

  function scheduleSave() {
    if (!historyEnabled) return;
    clearTimeout(pendingSave);
    pendingSave = setTimeout(() => {
      pendingSave = null;
      saveCurrentChat();
    }, 450);
  }

  function findChat(id) {
    return readChats()?.find(chat => chat.id === id) || null;
  }

  function activeTargetId() {
    return historyOpen ? selectedChatId : activeChatId;
  }

  function updateDeleteButton() {
    const target = activeTargetId();
    deleteCurrentButton.hidden = !target || !lastKnownChats.some(chat => chat.id === target);
  }

  function renderHistoryList() {
    const chats = readChats() || [];
    historyList.replaceChildren();
    emptyMessage.hidden = chats.length !== 0;
    for (const chat of chats) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      const title = document.createElement("span");
      const date = document.createElement("span");
      button.className = "chat-history-item";
      button.type = "button";
      title.className = "chat-history-item-title";
      title.textContent = chat.title;
      date.className = "chat-history-item-date";
      date.textContent = formatDate(chat.date);
      button.setAttribute("aria-label", `${chat.title}, ${date.textContent}`);
      button.append(title, date);
      button.addEventListener("click", () => openSavedChat(chat.id));
      item.append(button);
      historyList.append(item);
    }
    updateDeleteButton();
  }

  function showHistoryList() {
    listView.hidden = false;
    listView.inert = false;
    transcriptView.hidden = true;
    transcriptView.inert = true;
    renderHistoryList();
    (toggle || historyList.querySelector("button") || deleteAllButton).focus();
  }

  function openHistory() {
    if (pendingSave) {
      clearTimeout(pendingSave);
      pendingSave = null;
      saveCurrentChat();
    }
    historyOpen = true;
    selectedChatId = null;
    liveView.hidden = true;
    liveView.inert = true;
    panel.hidden = false;
    panel.inert = false;
    historyToggle.setAttribute("aria-expanded", "true");
    showHistoryList();
  }

  function closeHistory() {
    historyOpen = false;
    selectedChatId = null;
    panel.hidden = true;
    panel.inert = true;
    liveView.hidden = false;
    liveView.inert = false;
    historyToggle.setAttribute("aria-expanded", "false");
    updateDeleteButton();
    document.getElementById("ns-input")?.focus();
  }

  function openSavedChat(id) {
    const chat = findChat(id);
    if (!chat) {
      setStatus("That saved chat is no longer available.");
      renderHistoryList();
      return;
    }
    selectedChatId = id;
    historyOpen = true;
    listView.hidden = true;
    listView.inert = true;
    transcriptView.hidden = false;
    transcriptView.inert = false;
    transcriptTitle.textContent = chat.title;
    transcriptDate.textContent = formatDate(chat.date);
    transcriptMessages.replaceChildren();
    for (const message of chat.messages) {
      const card = document.createElement("article");
      const speaker = document.createElement("h5");
      const text = document.createElement("p");
      card.className = "chat-history-message";
      speaker.textContent = message.role === "user" ? "You" : "ScholarPath";
      text.textContent = message.text;
      card.append(speaker, text);
      transcriptMessages.append(card);
    }
    updateDeleteButton();
    backToHistoryButton.focus();
  }

  function resetCurrentChat() {
    if (pendingSave) {
      clearTimeout(pendingSave);
      pendingSave = null;
    }
    activeChatId = null;
    selectedChatId = null;
    historyOpen = false;
    panel.hidden = true;
    panel.inert = true;
    liveView.hidden = false;
    liveView.inert = false;
    historyToggle.setAttribute("aria-expanded", "false");
    const runtimeNewChat = document.getElementById("ns-newchat");
    if (runtimeNewChat) runtimeNewChat.click();
    else engine.resetHistory();
    updateDeleteButton();
    document.getElementById("ns-input")?.focus();
  }

  function confirmAction({title, message, deleteLabel, keepLabel, cancelLabel}) {
    if (typeof dialog.showModal !== "function") {
      setStatus("This browser cannot show a delete confirmation. Nothing was deleted.");
      return Promise.resolve("cancel");
    }
    dialogTitle.textContent = title;
    dialogMessage.textContent = message;
    dialogDelete.textContent = deleteLabel;
    dialogKeep.hidden = !keepLabel;
    dialogKeep.textContent = keepLabel || "";
    dialogCancel.textContent = cancelLabel;
    dialog.returnValue = "cancel";
    const result = new Promise(resolve => {
      dialog.addEventListener("close", () => resolve(dialog.returnValue || "cancel"), {once: true});
    });
    dialog.showModal();
    return result;
  }

  async function handleHistoryToggle() {
    if (toggle.checked) {
      historyEnabled = true;
      if (!readChats()) return;
      historyConfirmation.hidden = false;
      const hasUserMessage = visibleMessages().some(message => message.role === "user");
      if (hasUserMessage) {
        saveCurrentChat();
      } else {
        setStatus("");
      }
      updateDeleteButton();
      return;
    }
    historyConfirmation.hidden = true;
    if (pendingSave) {
      clearTimeout(pendingSave);
      pendingSave = null;
      saveCurrentChat();
    }
    const chats = readChats();
    if (!chats?.length) {
      historyEnabled = false;
      activeChatId = null;
      showNormalStatus();
      updateDeleteButton();
      return;
    }
    const answer = await confirmAction({
      title: "Turn off chat history?",
      message: "You can keep the chats already saved, or delete them from this device too.",
      deleteLabel: "Turn off and delete saved chats",
      keepLabel: "Turn off, keep saved chats",
      cancelLabel: "Keep saving",
    });
    if (answer === "cancel") {
      toggle.checked = true;
      return;
    }
    historyEnabled = false;
    if (answer === "delete") {
      if (clearStoredChats()) {
        activeChatId = null;
        setStatus("Saving is off and saved chats were deleted.");
      }
    } else {
      setStatus("History saving is off. Existing saved chats remain on this device.");
    }
    updateDeleteButton();
  }

  async function deleteCurrentChat() {
    const id = activeTargetId();
    const chat = id ? findChat(id) : null;
    if (!chat) {
      updateDeleteButton();
      return;
    }
    const answer = await confirmAction({
      title: "Delete this chat?",
      message: `Delete “${chat.title}” from this device? This cannot be undone.`,
      deleteLabel: "Delete chat",
      cancelLabel: "Cancel",
    });
    if (answer !== "delete") return;
    const chats = readChats();
    if (!chats) return;
    if (!writeChats(chats.filter(item => item.id !== id))) return;
    if (activeChatId === id) {
      resetCurrentChat();
      setStatus("Chat deleted. Start a new chat whenever you are ready.");
    } else {
      selectedChatId = null;
      showHistoryList();
      setStatus("Saved chat deleted.");
    }
  }

  async function deleteAllChats() {
    const chats = readChats();
    if (!chats?.length) {
      renderHistoryList();
      return;
    }
    const answer = await confirmAction({
      title: "Delete all saved chats?",
      message: "All saved chats on this device will be deleted. This cannot be undone.",
      deleteLabel: "Delete all chats",
      cancelLabel: "Cancel",
    });
    if (answer !== "delete" || !clearStoredChats()) return;
    const keepHistoryOpen = historyOpen;
    resetCurrentChat();
    if (keepHistoryOpen) {
      historyOpen = true;
      liveView.hidden = true;
      liveView.inert = true;
      panel.hidden = false;
      panel.inert = false;
      historyToggle.setAttribute("aria-expanded", "true");
      showHistoryList();
    }
    renderHistoryList();
    setStatus(historyEnabled
      ? "Saved chats deleted. New messages will be saved while the switch is on."
      : "Saved chats deleted. History saving is off.");
  }

  toggle.checked = false;
  toggle.addEventListener("change", handleHistoryToggle);
  historyToggle.addEventListener("click", () => {
    if (historyOpen) {
      closeHistory();
    } else {
      openHistory();
    }
  });
  newChatButton.addEventListener("click", () => {
    if (pendingSave) {
      clearTimeout(pendingSave);
      pendingSave = null;
    }
    saveCurrentChat();
    resetCurrentChat();
    setStatus(historyEnabled
      ? "New chat started. Messages will be saved on this device."
      : "New chat started. History saving is off.");
  });
  deleteCurrentButton.addEventListener("click", deleteCurrentChat);
  deleteAllButton.addEventListener("click", deleteAllChats);
  backToHistoryButton.addEventListener("click", () => {
    selectedChatId = null;
    showHistoryList();
  });
  backToCurrentButton.addEventListener("click", closeHistory);
  dialogDelete.addEventListener("click", () => dialog.close("delete"));
  dialogKeep.addEventListener("click", () => dialog.close("keep"));
  dialogCancel.addEventListener("click", () => dialog.close("cancel"));
  dialog.addEventListener("cancel", () => {
    dialog.returnValue = "cancel";
  });
  historyConfirmationButton.addEventListener("click", () => {
    historyConfirmation.hidden = true;
    toggle.focus();
  });
  showNormalStatus();

  const observeMessages = () => {
    const messages = document.getElementById("ns-msgs");
    if (!messages) return false;
    const observer = new MutationObserver(scheduleSave);
    observer.observe(messages, {childList: true, subtree: true, characterData: true});
    return true;
  };
  if (!observeMessages()) {
    const app = document.getElementById("agent-app");
    const observer = new MutationObserver(() => {
      if (observeMessages()) observer.disconnect();
    });
    observer.observe(app, {childList: true, subtree: true});
  }
  window.addEventListener("pagehide", () => {
    if (pendingSave) {
      clearTimeout(pendingSave);
      pendingSave = null;
      saveCurrentChat();
    }
  });
  updateDeleteButton();
}
