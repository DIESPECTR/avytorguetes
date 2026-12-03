import {brand, money, start, optionsFor, choose, addFree, blockBuyer, priceFor} from './dialogue.js';
import {listings} from './listings.js';
const root = document.querySelector('#app');
document.title = brand.name;
const key = 'avytorguetes.sessions.v1';
const sceneVersion = 2;
let sessions = {};
try { sessions = JSON.parse(sessionStorage.getItem(key)) || {}; } catch {}
// Older saves can have reached a branch that now ends before its sixth choice.
for (const item of listings) {
  const saved = sessions[item.id];
  if (item.scenes && saved && !saved.outcome && saved.dialogueVersion !== sceneVersion) {
    // Choice indexes from the old script cannot be replayed in the new scenes.
    delete sessions[item.id];
    continue;
  }
  if (!item.earlyEndings || saved?.outcome || !Array.isArray(saved?.answers)) continue;
  const route = saved.answers.join('');
  const ending = Object.entries(item.earlyEndings).find(([prefix]) => route.startsWith(prefix));
  if (ending) sessions[item.id] = {...saved,outcome:{won:false,text:ending[1]}};
}
let category = 'Все';
let query = '';
let pending;
let notice = '';
let draft = '';

function save(item, state) {
  sessions[item.id] = item.scenes ? {...state, dialogueVersion:sceneVersion} : state;
  try { sessionStorage.setItem(key, JSON.stringify(sessions)); } catch {}
}

function node(tag, content, className) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content !== undefined) element.append(content);
  return element;
}
function link(text, href, className) {
  const element = node('a', text, className);
  element.href = href;
  return element;
}
function button(text, onClick, className = '') {
  const element = node('button', text, className);
  element.type = 'button';
  element.addEventListener('click', onClick);
  return element;
}
function photo(item, loading = 'lazy') {
  const frame = node('div', undefined, 'photo');
  const img = node('img');
  img.src = '/photos/' + item.photo;
  img.alt = item.name;
  img.loading = loading;
  img.decoding = 'async';
  img.onerror = () => frame.replaceChildren(node('span','Фото недоступно','photo-error'));
  frame.append(img);
  return frame;
}
function priceLabel(item, amount = item.price) {
  return money(amount) + (item.id === 'flat' ? ' / месяц' : '');
}
function listingCard(item) {
  const card = link('', '#item/' + item.id, 'card');
  const body = node('div', undefined, 'card-body');
  body.append(node('strong', priceLabel(item), 'price'), node('h3', item.name), node('p', item.summary), node('small', item.location));
  card.append(photo(item), body);
  return card;
}
function renderFeed(main) {
  const hero = node('section', undefined, 'hero');
  hero.append(node('h1', brand.slogan));
  main.append(hero);
  const search = node('input');
  search.type = 'search';
  search.placeholder = 'Поиск по объявлениям';
  search.setAttribute('aria-label', search.placeholder);
  search.value = query;
  const filters = node('div', undefined, 'filters');
  const heading = node('h2', 'Свежие объявления');
  const count = node('span', undefined, 'muted');
  const bar = node('div', undefined, 'feed-title');
  bar.append(heading, count);
  const grid = node('div', undefined, 'grid');
  const update = () => {
    const normalize = text => text.toLocaleLowerCase('ru').replaceAll('ё','е');
    const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
    const matches = listings.filter(item => {
      if (category !== 'Все' && category !== item.category) return false;
      const keywords = normalize([item.name,item.summary,item.seller,item.category].join(' '));
      return words.every(word => keywords.includes(word));
    });
    const suffix = {one:'объявление',few:'объявления',many:'объявлений',other:'объявления'};
    count.textContent = matches.length+' '+suffix[new Intl.PluralRules('ru').select(matches.length)];
    grid.replaceChildren(...(matches.length ? matches.map(listingCard) : [node('p', 'По этому запросу ничего не нашлось.')]));
    for (const control of filters.children) control.setAttribute('aria-pressed', String(control.textContent === category));
  };
  search.oninput = () => { query = search.value; update(); };
  for (const value of ['Все', ...new Set(listings.map(item => item.category))]) {
    filters.append(button(value, () => { category = value; update(); }));
  }
  main.append(search, filters, bar, grid);
  update();
}
function renderListing(main, item) {
  const detail = node('article', undefined, 'detail');
  const body = node('div', undefined, 'detail-body');
  body.append(node('p', item.category + ' · ' + item.condition, 'muted'), node('h1', item.name),
    node('p', priceLabel(item), 'price'), node('p', item.description), node('p', item.location, 'muted'));
  const seller = node('aside', undefined, 'seller');
  seller.append(node('span', 'Продавец', 'muted'), node('strong', item.seller));
  body.append(seller, link(sessions[item.id] ? 'Открыть переписку' : 'Написать продавцу', '#chat/' + item.id, 'primary'));
  detail.append(photo(item, 'eager'), body);
  main.append(link('← Все объявления', '#', 'back'), detail);
}
// The chat view is built once per opened chat and then patched in place.
// Rebuilding it on every seller line swallowed taps (the button under the finger
// was replaced mid-tap) and killed scrolling (the log was recreated and forced down).
let chatView;
function chatLines(item, state) {
  return [['seller', item.intro], ...state.messages]
    .flatMap(([role, message]) => message.split('\n').filter(Boolean).map(line => [role, line]));
}
function resetChat(item) { cancelTurn(); draft=''; notice=''; save(item, start()); render(); }
function renderChat(main, item) {
  main.classList.add('chat-page');
  const chat = node('section', undefined, 'chat');
  const header = node('div', undefined, 'chat-header');
  const back = link('←', '#item/' + item.id, 'chat-back');
  back.setAttribute('aria-label', 'К объявлению');
  const avatar = node('span', item.seller.slice(0, 1), 'avatar');
  avatar.setAttribute('aria-hidden', 'true');
  const identity = node('div', undefined, 'identity');
  const price = node('span', '', 'chat-price');
  const subject = node('p', undefined, 'chat-subject');
  subject.append(link(item.name, '#item/' + item.id), price);
  identity.append(node('h1', item.seller), subject);
  header.append(back, avatar, identity, button('Заново', () => resetChat(item), 'quiet chat-reset'));
  const log = node('div', undefined, 'messages');
  log.setAttribute('role','log');
  const typing = node('p', item.seller + ' печатает', 'typing');
  typing.setAttribute('role', 'status');
  const bottom = node('div', undefined, 'chat-bottom');
  chat.append(header, log, bottom);
  main.append(chat);
  const view = chatView = {id:item.id, chat, log, price, typing, bottom, lines:[], bubbles:[], stick:true, mode:''};
  // Follow new messages only while the player is at the bottom of the log.
  log.addEventListener('scroll', () => { view.stick = log.scrollHeight - log.scrollTop - log.clientHeight < 48; }, {passive:true});
  updateChat(item, true);
}
function updateChat(item, first = false) {
  const view = chatView;
  const state = pending?.state || sessions[item.id] || start();
  view.price.textContent = ' · ' + priceLabel(item, priceFor(item, state));
  // Messages: keep the common prefix, drop what changed (reset), append the rest.
  const lines = chatLines(item, state);
  let same = 0;
  while (same < lines.length && same < view.lines.length
    && lines[same][0] === view.lines[same][0] && lines[same][1] === view.lines[same][1]) same++;
  for (const bubble of view.bubbles.splice(same)) bubble.remove();
  const added = lines.slice(same);
  for (const [index, [role, line]] of added.entries()) {
    const previous = same + index > 0 ? lines[same + index - 1][0] : '';
    // Consecutive lines from one side are grouped like in a messenger.
    const bubble = node('p', line, 'bubble ' + role + (previous === role ? ' cont' : ''));
    view.log.insertBefore(bubble, view.typing.isConnected ? view.typing : null);
    view.bubbles.push(bubble);
  }
  view.lines = lines;
  if (pending) view.log.append(view.typing); else view.typing.remove();
  const follow = first || view.stick || added.some(([role]) => role === 'buyer');
  // Bottom panel changes only with the phase, never per seller line.
  const outcomeKey = state.outcome ? JSON.stringify(state.outcome) : '';
  const mode = outcomeKey ? 'end:' + outcomeKey : pending ? 'wait' : 'turn:' + lines.length;
  const ended = Boolean(outcomeKey) && !view.mode.startsWith('end:');
  const hasControls = () => Boolean(view.controls) && view.controls.parentNode === view.bottom;
  if (mode !== view.mode) {
    if (mode === 'wait' && hasControls()) setBusy(view, true);
    else renderBottom(view, item, state);
    view.mode = mode;
  }
  if (hasControls()) {
    if (view.input.value !== draft) view.input.value = draft;
    view.feedback.textContent = notice;
  }
  const scroll = () => {
    if (follow) view.log.scrollTop = view.log.scrollHeight;
    // Mobile: the ending/alert sits below the log, bring it into view once.
    if (ended) view.bottom.firstElementChild?.scrollIntoView({block:'nearest', behavior:'smooth'});
  };
  if (first) requestAnimationFrame(scroll); else scroll();
}
function setBusy(view, busy) {
  // The text field stays enabled, so the mobile keyboard does not close mid-turn.
  for (const control of view.choices.children) control.disabled = busy;
  view.send.disabled = busy;
}
function controlsFor(view, item) {
  // The free-text form lives as long as the chat view: focus and keyboard survive turns.
  if (view.controls) return view.controls;
  const controls = node('div', undefined, 'controls');
  const choices = node('div', undefined, 'choices');
  const form = node('form', undefined, 'free');
  const input = node('input');
  input.type = 'text';
  input.maxLength = 400;
  input.required = true;
  input.placeholder = 'Своё сообщение…';
  input.setAttribute('aria-label', 'Написать своё сообщение');
  input.enterKeyHint = 'send';
  input.autocomplete = 'off';
  input.oninput = () => { draft = input.value; };
  const send = node('button', 'Отправить', 'primary');
  form.append(input, send);
  form.onsubmit = event => {
    event.preventDefault();
    if (!pending && draft.trim()) sendFree(item, sessions[item.id] || start());
  };
  const feedback = node('p', '', 'notice');
  feedback.setAttribute('role','status');
  controls.append(choices, form, feedback);
  Object.assign(view, {controls, choices, form, input, send, feedback});
  return controls;
}
function renderBottom(view, item, state) {
  const chat = view.bottom;
  if (state.outcome?.blocked) {
    const alert = node('section', undefined, 'security-alert');
    const warning = node('div');
    warning.setAttribute('role', 'alert');
    warning.append(node('strong', '🚨 СЛУЖБА БЕЗОПАСНОСТИ'),
      node('h2', 'ОБНАРУЖЕНА ПОПЫТКА ОБЩЕНИЯ ВНЕ ПЛАТФОРМЫ'),
      node('p', state.outcome.blocked === 'buyer'
        ? 'Ваш IP уже вычислен: подъезд № 0, квартира «понарошку». За вами выехал администратор. Лифт ждёт Марата.'
        : 'Администратор выехал за продавцом на служебной табуретке. Вам пока можно остаться.'),
      node('strong', state.outcome.blocked === 'buyer'
        ? 'ПОЛЬЗОВАТЕЛЬ ЗАБЛОКИРОВАН В ЭТОЙ ПЕРЕПИСКЕ.'
        : 'ПРОДАВЕЦ ЗАБЛОКИРОВАН В ЭТОЙ ПЕРЕПИСКЕ.'));
    alert.append(warning, link('Вернуться к объявлениям', '#', 'primary'));
    chat.replaceChildren(alert);
  } else if (state.outcome) {
    const ending = node('div', undefined, 'ending');
    ending.append(node('h2', state.outcome.won ? 'ПОЗДРАВЛЯЕМ!' : 'Сделка не состоялась'));
    if (state.outcome.won) {
      ending.append(node('p', item.id === 'flat' ? 'Вы сняли квартиру за '+priceLabel(item, priceFor(item,state))+'.' : 'Вы купили: '+item.name+' за '+money(priceFor(item,state))+'.'),
        node('p', item.id === 'flat' ? 'Вопрос о целесообразности переезда остаётся открытым.' : 'Вопрос о целесообразности покупки остаётся открытым.','muted'));
    }
    const next = listings[(listings.indexOf(item)+1) % listings.length];
    ending.classList.add(state.outcome.won ? 'won' : 'lost');
    ending.append(node('p', state.outcome.text));
    const actions = node('div', undefined, 'ending-actions');
    if (!state.outcome.won) {
      actions.append(button('Поторговаться ещё раз', () => resetChat(item), 'primary'));
    } else {
      actions.append(link('Продолжить покупки', '#', 'primary'));
    }
    actions.append(link('Следующий продавец →', '#item/' + next.id, 'quiet'));
    ending.append(actions);
    chat.replaceChildren(ending);
  } else {
    const controls = controlsFor(view, item);
    view.choices.replaceChildren(...optionsFor(item, state).map(([label], i) => button(label, () => {
      if (pending) return;
      notice = ''; draft = '';
      deliver(item, choose(item, state, i), beginTurn(state, label));
    })));
    setBusy(view, Boolean(pending));
    if (controls.parentNode !== chat) chat.replaceChildren(controls);
  }
}
function cancelTurn() {
  if (!pending) return;
  clearTimeout(pending.timer);
  pending.controller?.abort();
  pending = undefined;
}
function beginTurn(state, message, controller) {
  pending = {state:{...state, messages:[...state.messages, ['buyer', message]]}, controller, since:performance.now()};
  return pending;
}
function deliver(item, next, turn) {
  // Commit once: leaving or reloading skips playback, never loses a completed turn.
  save(item, next);
  if (next.outcome?.blocked) { cancelTurn(); render(); return; }
  const lines = next.messages.at(-1)[1].split('\n').filter(Boolean);
  let index = 0;
  function queue(elapsed = 0) {
    const line = lines[index];
    if (!line) { pending = undefined; render(); return; }
    const delay = Math.min(1500, 480 + line.length * 16);
    turn.timer = setTimeout(() => {
      if (pending !== turn) return;
      turn.state.messages.push(['seller', line]);
      index++;
      queue();
    }, Math.max(0, delay - elapsed));
    render();
  }
  queue(performance.now() - turn.since);
}
async function sendFree(item, state) {
  const message = draft.trim();
  notice = '';
  const blocked = blockBuyer(state, message);
  if (blocked !== state) {
    save(item, blocked);
    draft = '';
    render();
    return;
  }
  const controller = new AbortController();
  const turn = beginTurn(state, message, controller);
  draft = '';
  render();
  try {
    const response = await fetch('/api/reply', {
      method:'POST', headers:{'Content-Type':'application/json'}, signal:controller.signal,
      body:JSON.stringify({id:item.id, answers:state.answers, recent:state.messages.slice(-6), message})
    });
    if (!response.ok) throw new Error(String(response.status));
    const data = await response.json();
    if (pending !== turn) return;
    deliver(item, addFree(item, state, message, data.reply, data.option), turn);
  } catch (error) {
    if (pending !== turn) return;
    pending = undefined;
    // Keep anything typed while waiting; otherwise give the failed message back.
    if (!draft.trim()) draft = message;
    notice = error?.message === '429'
      ? 'Продавец устал от вашей переписки. Выберите реплику выше или вернитесь позже.'
      : error?.message === '503'
        ? 'Свободный чат сейчас недоступен. Выберите реплику выше.'
        : 'Сообщение не отправлено. Проверьте интернет или выберите реплику выше.';
    render();
  }
}
function render() {
  const [view,id] = location.hash.slice(1).split('/');
  const item = listings.find(entry => entry.id === id);
  // Same chat on screen: patch it instead of rebuilding the page.
  if (item && view === 'chat' && chatView?.id === item.id && chatView.chat.isConnected) {
    updateChat(item);
    return;
  }
  chatView = undefined;
  const header = node('header', undefined, 'top');
  const inner = node('div', undefined, 'top-inner');
  inner.append(link(brand.name, '#', 'brand'), link('Объявления', '#', 'top-link'));
  header.append(inner);
  const main = node('main');
  if (item && view === 'chat') renderChat(main,item);
  else if (item && view === 'item') renderListing(main,item);
  else renderFeed(main);
  const footer = node('footer', 'Независимая сатирическая игра. Все объявления и продавцы вымышлены.');
  root.replaceChildren(header,main,footer);
}
window.addEventListener('hashchange', () => { cancelTurn(); notice=''; draft=''; window.scrollTo(0,0); render(); });
render();
