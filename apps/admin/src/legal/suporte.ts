import { EMPRESA } from './campos';
import { type DocumentoLegal, lista, paragrafo } from './documento';

/**
 * Suporte (T-146e): a página pública que a App Store pede como URL de suporte, com o e-mail de
 * contato, as dúvidas mais comuns respondidas com o caminho no app e quem oferece o app.
 */
export const SUPORTE: DocumentoLegal = {
  titulo: 'Suporte do Monitorizze',
  secoes: [
    {
      titulo: 'Fale com a gente',
      blocos: [
        paragrafo(
          `Mande um e-mail para ${EMPRESA.suporte} a partir do e-mail cadastrado na sua conta, contando o que aconteceu. Se puder, diga o modelo do celular e mande um print da tela. Respondemos por e-mail.`,
        ),
      ],
    },
    {
      titulo: 'Dúvidas comuns',
      blocos: [
        lista(
          '**Esqueci a senha.** Na tela de entrada, toque em **Esqueci minha senha** e use o código que enviamos para o seu e-mail.',
          '**Mudar ou cancelar o plano.** No app, toque em **Mais**, depois em **Perfil**, **Seu plano** e **Gerenciar assinatura**.',
          '**Ter uma cópia dos meus dados.** Em **Mais**, **Perfil**, toque em **Exportar meus dados**.',
          '**Excluir a conta.** Veja o passo a passo na página **Excluir conta**, no topo desta página.',
        ),
      ],
    },
    {
      titulo: 'Quem oferece o app',
      blocos: [
        paragrafo(
          `O Monitorizze é oferecido por ${EMPRESA.nome}, CNPJ ${EMPRESA.cnpj}, ${EMPRESA.endereco}.`,
        ),
      ],
    },
  ],
};
