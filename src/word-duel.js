import {offerStatus,rematchIntent} from './rematch.js';
import { pools } from './word-duel-pools.js';
import { dictionary } from './word-duel-dictionary.js';
import { roomId } from './play.js';
import { fail } from './telegram.js';

const rounds = Object.entries(dictionary).map(([letters,words]) => ({
  letters: [...letters].sort(),
  words: new Set(words.split(' '))
}));

const poolKeys = Object.keys(pools);
const randomBelow = max => crypto.getRandomValues(new Uint32Array(1))[0] % max;
function randomRound() {
  const letterKey = poolKeys[randomBelow(poolKeys.length)];
  const letters = [...letterKey];
  for (let i=letters.length-1;i>0;i--) {
    const j = randomBelow(i+1);
    [letters[i],letters[j]] = [letters[j],letters[i]];
  }
  return {letterKey,letters};
}

const normalize = word => word.trim().toLowerCase().replaceAll('ё','е');
function fits(word,letters) {
  const available = [...letters];
  for (const letter of word) {
    const index = available.indexOf(letter);
    if (index < 0) return false;
    available.splice(index,1);
  }
  return true;
}
const duration = 60_000;
export const newWordDuelHistory = () => JSON.stringify({ready:{w:false,b:false},words:{w:[],b:[]},...randomRound()});

export async function wordDuelAPI(request,env,user,input,id,action) {
  const db = env.DB;
  if (!id) {
    id = roomId();
    const history = newWordDuelHistory();
    await db.prepare("INSERT INTO rooms(id,game,white,history,updated_at) VALUES (?,'word-duel',?,?,?)")
      .bind(id,user,history,Date.now()).run();
  }
  if (action && request.method !== 'POST') fail(405,'Используйте POST');
  for (let attempt=0;attempt<5;attempt++) {
    const row = await db.prepare('SELECT * FROM rooms WHERE id=?').bind(id).first();
    if (!row || row.game !== 'word-duel') fail(404,'Дуэль не найдена');
    const side = row.white === user ? 'w' : row.black === user ? 'b' : null;
    if (row.result === 'cancelled') fail(410,'Дуэль удалена');
    if (!side && (action !== 'join' || row.black !== null || row.result)) fail(403,'Место соперника занято');
    const now = Date.now();
    const duel = JSON.parse(row.history);
    const round = duel.letterKey
      ? {letters:duel.letters,words:new Set(pools[duel.letterKey].split(' '))}
      : rounds[duel.round];
    const other = side === 'w' ? 'b' : 'w';
    const deadline = row.started_ms === null ? null : row.started_ms + duration;
    const points = color => duel.words[color].reduce((sum,word)=>sum+word.length,0);
    if (!row.result && deadline !== null && now >= deadline) {
      const result = points('w') === points('b') ? 'draw' : points('w') > points('b') ? 'w' : 'b';
      await db.prepare("UPDATE rooms SET result=?,result_reason='words',updated_at=? WHERE id=? AND history=? AND result IS NULL")
        .bind(result,now,id,row.history).run();
      continue;
    }
    if (!side) {
      await db.prepare('UPDATE rooms SET black=?,updated_at=? WHERE id=? AND black IS NULL AND result IS NULL')
        .bind(user,now,id).run();
      continue;
    }
    if (action === 'rematch') {
      if (!row.result || row.black === null) fail(409,'Сначала завершите дуэль');
      if (await rematchIntent(db,row,user,input.intent ?? 'offer')) {
        await db.prepare("INSERT OR IGNORE INTO rooms(id,game,white,black,history,previous,updated_at) SELECT ?,'word-duel',?,?,?,?,? WHERE EXISTS(SELECT 1 FROM rooms WHERE id=? AND offer=?)")
          .bind(roomId(),row.white,row.black,newWordDuelHistory(),id,now,id,row.offer).run();
      }
      action = undefined;
      continue;
    }
    if (!row.result && action === 'close') {
      if (input.intent !== 'delete') fail(400,'Выберите удаление дуэли');
      const changed = await db.prepare("UPDATE rooms SET result='cancelled',result_reason='delete',updated_at=? WHERE id=? AND result IS NULL AND history=?")
        .bind(now,id,row.history).run();
      if (changed.meta.changes) return Response.json({ok:true});
      continue;
    }
    if (!row.result && action === 'move') {
      if (input.kind === 'ready') {
        if (row.black === null) fail(409,'Дождитесь соперника');
        if (!duel.ready[side]) {
          duel.ready[side] = true;
          const start = duel.ready.w && duel.ready.b ? now + 3000 : null;
          const changed = await db.prepare('UPDATE rooms SET history=?,started_ms=?,updated_at=? WHERE id=? AND history=? AND result IS NULL')
            .bind(JSON.stringify(duel),start,now,id,row.history).run();
          if (!changed.meta.changes) continue;
          action = undefined;
          continue;
        }
      } else {
        if (deadline === null || now < row.started_ms) fail(409,'Раунд ещё не начался');
        const word = typeof input.word === 'string' ? normalize(input.word) : '';
        if (!/^[а-я]{3,8}$/.test(word) || !fits(word,round.letters)) fail(400,'Составьте слово от трёх букв из набора');
        if (!round.words.has(word)) fail(400,'Этого слова нет в словаре раунда');
        if (duel.words[side].includes(word)) fail(409,'Это слово уже было');
        {
          duel.words[side].push(word);
          const changed = await db.prepare('UPDATE rooms SET history=?,updated_at=? WHERE id=? AND history=? AND result IS NULL')
            .bind(JSON.stringify(duel),now,id,row.history).run();
          if (!changed.meta.changes) continue;
          action = undefined;
          continue;
        }
      }
    }
    const opponentId = side === 'w' ? row.black : row.white;
    const opponent = opponentId && (deadline === null || row.result)
      ? await db.prepare('SELECT name FROM players WHERE id=?').bind(opponentId).first()
      : null;
    const rematch = row.result ? await db.prepare('SELECT id FROM rooms WHERE previous=?').bind(id).first() : null;
    return Response.json({
      offer:offerStatus(row,user),rematch:rematch?.id??null,
      opponentName:opponent?.name,opponentReady:duel.ready[other],
      id,game:'word-duel',side,ready:row.black!==null,yourReady:duel.ready[side],
      start:row.started_ms,deadline,now,result:row.result,
      letters:deadline===null || now<row.started_ms ? [] : round.letters,
      words:duel.words[side],points:points(side),
      opponentWords:row.result?duel.words[other]:undefined,
      opponentPoints:row.result?points(other):undefined,
      invite:'https://t.me/'+env.BOT_USERNAME+'?startapp='+id
    },{headers:{'Cache-Control':'no-store'}});
  }
  fail(409,'Дуэль обновляется. Повторите действие.');
}
