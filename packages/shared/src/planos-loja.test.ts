import { describe, expect, it } from 'vitest';

import { planoDoProdutoDaLoja, PRODUTOS_LOJA } from './planos.js';

describe('produtos das lojas (T-166)', () => {
  it('o id da App Store dá o plano', () => {
    expect(planoDoProdutoDaLoja(PRODUTOS_LOJA.mensal)).toBe('mensal');
    expect(planoDoProdutoDaLoja(PRODUTOS_LOJA.anual)).toBe('anual');
  });

  it('o id do Google com o plano base dá o plano', () => {
    expect(planoDoProdutoDaLoja('monitorizze_anual:anual')).toBe('anual');
    expect(planoDoProdutoDaLoja('monitorizze_mensal:p1m')).toBe('mensal');
  });

  it('um produto que não é do Mony não dá plano', () => {
    expect(planoDoProdutoDaLoja('outro_app_mensal')).toBeNull();
    expect(planoDoProdutoDaLoja('')).toBeNull();
  });
});
