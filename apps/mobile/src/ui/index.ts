/** Design system do app (doc 04): telas usam só estes componentes e os tokens. */
export { AnelProgresso, type PropsAnelProgresso } from './anel-progresso';
export { Avatar, type PropsAvatar } from './avatar';
export { BarraProgresso, type CorBarra, type PropsBarraProgresso } from './barra-progresso';
export { Botao, type PropsBotao, type VarianteBotao } from './botao';
export { BotaoIcone, type PropsBotaoIcone } from './botao-icone';
export { Cabecalho, type PropsCabecalho } from './cabecalho';
export { CaixaDeSelecao, type PropsCaixaDeSelecao } from './caixa-de-selecao';
export { Campo, type PropsCampo } from './campo';
export { CampoBusca, type PropsCampoBusca } from './campo-busca';
export { CampoValor, digitosParaCentavos, type PropsCampoValor } from './campo-valor';
export { Card } from './card';
export { Chip, type PropsChip } from './chip';
export { juntarClasses } from './classes';
export { Erro, type PropsErro } from './erro';
export { Etiqueta, type PropsEtiqueta, type TomEtiqueta } from './etiqueta';
export { ESPERA_MAXIMA_FOLHA_MS, Folha, type PropsFolha, useDepoisDeFechar } from './folha';
export { GrupoOpcoes, type Opcao, type PropsGrupoOpcoes } from './grupo-opcoes';
export { Icone, type NomeIcone, type PropsIcone } from './icone';
export { Logo, type PropsLogo } from './logo';
export { Skeleton, type PropsSkeleton } from './skeleton';
export { type OpcaoSegmentado, type PropsSegmentado, Segmentado } from './segmentado';
export { type PropsSeletorMes, SeletorMes } from './seletor-mes';
export { type PropsTela, Tela } from './tela';
export { type CorTexto, type PropsTexto, Texto } from './texto';
export {
  ALTURA_BOTAO,
  cores,
  degradeFundo,
  espacos,
  raios,
  sombras,
  tipografia,
  TOQUE_MINIMO,
} from './tokens';
export {
  BotaoPrivacidade,
  type PropsValor,
  type TipoValor,
  useTextoDoValor,
  Valor,
  VALOR_OCULTO,
} from './valor';
export { Vazio, type PropsVazio } from './vazio';
export { EvitaTeclado, RolagemFormulario } from './teclado';
