import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Ip,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { type EnvioArquivo, esquemaEnvioArquivo } from '@mony/shared/arquivos';
import {
  esquemaAtualizacaoOnboarding,
  esquemaAtualizacaoPerfil,
  esquemaConfirmacaoFotoPerfil,
  esquemaNovaFotoPerfil,
  esquemaOnboarding,
  esquemaPerfil,
  esquemaRegistroDispositivo,
  esquemaVerificacaoTelefone,
  type Onboarding,
  type Perfil,
} from '@mony/shared/usuario';

import type { UsuarioAutenticado } from '../../core/auth/tokens-acesso';
import { UsuarioAtual } from '../../core/auth/usuario-atual.decorator';
import { criarDto } from '../../core/openapi/dto';
import { FotoPerfilService } from './foto-perfil.service';
import { UsuariosService } from './usuarios.service';
import { VerificacaoTelefoneService } from './verificacao-telefone.service';

class PerfilDto extends criarDto(esquemaPerfil) {}
class AtualizacaoPerfilDto extends criarDto(esquemaAtualizacaoPerfil) {}
class RegistroDispositivoDto extends criarDto(esquemaRegistroDispositivo) {}
class OnboardingDto extends criarDto(esquemaOnboarding) {}
class AtualizacaoOnboardingDto extends criarDto(esquemaAtualizacaoOnboarding) {}
class VerificacaoTelefoneDto extends criarDto(esquemaVerificacaoTelefone) {}
class NovaFotoPerfilDto extends criarDto(esquemaNovaFotoPerfil) {}
class ConfirmacaoFotoPerfilDto extends criarDto(esquemaConfirmacaoFotoPerfil) {}
class EnvioFotoPerfilDto extends criarDto(esquemaEnvioArquivo) {}

/** Rotas do usuário logado (docs/arquitetura/05). */
@ApiTags('usuario')
@ApiBearerAuth()
@Controller('me')
export class UsuariosController {
  constructor(
    private readonly usuarios: UsuariosService,
    private readonly fotos: FotoPerfilService,
    private readonly verificacao: VerificacaoTelefoneService,
  ) {}

  @Get()
  @ApiOkResponse({ type: PerfilDto, description: 'Perfil de quem está logado.' })
  perfil(@UsuarioAtual() usuario: UsuarioAutenticado): Promise<Perfil> {
    return this.usuarios.perfil(usuario.id);
  }

  @Patch()
  @ApiOkResponse({ type: PerfilDto, description: 'Perfil depois da mudança.' })
  atualizarPerfil(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Body() dados: AtualizacaoPerfilDto,
  ): Promise<Perfil> {
    return this.usuarios.atualizarPerfil(usuario.id, dados);
  }

  /** T-162: a URL para enviar a foto de perfil (JPEG) direto ao S3. */
  @Post('foto')
  @ApiCreatedResponse({
    type: EnvioFotoPerfilDto,
    description: 'URL para enviar a foto por PUT (vale 5 minutos).',
  })
  prepararFoto(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Body() dados: NovaFotoPerfilDto,
  ): Promise<EnvioArquivo> {
    return this.fotos.preparar(usuario.id, dados);
  }

  /** A foto enviada vira a do perfil; a antiga sai do S3. */
  @Put('foto')
  @ApiOkResponse({ type: PerfilDto, description: 'Perfil com a foto nova.' })
  async confirmarFoto(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Body() dados: ConfirmacaoFotoPerfilDto,
  ): Promise<Perfil> {
    await this.fotos.confirmar(usuario.id, dados);
    return this.usuarios.perfil(usuario.id);
  }

  @Delete('foto')
  @ApiOkResponse({ type: PerfilDto, description: 'Perfil sem a foto.' })
  async removerFoto(@UsuarioAtual() usuario: UsuarioAutenticado): Promise<Perfil> {
    await this.fotos.remover(usuario.id);
    return this.usuarios.perfil(usuario.id);
  }

  /** RN-078: o código de 6 dígitos por SMS; telefone já verificado não recebe outro. */
  @Post('telefone/codigo')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Código enviado por SMS para o telefone do perfil.' })
  pedirCodigoTelefone(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Ip() ip: string,
  ): Promise<void> {
    return this.verificacao.pedirCodigo(usuario.id, ip);
  }

  @Post('telefone/verificar')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: PerfilDto, description: 'Perfil com o telefone verificado.' })
  verificarTelefone(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Body() dados: VerificacaoTelefoneDto,
    @Ip() ip: string,
  ): Promise<Perfil> {
    return this.verificacao.verificar(usuario.id, dados, ip);
  }

  @Post('dispositivos')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Token de push gravado no aparelho desta sessão.' })
  registrarDispositivo(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Body() dados: RegistroDispositivoDto,
  ): Promise<void> {
    return this.usuarios.registrarDispositivo(usuario, dados);
  }

  @Get('onboarding')
  @ApiOkResponse({ type: OnboardingDto, description: 'Progresso do onboarding e dicas vistas.' })
  onboarding(@UsuarioAtual() usuario: UsuarioAutenticado): Promise<Onboarding> {
    return this.usuarios.onboarding(usuario.id);
  }

  @Patch('onboarding')
  @ApiOkResponse({ type: OnboardingDto, description: 'Progresso depois da mudança.' })
  atualizarOnboarding(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Body() dados: AtualizacaoOnboardingDto,
  ): Promise<Onboarding> {
    return this.usuarios.atualizarOnboarding(usuario.id, dados);
  }
}
