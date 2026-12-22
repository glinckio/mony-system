/** O plano, o uso das cotas do gratuito (T-100) e a compra dos planos (T-103). */
export const textosPlanos = {
  titulo: 'Seu plano',
  nomes: {
    teste: 'Teste grátis',
    gratuito: 'Plano gratuito',
    mensal: 'Plano mensal',
    anual: 'Plano anual',
  },
  /** "Tudo liberado até 18/out, 12:00." */
  testeAte: 'Tudo liberado até {{data}}, {{hora}}.',
  pagoLiberado: 'Tudo liberado.',
  gratuitoAjuda: 'Tem limites por dia e por mês. Tudo o que você já registrou continua aqui.',
  uso: 'Uso do plano gratuito',
  limites: {
    lancamento_dia: 'Lançamentos hoje',
    lancamento_mes: 'Lançamentos no mês',
    mensagem_mony_dia: 'Mensagens para a Mony hoje',
    leitura_documento_mes: 'Leituras de foto, PDF ou cupom no mês',
    cartao_quantidade: 'Cartões',
    lista_compras_quantidade: 'Listas de compras abertas',
    lembrete_ativo_quantidade: 'Lembretes ativos',
  },
  /** "2 de 3". */
  deLimite: '{{uso}} de {{limite}}',
  voltaAmanha: 'Acabou por hoje. Amanhã libera de novo.',
  voltaMes: 'Acabou neste mês. No dia 1º libera de novo.',
  cheio: 'Para ter mais, conheça os planos.',
  relatorios: 'Os relatórios mostram só o mês atual.',
  erro: 'Não consegui carregar o seu plano.',
  verPlanos: 'Ver planos',
  /** Plano pago, em "Seu plano" (T-103). "R$ 19,90 por mês". */
  valorMensal: '{{valor}} por mês',
  valorAnual: '{{valor}} por ano',
  proximaCobranca: 'Próxima cobrança em {{data}}.',
  terminaEm: 'Termina em {{data}}. Não vai ser renovado.',
  inadimplente:
    'Não consegui cobrar a última fatura. Atualize a forma de pagamento para não voltar ao plano gratuito.',
  /** Anual pago com Pix (T-105), antes da compra pela loja (T-166). */
  pagoComPix: 'Pago com Pix. Vale até {{data}} e não renova sozinho.',
  /** T-166: onde foi a compra. */
  pelaAppStore: 'Assinado pela App Store.',
  pelaPlayStore: 'Assinado pelo Google Play.',
  gerenciar: 'Gerenciar assinatura',
  gerenciarAjuda: 'Troque de plano ou de cartão, veja as faturas ou cancele.',
  gerenciarAjudaLoja: 'Troque de plano ou cancele nas assinaturas da sua conta da loja.',
  /** A assinatura é da outra loja: lá é que se gerencia. */
  outraLojaPlayStore:
    'Esta assinatura foi feita pelo Google Play. Para trocar de plano ou cancelar, use um aparelho Android com a mesma conta do Google.',
  outraLojaAppStore:
    'Esta assinatura foi feita pela App Store. Para trocar de plano ou cancelar, use um iPhone com a mesma conta da Apple.',
  erroPortal: 'Não consegui abrir a sua assinatura. Tente de novo.',
  /** A tela de planos (`/planos`, T-103), como no design do cliente. */
  venda: {
    fechar: 'Fechar',
    titulo: 'Continue com a Mony cuidando do seu dinheiro',
    testeHoje: 'Seu teste termina hoje',
    testeAmanha: 'Seu teste termina amanhã',
    testeDias: 'Seu teste termina em {{dias}} dias',
    anual: 'Anual',
    mensal: 'Mensal',
    melhorValor: 'Melhor valor',
    /** "equivale a R$ 16,58 por mês". */
    equivale: 'equivale a {{valor}} por mês',
    canceleQuandoQuiser: 'cancele quando quiser',
    porAno: '/ano',
    porMes: '/mês',
    incluso: 'Incluso nos planos pagos',
    beneficios: [
      'Lançamentos ilimitados com a Mony',
      'Leitura de notas fiscais e faturas',
      'Cartões, alertas e orçamentos sem limite',
      'Aviso ao abrir apps de compra',
    ],
    assinarAnual: 'Assinar plano anual',
    assinarMensal: 'Assinar plano mensal',
    rodape: 'Renovação automática · cancele quando quiser',
    /**
     * T-166: o que a Apple pede na tela de compra: quem cobra, a renovação automática e os links
     * dos termos e da política.
     */
    cobrancaAppStore:
      'A cobrança vem na sua conta da Apple. A assinatura renova sozinha pelo mesmo valor no fim de cada período, a menos que você cancele pelo menos 24 horas antes, nas assinaturas da sua conta.',
    cobrancaPlayStore:
      'A cobrança vem na sua conta do Google. A assinatura renova sozinha pelo mesmo valor no fim de cada período, a menos que você cancele antes, nas assinaturas do Google Play.',
    termos: 'Termos de uso',
    privacidade: 'Política de privacidade',
    restaurar: 'Restaurar compras',
    restaurado: 'Pronto, a sua assinatura voltou.',
    nadaParaRestaurar: 'Não achei assinatura do Monitorizze nesta conta da loja.',
    erroRestaurar: 'Não consegui falar com a loja. Tente de novo.',
    indisponivel:
      'A assinatura pelo app ainda não está disponível. Por enquanto, siga no plano grátis.',
    erroLoja: 'Não consegui carregar os preços da loja.',
    continuarGratuito: 'Continuar no plano gratuito, com limites',
    confirmando: 'Confirmando o pagamento…',
    pendente:
      'A loja ainda está aprovando o pagamento. Assim que ela aprovar, o seu plano é liberado.',
    demorando:
      'O pagamento ainda está sendo confirmado. Assim que a loja confirmar, o seu plano é liberado.',
    verSeuPlano: 'Ver seu plano',
    erro: 'Não consegui carregar os planos.',
    erroCheckout: 'Não consegui concluir a compra. Tente de novo.',
  },
};
