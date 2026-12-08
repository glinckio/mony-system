import { createZodDto, type ZodDto } from 'nestjs-zod';

type Esquema = Parameters<typeof createZodDto>[0];
type Propriedade = Record<string, unknown>;

/**
 * Onde o `nestjs-zod` 5.6 guarda o `type` em lista: ele entrega `type: ''` ao swagger e o
 * `cleanupOpenApiDoc` põe a lista de volta no `type` do contrato.
 */
export const CHAVE_TIPO_EM_LISTA = 'x-nestjs_zod-type-array';

/**
 * O que o `nestjs-zod` entrega ao `@nestjs/swagger` para cada campo do DTO. Um `type` que não é
 * texto já vem marcado como "tipo vazio" (`x-nestjs_zod-empty-type`): o `cleanupOpenApiDoc` apaga
 * o `type: ''` e fica o resto do schema. O tipo em lista vem no `type` (até o 5.5) ou em
 * `CHAVE_TIPO_EM_LISTA` (5.6), que sai daqui para o contrato não voltar a ter a lista.
 */
function corrigirCampo(campo: Propriedade): Propriedade {
  const { [CHAVE_TIPO_EM_LISTA]: guardado, ...resto } = campo;
  const lista = Array.isArray(campo.type) ? campo.type : guardado;
  if (!Array.isArray(lista)) return campo;
  const tipos = lista.filter((tipo): tipo is string => typeof tipo === 'string');
  return { ...resto, type: '', anyOf: tipos.map((tipo) => ({ type: tipo })) };
}

/**
 * T-018: o Zod 4 escreve `z.string().nullable()` como `type: ['string', 'null']` (JSON Schema
 * 2020-12), e o `@nestjs/swagger` lê `type` em lista como "lista de" (vira `string[]` no cliente
 * gerado). Aqui o campo vira `anyOf: [{ type: 'string' }, { type: 'null' }]`, a mesma forma que o
 * Zod usa para os outros campos que aceitam nulo (ex.: uuid). Campos aninhados não passam pelo
 * swagger e já saem certos.
 */
export function corrigirTiposEmLista(campos: unknown): Record<string, Propriedade> {
  return Object.fromEntries(
    Object.entries(campos as Record<string, Propriedade>).map(([nome, campo]) => [
      nome,
      corrigirCampo(campo),
    ]),
  );
}

const criados = new Set<ZodDto<Esquema, false>>();

/** Os DTOs criados até agora, para o teste do contrato conferir todos. */
export function dtosCriados(): readonly ZodDto<Esquema, false>[] {
  return [...criados];
}

/**
 * DTO a partir do schema Zod do `@mony/shared`, como o `createZodDto`, com os campos que aceitam
 * nulo certos no contrato (T-018). Todo DTO da API usa este (regra do ESLint em `apps/api`).
 */
export function criarDto<TSchema extends Esquema>(schema: TSchema): ZodDto<TSchema, false> {
  const Dto = createZodDto(schema);
  const original = Dto._OPENAPI_METADATA_FACTORY.bind(Dto);
  Dto._OPENAPI_METADATA_FACTORY = () => corrigirTiposEmLista(original());
  criados.add(Dto);
  return Dto;
}
