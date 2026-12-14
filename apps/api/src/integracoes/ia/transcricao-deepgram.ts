import type { Buscar } from './llm-anthropic';
import {
  ErroTranscricao,
  type PedidoTranscricao,
  type Transcricao,
  TranscricaoProvider,
} from './transcricao.provider';

/** Pre-recorded da Deepgram (https://developers.deepgram.com/reference/listen-file). */
export const URL_DEEPGRAM = 'https://api.deepgram.com/v1/listen';

/**
 * Keyterm prompting (https://developers.deepgram.com/docs/keyterm): a Deepgram aceita até 500
 * tokens de termos por pedido e recusa o pedido acima disso. Ficamos bem abaixo, pelo tamanho do
 * texto (um token tem uns 3 a 4 caracteres), e com no máximo 50 termos, como ela recomenda.
 */
export const MAXIMO_TERMOS = 50;
export const MAXIMO_CARACTERES_TERMOS = 1_000;
/** Termo acima disso não é nome, é frase: fica de fora. */
const MAXIMO_CARACTERES_TERMO = 40;

/**
 * Os termos que vão à Deepgram: sem espaço sobrando, sem repetir (sem olhar a caixa), sem os
 * compridos demais, na ordem em que vieram, até os limites.
 */
export function termosParaDeepgram(termos: readonly string[]): string[] {
  const vistos = new Set<string>();
  const escolhidos: string[] = [];
  let caracteres = 0;
  for (const bruto of termos) {
    const termo = bruto.replace(/\s+/g, ' ').trim();
    const chave = termo.toLocaleLowerCase('pt-BR');
    if (termo === '' || termo.length > MAXIMO_CARACTERES_TERMO || vistos.has(chave)) continue;
    if (escolhidos.length >= MAXIMO_TERMOS) break;
    if (caracteres + termo.length > MAXIMO_CARACTERES_TERMOS) break;
    vistos.add(chave);
    escolhidos.push(termo);
    caracteres += termo.length;
  }
  return escolhidos;
}

interface RespostaDeepgram {
  metadata?: { duration?: number };
  results?: { channels?: { alternatives?: { transcript?: string }[] }[] };
}

/**
 * Deepgram, áudio já gravado: manda a URL assinada do S3 (a Deepgram baixa o arquivo) e recebe o
 * texto em português, com pontuação. Os termos do pedido vão como `keyterm`, um parâmetro por
 * termo (separar por vírgula faz a Deepgram tratar tudo como um termo só, sem erro). 429 e 5xx são
 * transitórios; 4xx é pedido errado.
 */
export class TranscricaoDeepgram extends TranscricaoProvider {
  constructor(
    private readonly chave: string,
    readonly modelo: string,
    private readonly buscar: Buscar = fetch,
  ) {
    super();
  }

  async transcrever(pedido: PedidoTranscricao): Promise<Transcricao> {
    const parametros = new URLSearchParams({
      model: this.modelo,
      language: 'pt-BR',
      smart_format: 'true',
      punctuate: 'true',
    });
    for (const termo of termosParaDeepgram(pedido.termos ?? [])) {
      parametros.append('keyterm', termo);
    }
    let resposta: Response;
    try {
      resposta = await this.buscar(`${URL_DEEPGRAM}?${parametros.toString()}`, {
        method: 'POST',
        headers: { authorization: `Token ${this.chave}`, 'content-type': 'application/json' },
        body: JSON.stringify({ url: pedido.url }),
        ...(pedido.sinal ? { signal: pedido.sinal } : {}),
      });
    } catch (erro) {
      const motivo = erro instanceof Error ? erro.message : String(erro);
      throw new ErroTranscricao(`A Deepgram não respondeu: ${motivo}`, true);
    }
    if (!resposta.ok) {
      const texto = await resposta.text().catch(() => '');
      throw new ErroTranscricao(
        `A Deepgram respondeu ${String(resposta.status)}: ${texto.slice(0, 300)}`,
        resposta.status === 429 || resposta.status >= 500,
      );
    }
    const corpo = (await resposta.json()) as RespostaDeepgram;
    return {
      texto: corpo.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() ?? '',
      duracaoSegundos: corpo.metadata?.duration ?? null,
    };
  }
}
