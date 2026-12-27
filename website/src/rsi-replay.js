// Steps through one example owner's weekly reviews. The markup already shows the
// final state's numbers, so without JavaScript the section still reads correctly.
const root = document.getElementById('rsi-replay');
const weeks = [
  { visits: 700, rate: null }, { visits: 760, rate: 40 }, { visits: 770, rate: 38 },
  { visits: 880, rate: 50 }, { visits: 1010, rate: 55 }, { visits: 1060, rate: 54 },
  { visits: 1240, rate: 63 },
];
const last = weeks.length - 1;
const metric = root.querySelector('[data-rsi-metric]');
const rate = root.querySelector('[data-rsi-rate]');
const steps = [...root.querySelectorAll('[data-rsi-step]')];
const still = matchMedia('(prefers-reduced-motion: reduce)');
let shown = weeks[last].visits, frame = 0, timer = 0;

function countTo(target) {
  cancelAnimationFrame(frame);
  const from = shown, start = performance.now();
  const tick = now => {
    const t = still.matches ? 1 : Math.min(1, Math.max(0, (now - start) / 600));
    shown = Math.round(from + (target - from) * (1 - (1 - t) ** 3));
    metric.textContent = shown.toLocaleString('en-US');
    if (t < 1) frame = requestAnimationFrame(tick);
  };
  tick(start);
}
function show(index) {
  steps.forEach((item, i) => {
    item.classList.toggle('on', i <= index);
    item.classList.toggle('now', i === index);
  });
  steps.forEach((step, i) => step.firstElementChild.setAttribute('aria-pressed', String(i === index)));
  root.style.setProperty('--rsi-glow', String(0.3 + (index / last) * 0.65));
  rate.textContent = weeks[index].rate === null ? 'No predictions checked yet' : `${weeks[index].rate}% of predictions right`;
  countTo(weeks[index].visits);
}
function stop() { clearTimeout(timer); }
function play() {
  stop();
  let index = 0;
  const next = () => { show(index); if (index++ < last) timer = setTimeout(next, 1300); };
  next();
}
steps.forEach((step, i) => step.firstElementChild.addEventListener('click', () => { stop(); show(i); }));
root.querySelector('[data-rsi-play]').addEventListener('click', play);
show(last);
if (!still.matches) {
  const seen = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    seen.disconnect(); play();
  }, { threshold: 0.35 });
  seen.observe(root);
}
