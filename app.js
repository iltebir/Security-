// ---------- Service worker ----------
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

// ---------- Domains (official SY0-701 exam blueprint) ----------
const DOMAINS = [
  { id: 1, name: 'General Security Concepts', weight: 12 },
  { id: 2, name: 'Threats, Vulnerabilities & Mitigations', weight: 22 },
  { id: 3, name: 'Security Architecture', weight: 18 },
  { id: 4, name: 'Security Operations', weight: 28 },
  { id: 5, name: 'Security Program Management & Oversight', weight: 20 },
];
const EXAM_LENGTH = 90;         // real SY0-701 exam: up to 90 questions
const EXAM_SECONDS = 90 * 60;   // 90 minutes
const EXAM_PASS_PCT = 83;       // approximate: CompTIA's 750/900 scaled score

// ---------- State ----------
const STORAGE_KEY = 'sy0701_progress_v1';
let QUESTIONS = [];               // full bank, loaded from questions.json
let progress = loadProgress();    // { [id]: {status:'mastered'|'seen', flagged:bool} }
let queue = [];                   // array of question objects for the active session
let qIndex = 0;                   // pointer into queue
let selected = new Set();         // currently selected option letters
let answered = false;             // has current question been submitted
let sessionCorrect = 0;
let sessionTotal = 0;
let examMode = false;
let examAnswers = [];             // { q, correct(bool) } per answered question, exam mode only
let examTimerId = null;
let examSecondsLeft = 0;

function loadProgress() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch { return {}; }
}
function saveProgress() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
}

// ---------- DOM refs ----------
const screenHome = document.getElementById('screen-home');
const screenQuiz = document.getElementById('screen-quiz');
const screenDone = document.getElementById('screen-done');
const screenExamResult = document.getElementById('screen-exam-result');
const domainMenu = document.getElementById('domain-menu');
const btnExam = document.getElementById('btn-exam');
const examTimerEl = document.getElementById('exam-timer');

const ringFill = document.getElementById('ring-fill');
const ringPct = document.getElementById('ring-pct');
const statMastered = document.getElementById('stat-mastered');
const statSeen = document.getElementById('stat-seen');
const statNew = document.getElementById('stat-new');
const statFlagged = document.getElementById('stat-flagged');
const continueSub = document.getElementById('continue-sub');
const missedSub = document.getElementById('missed-sub');
const flaggedSub = document.getElementById('flagged-sub');

const qCounter = document.getElementById('q-counter');
const qMulti = document.getElementById('q-multi');
const qText = document.getElementById('q-text');
const qOptions = document.getElementById('q-options');
const progressFill = document.getElementById('progress-fill');
const feedback = document.getElementById('feedback');
const feedbackBanner = document.getElementById('feedback-banner');
const feedbackExplanation = document.getElementById('feedback-explanation');
const btnSubmit = document.getElementById('btn-submit');
const btnNext = document.getElementById('btn-next');
const btnFlag = document.getElementById('btn-flag');
const btnExit = document.getElementById('btn-exit');
const doneSummary = document.getElementById('done-summary');

const RING_CIRC = 2 * Math.PI * 52;

// ---------- Boot ----------
fetch('questions.json')
  .then(r => r.json())
  .then(data => {
    QUESTIONS = data;
    renderHome();
  })
  .catch(() => {
    qText.textContent = 'Could not load the question bank. Reload the page.';
  });

// ---------- Home rendering ----------
function renderHome() {
  const total = QUESTIONS.length;
  let mastered = 0, seen = 0, flagged = 0;
  QUESTIONS.forEach(q => {
    const p = progress[q.id];
    if (!p) return;
    if (p.status === 'mastered') mastered++;
    else if (p.status === 'seen') seen++;
    if (p.flagged) flagged++;
  });
  const untouched = total - mastered - seen;
  const pct = total ? Math.round((mastered / total) * 100) : 0;

  statMastered.textContent = mastered;
  statSeen.textContent = seen;
  statNew.textContent = untouched;
  statFlagged.textContent = flagged;
  ringPct.textContent = pct + '%';
  ringFill.style.strokeDashoffset = RING_CIRC - (RING_CIRC * pct / 100);

  missedSub.textContent = `${seen} question${seen === 1 ? '' : 's'} to review`;
  flaggedSub.textContent = `${flagged} flagged`;

  const nextUnseenIdx = QUESTIONS.findIndex(q => !progress[q.id]);
  if (nextUnseenIdx === -1) {
    continueSub.textContent = 'All questions attempted — nice work';
  } else {
    continueSub.textContent = `Start from question ${QUESTIONS[nextUnseenIdx].id}`;
  }

  renderDomainMenu();
}

function renderDomainMenu() {
  domainMenu.innerHTML = '';
  DOMAINS.forEach(d => {
    const qs = QUESTIONS.filter(q => q.domain === d.id);
    const mastered = qs.filter(q => progress[q.id] && progress[q.id].status === 'mastered').length;
    const btn = document.createElement('button');
    btn.className = 'menu-btn domain-btn';
    btn.innerHTML = `
      <span class="menu-btn-title">
        <span>${d.name}</span>
        <span class="domain-progress">${mastered}/${qs.length}</span>
      </span>
      <span class="menu-btn-sub">${d.weight}% of the exam</span>`;
    btn.addEventListener('click', () => startSession('domain', d.id));
    domainMenu.appendChild(btn);
  });
}

btnExam.addEventListener('click', () => startSession('exam'));

document.querySelectorAll('.menu-btn[data-mode]').forEach(btn => {
  btn.addEventListener('click', () => startSession(btn.dataset.mode));
});

document.getElementById('btn-reset').addEventListener('click', () => {
  if (confirm('This clears all progress, flags, and stats. Continue?')) {
    progress = {};
    saveProgress();
    renderHome();
  }
});

// ---------- Session building ----------
function startSession(mode, domainId) {
  let list;
  examMode = false;

  if (mode === 'sequential') {
    list = [...QUESTIONS];
  } else if (mode === 'continue') {
    const idx = QUESTIONS.findIndex(q => !progress[q.id]);
    list = idx === -1 ? shuffle([...QUESTIONS]) : QUESTIONS.slice(idx);
  } else if (mode === 'random') {
    list = shuffle([...QUESTIONS]);
  } else if (mode === 'missed') {
    list = QUESTIONS.filter(q => progress[q.id] && progress[q.id].status === 'seen');
    if (!list.length) { alert('No missed questions yet — nothing to review.'); return; }
  } else if (mode === 'flagged') {
    list = QUESTIONS.filter(q => progress[q.id] && progress[q.id].flagged);
    if (!list.length) { alert('No flagged questions yet.'); return; }
  } else if (mode === 'domain') {
    list = shuffle(QUESTIONS.filter(q => q.domain === domainId));
  } else if (mode === 'exam') {
    startExam();
    return;
  } else {
    list = [...QUESTIONS];
  }

  queue = list;
  qIndex = 0;
  sessionCorrect = 0;
  sessionTotal = 0;
  showScreen('quiz');
  renderQuestion();
}

// ---------- Exam simulation ----------
function startExam() {
  examMode = true;
  examAnswers = [];
  // Build a weighted, shuffled set of EXAM_LENGTH questions matching the
  // real domain blueprint as closely as the bank allows.
  const perDomain = DOMAINS.map(d => ({
    id: d.id,
    count: Math.round(EXAM_LENGTH * d.weight / 100),
    pool: shuffle(QUESTIONS.filter(q => q.domain === d.id))
  }));
  let list = [];
  perDomain.forEach(d => list.push(...d.pool.slice(0, d.count)));
  // top up / trim to exactly EXAM_LENGTH
  if (list.length < EXAM_LENGTH) {
    const used = new Set(list.map(q => q.id));
    const rest = shuffle(QUESTIONS.filter(q => !used.has(q.id)));
    list.push(...rest.slice(0, EXAM_LENGTH - list.length));
  }
  list = shuffle(list.slice(0, EXAM_LENGTH));

  queue = list;
  qIndex = 0;
  sessionCorrect = 0;
  sessionTotal = 0;
  examSecondsLeft = EXAM_SECONDS;
  showScreen('quiz');
  renderQuestion();
  examTimerEl.classList.remove('hidden');
  clearInterval(examTimerId);
  examTimerId = setInterval(tickExamTimer, 1000);
}

function tickExamTimer() {
  examSecondsLeft--;
  if (examSecondsLeft <= 0) {
    clearInterval(examTimerId);
    examSecondsLeft = 0;
    updateExamTimerDisplay();
    finishExam();
    return;
  }
  updateExamTimerDisplay();
}

function updateExamTimerDisplay() {
  const m = Math.floor(examSecondsLeft / 60);
  const s = examSecondsLeft % 60;
  examTimerEl.textContent = `${m}:${String(s).padStart(2, '0')}`;
  examTimerEl.classList.toggle('low', examSecondsLeft <= 300);
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function showScreen(name) {
  screenHome.classList.toggle('hidden', name !== 'home');
  screenQuiz.classList.toggle('hidden', name !== 'quiz');
  screenDone.classList.toggle('hidden', name !== 'done');
  screenExamResult.classList.toggle('hidden', name !== 'exam-result');
  if (name !== 'quiz') examTimerEl.classList.add('hidden');
  if (name === 'home') renderHome();
}

// ---------- Quiz rendering ----------
function renderQuestion() {
  const q = queue[qIndex];
  selected = new Set();
  answered = false;

  qCounter.textContent = `Question ${qIndex + 1} of ${queue.length} · #${q.id}`;
  qMulti.classList.toggle('hidden', q.correct.length < 2);
  if (q.correct.length >= 2) qMulti.textContent = `Choose ${q.correct.length}`;
  qText.textContent = q.question;
  progressFill.style.width = `${((qIndex) / queue.length) * 100}%`;

  const flagged = progress[q.id] && progress[q.id].flagged;
  btnFlag.classList.toggle('active', !!flagged);

  qOptions.innerHTML = '';
  Object.entries(q.options).forEach(([letter, text]) => {
    const el = document.createElement('div');
    el.className = 'option';
    el.dataset.letter = letter;
    el.innerHTML = `<span class="option-letter">${letter}</span><span class="option-text"></span>`;
    el.querySelector('.option-text').textContent = text;
    el.addEventListener('click', () => toggleOption(letter));
    qOptions.appendChild(el);
  });

  feedback.classList.add('hidden');
  feedbackExplanation.classList.add('hidden');
  btnSubmit.classList.remove('hidden');
  btnSubmit.disabled = true;
  btnSubmit.textContent = examMode ? 'Answer & next' : 'Check answer';
  btnNext.classList.add('hidden');
}

function toggleOption(letter) {
  if (answered) return;
  const q = queue[qIndex];
  const multi = q.correct.length >= 2;

  if (multi) {
    if (selected.has(letter)) selected.delete(letter);
    else selected.add(letter);
  } else {
    selected = new Set([letter]);
  }

  qOptions.querySelectorAll('.option').forEach(el => {
    el.classList.toggle('selected', selected.has(el.dataset.letter));
  });
  btnSubmit.disabled = selected.size === 0;
}

btnFlag.addEventListener('click', () => {
  const q = queue[qIndex];
  const p = progress[q.id] || { status: null, flagged: false };
  p.flagged = !p.flagged;
  progress[q.id] = p;
  saveProgress();
  btnFlag.classList.toggle('active', p.flagged);
});

btnSubmit.addEventListener('click', submitAnswer);

function submitAnswer() {
  const q = queue[qIndex];
  answered = true;
  const correctSet = new Set(q.correct);
  const isCorrect = correctSet.size === selected.size &&
    [...correctSet].every(l => selected.has(l));

  // record progress silently either way
  const p = progress[q.id] || { status: null, flagged: false };
  p.status = isCorrect ? 'mastered' : 'seen';
  progress[q.id] = p;
  saveProgress();
  sessionTotal++;
  if (isCorrect) sessionCorrect++;

  if (examMode) {
    examAnswers.push({ q, correct: isCorrect });
    goToNextQuestion();
    return;
  }

  qOptions.querySelectorAll('.option').forEach(el => {
    const letter = el.dataset.letter;
    el.classList.add('disabled');
    if (correctSet.has(letter)) {
      el.classList.add('correct');
    } else if (selected.has(letter)) {
      el.classList.add('incorrect');
    } else {
      el.classList.add('dim');
    }
  });

  feedback.classList.remove('hidden');
  feedbackBanner.textContent = isCorrect
    ? 'Correct'
    : `Not quite — correct answer: ${q.correct.join(', ')}`;
  feedbackBanner.className = 'feedback-banner ' + (isCorrect ? 'correct' : 'incorrect');

  if (q.explanation && q.explanation.trim()) {
    feedbackExplanation.textContent = q.explanation;
    feedbackExplanation.classList.remove('hidden');
  }

  btnSubmit.classList.add('hidden');
  btnNext.classList.remove('hidden');
  progressFill.style.width = `${((qIndex + 1) / queue.length) * 100}%`;
}

function goToNextQuestion() {
  qIndex++;
  if (qIndex >= queue.length) {
    if (examMode) finishExam(); else finishSession();
  } else {
    renderQuestion();
  }
}

btnNext.addEventListener('click', goToNextQuestion);

btnExit.addEventListener('click', () => {
  const msg = examMode
    ? 'Leave the exam simulation? Your progress so far will not be scored.'
    : 'Leave this set? Your progress so far is saved.';
  if (confirm(msg)) {
    if (examMode) { clearInterval(examTimerId); examMode = false; }
    showScreen('home');
  }
});

function finishSession() {
  const pct = sessionTotal ? Math.round((sessionCorrect / sessionTotal) * 100) : 0;
  doneSummary.textContent = `You answered ${sessionCorrect} of ${sessionTotal} correctly (${pct}%).`;
  showScreen('done');
}

document.getElementById('btn-done-home').addEventListener('click', () => showScreen('home'));

// ---------- Exam scoring ----------
function finishExam() {
  clearInterval(examTimerId);
  examMode = false;

  const total = examAnswers.length;
  const correctCount = examAnswers.filter(a => a.correct).length;
  const pct = total ? Math.round((correctCount / total) * 100) : 0;
  const passed = pct >= EXAM_PASS_PCT;

  const verdictEl = document.getElementById('exam-verdict');
  verdictEl.textContent = passed ? 'PASS' : 'FAIL';
  verdictEl.className = 'exam-verdict ' + (passed ? 'pass' : 'fail');

  document.getElementById('exam-score').textContent =
    `${correctCount} / ${total} correct (${pct}%) — passing mark is roughly ${EXAM_PASS_PCT}%`;

  const breakdown = document.getElementById('exam-domain-breakdown');
  breakdown.innerHTML = '';
  DOMAINS.forEach(d => {
    const answers = examAnswers.filter(a => a.q.domain === d.id);
    if (!answers.length) return;
    const dCorrect = answers.filter(a => a.correct).length;
    const dPct = Math.round((dCorrect / answers.length) * 100);
    const row = document.createElement('div');
    row.className = 'exam-domain-row';
    row.innerHTML = `
      <div class="exam-domain-label"><span>${d.name}</span><b>${dCorrect}/${answers.length}</b></div>
      <div class="exam-domain-bar"><div class="exam-domain-bar-fill" style="width:${dPct}%"></div></div>`;
    breakdown.appendChild(row);
  });

  showScreen('exam-result');
}

document.getElementById('btn-exam-home').addEventListener('click', () => showScreen('home'));
