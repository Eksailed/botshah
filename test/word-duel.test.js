import {pools} from '../src/word-duel-pools.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {wordDuelAPI} from '../src/word-duel.js';

test('Дуэль запускается по готовности обоих, считает слова один раз и раскрывает их после таймера', async () => {
  const sql = new DatabaseSync(':memory:');
  try {
    sql.exec(readFileSync('schema.sql','utf8'));
    for (const file of readdirSync('migrations').sort()) sql.exec(readFileSync('migrations/'+file,'utf8'));
    const db = {prepare(query) { return {bind(...args) { return {
      async first() { return sql.prepare(query).get(...args); },
      async run() { return {meta:sql.prepare(query).run(...args)}; }
    }; }}; }};
    const call = async (user,input,id,action) => (await wordDuelAPI(new Request('https://example.test',{method:'POST'}),{DB:db,BOT_USERNAME:'TestBot'},user,input,id,action)).json();
    const {id} = await call(1,{});
    await call(2,{},id,'join');
    const waiting = await call(1,{kind:'ready'},id,'move');
    assert.equal(waiting.deadline,null);
    assert.deepEqual(waiting.letters,[]);
    const countdown = await call(2,{kind:'ready'},id,'move');
    assert.ok(countdown.start > countdown.now);
    assert.deepEqual(countdown.letters,[]);
    await assert.rejects(call(1,{word:'кран'},id,'move'),{status:409});
    sql.prepare('UPDATE rooms SET started_ms=? WHERE id=?').run(Date.now()-100,id);
    const started = await call(2,{},id);
    assert.ok(started.deadline > started.now);
    const other = await call(1,{},id);
    assert.equal(started.letters.length,7);
    assert.deepEqual(started.letters,other.letters);
    const entries = pools[[...started.letters].sort().join('')].split(' ');
    assert.ok(entries.length >= 25);
    const word = entries[0];
    await assert.rejects(call(1,{word:'яяя'},id,'move'),{status:400});
    assert.equal((await call(1,{word},id,'move')).points,word.length);
    await assert.rejects(call(1,{word},id,'move'),{status:409});
    assert.equal((await call(1,{},id)).points,word.length);
    assert.equal((await call(2,{},id)).opponentWords,undefined);
    sql.prepare('UPDATE rooms SET started_ms=? WHERE id=?').run(Date.now()-61_000,id);
    const final = await call(2,{word},id,'move');
    assert.equal(final.result,'w');
    assert.equal(final.points,0);
    assert.deepEqual(final.opponentWords,[word]);
    const sent = await call(1,{intent:'offer'},id,'rematch');
    assert.equal(sent.offer,'sent');
    assert.equal(sent.rematch,null);
    assert.equal((await call(2,{},id)).offer,'received');
    const decline = await call(2,{intent:'decline'},id,'rematch');
    assert.equal(decline.offer,null);
    assert.equal(decline.rematch,null);
    await call(1,{intent:'offer'},id,'rematch');
    const accepted = await call(2,{intent:'accept'},id,'rematch');
    assert.ok(accepted.rematch);
    assert.equal((await call(1,{},id)).rematch,accepted.rematch);
    const next = await call(1,{},accepted.rematch);
    assert.notEqual(next.id,id);
    assert.equal(next.deadline,null);
    assert.equal(next.ready,true);
    assert.equal(next.points,0);
    assert.equal(next.yourReady,false);
  } finally { sql.close(); }
});
