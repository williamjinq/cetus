// Steps through one example owner's weekly reviews. The markup already shows the
// final state's numbers, so without JavaScript the section still reads correctly.
const root = document.getElementById('rsi-replay');
const weeks = [
  { visits: 700, rules: 'Two rules to start' }, { visits: 760, rules: '1 rule kept' }, { visits: 770, rules: '1 rule kept, 1 reverted' },
  { visits: 880, rules: '2 rules kept, 1 reverted' }, { visits: 1010, rules: '3 rules kept, 1 reverted' }, { visits: 1060, rules: '3 rules kept, 2 reverted' },
  { visits: 1240, rules: '4 rules kept, 2 reverted' },
];
const last = weeks.length - 1;
const metric = root.querySelector('[data-rsi-metric]');
const rules = root.querySelector('[data-rsi-rules]');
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
  rules.textContent = weeks[index].rules;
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
