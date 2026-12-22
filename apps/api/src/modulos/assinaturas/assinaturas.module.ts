import { Module } from '@nestjs/common';

import { FilasModule } from '../../core/filas/filas.module';
import { CobrancaModule } from '../../integracoes/cobranca/cobranca.module';
import { LojasModule } from '../../integracoes/lojas/lojas.module';
import { NotificacoesModule } from '../notificacoes/notificacoes.module';
import {
  AssinaturasController,
  PlanosController,
  WebhooksController,
} from './assinaturas.controller';
import { AssinaturasLojaService } from './assinaturas-loja.service';
import { AssinaturasRepository } from './assinaturas.repository';
import { AssinaturasService } from './assinaturas.service';

/**
 * Assinaturas pagas (doc 10): pela Stripe (T-102: checkout, portal e webhook) e pelas lojas, com a
 * RevenueCat (T-166: sincronização e webhook). Na API, as rotas; no worker, o
 * `ProcessadorWebhooks` consome a fila `webhooks` com os dois services.
 */
@Module({
  imports: [FilasModule, CobrancaModule, LojasModule, NotificacoesModule],
  controllers: [PlanosController, AssinaturasController, WebhooksController],
  providers: [AssinaturasService, AssinaturasLojaService, AssinaturasRepository],
  exports: [AssinaturasService, AssinaturasLojaService],
})
export class AssinaturasModule {}
