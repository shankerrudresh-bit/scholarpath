export const PANEL_WIDTH_STORAGE_KEY = "scholarpath-assistant-width";
export const DEFAULT_PANEL_WIDTH = 430;
export const MIN_PANEL_WIDTH = 320;
const DESKTOP_QUERY = "(min-width: 881px)";

export function clampPanelWidth(width, viewportWidth) {
  const maximum = Math.max(MIN_PANEL_WIDTH, Math.floor(viewportWidth * 0.6));
  return Math.round(Math.min(Math.max(width, MIN_PANEL_WIDTH), maximum));
}

function connectPanelResizer() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const handle = document.getElementById("assistant-resize");
  if (!handle) return;

  const desktop = window.matchMedia(DESKTOP_QUERY);
  let width = DEFAULT_PANEL_WIDTH;
  let activePointer = null;
  let pointerStartX = 0;
  let pointerStartWidth = width;

  function updateValueAttributes() {
    handle.setAttribute("aria-valuemin", String(MIN_PANEL_WIDTH));
    handle.setAttribute("aria-valuemax", String(Math.max(MIN_PANEL_WIDTH, Math.floor(window.innerWidth * 0.6))));
    handle.setAttribute("aria-valuenow", String(width));
  }

  function setWidth(nextWidth, save = true) {
    width = clampPanelWidth(nextWidth, window.innerWidth);
    document.documentElement.style.setProperty("--panel-width", `${width}px`);
    updateValueAttributes();
    if (!save || !desktop.matches) return;
    try {
      window.localStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(width));
    } catch (error) {
      console.warn("Could not remember the chat panel width", error);
    }
  }

  try {
    const savedWidth = Number(window.localStorage.getItem(PANEL_WIDTH_STORAGE_KEY));
    if (Number.isFinite(savedWidth) && savedWidth > 0) width = savedWidth;
  } catch (error) {
    console.warn("Could not restore the chat panel width", error);
  }
  if (desktop.matches) setWidth(width, false);
  else updateValueAttributes();

  handle.addEventListener("pointerdown", event => {
    if (!desktop.matches || event.button !== 0) return;
    event.preventDefault();
    activePointer = event.pointerId;
    pointerStartX = event.clientX;
    pointerStartWidth = width;
    handle.setPointerCapture(event.pointerId);
    document.documentElement.classList.add("assistant-resizing");
  });

  handle.addEventListener("pointermove", event => {
    if (activePointer !== event.pointerId) return;
    setWidth(pointerStartWidth + pointerStartX - event.clientX, false);
  });

  function finishPointer(event) {
    if (activePointer !== event.pointerId) return;
    activePointer = null;
    document.documentElement.classList.remove("assistant-resizing");
    setWidth(width);
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
  }

  handle.addEventListener("pointerup", finishPointer);
  handle.addEventListener("pointercancel", finishPointer);
  handle.addEventListener("lostpointercapture", finishPointer);
  handle.addEventListener("dblclick", () => setWidth(DEFAULT_PANEL_WIDTH));
  handle.addEventListener("keydown", event => {
    if (!desktop.matches) return;
    const step = event.shiftKey ? 48 : 16;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setWidth(width + step);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setWidth(width - step);
    } else if (event.key === "Home") {
      event.preventDefault();
      setWidth(MIN_PANEL_WIDTH);
    } else if (event.key === "End") {
      event.preventDefault();
      setWidth(window.innerWidth * 0.6);
    }
  });
  window.addEventListener("resize", () => {
    if (!desktop.matches) {
      updateValueAttributes();
      return;
    }
    const boundedWidth = clampPanelWidth(width, window.innerWidth);
    setWidth(boundedWidth, boundedWidth !== width);
  });
}

connectPanelResizer();
