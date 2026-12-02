import { fail } from './telegram.js';

export const offerStatus = (row,user) => row.offer == null ? null : row.offer === user ? 'sent' : 'received';

export async function rematchIntent(db,row,user,intent) {
  if (!['offer','accept','decline'].includes(intent)) fail(400,'Выберите действие с реваншем');
  if (intent === 'offer') {
    await db.prepare('UPDATE rooms SET offer=? WHERE id=? AND offer IS NULL AND NOT EXISTS(SELECT 1 FROM rooms WHERE previous=?)')
      .bind(user,row.id,row.id).run();
    return false;
  }
  if (intent === 'decline') {
    await db.prepare('UPDATE rooms SET offer=NULL WHERE id=? AND offer<>? AND NOT EXISTS(SELECT 1 FROM rooms WHERE previous=?)')
      .bind(row.id,user,row.id).run();
    return false;
  }
  if (row.offer == null || row.offer === user) fail(409,'Приглашение на реванш недоступно');
  return true;
}
