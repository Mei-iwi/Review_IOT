'use strict';

const dataUrl = new URL('./data/', document.baseURI);
const questionTime = 45_000;
const main = document.querySelector('#app');
const dialog = document.querySelector('#confirm');
const announcement = document.querySelector('#announcement');
const mobile = matchMedia('(max-width: 660px)');
const cache = new Map();
const modeNames = {
  study: 'Kiểm tra từng câu',
  practice: 'Xem đáp án sau khi nộp',
  timed: 'Luyện thi · 45 giây/câu',
};
const historyKey = 'iot-huit-recent-results';
const historyLifetime = 7 * 24 * 60 * 60 * 1000;
const historyLimit = 6;
const historyDates = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
const statusNames = { correct: 'Đúng', wrong: 'Sai', blank: 'Bỏ qua' };

let entries = [];
let screen = 'loading';
let setup;
let round;
let filter;
let reviewed;
let requestId = 0;
let pendingAction;
let offline;
let recentResults = [];

function esc(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function dataFile(path) {
  const url = new URL(path, dataUrl);
  if (!url.href.startsWith(dataUrl.href)) throw new Error('Đường dẫn dữ liệu không hợp lệ.');
  return url.href;
}

async function readJson(name) {
  if (offline) {
    if (!Object.hasOwn(offline, name)) throw new Error('Thiếu tệp dữ liệu.');
    return offline[name];
  }
  const response = await fetch(dataFile(name));
  if (!response.ok) throw new Error(`Không thể đọc bộ câu hỏi (${response.status}).`);
  return response.json();
}

function readOfflineData() {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = dataFile('offline.js');
    script.onload = () => {
      offline = window.IOT_OFFLINE_DATA;
      if (offline) resolve();
      else reject(new Error('Không tìm thấy dữ liệu mở trực tiếp.'));
    };
    script.onerror = reject;
    document.head.append(script);
  });
}

function announce(text) {
  announcement.textContent = text;
}

function render(newScreen, html, moveFocus = true) {
  screen = newScreen;
  main.dataset.screen = newScreen;
  main.innerHTML = html;
  main.setAttribute('aria-busy', String(newScreen === 'loading'));
  if (moveFocus) {
    window.scrollTo({ top: 0, behavior: 'instant' });
    main.querySelector('h1')?.focus({ preventScroll: true });
  }
}

function modePicker(selected) {
  return `<fieldset class="mode-group">
    <legend>Chế độ làm bài</legend>
    ${Object.entries(modeNames).map(([id, label]) => `<label class="mode-choice">
      <input type="radio" name="mode" value="${id}" ${id === selected ? 'checked' : ''} required>
      <span>${label}</span>
    </label>`).join('')}
  </fieldset>`;
}

function loadRecentResults() {
  let stored = recentResults;
  try {
    const saved = JSON.parse(localStorage.getItem(historyKey) ?? '[]');
    if (Array.isArray(saved)) stored = [...saved, ...recentResults];
  } catch {
    // Keep this tab's results available when persistent storage is disabled.
  }

  const expiresBefore = Date.now() - historyLifetime;
  const seen = new Set();
  return stored.filter(item => {
    if (!item || !entries.some(entry => entry.id === item.bankId)
      || !Object.hasOwn(modeNames, item.mode)
      || !Number.isSafeInteger(item.finishedAt) || item.finishedAt <= expiresBefore || item.finishedAt > Date.now()) return false;
    const counts = [item.correct, item.wrong, item.blank];
    if (!counts.every(n => Number.isSafeInteger(n) && n >= 0)
      || counts.reduce((sum, n) => sum + n, 0) === 0) return false;
    const id = JSON.stringify([item.bankId, item.mode, item.finishedAt, ...counts]);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  }).sort((a, b) => b.finishedAt - a.finishedAt).slice(0, historyLimit);
}

function rememberResult() {
  recentResults = [{
    bankId: round.entry.id,
    mode: round.mode,
    finishedAt: Date.now(),
    ...round.stats,
  }, ...loadRecentResults()].slice(0, historyLimit);
  try {
    localStorage.setItem(historyKey, JSON.stringify(recentResults));
  } catch {
    // The summary remains available during this visit.
  }
}

function recentResultsHtml(results) {
  if (!results.length) return '';
  return `<section class="history-section" aria-labelledby="history-title">
    <div class="wrap">
      <h2 class="section-label" id="history-title" tabindex="-1">Kết quả gần đây</h2>
      <ul class="history-list">
        ${results.map(item => {
          const entry = entries.find(bank => bank.id === item.bankId);
          const total = item.correct + item.wrong + item.blank;
          const date = new Date(item.finishedAt);
          return `<li class="history-item">
            <div class="history-name">
              <strong>${esc(entryTitle(entry))}</strong>
              <span>${modeNames[item.mode]} <span aria-hidden="true">·</span>
              <time datetime="${date.toISOString()}">${esc(historyDates.format(date))}</time></span>
            </div>
            <dl class="history-stats">
              <div><dt>Đúng</dt><dd>${item.correct}/${total}</dd></div>
              <div><dt>Sai</dt><dd>${item.wrong}</dd></div>
              <div><dt>Bỏ qua</dt><dd>${item.blank}</dd></div>
            </dl>
          </li>`;
        }).join('')}
      </ul>
    </div>
  </section>`;
}

function home() {
  requestId++;
  setup = null;
  round = null;
  announce('');
  const results = loadRecentResults();
  render('home', `
    <section class="home-banner" aria-labelledby="home-title">
      <div class="wrap hero-content">
        <h1 class="home-title" id="home-title" tabindex="-1">Bộ câu hỏi ôn tập <span>IoT - HUIT</span></h1>
        <div class="hero-actions">
          <button type="button" class="button hero-primary" data-action="scroll-to" data-target="bank-title">Chọn bộ đề <span aria-hidden="true">↓</span></button>
          ${results.length ? '<button type="button" class="button hero-secondary" data-action="scroll-to" data-target="history-title">Kết quả gần đây</button>' : ''}
        </div>
      </div>
    </section>
    <section class="bank-section wrap" aria-labelledby="bank-title">
      <h2 class="section-label" id="bank-title" tabindex="-1">Nội dung ôn tập</h2>
      <div class="bank-grid">
        ${entries.map(entry => `<button type="button" class="bank-card" data-action="bank" data-bank="${esc(entry.id)}">
          <span class="bank-meta">
            <span class="bank-label">${entry.kind === 'chapter' ? `Chương ${entry.number}` : 'Đề bổ sung'}</span>
            <span>${entry.questionCount} câu</span>
          </span>
          <strong>${esc(entry.title)}</strong>
        </button>`).join('')}
      </div>
    </section>
    ${recentResultsHtml(results)}`);
}

function problem(message, action, label) {
  render('error', `<div class="notice notice-error" role="alert">
    <h1 tabindex="-1">Không tải được dữ liệu</h1>
    <p>${esc(message)}</p>
    <button class="button secondary" type="button" data-action="${action}">${label}</button>
  </div>`);
}

async function loadCatalogue() {
  render('loading', '<p class="notice">Đang tải bộ câu hỏi…</p>', false);
  try {
    if (location.protocol === 'file:' && !offline) await readOfflineData();
    const index = await readJson('index.json');
    entries = [
      ...index.chapters.map(entry => ({ ...entry, kind: 'chapter' })),
      ...(index.reviewSets ?? []).map(entry => ({ ...entry, kind: 'review' })),
    ];
    home();
  } catch (error) {
    console.error(error);
    problem('Kiểm tra xem thư mục data còn nằm cùng các file web rồi thử lại.', 'reload', 'Thử lại');
  }
}

function defaultCount(mode) {
  const total = setup.bank.questions.length;
  return mode === 'timed' ? Math.min(20, total) : total;
}

async function chooseBank(id) {
  const entry = entries.find(item => item.id === id);
  if (!entry) return;
  const token = ++requestId;
  render('loading', '<p class="notice">Đang mở bộ câu hỏi…</p>', false);
  try {
    if (!cache.has(id)) {
      const bank = await readJson(entry.file);
      if (!bank.questions?.length) throw new Error('Bộ câu hỏi trống.');
      cache.set(id, bank);
    }
    if (token !== requestId) return;
    setup = { entry, bank: cache.get(id), mode: null, count: 0, shuffle: false };
    setup.count = defaultCount();
    renderSetup();
  } catch (error) {
    if (token !== requestId) return;
    console.error(error);
    problem('Tệp câu hỏi của bộ này bị thiếu hoặc không đọc được.', 'home', 'Về bộ câu hỏi');
  }
}

function backButton() {
  return '<button class="button secondary back-button" type="button" data-action="home">Quay lại bộ câu hỏi</button>';
}

function renderSetup() {
  const { entry, bank, mode, count, shuffle } = setup;
  const total = bank.questions.length;
  const counts = [10, 20, 40].filter(n => n < total).concat(total);
  render('setup', `<section class="panel setup">
    ${backButton()}
    <h1 tabindex="-1">${esc(entryTitle(entry))}</h1>
    <form id="setup-form" class="setup-form">
      ${modePicker(mode)}
      <div class="setup-select">
        <label for="quantity">Số câu mỗi lượt</label>
        <select id="quantity">
          ${counts.map(n => `<option value="${n}" ${n === count ? 'selected' : ''}>
            ${n === total ? `Tất cả (${n})` : `${n} câu`}
          </option>`).join('')}
        </select>
      </div>
      <label class="check"><input type="checkbox" id="shuffle" ${shuffle ? 'checked' : ''}> Xáo trộn câu hỏi</label>
      <button class="button primary" type="submit" ${mode ? '' : 'disabled'}>Bắt đầu</button>
    </form>
  </section>`);
}

function entryTitle(entry) {
  return entry.kind === 'chapter' ? `Chương ${entry.number}. ${entry.title}` : entry.title;
}

function roundQuestions(bank, count, shuffle) {
  const questions = bank.questions.slice();
  if (shuffle) {
    for (let i = questions.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [questions[i], questions[j]] = [questions[j], questions[i]];
    }
  }
  return questions.slice(0, count);
}

function start(form) {
  if (screen !== 'setup') return;
  const mode = new FormData(form).get('mode');
  if (!Object.hasOwn(modeNames, mode)) return;
  setup.mode = mode;
  setup.count = Number(document.querySelector('#quantity').value);
  setup.shuffle = document.querySelector('#shuffle').checked;
  const questions = roundQuestions(setup.bank, setup.count, setup.shuffle);
  if (!questions.length) return;
  round = {
    entry: setup.entry, mode, questions, answers: new Map(), revealed: new Set(), current: 0,
    deadline: mode === 'timed' ? Date.now() + questionTime : 0,
  };
  renderQuiz();
}

function sourceLabel(ref) {
  if (ref.label) return ref.label;
  const unit = ref.unit === 'slide' ? 'Slide' : 'Trang';
  return `${unit} ${ref.start}${ref.end === ref.start ? '' : `–${ref.end}`}`;
}

function figure(question) {
  if (!question.image) return '';
  const { path, alt, sourceRef } = question.image;
  return `<figure class="figure">
    <img src="${esc(dataFile(path))}" alt="${esc(alt)}">
    <figcaption>${esc(sourceLabel(sourceRef))}</figcaption>
  </figure>`;
}

function fillProgress() {
  document.querySelector('#answered-count').textContent = `Đã làm ${round.answers.size}/${round.questions.length}`;
  document.querySelector('#progress-bar').value = round.answers.size;
}

function formattedTime(seconds) {
  return `0:${String(seconds).padStart(2, '0')}`;
}

function timerHtml() {
  const remaining = Math.ceil(Math.max(round.deadline - Date.now(), 0) / 1000);
  return `<div class="timer" id="timer" role="timer" aria-label="Thời gian còn lại">
    <span>Còn lại</span><strong>${formattedTime(remaining)}</strong>
  </div>`;
}

function answerStatus(i) {
  const question = round.questions[i];
  const choice = round.answers.get(question.id);
  if (!choice) return 'blank';
  return choice === question.correctChoiceId ? 'correct' : 'wrong';
}

function navigatorHtml(indices, current) {
  const timed = round.mode === 'timed';
  const buttons = indices.map(i => {
    const answered = round.answers.has(round.questions[i].id);
    const label = `Câu ${i+1}, ${answered ? 'đã làm' : 'chưa làm'}`;
    const classes = `${answered ? 'done' : ''} ${current === i ? 'current' : ''}`.trim();
    return timed
      ? `<span class="${classes}" title="${label}" ${current === i ? 'aria-current="step"' : ''}>${i+1}</span>`
      : `<button type="button" class="${classes}" data-action="jump" data-number="${i}"
          aria-label="${label}" ${current === i ? 'aria-current="step"' : ''}>${i+1}</button>`;
  }).join('');
  return `<aside class="panel navigator" aria-label="Danh sách câu">
    <details ${mobile.matches ? '' : 'open'}>
      <summary>Danh sách câu</summary>
      <h2>Danh sách câu</h2>
      <div class="number-grid" id="number-grid">${buttons}</div>
    </details>
  </aside>`;
}

function renderQuiz(focusFeedback = false) {
  const i = round.current;
  const q = round.questions[i];
  const total = round.questions.length;
  const timed = round.mode === 'timed';
  const revealed = round.revealed.has(q.id);
  const checking = round.mode === 'study' && !revealed;
  const last = i + 1 === total;
  const choice = round.answers.get(q.id);
  const indices = round.questions.map((_, position) => position);
  render('quiz', `
    <div class="quiz-head">
      <h1 tabindex="-1">${esc(entryTitle(round.entry))}</h1>
      ${backButton()}
    </div>
    <div class="quiz-head-row${timed ? ' timed-progress' : ''}">
      <div class="progress-wrap">
        <div class="progress-text">
          <span>Câu ${i+1}/${total}</span>
          <span id="answered-count">Đã làm ${round.answers.size}/${total}</span>
        </div>
        <progress id="progress-bar" aria-label="Số câu đã làm" value="${round.answers.size}" max="${total}"></progress>
      </div>
      ${timed ? timerHtml() : ''}
    </div>
    <div class="quiz-grid">
      <section class="panel question-card" aria-labelledby="question-prompt">
        <p class="question-number">Câu ${i+1}</p>
        <h2 id="question-prompt" tabindex="-1">${esc(q.prompt)}</h2>
        ${figure(q)}
        ${revealed ? gradedOptions(q) : `<div class="options" role="group" aria-label="Phương án trả lời">
          ${q.choices.map(c => `<button type="button" class="option" data-action="pick" data-letter="${esc(c.id)}"
            aria-pressed="${choice === c.id}"><span class="letter">${esc(c.id)}</span>
            <span class="option-text">${esc(c.text)}</span></button>`).join('')}
        </div>`}
        ${revealed ? answerDetails(q, answerStatus(i)) : ''}
        <div class="quiz-actions">
          <div>
            ${timed ? '' : `<button class="button secondary" type="button" data-action="previous" ${i === 0 ? 'disabled' : ''}>Câu trước</button>`}
            ${last ? '' : `<button class="button ${checking ? 'secondary' : 'primary'}" type="button" data-action="next">Câu tiếp</button>`}
          </div>
          <div>
            ${checking ? `<button class="button primary" type="button" data-action="check" ${choice ? '' : 'disabled'}>Kiểm tra đáp án</button>` : ''}
            <button class="button ${last && !checking ? 'primary' : 'secondary'}" type="button" data-action="submit">Nộp bài</button>
          </div>
        </div>
      </section>
      ${navigatorHtml(indices, i)}
    </div>`, false);
  if (focusFeedback) {
    document.querySelector('#answer-feedback').focus();
  } else {
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.querySelector('#question-prompt').focus({ preventScroll: true });
  }
  scrollNavigator();
}

function scrollNavigator() {
  const grid = document.querySelector('#number-grid');
  const active = grid?.querySelector('.current');
  if (!active || !grid.clientHeight) return;
  if (active.offsetTop < grid.offsetTop + grid.scrollTop ||
      active.offsetTop + active.offsetHeight > grid.offsetTop + grid.scrollTop + grid.clientHeight) {
    grid.scrollTop = active.offsetTop - grid.offsetTop - grid.clientHeight / 2;
  }
}

function chooseAnswer(letter) {
  if (syncTimer()) return;
  const question = round.questions[round.current];
  if (round.revealed.has(question.id) || !question.choices.some(c => c.id === letter)) return;
  round.answers.set(question.id, letter);
  for (const option of main.querySelectorAll('[data-action="pick"]')) {
    option.setAttribute('aria-pressed', String(option.dataset.letter === letter));
  }
  const number = document.querySelector('#number-grid .current');
  number.classList.add('done');
  const status = `Câu ${round.current+1}, đã làm`;
  if (number.tagName === 'BUTTON') number.setAttribute('aria-label', status);
  else number.title = status;
  fillProgress();
  const checkButton = main.querySelector('[data-action="check"]');
  if (checkButton) checkButton.disabled = false;
}

function checkAnswer() {
  const question = round.questions[round.current];
  if (round.mode !== 'study' || round.revealed.has(question.id) || !round.answers.has(question.id)) return;
  round.revealed.add(question.id);
  renderQuiz(true);
}

function goTo(position) {
  if (syncTimer()) return;
  if (!Number.isInteger(position) || position < 0 || position >= round.questions.length) return;
  if (round.mode === 'timed') {
    if (position !== round.current + 1) return;
    round.deadline = Date.now() + questionTime;
  }
  round.current = position;
  renderQuiz();
}

function syncTimer() {
  if (screen !== 'quiz' || round.mode !== 'timed') return false;
  const now = Date.now();
  if (now >= round.deadline) {
    const passed = Math.floor((now - round.deadline) / questionTime) + 1;
    const index = round.current + passed;
    if (index >= round.questions.length) {
      finish(true);
    } else {
      const previous = round.current + 1;
      round.current = index;
      round.deadline += passed * questionTime;
      renderQuiz();
      announce(`Hết thời gian câu ${previous}. Đang ở câu ${index+1}.`);
    }
    return true;
  }
  const seconds = Math.ceil((round.deadline - now) / 1000);
  const timer = document.querySelector('#timer');
  if (timer) {
    const label = formattedTime(seconds);
    if (timer.lastElementChild.textContent !== label) timer.lastElementChild.textContent = label;
    timer.classList.toggle('urgent', seconds <= 10);
  }
  return false;
}

function confirmAction(title, text, button, action) {
  if (dialog.open) return;
  pendingAction = action;
  dialog.returnValue = 'cancel';
  document.querySelector('#confirm-title').textContent = title;
  document.querySelector('#confirm-text').textContent = text;
  document.querySelector('#confirm-action').textContent = button;
  dialog.showModal();
}

function submit() {
  if (syncTimer()) return;
  const missing = round.questions.length - round.answers.size;
  if (!missing) {
    finish();
    return;
  }
  confirmAction('Nộp bài?', `Còn ${missing} câu chưa trả lời.`, 'Nộp bài', () => finish());
}

function leave() {
  if (screen === 'quiz' && round) {
    confirmAction('Rời lượt làm này?', 'Các lựa chọn trong lượt làm hiện tại sẽ bị xóa.', 'Rời lượt làm', home);
  } else if (entries.length) {
    home();
  }
}

function finish(timedOut = false) {
  if (screen !== 'quiz') return;
  const stats = { correct: 0, wrong: 0, blank: 0 };
  for (let i = 0; i < round.questions.length; i++) stats[answerStatus(i)]++;
  round.stats = stats;
  rememberResult();
  filter = 'all';
  reviewed = 0;
  if (dialog.open) {
    pendingAction = null;
    dialog.close('cancel');
  }
  renderResult(timedOut);
  announce(timedOut ? 'Hết giờ. Đã tự động nộp bài.' : 'Đã nộp bài.');
}

function renderResult(timedOut) {
  const { questions, stats } = round;
  const total = questions.length;
  const percent = Math.round(stats.correct * 100 / total);
  render('result', `<section class="panel result-summary">
    <div class="result-title">
      <h1 tabindex="-1">Kết quả</h1>
      ${timedOut ? '<span class="status-pill wrong">Hết giờ</span>' : ''}
    </div>
    <div class="result-stats" aria-label="Điểm và số câu">
      <div class="stat"><strong>${percent}%</strong><span>Điểm</span></div>
      <div class="stat"><strong>${stats.correct}/${total}</strong><span>Đúng</span></div>
      <div class="stat wrong"><strong>${stats.wrong}</strong><span>Sai</span></div>
      <div class="stat"><strong>${stats.blank}</strong><span>Bỏ qua</span></div>
    </div>
    <div class="result-menu">
      <button class="button primary" type="button" data-action="retry">Làm lại</button>
      ${backButton()}
    </div>
  </section>
  <div class="review-head">
    <h2>Kết quả từng câu</h2>
    <div class="filters" role="group" aria-label="Lọc kết quả">
      <button type="button" data-action="filter" data-filter="all" aria-pressed="true">Tất cả</button>
      <button type="button" data-action="filter" data-filter="correct" aria-pressed="false">Đúng</button>
      <button type="button" data-action="filter" data-filter="wrong" aria-pressed="false">Sai</button>
      <button type="button" data-action="filter" data-filter="blank" aria-pressed="false">Bỏ qua</button>
    </div>
  </div>
  <div id="review-area"></div>`);
  renderReview();
}

function reviewIndices() {
  return round.questions.map((_, i) => i).filter(i => filter === 'all' || answerStatus(i) === filter);
}

function answerLink(question) {
  const citation = question.answerReference;
  if (!citation) return '';
  const url = new URL(citation.url);
  return url.protocol === 'https:'
    ? `<a rel="noopener noreferrer" target="_blank" class="source-link" href="${esc(url.href)}">${esc(citation.label)}</a>` : '';
}

function answerLabel() {
  return round.entry.answerKey === 'suggested' ? 'Đáp án tham khảo' : 'Đáp án đúng';
}

function gradedOptions(question) {
  const chosenId = round.answers.get(question.id);
  return `<div class="options" role="group" aria-label="Kết quả từng phương án">
    ${question.choices.map(choice => {
      const correct = choice.id === question.correctChoiceId;
      const chosen = choice.id === chosenId;
      const labels = [correct ? answerLabel() : '', chosen ? 'Bạn chọn' : ''].filter(Boolean);
      return `<div class="option ${correct ? 'correct' : chosen ? 'wrong' : ''}">
        <span class="letter">${esc(choice.id)}</span>
        <span class="option-text">${esc(choice.text)}${labels.length
          ? `<br><span class="option-result">${labels.join(' · ')}</span>` : ''}</span>
      </div>`;
    }).join('')}
  </div>`;
}

function answerDetails(question, status) {
  const refs = (question.sourceRefs ?? []).map(sourceLabel).join(', ');
  return `<section id="answer-feedback" class="explanation" tabindex="-1" aria-label="Đáp án và giải thích">
    <p class="result-status ${status}">${statusNames[status]} · ${answerLabel()} ${esc(question.correctChoiceId)}</p>
    ${question.explanation ? `<p>${esc(question.explanation)}</p>` : ''}
    ${refs ? `<p class="muted small">${esc(refs)}</p>` : ''}
    ${answerLink(question)}
  </section>`;
}

function resultList(indices) {
  return `<div class="panel result-list" role="group" aria-label="Kết quả các câu">
    ${indices.map(i => {
      const q = round.questions[i];
      const status = answerStatus(i);
      const correct = q.choices.find(choice => choice.id === q.correctChoiceId);
      return `<button type="button" class="result-row" data-action="review-jump" data-number="${i}"
          ${i === reviewed ? 'aria-current="true"' : ''}>
        <span class="result-row-title"><strong>Câu ${i+1}</strong>
          <span class="status-pill ${status}">${statusNames[status]}</span>
        </span>
        ${status === 'wrong' ? `<span class="result-answer">${answerLabel()} <b>${esc(correct.id)}.</b> ${esc(correct.text)}</span>` : ''}
      </button>`;
    }).join('')}
  </div>`;
}

function renderReview(focus = false) {
  const area = document.querySelector('#review-area');
  const scrollTop = focus ? (area.querySelector('.result-list')?.scrollTop ?? 0) : 0;
  const indices = reviewIndices();
  if (!indices.length) {
    area.innerHTML = `<p class="notice">Không có kết quả trong mục này.</p>`;
    return;
  }
  if (!indices.includes(reviewed)) reviewed = indices[0];
  const q = round.questions[reviewed];
  const status = answerStatus(reviewed);
  const position = indices.indexOf(reviewed);
  area.innerHTML = `<div class="result-grid">
    ${resultList(indices)}
    <section class="panel question-card" aria-labelledby="review-prompt">
      <p class="question-number">Câu ${reviewed+1}${reviewed + 1 === q.number ? '' : ` · Câu gốc ${q.number}`}</p>
      <h2 id="review-prompt" tabindex="-1">${esc(q.prompt)}</h2>
      ${figure(q)}
      ${gradedOptions(q)}
      ${answerDetails(q, status)}
      <div class="quiz-actions">
        <button class="button secondary" type="button" data-action="review-jump" data-number="${indices[position-1] ?? ''}" ${position === 0 ? 'disabled' : ''}>Câu trước</button>
        <button class="button secondary" type="button" data-action="review-jump" data-number="${indices[position+1] ?? ''}" ${position === indices.length-1 ? 'disabled' : ''}>Câu tiếp</button>
      </div>
    </section>
  </div>`;
  const list = area.querySelector('.result-list');
  list.scrollTop = scrollTop;
  const current = list.querySelector('[aria-current="true"]');
  const row = current.getBoundingClientRect();
  const bounds = list.getBoundingClientRect();
  if (row.top < bounds.top) list.scrollTop += row.top - bounds.top;
  if (row.bottom > bounds.bottom && row.height < list.clientHeight) {
    list.scrollTop += row.bottom - bounds.bottom;
  }
  if (focus) document.querySelector('#review-prompt').focus();
}

main.addEventListener('submit', event => {
  if (event.target.id !== 'setup-form') return;
  event.preventDefault();
  start(event.target);
});

main.addEventListener('change', event => {
  const input = event.target;
  if (screen !== 'setup' || input.name !== 'mode' || !input.checked) return;
  const quantity = input.form.querySelector('#quantity');
  if (Number(quantity.value) === defaultCount(setup.mode)) {
    quantity.value = defaultCount(input.value);
  }
  setup.mode = input.value;
  input.form.querySelector('button[type="submit"]').disabled = false;
});

main.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (!button || button.disabled) return;
  const data = button.dataset;
  switch (data.action) {
    case 'reload': loadCatalogue(); break;
    case 'home': leave(); break;
    case 'scroll-to': {
      const target = document.getElementById(data.target);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'start' });
      break;
    }
    case 'bank': chooseBank(data.bank); break;
    case 'pick': if (screen === 'quiz') chooseAnswer(data.letter); break;
    case 'previous': if (screen === 'quiz') goTo(round.current - 1); break;
    case 'next': if (screen === 'quiz') goTo(round.current + 1); break;
    case 'check': if (screen === 'quiz') checkAnswer(); break;
    case 'jump': if (screen === 'quiz') goTo(Number(data.number)); break;
    case 'submit': if (screen === 'quiz') submit(); break;
    case 'retry':
      if (screen === 'result') {
        round = null;
        renderSetup();
      }
      break;
    case 'filter':
      if (screen !== 'result') break;
      filter = data.filter;
      for (const option of main.querySelectorAll('[data-action="filter"]')) {
        option.setAttribute('aria-pressed', String(option.dataset.filter === filter));
      }
      renderReview();
      break;
    case 'review-jump':
      if (screen === 'result') {
        reviewed = Number(data.number);
        renderReview(true);
      }
      break;
  }
});

dialog.addEventListener('close', () => {
  const action = pendingAction;
  pendingAction = null;
  if (dialog.returnValue === 'accept') action?.();
});

document.querySelector('#home').addEventListener('click', leave);
document.querySelector('#back-to-top').addEventListener('click', () => {
  main.querySelector('h1')?.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
});
mobile.addEventListener('change', event => {
  for (const navigator of main.querySelectorAll('.navigator details')) navigator.open = !event.matches;
});
document.addEventListener('visibilitychange', syncTimer);
setInterval(syncTimer, 200);
loadCatalogue();
