import { ErroDominio } from '../../core/erros/erro-dominio';
import { type AssinaturaDaLoja, LojaProvider } from './loja.provider';

/** O segredo do webhook no `LOJA_PROVEDOR=fake`, para os testes mandarem eventos. */
export const SEGREDO_WEBHOOK_LOJA_FAKE = 'segredo-da-loja-fake';

/**
 * Sem RevenueCat (`LOJA_PROVEDOR=fake`): as assinaturas são as que o teste põe em `assinaturasDe`.
 * Em produção, tudo responde 503 e o webhook é recusado: sem a RevenueCat, ninguém compra, e um
 * aviso falso não pode liberar um plano.
 */
export class LojaFake extends LojaProvider {
  readonly assinaturasDe = new Map<string, AssinaturaDaLoja[]>();

  constructor(private readonly desligada: boolean) {
    super();
  }

  assinaturas(usuarioId: string): Promise<AssinaturaDaLoja[]> {
    if (this.desligada) {
      return Promise.reject(
        new ErroDominio('SERVICO_INDISPONIVEL', {
          mensagem: 'As assinaturas pela loja ainda não estão disponíveis.',
        }),
      );
    }
    return Promise.resolve(this.assinaturasDe.get(usuarioId) ?? []);
  }

  webhookAutorizado(cabecalho: string | undefined): boolean {
    // Como a RevenueCat de verdade: com ou sem o "Bearer ".
    const valor = cabecalho?.startsWith('Bearer ') ? cabecalho.slice('Bearer '.length) : cabecalho;
    return !this.desligada && valor === SEGREDO_WEBHOOK_LOJA_FAKE;
  }
}
