import { Injectable } from '@nestjs/common';
import { dataNoFuso, horaNoFuso } from '@mony/shared/datas';
import { z } from 'zod';

import { usuarioDoContexto } from '../../../core/contexto/contexto';
import { LembretesService } from '../../lembretes/lembretes.service';
import { UsuariosService } from '../../usuarios/usuarios.service';
import type { ContextoFerramenta, Ferramenta, SaidaFerramenta } from './registro';
import { repeticaoEmPalavras } from './repeticao-em-palavras';

/** Lembretes que voltam ao modelo: os mais próximos. */
const MAXIMO = 20;

const esquema = z.object({});

/**
 * `consultar_lembretes` (doc 08): os lembretes ativos, o que já tocou e espera o [Feito] primeiro,
 * depois o mais próximo, com a data e a hora no fuso do usuário (RN-075). T-163: a data vai como
 * `proximaVez` e a repetição em palavras: com `data` e a RRULE, o modelo achou que um lembrete
 * diário estava salvo no dia errado, porque a data anda depois de cada aviso.
 */
@Injectable()
export class ConsultarLembretesTool implements Ferramenta<typeof esquema> {
  readonly nome = 'consultar_lembretes';
  readonly descricao =
    'Lembretes ativos. Use só quando a pessoa perguntar pelos lembretes dela, não depois de criar um. Cada um: título; proximaVez, a data e a hora (no fuso do usuário) em que toca de novo: no que repete, ela anda para a próxima ocorrência depois de cada aviso, então é normal ser depois do dia em que foi criado, e não é erro; repete, em palavras (null: avisa uma vez); canais (push é a notificação, alarme toca como despertador); jaTocou, se tocou e espera o "feito"; adiadoAte; e compartilhadoPor, o nome de quem compartilhou.';
  readonly esquema = esquema;

  constructor(
    private readonly lembretes: LembretesService,
    private readonly usuarios: UsuariosService,
  ) {}

  async executar(contexto: ContextoFerramenta): Promise<SaidaFerramenta> {
    const [{ fusoHorario: fuso }, { itens }] = await Promise.all([
      this.usuarios.perfil(usuarioDoContexto(contexto)),
      this.lembretes.listar(contexto, { status: 'ativo' }),
    ]);
    const local = (instante: string) => {
      const data = new Date(instante);
      return { data: dataNoFuso(data, fuso), hora: horaNoFuso(data, fuso) };
    };
    return {
      dados: {
        total: itens.length,
        lembretes: itens.slice(0, MAXIMO).map((lembrete) => {
          const proximaVez = local(lembrete.dataHora);
          return {
            titulo: lembrete.titulo,
            proximaVez,
            repete: repeticaoEmPalavras(lembrete.recorrencia, proximaVez.data),
            canais: lembrete.canais,
            jaTocou: lembrete.pendente,
            compartilhadoPor: lembrete.dono?.nome ?? null,
            adiadoAte: lembrete.adiadoAte === null ? null : local(lembrete.adiadoAte),
          };
        }),
      },
    };
  }
}
