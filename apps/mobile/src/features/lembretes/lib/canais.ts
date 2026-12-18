import type { CanalLembreteDisponivel } from '@mony/shared/lembretes';

/** Os jeitos de avisar que o app oferece. A ligação (RN-078) saiu do app (T-161); a API ainda a aceita. */
export type CanalDoApp = Exclude<CanalLembreteDisponivel, 'ligacao'>;

/**
 * Os canais do lembrete sem a ligação. O que só ligava fica com a notificação, como a API faz ao
 * revogar a ligação (T-140d), para nunca ficar sem aviso.
 */
export function canaisDoApp(canais: readonly CanalLembreteDisponivel[]): CanalDoApp[] {
  const doApp = canais.filter((canal) => canal !== 'ligacao');
  return doApp.length === 0 ? ['push'] : doApp;
}
