import { readNumber } from "./data-calculator.ts";
import { requireId } from "./dom.ts";

// Accept 7.5 and 7,5. Ask about ambiguous values like 1,024 instead of
// silently treating a possible thousands separator as a decimal point.
function reading(value: string) {
  return /[.,]\d{3}/.test(value) ? NaN : readNumber(value);
}

// The guide gives a planning range, so round longer runs to five minutes.
function duration(hours: number) {
  const step = hours >= 1 ? 5 : 1;
  const minutes = Math.round(hours * 60 / step) * step;
  if (minutes < 1) return "under 1 min";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h && h + " h", m && m + " min"].filter(Boolean).join(" ");
}

export function initPowerCalc() {
  const box = document.getElementById("power-calc");
  if (!box) return;
  const capacity = requireId("power-wh", HTMLInputElement);
  const draw = requireId("power-w", HTMLInputElement);
  const measured = requireId("power-measured", HTMLInputElement);
  const result = requireId("power-result");
  const status = requireId("power-status");

  function update() {
    const wh = reading(capacity.value);
    const watts = reading(draw.value);
    const validWh = wh >= 1 && wh <= 2000;
    const validDraw = watts >= 0.1 && watts <= 1000;
    capacity.setAttribute("aria-invalid", String(!validWh));
    draw.setAttribute("aria-invalid", String(!validDraw));
    if (!validWh || !validDraw) {
      result.textContent = (!validWh
        ? "Enter the capacity in Wh (1 to 2000)."
        : "Enter an average draw of 0.1 to 1000 W.") +
        " Use up to two decimal places and no thousands separator.";
      return;
    }
    const hours = wh / watts;
    const low = duration(hours * 0.7);
    const high = duration(hours * 0.8);
    result.textContent = measured.checked
      ? "The bank could last " + duration(hours) + " using the measured USB output."
      : "The bank could last " + (low === high ? low : low + " to " + high) + " using 70 to 80 % of the label capacity.";
  }

  box.addEventListener("input", update);
  box.addEventListener("change", () => { status.textContent = result.textContent; });
  update();
  box.hidden = false;
}
