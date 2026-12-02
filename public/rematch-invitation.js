let dialog;

export function clearRematchInvitation() {
  dialog?.remove();
  dialog = undefined;
}

export function syncRematchInvitation(state, gameName, respond) {
  if (!state?.result || state.offer !== 'received' || state.rematch) {
    clearRematchInvitation();
    return;
  }
  if (dialog?.dataset.room === state.id) return;
  clearRematchInvitation();

  const sheet = document.createElement('dialog');
  sheet.className = 'rematch-invitation';
  sheet.dataset.room = state.id;
  sheet.setAttribute('aria-label','Приглашение на реванш');
  sheet.addEventListener('cancel',event=>event.preventDefault());
  const title = document.createElement('h2');
  title.textContent = 'Реванш?';
  const subtitle = document.createElement('p');
  const name = state.opponentName ?? state.opponent?.name ?? state.opponent ?? 'Соперник';
  subtitle.textContent = name+' предлагает сыграть ещё раз';
  const art = document.createElement('img');
  art.src = '/results/'+(state.game === 'connectfour' ? 'big-tictactoe' : state.game)+'-rematch.webp';
  art.alt = '';
  const label = document.createElement('strong');
  label.textContent = gameName;
  const error = document.createElement('p');
  error.setAttribute('role','status');
  const buttons = [];
  for (const [intent,text] of [['accept','Принять реванш'],['decline','Отклонить']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.onclick = async () => {
      buttons.forEach(item=>item.disabled=true);
      error.textContent = '';
      try { await respond(intent); }
      catch (problem) { error.textContent = problem.message; }
      finally { buttons.forEach(item=>item.disabled=false); }
    };
    buttons.push(button);
  }
  sheet.append(title,subtitle,art,label,...buttons,error);
  document.body.append(sheet);
  dialog = sheet;
  sheet.showModal();
}
