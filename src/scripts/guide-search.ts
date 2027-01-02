import { requireElement, requireId } from "./dom.ts";
import { matchScore, sectionFor, wordWeights } from "./guide-rank.ts";

export function initGuideSearch() {
  const search = document.getElementById("guide-search");
  if (!search) return;
  const input = requireId("guide-query", HTMLInputElement);
  const list = requireId("guide-results", HTMLUListElement);
  const status = requireId("guide-status");
  const index = Array.from(list.querySelectorAll("li"), row => {
    const link = requireElement(row, "a", HTMLAnchorElement);
    const title = requireElement(link, "span").textContent;
    const keywords = [link.pathname.replace(/[-/]/g, " "), row.dataset.search].join(" ");
    const sections = row.dataset.sections && JSON.parse(row.dataset.sections);
    return { row, link, title, keywords, sections, fix: link.pathname.startsWith("/fix/") };
  });

  let weight: ReturnType<typeof wordWeights> | undefined;

  function hide() {
    list.hidden = true;
    status.textContent = "";
  }

  function show() {
    const q = input.value.trim();
    if (!q) return hide();
    weight ??= wordWeights(index);
    const matches = index
      .map(({ row, title, keywords, fix, link, sections }) => {
        if (sections) link.setAttribute("href", link.pathname + sectionFor(q, sections));
        return { row, score: matchScore(q, title, keywords, fix, weight) };
      })
      .filter(m => m.score > 0)
      .sort((a, b) => b.score - a.score);
    list.replaceChildren(...matches.map(m => m.row));
    if (matches.length) {
      status.textContent = matches.length === 1 ? "1 result" : matches.length + " results";
    } else {
      const row = document.createElement("li");
      const note = document.createElement("span");
      note.textContent = "No matches. Try an app name or a symptom.";
      row.append(note);
      list.append(row);
      status.textContent = note.textContent;
    }
    list.hidden = false;
    list.scrollTop = 0;
  }

  input.addEventListener("input", show);
  input.addEventListener("focus", show);
  // Results use real links. Tab follows the usual order and the arrows
  // move focus between the input and the results.
  search.addEventListener("keydown", event => {
    if (event.isComposing || list.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      input.focus();
      hide();
    } else if (event.key === "Enter" && event.target === input) {
      event.preventDefault();
      list.querySelector("a")?.click();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const items = [input, ...list.querySelectorAll("a")];
      const i = items.findIndex(item => item === event.target);
      const step = event.key === "ArrowDown" ? 1 : -1;
      items[(i + step + items.length) % items.length].focus();
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
    if (event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.matches("input, textarea, select"))) return;
    event.preventDefault();
    input.focus();
  });
  const closeOutside = (event: Event) => {
    if (event.target instanceof Node && !search.contains(event.target)) hide();
  };
  document.addEventListener("focusin", closeOutside);
  document.addEventListener("pointerdown", closeOutside);
  search.hidden = false;
}
