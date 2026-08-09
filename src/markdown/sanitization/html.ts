import DOMPurify from "dompurify";

export function sanitizeMarkdownHtml(html: string, trustedHtml = false) {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, svg: true, svgFilters: false },
    FORBID_TAGS: trustedHtml ? ["script", "object", "embed"] : ["script", "iframe", "object", "embed"],
    FORBID_ATTR: ["srcdoc", "onclick", "onload", "onerror", "onmouseover", "onfocus"],
    ALLOW_DATA_ATTR: true,
    ADD_ATTR: ["target", "rel", "data-source", "data-target", "data-callout"],
    ADD_TAGS: ["mjx-container"],
    SAFE_FOR_TEMPLATES: true,
  });
}

export function isDangerousUrl(url: string) {
  return /^(javascript:|data:text\/html|vbscript:)/i.test(url.trim());
}
