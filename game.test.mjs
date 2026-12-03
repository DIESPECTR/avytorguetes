import test from 'node:test';
import assert from 'node:assert/strict';
import {firstListings} from './public/first-listings.js';
import {listings} from './public/listings.js';
import {mkdtemp, rm, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {start, choose, optionsFor, priceFor, addFree, suggestsMessenger, blockBuyer} from './public/dialogue.js';
import {createGameServer} from './server.mjs';

const [mold,box,iphone] = firstListings;

test('TC4 the complete catalog has distinct routes and balanced deals',()=>{
  assert.equal(listings.length,50);
  assert.equal(new Set(listings.map(item=>item.id)).size,listings.length);
  assert.equal(new Set(listings.map(item=>item.seller)).size,29);
  assert.equal(new Set(listings.map(item=>item.photo)).size,listings.length);
  let balance = 0;
  for (const item of listings) {
    const check = state => {
      if (state.outcome) {
        const replies = state.messages.filter(entry=>entry[0]==='seller').map(entry=>entry[1]);
        assert.equal(new Set(replies).size,state.turn,item.id+' '+state.answers.join(''));
        return state.outcome.won ? 1 : 0;
      }
      const options = optionsFor(item,state);
      assert.equal(options.length,3,item.id);
      assert.equal(new Set(options.map(entry=>entry[1])).size,3,item.id);
      return options.reduce((total,_option,index)=>total+check(choose(item,state,index)),0) / options.length;
    };
    const rate = check(start());
    assert.ok(item.noDeal ? rate === 0 : rate > 0 && rate < 0.1,item.id);
    balance += rate;
  }
  assert.ok(balance/listings.length >= 0.05 && balance/listings.length < 0.1);
});
test('TC4 all listing photographs are local, compact and readable',async()=>{
  for (const item of listings) {
    const file = await stat(new URL('./public/photos/'+item.photo,import.meta.url));
    assert.ok(file.size > 2000 && file.size < 500_000,item.id);
  }
});

const sessions = [
  [iphone,[1,0,0,0,0,0],false,/теперь 75/],
  [iphone,[0,0,0,0,0,0],true,/другого аккаунта/],
  [iphone,[0,1,1,1,1,1],false,/не переводи/],
  [iphone,[0,2,2,2,2,2],false,/повысил цену/],
  [iphone,[2,2,2,2],false,/предложения с такси/],
  [mold,[0,0,0,0,0,0],true,/Там ещё младшие/],
  [mold,[2,0,0,2,2,0],true,/Свою не приносите/],
  [mold,[1,1,1,1,1,1],false,/понюхать чайник/],
  [mold,[0,2,2,1,2,0],false,/оставил образец/],
  [mold,[2,2,2,2],false,/дезинфекцию/],
  [box,[0,1,0,0,0,0],false,/С вашей можно/],
  [box,[1,0,0,0,0,0],true,/Пакетик от кабеля/],
  [box,[2,2,2,1,2,2],false,/закрыл чат/],
  [box,[2,0,1,1,0,1],false,/оставил коробку/],
  [box,[2,2,2,2],false,/осталась в продаже/]
];
for (const [item,answers,won,line] of sessions) {
  test('TC2/TC5 '+item.seller+' '+answers.join(''), () => {
    let state = start();
    for (const answer of answers) {
      const options = optionsFor(item,state);
      assert.equal(options.length,3);
      assert.equal(new Set(options.map(option => option[1])).size,3);
      assert.equal(state.outcome,null);
      state = choose(item,state,answer);
    }
    assert.equal(state.outcome.won,won);
    assert.equal(optionsFor(item,state).length,0);
    assert.match(state.messages.map(entry=>entry[1]).join(' ')+state.outcome.text,line);
    assert.equal(new Set(state.messages.filter(entry=>entry[0]==='seller').map(entry=>entry[1])).size,answers.length);
    assert.equal(choose(item,state,0),state);
    if (item === iphone) assert.equal(priceFor(item,state),answers[0]===1 || answers[5]===2 ? 75000 : 70000);
  });
}

async function serve(t, options) {
  const server = createGameServer(options);
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:'+server.address().port;
  return {base, send: data => fetch(base+'/api/reply',{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})};
}

test('TC10 offline mode serves the scripts and never calls the provider', async t => {
  const {base, send} = await serve(t, {env:{}, fetchImpl:() => assert.fail('Unexpected provider request')});
  const response = await send({id:'stone', answers:[], message:'Можно посмотреть?'});
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {error:'unavailable'});
  assert.equal((await fetch(base+'/stock-dialogues.js')).status, 200);
});

test('TC11 the public AI budget survives a process restart', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'torg-budget-'));
  t.after(() => rm(directory, {force:true, recursive:true}));
  const env = {GAME_AI_KEY:'mock', GAME_AI_DAILY_BUDGET:'1', GAME_AI_BUDGET_FILE:join(directory,'budget.json')};
  const item = listings.find(entry => entry.id === 'stone');
  const first = await serve(t, {env, fetchImpl:async (_url, request) => {
    const payload = JSON.parse(request.body);
    const context = JSON.parse(payload.messages[1].content);
    assert.equal(context.item, item.name);
    assert.equal(context.situation.choices.length, 3);
    return Response.json({choices:[{message:{content:'{"reply":"Смотрите с тротуара.","option":null}'}}]});
  }});
  const data = {id:item.id, answers:[1], message:'Можно посмотреть?'};
  assert.equal((await first.send(data)).status, 200);
  const restarted = await serve(t, {env, fetchImpl:() => assert.fail('Budget must be checked first')});
  assert.equal((await restarted.send(data)).status, 429);
});

test('TC12 behind a hosted proxy each client gets its own per-IP limit', async t => {
  const {base} = await serve(t, {env:{GAME_AI_KEY:'mock', GAME_AI_PER_USER:'1', GAME_AI_TRUST_PROXY:'1'},
    fetchImpl:async () => Response.json({choices:[{message:{content:'{"reply":"Нет.","option":null}'}}]})});
  const ask = forwarded => fetch(base+'/api/reply',{method:'POST',
    headers:{'Content-Type':'application/json','X-Forwarded-For':forwarded},
    body:JSON.stringify({id:'stone', answers:[1], message:'Можно посмотреть?'})});
  assert.equal((await ask('203.0.113.1')).status, 200);
  assert.equal((await ask('203.0.113.2')).status, 200);
  // A spoofed left entry does not reset the limit: the proxy-appended right entry counts.
  assert.equal((await ask('198.51.100.9, 203.0.113.1')).status, 429);
});

test('TC13 without limit settings a player can send unlimited free messages', async t => {
  const {send} = await serve(t, {env:{GAME_AI_KEY:'mock'},
    fetchImpl:async () => Response.json({choices:[{message:{content:'{"reply":"Нет.","option":null}'}}]})});
  const data = {id:'stone', answers:[1], message:'Можно посмотреть?'};
  for (let i = 0; i < 40; i++) assert.equal((await send(data)).status, 200);
});

test('TC3 free text carries the correct seller and honors the shared budget',async t=>{
  let context;
  const {send} = await serve(t,{env:{GAME_AI_KEY:'mock',GAME_AI_DAILY_BUDGET:'1'},
    fetchImpl:async (_url,request)=>{
      const payload = JSON.parse(request.body);
      context = JSON.parse(payload.messages[1].content);
      return Response.json({choices:[{message:{content:JSON.stringify({reply:'Рассрочку на живой организм?',option:null})}}]});
    }});
  const data = {id:'mold',answers:[2],recent:[],message:'Можно в рассрочку? И нужен ли ей стул?'};
  const response = await send(data);
  assert.equal(response.status,200);
  assert.equal(context.item,'Плесень из чайника');
  assert.equal(context.price,7000);
  assert.equal(context.message,data.message);
  assert.match(context.situation.last,/А вашей сколько/);
  const result = await response.json();
  const state = addFree(mold,choose(mold,start(),2),data.message,result.reply,result.option);
  assert.equal(optionsFor(mold,state).length,3);
  assert.equal((await send(data)).status,429);
});

test('TC3 a free-form negotiation advances a matching local choice',async t=>{
  const {send} = await serve(t,{env:{GAME_AI_KEY:'mock'},fetchImpl:async()=>
    Response.json({choices:[{message:{content:JSON.stringify({reply:'Для вас теперь 75.',option:1})}}]})});
  const message = 'Могу дать шестьдесят пять тысяч.';
  const response = await send({id:'iphone',answers:[],message});
  assert.equal(response.status,200);
  const result = await response.json();
  const state = addFree(iphone,start(),message,result.reply,result.option);
  assert.equal(state.turn,1);
  assert.equal(priceFor(iphone,state),75000);
  assert.deepEqual(state.messages[0],['buyer',message]);
});

test('TC3 provider failure leaves the first three offline routes available',async t=>{
  const {base,send} = await serve(t,{env:{GAME_AI_KEY:'mock'},fetchImpl:async()=>{throw Error('offline');}});
  assert.equal((await send({id:'mold',answers:[],message:'Алло'})).status,503);
  assert.equal((await send({id:'mold',answers:[4],message:'Алло'})).status,400);
  for (const path of ['/', '/app.js', '/photos/mold.webp', '/photos/box.webp', '/photos/iphone.webp']) {
    assert.equal((await fetch(base+path,{method:'HEAD'})).status,200,path);
  }
  assert.equal(optionsFor(mold,start()).length,3);
});

test('TC6 Luna receives the continuing scene and the authoritative price for each choice',async t=>{
  const requests = [];
  const replies = ['Отвёртка? Вы уже собрали ремонтную бригаду?', 'Пломбу?! Я теперь боюсь спросить, на чьей стороне бригада.'];
  const {send} = await serve(t,{
    env:{GAME_AI_KEY:'mock',GAME_AI_MODEL:'gpt-4o-mini'},
    fetchImpl:async (_url,request)=>{
      const payload = JSON.parse(request.body);
      requests.push(payload);
      return Response.json({choices:[{message:{content:JSON.stringify({reply:replies[requests.length-1],option:null})}}]});
    }
  });
  let state = start();
  for (const message of ['У вас отвёртка есть?', 'Бригада проверяет только пломбы.']) {
    const response = await send({id:iphone.id,answers:state.answers,recent:state.messages,message});
    assert.equal(response.status,200);
    const {reply,option} = await response.json();
    state = addFree(iphone,state,message,reply,option);
  }
  assert.equal(state.turn,0);
  assert.equal(requests.length,2);
  for (const payload of requests) {
    assert.equal(payload.model,'gpt-6-luna');
    assert.equal(payload.reasoning_effort,'none');
    assert.match(payload.messages[0].content,/не начинай знакомство заново/i);
  }
  const context = JSON.parse(requests[1].messages[1].content);
  assert.equal(context.situation.last,replies[0]);
  assert.deepEqual(context.recent,state.messages.slice(0,2));
  assert.equal(context.price,70000);
  assert.equal(context.situation.choices[1].priceAfter,75000);
  assert.equal((await send({id:iphone.id,answers:[2,2,2,2],message:'Алло?'})).status,400);
  assert.equal(requests.length,2);
});

test('TC6 unplayable provider replies leave the scripted choices available', async t=>{
  const responses = ['Благодарю за предложение.', 'Смотрите https://example.test/'];
  const {send} = await serve(t,{env:{GAME_AI_KEY:'mock'},fetchImpl:async()=>
    Response.json({choices:[{message:{content:JSON.stringify({reply:responses.shift(),option:null})}}]})});
  for (const message of ['Торг будет?', 'А если немного дешевле?']) {
    assert.equal((await send({id:'mold',answers:[],message})).status,503);
  }
  assert.equal(optionsFor(mold,start()).length,3);
});

test('TC7 explicit invitations and ordinary mentions are distinguished locally', () => {
  for (const text of ['Давайте в Telegram, там на видео покажу.', 'Напиши мне в WhatsApp',
    'Можем продолжить в другом мессенджере?', 'В телегу напиши', 'Давай в Discord', 'Давайте в «Telegram»', 'пиши\nв Telegram']) {
    assert.equal(suggestsMessenger(text), true, text);
  }
  for (const text of ['Telegram на нём работает?', 'У меня нет Telegram.', 'Не пиши мне в Telegram.',
    'Он просил написать в Telegram.', 'Она сказала: пиши в Telegram', 'В Telegram баг', 'В Telegram можно написать жалобу?',
    'Вы написали «давайте в Telegram»?', 'Давайте оплатим наличными. Telegram у меня удалён.']) {
    assert.equal(suggestsMessenger(text), false, text);
  }
});

test('TC7 moderation stops the current chat and records who spoke', () => {
  const opening = start();
  assert.equal(blockBuyer(opening, 'Telegram на нём работает?'), opening);
  const buyer = blockBuyer(opening, 'Давай в Telegram');
  assert.equal(buyer.outcome.blocked, 'buyer');
  assert.deepEqual(buyer.messages, [['buyer','Давай в Telegram']]);
  assert.equal(choose(iphone,buyer,0),buyer);

  const phonebox = listings.find(item => item.id === 'phonebox');
  const before = [0,1,0].reduce((state, index) => choose(phonebox,state,index),start());
  const seller = choose(phonebox,before,1);
  assert.equal(seller.outcome.blocked, 'seller');
  assert.match(seller.messages.at(-1)[1], /Telegram/);
  assert.deepEqual(optionsFor(phonebox,seller), []);
  assert.equal(choose(phonebox,before,0).outcome,null);

  const liveSeller = addFree(iphone,opening,'Где посмотреть?', 'Пиши в WhatsApp',0);
  assert.equal(liveSeller.outcome.blocked,'seller');
  assert.equal(liveSeller.turn,0);
  const nearby = addFree(phonebox,before,'А телефон можно увидеть?', 'Могу показать здесь.',1);
  assert.equal(nearby.outcome,null);
});
