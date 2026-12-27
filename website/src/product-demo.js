// Local sample scenes built from Cetus component structure; no backend calls.
const demo = document.getElementById('product-demo');
const stage = document.getElementById('demo-stage');
const app = demo.querySelector('.demo-app');
const menu = document.getElementById('demo-runtime-menu');
const picker = document.getElementById('demo-runtime-toggle');
const sceneTabs = [...demo.querySelectorAll('[data-demo-scene]')];
const names = { home: '', chat: 'Launch next steps', threads: '', board: '', owners: '', automations: '', quick: '' };
const storyNames = { notes: 'Turn notes into next steps', screen: 'Find what I was looking at', briefing: 'Start my day with a briefing' };
let scale = 1;
// The layout (Chats, Kanban, Threads) is sticky; Automations and Owners leave it untouched.
let mode = 'home';
const sidebar = demo.querySelector('.demo-sidebar');
const modeToggle = document.getElementById('demo-mode-toggle');
const modeMenu = document.getElementById('demo-mode-menu');
function closeModes() { modeMenu.hidden = true; modeToggle.setAttribute('aria-expanded', 'false'); }
function closePicker(focus = false) {
  menu.hidden = true;
  picker.setAttribute('aria-expanded', 'false');
  if (focus) picker.focus();
}
function showView(view, story = 'notes') {
  if (!(view in names)) return;
  const scene = view === 'chat' ? 'home' : view;
  demo.querySelectorAll('[data-demo-panel]').forEach(panel => { panel.hidden = panel.dataset.demoPanel !== view; });
  demo.querySelector('.demo-sidebar').hidden = view === 'quick';
  demo.querySelector('.demo-workspace').hidden = view === 'quick';
  // Threads draws its own header row, like the app's shell shrinking to a sliver.
  demo.querySelector('.demo-toolbar').hidden = view === 'threads';
  demo.querySelectorAll('[data-demo-view][aria-pressed]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.demoView === scene)));
  if (scene !== 'automations' && scene !== 'owners' && scene !== 'quick') mode = scene;
  sidebar.dataset.mode = mode;
  modeToggle.querySelectorAll('[data-demo-mode]').forEach(label => { label.hidden = label.dataset.demoMode !== mode; });
  modeMenu.querySelectorAll('[data-demo-view]').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.demoView === mode)));
  closeModes();
  sceneTabs.forEach(tab => {
    tab.setAttribute('aria-selected', String(tab.dataset.demoScene === scene));
    tab.tabIndex = tab.dataset.demoScene === scene ? 0 : -1;
  });
  stage.setAttribute('aria-labelledby', `scene-${scene}`);
  demo.querySelectorAll('[data-demo-story]').forEach(content => {
    content.hidden = content.dataset.demoStory !== story;
    content.scrollTop = 0;
  });
  demo.querySelectorAll('.demo-conversation').forEach(button => {
    if (view === 'chat' && button.dataset.demoChat === story) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  });
  stage.scrollLeft = 0;
  // The feed reads like a channel: newest at the bottom, right above its composer.
  if (view === 'threads') { const list = demo.querySelector('.demo-threads-list'); list.scrollTop = list.scrollHeight; }
  closePicker();
}
demo.querySelectorAll('[data-demo-view]').forEach(button => button.addEventListener('click', () => showView(button.dataset.demoView)));
sidebar.dataset.mode = mode;
modeToggle.addEventListener('click', () => { modeMenu.hidden = !modeMenu.hidden; modeToggle.setAttribute('aria-expanded', String(!modeMenu.hidden)); });
sceneTabs.forEach((tab, index) => {
  tab.addEventListener('click', () => showView(tab.dataset.demoScene));
  tab.addEventListener('keydown', event => {
    let next;
    if (event.key === 'ArrowRight') next = (index + 1) % sceneTabs.length;
    if (event.key === 'ArrowLeft') next = (index + sceneTabs.length - 1) % sceneTabs.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = sceneTabs.length - 1;
    if (next === undefined) return;
    event.preventDefault(); sceneTabs[next].focus(); showView(sceneTabs[next].dataset.demoScene);
  });
});
function positionPicker() {
  // The home panel clips the menu, so it is the room there is.
  const boundary = demo.querySelector('.demo-home').getBoundingClientRect();
  const trigger = picker.getBoundingClientRect();
  const below = (boundary.bottom - trigger.bottom) / scale - 4;
  const above = (trigger.top - boundary.top) / scale - 6;
  const up = below < 290 && above > below;
  menu.dataset.side = up ? 'above' : 'below';
  menu.style.maxHeight = `${Math.max(0, Math.min(296, up ? above : below))}px`;
}
new ResizeObserver(() => {
  const mobile = window.matchMedia("(max-width: 700px)").matches;
  scale = mobile ? 1 : stage.clientWidth / 1440;
  app.style.zoom = String(scale);
  stage.style.height = mobile ? "" : `${788 * scale}px`;
  if (!menu.hidden) positionPicker();
}).observe(stage);
picker.addEventListener('click', () => {
  positionPicker(); menu.hidden = !menu.hidden;
  picker.setAttribute('aria-expanded', String(!menu.hidden));
});
const models = { cetus: 'Built-in · Balanced', 'claude-code': 'Opus · Medium', codex: 'GPT-6-Astra · Medium', dsh: 'DeepSeek · High', opencode: 'Default model', grok: 'Grok · Default', kimi: 'Kimi · Default', antigravity: 'Gemini · Default' };
const colors = { cetus: 'var(--app-brand)', 'claude-code': '#d97757', codex: '#10a37f', dsh: 'var(--app-ink)', opencode: '#7f7f7f', grok: '#71717a', kimi: '#1783ff', antigravity: '#4285f4' };
menu.querySelectorAll('[data-demo-runtime]').forEach(button => button.addEventListener('click', () => {
  const key = button.dataset.demoRuntime;
  app.style.setProperty('--demo-runtime', colors[key]);
  document.getElementById('demo-runtime-name').textContent = button.dataset.name;
  const image = document.getElementById('demo-runtime-icon');
  image.src = `assets/brands/${key}.svg`; image.classList.toggle('dsh-icon', key === 'dsh');
  document.getElementById('demo-model').textContent = models[key];
  // The conversation composer follows the runtime picked on the home screen.
  demo.querySelector('[data-demo-runtime-name]').textContent = button.dataset.name;
  demo.querySelector('[data-demo-runtime-model]').textContent = models[key];
  const chatIcon = demo.querySelector('[data-demo-runtime-icon]');
  chatIcon.src = image.src; chatIcon.classList.toggle('dsh-icon', key === 'dsh');
  menu.querySelectorAll('[data-demo-runtime]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
  closePicker(true);
}));
document.addEventListener('click', event => { if (!event.target.closest('.demo-picker-wrap')) closePicker(); if (!event.target.closest('.demo-mode-wrap')) closeModes(); });
demo.addEventListener('keydown', event => { if (event.key === 'Escape' && !menu.hidden) { event.preventDefault(); closePicker(true); }
  if (event.key === 'Escape' && !modeMenu.hidden) { event.preventDefault(); closeModes(); modeToggle.focus(); } });
demo.querySelector('[data-demo-approve]').addEventListener('click', event => {
  const card = event.currentTarget.closest('.demo-task');
  card.querySelector('.demo-review-note').remove();
  demo.querySelector('[data-column=done] .demo-column-cards').append(card);
  demo.querySelectorAll('.demo-column').forEach(column => { column.querySelector('header small').textContent = column.querySelectorAll('.demo-task').length; });
});
// Threads: open a card to dock its session; answer the pending approval in place.
function openThread(id) {
  demo.querySelectorAll('[data-demo-open-thread]').forEach(card => card.setAttribute('aria-pressed', String(card.dataset.demoOpenThread === id)));
  demo.querySelectorAll('[data-thread-body]').forEach(body => { body.hidden = body.dataset.threadBody !== id; });
}
function setThreadStatus(id, status, label, line) {
  const card = demo.querySelector(`[data-demo-open-thread="${id}"]`);
  card.querySelector('.demo-thread-ask')?.remove();
  card.querySelector('.demo-thread-ask-actions')?.remove();
  const reply = document.createElement('p'); reply.className = 'demo-thread-reply'; reply.innerHTML = line;
  card.querySelector('.demo-thread-head').after(reply);
  const badge = card.querySelector('.demo-thread-status');
  badge.className = `demo-thread-status ${status}`; badge.querySelector('b').textContent = label;
  const docked = demo.querySelector(`[data-thread-body="${id}"] .demo-thread-ask`);
  if (docked) { const note = document.createElement('p'); note.innerHTML = line; docked.replaceWith(note); }
  const counts = { input: 0, working: 0, done: 0 };
  demo.querySelectorAll('.demo-thread-status').forEach(item => { for (const key in counts) if (item.classList.contains(key)) counts[key]++; });
  demo.querySelectorAll('.demo-thread-badges > span').forEach(item => {
    const key = item.className, n = counts[key];
    item.hidden = n === 0;
    item.lastChild.textContent = `${n} ${{ input: 'Needs input', working: 'Working', done: 'Done' }[key]}`;
  });
}
demo.addEventListener('click', event => {
  const approve = event.target.closest('[data-demo-thread-approve]');
  const deny = event.target.closest('[data-demo-thread-deny]');
  if (approve || deny) {
    event.stopPropagation();
    if (approve) setThreadStatus('migrate', 'working', 'Working', 'Allowed. Running <code>pnpm db:migrate</code>…');
    else setThreadStatus('migrate', 'idle', 'Denied', 'Denied. Waiting for your next message.');
    return;
  }
  const card = event.target.closest('[data-demo-open-thread]');
  if (card) openThread(card.dataset.demoOpenThread);
});
demo.addEventListener('keydown', event => {
  const card = event.target.closest('[data-demo-open-thread]');
  if (card && event.target === card && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openThread(card.dataset.demoOpenThread); }
});

// Owners: pick an owner, switch its tabs, answer its open request in place.
const owners = demo.querySelector('.demo-owners');
// The Method tab: pick a change to see the number, the line and the rules of that day.
function showStep(step) {
  const pane = step.closest('[data-owner-pane]');
  const steps = [...pane.querySelectorAll('[data-method-step]')];
  const index = steps.indexOf(step), latest = index === steps.length - 1;
  const { x, y, value, rate, day } = step.dataset;
  steps.forEach((item, i) => {
    item.setAttribute('aria-pressed', String(i === index));
    item.parentElement.classList.toggle('later', i > index);
  });
  pane.querySelector('[data-method-value]').textContent = value;
  pane.querySelector('[data-method-rate]').textContent = rate;
  pane.querySelector('[data-method-title]').textContent = latest ? 'Rules it follows now' : `Rules it followed on ${day}`;
  pane.querySelector('.demo-line').style.setProperty('--at', latest ? '101%' : `${x}%`);
  Object.assign(pane.querySelector('.demo-line i').style, { left: `${x}%`, top: `${y}%` });
  pane.querySelectorAll('[data-from]').forEach(rule => { rule.hidden = Number(rule.dataset.from) > index; });
}
owners.addEventListener('click', event => {
  const row = event.target.closest('[data-owner]');
  if (row) {
    owners.querySelectorAll('[data-owner]').forEach(item => item.setAttribute('aria-pressed', String(item === row)));
    owners.querySelectorAll('[data-owner-detail]').forEach(item => { item.hidden = item.dataset.ownerDetail !== row.dataset.owner; });
    return;
  }
  const detail = event.target.closest('[data-owner-detail]');
  const tab = event.target.closest('[data-owner-tab]');
  if (tab) {
    detail.querySelectorAll('.demo-owner-tabs button').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.ownerTab === tab.dataset.ownerTab)));
    detail.querySelectorAll('[data-owner-pane]').forEach(pane => { pane.hidden = pane.dataset.ownerPane !== tab.dataset.ownerTab; });
    detail.scrollTop = 0;
    return;
  }
  const step = event.target.closest('[data-method-step]');
  if (step) showStep(step);
  const decision = event.target.closest('[data-owner-decision]');
  if (!decision) return;
  const ask = detail.querySelector('.demo-owner-ask');
  const item = document.createElement('li');
  for (const [tag, text] of [['span', decision.dataset.ownerDecision], ['p', ask.querySelector('strong').textContent], ['small', 'Not yet seen']]) {
    const element = document.createElement(tag); element.textContent = text; item.append(element);
  }
  detail.querySelector('[data-owner-resolved]').prepend(item);
  ask.remove(); detail.querySelector('.demo-owner-waiting').remove();
  detail.querySelector('.demo-owner-empty').hidden = false;
  owners.querySelectorAll('.demo-owner-badge').forEach(badge => badge.remove());
  demo.querySelector('[data-owner-count]').remove();
  owners.querySelector(`[data-owner="${detail.dataset.ownerDetail}"] .demo-owner-dot`).className = 'demo-owner-dot active';
  const pill = detail.querySelector('.demo-owner-pill');
  pill.className = 'demo-owner-pill active'; pill.querySelector('b').textContent = 'Active';
  detail.querySelector('[data-owner-tab="inbox"]').focus({ preventScroll: true });
});

// Real document browsing over the sample files shown in the preview.
const fileDialog = demo.querySelector('.demo-file-dialog:not(.demo-artifacts-dialog)');
const artifactsDialog = demo.querySelector('.demo-artifacts-dialog');
const fileCard = demo.querySelector('[data-demo-open-file]');
const notesBody = fileCard.querySelector('.demo-file-markdown').cloneNode(true);
const notesMarkdown = "# Launch next steps\n\nDecisions from the launch notes.\n\n## Next steps\n\n- **Website** \u2014 finish the product walkthrough.\n- **Feedback** \u2014 group early user notes by workflow.\n- **Release** \u2014 review the checklist before publishing.\n\n## Ready for review\n\nShare the updated walkthrough with the team and collect final feedback.\n";
const briefingMarkdown = '# Morning briefing\n\n## Today’s priorities\n\n- Review the updated product walkthrough.\n- Confirm the feedback window for launch.\n- Send the updated next steps for product planning.\n\nBased on recent conversations and project notes.\n';
const briefingBody = document.createElement('div');
briefingBody.className = 'demo-file-markdown';
for (const [tag, text] of [['h4','Morning briefing'],['h5','Today’s priorities'],['p','Review the updated product walkthrough.'],['p','Confirm the feedback window for launch.'],['p','Send the updated next steps for product planning.'],['p','Based on recent conversations and project notes.']]) {
  const element = document.createElement(tag); element.textContent = text;
  if (tag === 'h4') element.className = 'demo-md-title';
  briefingBody.append(element);
}
const files = {
  notes: { name: 'launch-next-steps.md', text: notesMarkdown, body: notesBody },
  briefing: { name: 'morning-briefing.md', text: briefingMarkdown, body: briefingBody },
};
const storyFiles = { notes: ['notes'], screen: [], briefing: ['briefing'] };
let currentFile = 'notes';
let fileTrigger = fileCard;
let artifactsTrigger;
function metadata(file) { return `Markdown · ${new TextEncoder().encode(file.text).length} B`; }
function openFile(key, trigger) {
  const file = files[key]; if (!file) return;
  currentFile = key; fileTrigger = trigger;
  fileDialog.querySelector('h3').textContent = file.name;
  fileDialog.querySelector('header p').textContent = metadata(file);
  fileDialog.querySelector('.demo-file-scroll').replaceChildren(file.body.cloneNode(true));
  fileDialog.querySelector('[data-demo-copy-file] span').textContent = 'Copy';
  fileDialog.showModal();
}
function openArtifacts(key, trigger) {
  artifactsTrigger = trigger;
  const ids = storyFiles[key];
  document.getElementById('demo-artifacts-title').textContent = `Artifacts · ${storyNames[key]}`;
  document.getElementById('demo-artifacts-count').textContent = `${ids.length} ${ids.length === 1 ? 'artifact' : 'artifacts'}`;
  const grid = artifactsDialog.querySelector('.demo-artifacts-grid'); grid.replaceChildren();
  if (!ids.length) {
    const empty = document.createElement('p'); empty.className = 'demo-artifacts-empty'; empty.textContent = 'No artifacts in this conversation.'; grid.append(empty);
  }
  for (const id of ids) {
    const file = files[id], card = fileCard.cloneNode(true);
    card.dataset.demoOpenFile = id;
    card.setAttribute('aria-label', `Open ${file.name}`);
    card.querySelector('.demo-artifact-thumb').replaceChildren(file.body.cloneNode(true));
    card.querySelector('.demo-artifact-meta p').textContent = file.name;
    card.querySelector('.demo-artifact-meta span').textContent = metadata(file);
    grid.append(card);
  }
  artifactsDialog.showModal();
}
demo.addEventListener('click', event => {
  const collection = event.target.closest('[data-demo-artifacts]');
  if (collection) openArtifacts(collection.dataset.demoArtifacts, collection);
  const file = event.target.closest('[data-demo-open-file]');
  if (file) openFile(file.dataset.demoOpenFile, file);
});
demo.addEventListener('keydown', event => {
  const file = event.target.closest('[data-demo-open-file]');
  if (file && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openFile(file.dataset.demoOpenFile, file); }
});
demo.querySelector('[data-demo-close-file]').addEventListener('click', () => fileDialog.close());
demo.querySelector('[data-demo-close-artifacts]').addEventListener('click', () => artifactsDialog.close());
fileDialog.addEventListener('close', () => fileTrigger?.focus());
artifactsDialog.addEventListener('close', () => artifactsTrigger?.focus());
for (const dialog of [fileDialog, artifactsDialog]) dialog.addEventListener('click', event => {
  if (event.target !== dialog) return;
  const box = dialog.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
});
demo.querySelector('[data-demo-copy-file]').addEventListener('click', async event => {
  const label = event.currentTarget.querySelector('span');
  try { await navigator.clipboard.writeText(files[currentFile].text); label.textContent = 'Copied'; }
  catch { label.textContent = 'Copy unavailable'; }
});

// All conversation entry points, including smaller website scenes, share the
// same sample stories. Delegation also covers newly added automation cards.
document.addEventListener('click', event => {
  const button = event.target.closest('[data-demo-chat]');
  if (!button || !(button.dataset.demoChat in storyNames)) return;
  showView('chat', button.dataset.demoChat);
  if (!demo.contains(button)) {
    demo.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
    demo.querySelector('.demo-conversation[aria-current=true]').focus({ preventScroll: true });
  }
});
// Owners lead the page; the markup starts on Chat so the README recorder and no-JS readers get a plain first scene.
if (!new URLSearchParams(location.search).has('record')) showView('owners');
