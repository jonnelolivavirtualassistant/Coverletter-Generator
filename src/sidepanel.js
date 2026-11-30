import {
  LENGTHS,
  TONES,
  JOB_MAX,
  BACKGROUND_MAX,
  buildFormat,
  buildUserMessage,
  splitGaps,
} from './prompt.js';
import { readResume, ReadError } from './extract.js';
import { MODELS, DEFAULT_MODEL, EFFORTS, DEFAULT_EFFORT, writeLetter, describeError, isAbort } from './claude.js';

const $ = (id) => document.getElementById(id);

const els = {
  form: $('letter-form'),
  job: $('job'),
  jobCount: $('job-count'),
  grab: $('grab-page'),
  background: $('background'),
  bgCount: $('bg-count'),
  dropzone: $('dropzone'),
  resume: $('resume'),
  fileChip: $('file-chip'),
  filePick: $('file-pick'),
  fileName: $('file-name'),
  clearFile: $('clear-file'),
  fileError: $('file-error'),
  thinWarning: $('thin-warning'),
  lengthCards: $('length-cards'),
  toneCards: $('tone-cards'),
  name: $('name'),
  recipient: $('recipient'),
  write: $('write'),
  stop: $('stop'),
  formError: $('form-error'),
  output: $('output'),
  placeholder: $('placeholder'),
  shimmer: $('shimmer'),
  letter: $('letter'),
  gaps: $('gaps'),
  gapList: $('gap-list'),
  copy: $('copy'),
  outputActions: $('output-actions'),
  download: $('download'),
  keyNotice: $('key-notice'),
  settings: $('settings'),
  openSettings: $('open-settings'),
  noticeSettings: $('notice-settings'),
  apiKey: $('api-key'),
  model: $('model'),
  effort: $('effort'),
};

const state = {
  settings: { apiKey: '', model: DEFAULT_MODEL, effort: DEFAULT_EFFORT },
  fileName: '',
  output: '',
  busy: false,
  controller: null,
};

/* ---------- option cards ---------- */

function renderCards(container, name, options) {
  for (const option of options) {
    const wrap = document.createElement('div');
    wrap.className = 'card-option';
    const input = Object.assign(document.createElement('input'), {
      type: 'radio',
      name,
      value: option.id,
      id: `${name}-${option.id}`,
      className: 'visually-hidden',
    });
    const label = document.createElement('label');
    label.htmlFor = input.id;
    const title = document.createElement('strong');
    title.textContent = option.label;
    const note = document.createElement('span');
    note.textContent = option.note;
    label.append(title, note);
    wrap.append(input, label);
    container.append(wrap);
  }
}

function setRadio(name, value) {
  const input = els.form.querySelector(`input[name="${name}"][value="${CSS.escape(value)}"]`)
    ?? els.form.querySelector(`input[name="${name}"]`);
  input.checked = true;
}

const radioValue = (name) => els.form.querySelector(`input[name="${name}"]:checked`)?.value;

/* ---------- persistence ---------- */

let saveTimer;
function saveDraftSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveDraft, 300);
}

async function saveDraft() {
  await chrome.storage.local.set({
    draft: {
      job: els.job.value,
      background: els.background.value,
      fileName: state.fileName,
      length: radioValue('length'),
      tone: radioValue('tone'),
      name: els.name.value,
      recipient: els.recipient.value,
    },
  });
}

async function loadAll() {
  const { settings = {}, draft = {}, lastOutput = '' } = await chrome.storage.local.get(['settings', 'draft', 'lastOutput']);
  state.settings = { ...state.settings, ...settings };
  if (!MODELS.some((m) => m.id === state.settings.model)) state.settings.model = DEFAULT_MODEL;

  els.job.value = draft.job ?? '';
  els.background.value = draft.background ?? '';
  els.name.value = draft.name ?? '';
  els.recipient.value = draft.recipient ?? '';
  setRadio('length', draft.length ?? 'kiss');
  setRadio('tone', draft.tone ?? 'straight');
  setFile(draft.fileName ?? '');

  if (lastOutput) {
    state.output = lastOutput;
    renderOutput();
  }
  updateCounts();
  updateKeyNotice();
}

/* ---------- counters and hints ---------- */

function updateCounts() {
  const jobLen = els.job.value.length;
  const bgLen = els.background.value.length;
  els.jobCount.textContent = `${jobLen.toLocaleString()} / ${JOB_MAX.toLocaleString()}`;
  els.jobCount.classList.toggle('over', jobLen > JOB_MAX);
  els.bgCount.textContent = `${bgLen.toLocaleString()} / ${BACKGROUND_MAX.toLocaleString()}`;
  els.bgCount.classList.toggle('over', bgLen > BACKGROUND_MAX);
  const bg = els.background.value.trim().length;
  els.thinWarning.hidden = !(bg > 0 && bg < 120);
}

function updateKeyNotice() {
  els.keyNotice.hidden = Boolean(state.settings.apiKey);
}

/* ---------- resume upload ---------- */

function setFile(name) {
  state.fileName = name;
  els.fileName.textContent = name;
  els.fileChip.hidden = !name;
  els.filePick.hidden = Boolean(name);
}

function showFileError(message) {
  els.fileError.textContent = message;
  els.fileError.hidden = !message;
}

async function handleFile(file) {
  if (!file) return;
  showFileError('');
  const label = els.filePick.querySelector('.file-label');
  label.textContent = 'Reading…';
  try {
    const text = await readResume(file);
    els.background.value = text.slice(0, BACKGROUND_MAX);
    setFile(file.name);
    updateCounts();
    saveDraftSoon();
  } catch (error) {
    if (!(error instanceof ReadError)) console.error('Resume read failed:', error);
    setFile('');
    showFileError(error instanceof ReadError ? error.message : 'That file could not be read. Type your experience instead.');
  } finally {
    label.textContent = 'Upload your resume';
    els.resume.value = '';
  }
}

/* ---------- grab job post from the current tab ---------- */

function pageText() {
  const selected = String(getSelection() ?? '').trim();
  if (selected.length > 40) return selected;
  const root = document.querySelector('[class*="job-description" i], [id*="job-description" i], [class*="jobDescription"], article, main, [role="main"]') ?? document.body;
  return (root.innerText || '').trim();
}

async function grabFromPage() {
  showFormError('');
  // Must be the first call in the click handler so the user gesture is still live.
  const granted = await chrome.permissions.request({ origins: ['<all_urls>'] });
  if (!granted) {
    showFormError('Reading the page needs permission to access it. You can still paste the posting by hand.');
    return;
  }
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error('No active tab.');
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: pageText });
    const text = (result ?? '').replace(/\n{3,}/g, '\n\n').trim();
    if (!text) throw new Error('empty');
    setJob(text);
  } catch {
    showFormError('Could not read this page (browser pages and the Web Store cannot be read). Select the posting and copy it in instead.');
  }
}

function setJob(text) {
  els.job.value = text.slice(0, JOB_MAX);
  updateCounts();
  saveDraftSoon();
  els.job.focus();
}

async function takePendingSelection() {
  const { pendingJob } = await chrome.storage.session.get('pendingJob');
  if (!pendingJob) return;
  await chrome.storage.session.remove('pendingJob');
  setJob(pendingJob);
}

/* ---------- writing ---------- */

function showFormError(message) {
  els.formError.textContent = message;
  els.formError.hidden = !message;
}

function setBusy(busy) {
  state.busy = busy;
  els.write.disabled = busy;
  els.write.textContent = busy ? 'Writing…' : state.output ? 'Write another' : 'Write my cover letter';
  els.stop.hidden = !busy;
  els.output.setAttribute('aria-busy', String(busy));
}

function renderOutput() {
  const { body, gaps } = splitGaps(state.output);
  const has = Boolean(state.output);
  els.placeholder.hidden = has || state.busy;
  els.shimmer.hidden = has || !state.busy;
  els.letter.hidden = !has;
  els.letter.textContent = body;
  els.gaps.hidden = state.busy || gaps.length === 0;
  els.gapList.replaceChildren(
    ...gaps.map((gap) => Object.assign(document.createElement('li'), { textContent: gap })),
  );
  const done = has && !state.busy && body.trim().length > 0;
  els.copy.hidden = !done;
  els.outputActions.hidden = !done;
}

async function onSubmit(event) {
  event.preventDefault();
  if (state.busy) return;
  showFormError('');

  if (!els.job.value.trim()) {
    els.job.focus();
    showFormError('Paste the job post first.');
    return;
  }
  if (els.job.value.length > JOB_MAX || els.background.value.length > BACKGROUND_MAX) {
    showFormError('One of the fields is over its limit. Trim it and try again.');
    return;
  }
  if (!state.settings.apiKey) {
    openSettings();
    return;
  }

  const format = buildFormat({
    length: radioValue('length'),
    tone: radioValue('tone'),
    name: els.name.value,
    recipient: els.recipient.value,
  });
  const text = buildUserMessage(els.job.value, els.background.value, format);

  state.output = '';
  state.controller = new AbortController();
  setBusy(true);
  renderOutput();
  els.output.scrollIntoView({ behavior: 'smooth', block: 'start' });

  try {
    await writeLetter(
      { ...state.settings, text, signal: state.controller.signal },
      (soFar) => {
        state.output = soFar;
        renderOutput();
      },
    );
    await chrome.storage.local.set({ lastOutput: state.output });
  } catch (error) {
    if (!isAbort(error)) showFormError(describeError(error));
  } finally {
    state.controller = null;
    setBusy(false);
    renderOutput();
  }
}

/* ---------- copy and download ---------- */

let copyTimer;
async function copyLetter() {
  const tip = els.copy.nextElementSibling;
  const { body } = splitGaps(state.output);
  let ok = true;
  try {
    await navigator.clipboard.writeText(body.trim());
  } catch {
    ok = false;
  }
  clearTimeout(copyTimer);
  els.copy.removeAttribute('data-copied');
  tip.textContent = '';
  if (ok) els.copy.setAttribute('data-copied', '');
  requestAnimationFrame(() => (tip.textContent = ok ? 'Copied' : 'Copy failed'));
  copyTimer = setTimeout(() => {
    els.copy.removeAttribute('data-copied');
    tip.textContent = '';
  }, 2000);
}

function downloadLetter() {
  const { body } = splitGaps(state.output);
  const url = URL.createObjectURL(new Blob([`${body.trim()}\n`], { type: 'text/plain' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'cover-letter.txt' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- settings dialog ---------- */

function fillSelect(select, options) {
  select.replaceChildren(...options.map(({ value, label }) => new Option(label, value)));
}

function openSettings() {
  els.apiKey.value = state.settings.apiKey;
  els.model.value = state.settings.model;
  els.effort.value = state.settings.effort;
  els.settings.returnValue = '';
  els.settings.showModal();
  els.apiKey.focus();
}

async function onSettingsClose() {
  if (els.settings.returnValue !== 'save') return;
  state.settings = {
    apiKey: els.apiKey.value.trim(),
    model: els.model.value,
    effort: els.effort.value,
  };
  await chrome.storage.local.set({ settings: state.settings });
  updateKeyNotice();
}

/* ---------- wiring ---------- */

renderCards(els.lengthCards, 'length', LENGTHS);
renderCards(els.toneCards, 'tone', TONES);
fillSelect(els.model, MODELS.map((m) => ({ value: m.id, label: m.label })));
fillSelect(els.effort, EFFORTS.map((e) => ({ value: e, label: e[0].toUpperCase() + e.slice(1) })));

els.form.addEventListener('submit', onSubmit);
els.form.addEventListener('input', (event) => {
  if (event.target === els.background && state.fileName) setFile('');
  updateCounts();
  saveDraftSoon();
});
els.form.addEventListener('change', saveDraftSoon);
els.stop.addEventListener('click', () => state.controller?.abort());
els.grab.addEventListener('click', grabFromPage);
els.resume.addEventListener('change', () => handleFile(els.resume.files?.[0]));
els.clearFile.addEventListener('click', () => {
  setFile('');
  showFileError('');
  els.background.value = '';
  updateCounts();
  saveDraftSoon();
  els.resume.focus();
});

els.dropzone.addEventListener('dragover', (event) => {
  event.preventDefault();
  els.dropzone.classList.add('dragging');
});
els.dropzone.addEventListener('dragleave', () => els.dropzone.classList.remove('dragging'));
els.dropzone.addEventListener('drop', (event) => {
  event.preventDefault();
  els.dropzone.classList.remove('dragging');
  handleFile(event.dataTransfer?.files?.[0]);
});

els.copy.addEventListener('click', copyLetter);
els.download.addEventListener('click', downloadLetter);
els.openSettings.addEventListener('click', openSettings);
els.noticeSettings.addEventListener('click', openSettings);
els.settings.addEventListener('close', onSettingsClose);

chrome.storage.session.onChanged.addListener((changes) => {
  if (changes.pendingJob?.newValue) takePendingSelection();
});

await loadAll();
await takePendingSelection();
