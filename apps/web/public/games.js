// The daily trivia round on pwamart.com/games, the one home for our games.
// The round, play, score and leaderboard API lives on pit.world (CORS *); answers are scored there.
const root = document.querySelector('[data-pf-games]');

if (root) {
  const api = root.dataset.api || 'https://pit.world';
  const site = root.dataset.site || 'pwamart.com';
  const status = root.querySelector('[data-game-status]');
  const content = root.querySelector('[data-game-content]');
  const topic = root.querySelector('[data-game-topic]');
  const board = document.querySelector('[data-game-leaderboard]');
  const subscribeForm = document.querySelector('[data-games-subscribe]');
  const playerId = (() => {
    try {
      let id = localStorage.getItem('pf-games-player-v1');
      if (!id) { id = crypto.randomUUID(); localStorage.setItem('pf-games-player-v1', id); }
      return id;
    } catch { return crypto.randomUUID(); }
  })();

  const request = async (path, init) => {
    const response = await fetch(new URL(path, api), {
      ...init,
      headers: { accept: 'application/json', ...(init?.body ? { 'content-type': 'application/json' } : {}) },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'The game server is taking a break. Try again soon.');
    return data;
  };

  const h = (tag, attrs = {}, text = '') => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text) node.textContent = text;
    return node;
  };
  const showError = (error) => { status.textContent = error?.message || 'The round could not load.'; };

  const loadBoard = async () => {
    if (!board) return;
    try {
      const data = await request(`/api/games/leaderboard?${new URLSearchParams({ site })}`);
      board.replaceChildren();
      if (!data.scores?.length) { board.append(h('li', {}, 'No scores yet. You can be first.')); return; }
      for (const row of data.scores) {
        const item = h('li');
        item.append(h('strong', {}, `${row.name} · ${row.score}/10`), document.createTextNode(` · ${Math.round(row.durationMs / 1000)} sec`));
        board.append(item);
      }
    } catch {
      board.replaceChildren(h('li', {}, 'The board is unavailable right now.'));
    }
  };

  async function finish(playId, answers) {
    status.textContent = 'Last step: put your name on the board.';
    content.replaceChildren();
    let saved = '';
    try { saved = localStorage.getItem('pf-games-name') || ''; } catch {}
    const label = h('label', { for: 'games-player-name' }, 'Name for today’s board');
    const input = h('input', { id: 'games-player-name', class: 'games-name', maxlength: '24', autocomplete: 'nickname', required: 'required' });
    input.value = saved;
    const button = h('button', { class: 'btn primary', type: 'button' }, 'Save score');
    const row = h('div', { class: 'field-group' });
    row.append(input, button);
    content.append(label, row);
    button.addEventListener('click', async () => {
      const name = input.value.trim().slice(0, 24);
      if (!name) { input.focus(); return; }
      button.disabled = true;
      try {
        const result = await request('/api/games/score', { method: 'POST', body: JSON.stringify({ playId, playerId, name, answers }) });
        try { localStorage.setItem('pf-games-name', name); } catch {}
        status.textContent = `You scored ${result.score}/10. ${result.message || 'Nice round.'}`;
        content.replaceChildren(h('p', {}, 'Your score is on today’s board. Come back tomorrow for a fresh round.'));
        await loadBoard();
      } catch (error) { button.disabled = false; showError(error); }
    });
  }

  async function start() {
    status.textContent = 'Starting today’s round…';
    content.replaceChildren();
    try {
      const game = await request('/api/games/play', { method: 'POST', body: JSON.stringify({ site, playerId }) });
      if (game.alreadyPlayed) { status.textContent = 'You already played today’s round on this browser. A new one comes tomorrow.'; return; }
      const questions = game.round.questions;
      const answers = [];
      let current = 0;
      const draw = () => {
        if (current >= questions.length) { void finish(game.playId, answers); return; }
        status.textContent = `Question ${current + 1} of ${questions.length}`;
        const question = questions[current];
        const choices = h('div', { class: 'games-options' });
        question.options.forEach((choice, index) => {
          const button = h('button', { type: 'button' }, choice);
          button.addEventListener('click', () => { answers.push({ id: question.id, answer: index }); current++; draw(); }, { once: true });
          choices.append(button);
        });
        content.replaceChildren(h('h3', { class: 'games-question' }, question.prompt), choices);
        choices.querySelector('button')?.focus({ preventScroll: true });
      };
      draw();
    } catch (error) { showError(error); }
  }

  (async () => {
    try {
      const round = await request('/api/games/round');
      if (topic && round.topic) topic.textContent = `Today's theme: ${round.topic}`;
      status.textContent = 'Ten questions. One round a day.';
      const launch = h('button', { class: 'btn primary lg', type: 'button' }, 'Play today’s round');
      launch.addEventListener('click', () => { void start(); }, { once: true });
      content.replaceChildren(launch);
    } catch (error) { showError(error); }
  })();
  void loadBoard();

  if (subscribeForm) {
    const email = subscribeForm.querySelector('input[type="email"]');
    const feedback = subscribeForm.querySelector('[data-games-subscribe-status]');
    const button = subscribeForm.querySelector('button[type="submit"]');
    subscribeForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!email?.validity.valid) { email?.focus(); return; }
      button.disabled = true;
      feedback.textContent = 'Sending confirmation…';
      try {
        const response = await fetch(new URL('/api/subscribe', subscribeForm.dataset.api || api), {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify({ email: email.value.trim(), site: 'games.pit.world' }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.ok) throw new Error(result.error || 'Could not sign you up. Try again.');
        feedback.textContent = 'Check your inbox to confirm one daily game email.';
        subscribeForm.reset();
      } catch (error) {
        feedback.textContent = error.message || 'Could not sign you up. Try again.';
      } finally { button.disabled = false; }
    });
  }
}
