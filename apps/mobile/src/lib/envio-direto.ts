import type { File } from 'expo-file-system';

/** O que a API devolve para o envio direto ao S3 (`POST /arquivos`, `POST /me/foto`). */
export interface EnvioAssinado {
  metodo: 'PUT';
  url: string;
  cabecalhos: Record<string, string>;
}

/**
 * Manda o arquivo do aparelho direto para a URL assinada do S3 (doc 05), com os cabeçalhos que ela
 * exige. Sai pelo `expo-file-system`, do arquivo e com o tamanho no cabeçalho (T-058a): pelo
 * `fetch` com o `Blob`, o envio falhava no Android. Devolve se o S3 aceitou.
 */
export async function enviarDireto(
  arquivo: File,
  envio: EnvioAssinado,
  rotulo: string,
): Promise<boolean> {
  let status: number;
  try {
    ({ status } = await arquivo.upload(envio.url, {
      httpMethod: envio.metodo,
      headers: envio.cabecalhos,
    }));
  } catch (erro) {
    if (__DEV__) console.warn(`[${rotulo}] o envio ao armazenamento falhou`, erro);
    return false;
  }
  if (status < 200 || status >= 300) {
    if (__DEV__) console.warn(`[${rotulo}] o armazenamento respondeu ${String(status)}`);
    return false;
  }
  return true;
}
