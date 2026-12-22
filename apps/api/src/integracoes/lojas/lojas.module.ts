import { Logger, Module } from '@nestjs/common';

import { Configuracao } from '../../core/config/configuracao';
import { LojaFake } from './loja-fake';
import { LojaRevenuecat } from './loja-revenuecat';
import { LojaProvider } from './loja.provider';

/** Escolhe o provedor pelo `LOJA_PROVEDOR`. */
export function criarProvedorLoja(config: Configuracao): LojaProvider {
  if (config.provedorLoja === 'revenuecat') {
    // A validação do ambiente já exige as duas; o `throw` só convence o TypeScript.
    const chave = config.chaveApiRevenuecat;
    const segredo = config.segredoWebhookRevenuecat;
    if (chave === undefined || segredo === undefined) {
      throw new Error(
        'LOJA_PROVEDOR=revenuecat exige REVENUECAT_CHAVE_API e REVENUECAT_SEGREDO_WEBHOOK',
      );
    }
    return new LojaRevenuecat(chave, segredo);
  }
  if (config.ehProducao) {
    new Logger('Lojas').warn(
      'LOJA_PROVEDOR=fake em produção: a sincronização e o webhook da loja respondem 503.',
    );
  }
  return new LojaFake(config.ehProducao);
}

/** Assinaturas compradas nas lojas, pela RevenueCat (doc 10, T-166). */
@Module({
  providers: [{ provide: LojaProvider, inject: [Configuracao], useFactory: criarProvedorLoja }],
  exports: [LojaProvider],
})
export class LojasModule {}
