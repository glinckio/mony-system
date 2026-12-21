import { Module } from '@nestjs/common';

import { VozModule } from '../../integracoes/voz/voz.module';
import { RecuperacaoSenhaRepository } from '../autenticacao/recuperacao-senha.repository';
import { FotoPerfilService } from './foto-perfil.service';
import { UsuariosController } from './usuarios.controller';
import { UsuariosRepository } from './usuarios.repository';
import { UsuariosService } from './usuarios.service';
import { VerificacaoTelefoneService } from './verificacao-telefone.service';

@Module({
  imports: [VozModule],
  controllers: [UsuariosController],
  providers: [
    UsuariosService,
    FotoPerfilService,
    UsuariosRepository,
    VerificacaoTelefoneService,
    RecuperacaoSenhaRepository,
  ],
  exports: [UsuariosService],
})
export class UsuariosModule {}
