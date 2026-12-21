import type { DataCalendario } from '@mony/shared/datas';
import { completarRegra, lerRegra } from '@mony/shared/lembretes';

const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'] as const;

const UNIDADE = {
  diaria: ['todo dia', 'dias'],
  semanal: ['toda semana', 'semanas'],
  mensal: ['todo mês', 'meses'],
  anual: ['todo ano', 'anos'],
} as const;

const lista = (itens: readonly string[]): string =>
  itens.length <= 1 ? (itens[0] ?? '') : `${itens.slice(0, -1).join(', ')} e ${itens.at(-1) ?? ''}`;

/**
 * A repetição do lembrete em palavras para o modelo (T-163): "todo dia", "toda semana (seg e qua)",
 * "a cada 2 meses, no dia 5", "todo ano, em 05/03", com ", até AAAA-MM-DD" quando acaba. A RRULE
 * crua o modelo lia errado. `null` quando não repete; o que a regra não diz vem da `data` da
 * próxima vez que toca.
 */
export function repeticaoEmPalavras(
  recorrencia: string | null,
  data: DataCalendario,
): string | null {
  if (recorrencia === null) return null;
  const lida = lerRegra(recorrencia);
  if (lida === null) return recorrencia;
  const regra = completarRegra(lida, data);
  const [toda, unidade] = UNIDADE[regra.frequencia];
  let quando = regra.intervalo === 1 ? toda : `a cada ${String(regra.intervalo)} ${unidade}`;
  if (regra.frequencia === 'semanal' && regra.diasDaSemana.length > 0) {
    quando += ` (${lista(regra.diasDaSemana.map((dia) => DIAS[dia] ?? ''))})`;
  }
  const partes = [quando];
  if (regra.frequencia === 'mensal' && regra.diaDoMes !== null) {
    partes.push(`no dia ${String(regra.diaDoMes)}`);
  }
  if (regra.frequencia === 'anual' && regra.diaDoMes !== null && regra.mes !== null) {
    partes.push(
      `em ${String(regra.diaDoMes).padStart(2, '0')}/${String(regra.mes).padStart(2, '0')}`,
    );
  }
  if (regra.ate !== null) partes.push(`até ${regra.ate}`);
  return partes.join(', ');
}
