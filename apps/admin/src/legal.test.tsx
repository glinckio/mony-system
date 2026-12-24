import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from './app';
import { CAMPOS_ABERTOS } from './legal/campos';
import { criarClienteConsultas } from './lib/api';
import { encerrarSessaoAdmin } from './lib/sessao';
import { criarRoteador } from './roteador';

function abrir(caminho: string) {
  const clienteConsultas = criarClienteConsultas();
  const roteador = criarRoteador(
    clienteConsultas,
    createMemoryHistory({ initialEntries: [caminho] }),
  );
  render(<App clienteConsultas={clienteConsultas} roteador={roteador} />);
  return roteador;
}

afterEach(() => {
  encerrarSessaoAdmin();
  vi.unstubAllGlobals();
});

describe('termos e privacidade (T-140g)', () => {
  it('RN-007 os termos abrem sem login, com a versão que o app grava no aceite', async () => {
    const buscar = vi.fn();
    vi.stubGlobal('fetch', buscar);
    const roteador = abrir('/termos');

    expect(await screen.findByRole('heading', { level: 1, name: 'Termos de Uso' })).toBeVisible();
    expect(roteador.state.location.pathname).toBe('/termos');
    expect(screen.getByText('Versão 1.0')).toBeVisible();
    expect(screen.getByRole('heading', { name: '10. Planos e limites' })).toBeVisible();
    // Os campos em aberto, preenchidos no lançamento (T-140i), sem colchetes.
    expect(
      screen.getByText(`Versão 1.0, vigente a partir de ${CAMPOS_ABERTOS.vigencia}.`),
    ).toBeVisible();
    expect(document.body.textContent).not.toMatch(/\[[A-ZÀ-Ú0-9 ]+\]/);
    // T-166e: a compra é pela loja; nada de Stripe, Pix ou ligação de lembrete.
    expect(document.body.textContent).not.toMatch(/Stripe|Pix|liga[cç][aã]o/i);
    expect(screen.getByText(/Os planos pagos são vendidos pela loja do seu celular/)).toBeVisible();
    // Página pública: não chama a API.
    expect(buscar).not.toHaveBeenCalled();
  });

  it('a política abre sem login e o menu leva de uma página à outra', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const roteador = abrir('/privacidade');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Política de Privacidade' }),
    ).toBeVisible();
    expect(screen.getByRole('cell', { name: 'RevenueCat' })).toBeVisible();
    expect(document.body.textContent).not.toMatch(/Stripe|telefonia|\[[A-ZÀ-Ú0-9 ]+\]/);
    // Os e-mails viram links (T-146e).
    const contato = screen.getByText(
      (_, elemento) =>
        elemento?.tagName === 'P' &&
        elemento.textContent ===
          'Privacidade: leonardo@monitorizze.com.br. Suporte geral: suporte@monitorizze.com.br.',
    );
    expect(
      within(contato).getByRole('link', { name: 'suporte@monitorizze.com.br' }),
    ).toHaveAttribute('href', 'mailto:suporte@monitorizze.com.br');

    await userEvent.click(screen.getByRole('link', { name: 'Termos de Uso' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Termos de Uso' })).toBeVisible();
    expect(roteador.state.location.pathname).toBe('/termos');
  });

  it('T-146b a exclusão de conta abre sem login, com o caminho no app e o pedido por e-mail', async () => {
    const buscar = vi.fn();
    vi.stubGlobal('fetch', buscar);
    abrir('/excluir-conta');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Excluir sua conta do Monitorizze' }),
    ).toBeVisible();
    expect(screen.queryByText(/^Versão/)).toBeNull();
    expect(screen.getByRole('heading', { name: 'Sem o app' })).toBeVisible();
    expect(screen.getByText(/suporte@monitorizze\.com\.br/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Excluir conta' })).toBeVisible();
    expect(buscar).not.toHaveBeenCalled();
  });

  it('T-146e o suporte abre sem login, com o e-mail clicável, as dúvidas comuns e quem oferece o app', async () => {
    const buscar = vi.fn();
    vi.stubGlobal('fetch', buscar);
    const roteador = abrir('/excluir-conta');

    await userEvent.click(await screen.findByRole('link', { name: 'Suporte' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Suporte do Monitorizze' }),
    ).toBeVisible();
    expect(roteador.state.location.pathname).toBe('/suporte');
    expect(screen.getByRole('link', { name: 'suporte@monitorizze.com.br' })).toHaveAttribute(
      'href',
      'mailto:suporte@monitorizze.com.br',
    );
    expect(screen.getByRole('heading', { name: 'Dúvidas comuns' })).toBeVisible();
    expect(screen.getByText(/CNPJ 57\.620\.690\/0001-07/)).toBeVisible();
    expect(buscar).not.toHaveBeenCalled();
  });
});
