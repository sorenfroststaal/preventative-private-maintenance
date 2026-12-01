/** True in the macOS app (WKWebView reports "Macintosh"). Used only to pick OS-specific UI wording. */
export const isMac = (): boolean => typeof navigator !== "undefined" && /Macintosh|Mac OS X/.test(navigator.userAgent);
