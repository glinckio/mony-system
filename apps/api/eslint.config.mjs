import { criarConfigEslint } from '@mony/config/eslint';
import { defineConfig } from 'eslint/config';

export default defineConfig(
  criarConfigEslint({
    tsconfigRootDir: import.meta.dirname,
    ignorados: ['src/generated/**'],
  }),
  {
    // Regra nova do typescript-eslint 8.74 (no `strictTypeChecked`). No Nest, classes abstratas são
    // o token da injeção (`Configuracao`, `Clock`, os `*Provider`) e as opções (`NestFactory.create`)
    // e os DTOs do `nestjs-zod` são classes só no tipo: objeto literal no lugar delas é o uso
    // normal, nos testes (dublês) e no código.
    files: ['**/*.ts'],
    rules: { '@typescript-eslint/no-unsafe-class-instance-assignment': 'off' },
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['src/core/openapi/dto.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'nestjs-zod',
              importNames: ['createZodDto'],
              message:
                'Use o `criarDto` de `src/core/openapi/dto`: ele acerta os campos que aceitam nulo no contrato (T-018).',
            },
          ],
        },
      ],
    },
  },
);
