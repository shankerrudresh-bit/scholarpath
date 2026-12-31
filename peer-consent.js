export const DOCUMENTS_GUIDE_REQUEST = "General document tips only: keep scans, check names and expiry dates, confirm on official pages. No personal or scholarship details.";

const DOCUMENTS_GUIDE_HOST = "tourmaline-flan-9bdc7e.netlify.app";

export function isAllowedPeerRequest(info) {
  const isDocumentsGuide = info.peerOrigin === DOCUMENTS_GUIDE_HOST
    || info.peerLabel === "Documents Guide";
  return !isDocumentsGuide || info.requestText === DOCUMENTS_GUIDE_REQUEST;
}
