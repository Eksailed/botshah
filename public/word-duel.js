import {clearRematchInvitation,syncRematchInvitation} from './rematch-invitation.js';
export function wordDuelScreen({root,api,onMenu}) {
  let state, timer, ticker, generation = 0, busy = false, polling = false, offset = 0, message = '';
  const node = (tag,text) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    return element;
  };
  const button = (text,action) => {
    const element = node('button',text);
    element.type = 'button';
    element.onclick = action;
    return element;
  };
  const seconds = () => Math.max(0,Math.ceil((state.deadline-Date.now()-offset)/1000));
  function updateClock() {
    const overlay = root.querySelector('.word-duel-countdown');
    if (overlay) {
      const remaining = Math.max(0,Math.ceil((state.start-Date.now()-offset)/1000));
      const digit = remaining ? String(Math.min(3,remaining)) : 'Старт!';
      if (overlay.textContent !== digit) overlay.replaceChildren(node('strong',digit));
      if (!remaining && digit !== overlay.dataset.polled) {
        overlay.dataset.polled = digit;
        void poll();
      }
    }
    const clock = root.querySelector('.word-duel-clock');
    const submit = root.querySelector('button[type=submit]');
    if (clock) {
      const left = seconds();
      clock.textContent = left + ' с';
      clock.classList.toggle('word-duel-warning',left <= 10);
      clock.classList.toggle('word-duel-urgent',left > 0 && left <= 3);
    }
    if (submit) submit.disabled = busy || seconds() === 0;
  }
  function draw() {
    const feedback = node('p',message);
    feedback.className = 'word-duel-feedback';
    feedback.setAttribute('role','status');
    const score = node('div');
    score.append(node('span','Ваш счёт'),node('strong',String(state.points)));
    const stats = node('div');
    stats.className = 'word-duel-stats';
    stats.append(score);
    const contents = [stats];
    if (state.result) {
      const final = node('section');
      final.className = 'word-duel-final';
      final.dataset.outcome = state.result === 'draw' ? 'draw' : state.result === state.side ? 'win' : 'loss';
      const banner = node('header');
      banner.className = 'word-duel-result-banner';
      for (const [label,points] of [['Вы',state.points],['Соперник',state.opponentPoints]]) {
        const card = node('div');
        card.append(node('strong',String(points)),node('span',label));
        banner.append(card);
      }
      final.append(banner,node('h2',state.result === 'draw' ? 'Ничья' : state.result === state.side ? 'Вы победили!' : 'Вы проиграли'));
      const longest = state.words.reduce((best,word)=>word.length>best.length?word:best,'');
      if (longest) {
        const highlight = node('section');
        highlight.className = 'word-duel-best';
        const tiles = node('div');
        tiles.className = 'word-duel-letters';
        for (const letter of longest) tiles.append(node('span',letter.toUpperCase()));
        highlight.append(node('h3','Ваше самое длинное слово'),tiles);
        final.append(highlight);
      }
      const opponent = node('details');
      opponent.className = 'word-duel-opponent';
      opponent.append(node('summary','Слова соперника'),node('p',state.opponentWords.join(', ') || 'Нет слов'));
      final.append(opponent);
      contents.splice(0,1,final);
    } else if (state.deadline === null) {
      contents.length = 0;
      const seats = node('div');
      seats.className = 'word-duel-seats';
      for (const [name,joined,ready] of [
        ['Вы',true,state.yourReady],
        [state.opponentName || 'Соперник',state.ready,state.opponentReady]
      ]) {
        const seat = node('div');
        seat.className = 'word-duel-seat';
        seat.classList.toggle('empty',!joined);
        const icon = node('span');
        icon.className = 'word-duel-seat-icon';
        icon.setAttribute('aria-hidden','true');
        seat.append(icon,node('strong',name),node('small',!joined ? 'Свободное место' : ready ? '✓ Готов' : 'Ожидает'));
        seats.append(seat);
      }
      const art = node('img');
      art.src = '/inline-word-duel.jpg';
      art.alt = '';
      art.className = 'word-duel-lobby-art';
      contents.push(seats,art);
      const status = node('p',!state.ready ? 'Ждём соперника' : state.yourReady ? 'Ждём готовности соперника' : 'Готовы начать?');
      status.className = 'word-duel-wait-status';
      status.setAttribute('role','status');
      contents.push(status);
      const primary = !state.ready ? button('Скопировать приглашение',async()=>{
        try { await navigator.clipboard.writeText(state.invite);feedback.textContent='Ссылка скопирована'; }
        catch { feedback.textContent=state.invite; }
      }) : button(state.yourReady ? 'Вы готовы' : 'Готов',()=>submit({kind:'ready'}));
      primary.disabled = busy || state.yourReady;
      primary.className = 'word-duel-primary';
      contents.push(primary);
    } else if (!state.letters.length) {
      const overlay = node('div');
      overlay.className = 'word-duel-countdown';
      overlay.setAttribute('role','status');
      contents.push(overlay);
    } else {
      const clock = node('strong');
      clock.className = 'word-duel-clock';
      const letters = node('div');
      letters.className = 'word-duel-letters';
      for (const [index,letter] of state.letters.entries()) {
        const tile = node('span',letter.toUpperCase());
        tile.style.setProperty('--tile-index',index);
        letters.append(tile);
      }
      const form = node('form');
      const field = node('input');
      field.setAttribute('aria-label','Ваше слово');
      field.placeholder = 'Введите слово';
      field.maxLength = state.letters.length;
      field.autocomplete = 'off';
      field.addEventListener('input',()=>{
        const typed = [...field.value.toLowerCase().replaceAll('ё','е')];
        [...letters.children].forEach((tile,index)=>{
          const match = typed.indexOf(state.letters[index]);
          tile.classList.toggle('word-duel-used',match >= 0);
          if (match >= 0) typed.splice(match,1);
        });
      });
      const send = node('button','Добавить');
      send.type = 'submit';
      form.append(field,send);
      form.onsubmit = event => {
        event.preventDefault();
        if (field.value.trim() && seconds()) void submit({word:field.value},field);
      };
      const time = node('div');
      time.append(node('span','Осталось'),clock);
      stats.prepend(time);
      contents.push(letters,form);
    }
    if (state.letters.length || state.result) {
      const ledger = node('section');
      ledger.className = 'word-duel-ledger';
      ledger.append(node('h3','Ваши слова'));
      if (state.words.length) {
        const list = node('ul');
        for (const word of [...state.words].reverse()) {
          const item = node('li');
          item.append(node('span',word),node('span','+'+word.length));
          list.append(item);
        }
        ledger.append(list);
      } else {
        ledger.append(node('p','Составьте слово от трёх букв.'));
      }
      contents.push(ledger);
    }
    root.classList.toggle('word-duel-waiting',!state.result && state.deadline === null);
    const menu = button('В главное меню',onMenu);
    root.classList.toggle('word-duel-finished',Boolean(state.result));
    if (state.result) {
      const rematch = button(state.rematch ? 'Открыть реванш' : state.offer === 'sent' ? 'Ждём ответа' : 'Реванш',async()=>{
        rematch.disabled = true;
        const current = generation;
        try { await respondToRematch('offer'); }
        catch (error) {
          if (current === generation) {
            feedback.textContent = error.message;
            rematch.disabled = false;
          }
        }
      });
      rematch.disabled = state.offer === 'sent' && !state.rematch;
      const actions = node('div');
      actions.className = 'word-duel-final-actions';
      actions.append(rematch,menu);
      root.replaceChildren(...contents,feedback,actions);
    } else root.replaceChildren(...contents,feedback,menu);
    syncRematchInvitation(state,'Буквенная дуэль',respondToRematch);
    updateClock();
  }
  async function respondToRematch(intent) {
    const current = generation, snapshot = state;
    const next = snapshot.rematch ? snapshot : await api('/'+snapshot.id+'/rematch',{intent});
    if (current !== generation) return;
    if (next.rematch) {
      const match = await api('/'+next.rematch);
      if (current === generation) load(match);
    } else apply(next,true);
  }
  function apply(next, force = false) {
    const reveal = Boolean(next.letters.length && !next.result && !state?.letters.length);
    const changed = reveal || !state || ['id','ready','yourReady','opponentReady','opponentName','deadline','result','points','offer','rematch'].some(key=>state[key]!==next[key]);
    state = next;
    offset = next.now-Date.now();
    if (changed || force) {
      draw();
      if (reveal) root.querySelector('.word-duel-letters')?.classList.add('word-duel-reveal');
    }
    else updateClock();
  }
  async function submit(data,field) {
    if (busy) return;
    busy = true;
    updateClock();
    const current = generation, before = state.points;
    try {
      const next = await api('/'+state.id+'/move',data);
      if (current !== generation) return;
      message = '';
      if (field) field.value = '';
      apply(next,true);
      if (field && !next.result) {
        const input = root.querySelector('input');
        input?.focus();
        if (next.points > before) {
          input?.classList.add('word-duel-accepted');
          const gain = node('span','+'+(next.points-before));
          gain.className = 'word-duel-gain';
          root.querySelector('.word-duel-stats > div:last-child')?.append(gain);
          root.querySelector('.word-duel-ledger li')?.classList.add('word-duel-new-word');
          setTimeout(()=>gain.remove(),800);
        }
      }
    } catch (error) {
      if (current === generation) {
        root.querySelector('.word-duel-feedback').textContent = error.message;
        if (field && error.status === 400) {
          field.classList.remove('word-duel-invalid');
          requestAnimationFrame(()=>field.classList.add('word-duel-invalid'));
        }
      }
    } finally {
      if (current === generation) {
        busy = false;
        const primary = root.querySelector('.word-duel-primary');
        if (primary) primary.disabled = state.yourReady;
        updateClock();
      }
    }
  }
  async function poll() {
    if (busy || polling || state.rematch || document.hidden) return;
    const current = generation, snapshot = state;
    polling = true;
    try {
      const next = await api('/'+snapshot.id);
      if (current === generation && state === snapshot && !busy) {
        message = '';
        apply(next);
      }
    } catch (error) {
      if (current !== generation || busy) return;
      if (error.status === 410) onMenu();
      else if (error.network) root.querySelector('.word-duel-feedback').textContent = 'Нет связи. Проверяем раунд…';
    } finally {
      if (current === generation) polling = false;
    }
  }
  function stop() {
    if (state) clearRematchInvitation();
    generation++;
    clearInterval(timer);
    clearInterval(ticker);
    state = undefined;
    busy = polling = false;
    message = '';
  }
  function load(next) {
    stop();
    apply(next);
    if (!next.rematch) {
      timer = setInterval(poll,1000);
      ticker = setInterval(updateClock,100);
    }
  }
  return {load,stop};
}
