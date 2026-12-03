export const brand = {name: 'Авы.торгуетесь?', slogan: 'Здесь продают. Иногда.'};
export const money = n => new Intl.NumberFormat('ru-RU').format(n) + '\u00a0₽';

export function start() {
  return {turn: 0, answers: [], messages: [], outcome: null};
}

export function priceFor(item, state) {
  const lowOffer = state.answers[0] === 1 || state.answers[5] === 2;
  return item.id === 'iphone' && lowOffer ? 75000 : item.price;
}

export function optionsFor(item, state) {
  if (state.outcome) return [];
  if (item.scenes) {
    let scene = 'open';
    for (const answer of state.answers) {
      const next = item.scenes[scene]?.[answer]?.[2];
      if (typeof next !== 'string') return [];
      scene = next;
    }
    return item.scenes[scene] || [];
  }
  const stage = item.stages[state.turn];
  if (!stage) return [];
  return typeof stage === 'function' ? stage(state.answers) : stage;
}

const messenger = String.raw`(?:telegram|телеграм(?:м[аеу]?)?|телег[уеи]|тг|tg|whats\s?app|ватсап[еау]?|вотсап[еау]?|вацап[еау]?|вайбер[еау]?|viber|signal|сигнале|discord|дискорд[еау]?|max|макс[еау]?|вк|vk|(?:друг(?:ой|ом)\s+)?мессенджер(?:е)?)`;
const invitation = String.raw`(?:давай(?:те)?(?:\s+(?:лучше|тогда|сразу|там|дальше|продолжим|перейд[её]м|спишемся|созвонимся|обсудим|общаться|переписываться|поговорим|перепишемся|напиши(?:те)?)){0,4}|(?:можно|можем|может(?:е)?)\s+(?:вам\s+|мне\s+)?(?:написать|перейти|списаться|созвониться|обсудить|продолжить|общаться)|перейд[её]м|переходи(?:те)?|спишемся|созвонимся|пиши(?:те)?|напиши(?:те)?|напиш(?:у|ешь|ете|ем)|напишите|пишите|стукни(?:те)?|(?:скинь(?:те)?|пришли(?:те)?)\s+(?:мне\s+)?(?:фото|видео|адрес|номер))`;
const address = String.raw`(?:\s+(?:мне|вам|сюда|лучше|тогда|там|пожалуйста|по\s+товару)){0,4}`;
const moveChat = new RegExp(
  String.raw`(?:^|[\s,])${invitation}${address}\s+(?:в|через|по)\s+${messenger}(?![\p{L}\d_])|(?:^|[,\s])(?:в|через)\s+${messenger}\s+(?:мне\s+)?${invitation}(?=\s*(?:$|,)|\s+(?:мне|вам|пожалуйста|лучше|вечером|потом|сейчас)(?![\p{L}\d_]))|(?:^|[\s,])(?:давай(?:те)?|пойд[её]м)\s+(?:в\s+)?(?:тг|телегу|телеграм|telegram|whatsapp|ватсап|вайбер|viber|signal|discord|дискорд|max|макс)(?![\p{L}\d_])`,
  'iu'
);

export function suggestsMessenger(text) {
  return text.toLowerCase().replace(/«[^»]*»|"[^"]*"|“[^”]*”/gu, quoted => {
    const inner = quoted.slice(1, -1).trim();
    return new RegExp('^' + messenger + '$', 'iu').test(inner) ? inner : ' ';
  }).split(/[.!?;]+/u)
    .some(part => {
      const phrase = part.trim();
      return !/^(?:он|она|они|вы|ты|мне)\s+(?:мне\s+)?(?:сказал[аи]?|написал[аи]?|просил[аи]?|предлагал[аи]?)(?!\p{L})/iu.test(phrase)
        && !/(?:^|\s)(?:не|никогда не)\s+(?:надо\s+|нужно\s+|буду\s+|будем\s+|давайте\s+)?(?:пиши(?:те)?|писать|перейд[её]м|переходи(?:те)?|спишемся|напиши(?:те)?|переписываться|общаться|перейти|в\s+)(?!\p{L})/iu.test(phrase)
        && moveChat.test(phrase);
    });
}

function block(state, messages, blocked) {
  return {...state, messages, outcome:{won:false, blocked}};
}

export function blockBuyer(state, message) {
  if (state.outcome || !suggestsMessenger(message)) return state;
  return block(state, [...state.messages, ['buyer', message]], 'buyer');
}

export function choose(item, state, choice) {
  const option = optionsFor(item, state)[choice];
  if (!option) return state;
  const buyerBlocked = blockBuyer(state, option[0]);
  if (buyerBlocked !== state) return buyerBlocked;
  const answers = [...state.answers, choice];
  const turn = state.turn + 1;
  const messages = [...state.messages, ['buyer', option[0]], ['seller', option[1]]];
  if (suggestsMessenger(option[1])) return block({...state, turn, answers}, messages, 'seller');
  if (item.scenes) {
    const next = option[2];
    return {turn, answers, messages, outcome: typeof next === 'string' ? null : next};
  }
  const earlyEnding = item.earlyEndings?.[answers.join('')];
  if (earlyEnding) return {turn, answers, messages, outcome: {won:false, text:earlyEnding}};
  if (turn < item.stages.length) return {...state, turn, answers, messages};
  const won = !item.noDeal && item.path.every((value, index) =>
    value === null || (Array.isArray(value) ? value.includes(answers[index]) : answers[index] === value));
  const failure = item.endings[answers.at(-1)];
  if (!won && answers.at(-1) === 0) messages.at(-1)[1] = item.reconsider;
  return {turn, answers, messages, outcome: {won, text: won ? item.success : failure}};
}

export function addFree(item, state, message, reply, option) {
  if (state.outcome) return state;
  const buyerBlocked = blockBuyer(state, message);
  if (buyerBlocked !== state) return buyerBlocked;
  if (suggestsMessenger(reply)) {
    return block(state, [...state.messages, ['buyer', message], ['seller', reply]], 'seller');
  }
  if (!Number.isInteger(option) || !optionsFor(item,state)[option]) {
    return {...state,messages:[...state.messages,['buyer',message],['seller',reply]]};
  }
  const next = choose(item,state,option);
  // A matched option advances the route. Moderate the messages actually shown.
  if (next.outcome?.blocked) {
    return {...state,messages:[...state.messages,['buyer',message],['seller',reply]]};
  }
  return {...next,messages:[...state.messages,['buyer',message],
    ['seller',next.outcome ? next.messages.at(-1)[1] : reply]]};
}
