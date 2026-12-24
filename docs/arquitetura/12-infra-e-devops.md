# 12 — Infraestrutura, CI/CD e monitoramento

## Ambientes (do PDF)

| Ambiente | Uso | Banco e chaves | Integrações |
|---|---|---|---|
| `dev` | Desenvolvimento local e previews | Postgres e Redis em Docker Compose; chaves de teste | Fakes ou sandboxes |
| `staging` (homologação) | Testes do cliente, TestFlight e teste interno do Play | Próprios | Stripe test mode, sandbox do agregador |
| `production` | Usuários | Próprios | Reais |

Cada ambiente tem conta AWS (ou ao menos VPC e segredos) separada **(decisão técnica: contas separadas via AWS Organizations)**.

## AWS `sa-east-1` (São Paulo)

```mermaid
flowchart TB
  U[App / Admin] --> CF[CloudFront<br/>admin estático]
  U --> WAF[WAF] --> ALB[ALB HTTPS]
  ALB --> API[ECS Fargate<br/>serviço api<br/>auto scaling]
  WRK[ECS Fargate<br/>serviço worker<br/>auto scaling pela fila]
  API --> RDS[(RDS PostgreSQL<br/>Multi-AZ)]
  WRK --> RDS
  API --> EC[(ElastiCache Redis)]
  WRK --> EC
  API --> S3[(S3 privado)]
  WRK --> S3
  API --> SM[Secrets Manager + KMS]
  WRK --> SM
```

| Peça | Serviço | Observação |
|---|---|---|
| API | ECS Fargate, serviço `api` | Auto scaling por CPU e latência; mínimo 2 tarefas em produção |
| Worker | ECS Fargate, serviço `worker` | Auto scaling pelo tamanho das filas; mesma imagem, entrypoint `worker.js` |
| Banco | RDS PostgreSQL Multi-AZ | Backups 30 dias, PITR, criptografia KMS |
| Cache/filas | ElastiCache **Valkey 8** (compatível com Redis; cluster mode off, réplica em produção) | `maxmemory-policy noeviction` para o BullMQ. O ElastiCache não tem AOF nas versões atuais: a durabilidade vem da réplica Multi-AZ e do snapshot diário |
| Arquivos | S3 privado + ciclo de vida | Exportações expiram em 7 dias; mídias conforme RN-162 |
| Admin | S3 + CloudFront | Build estático. O CloudFront repassa `/v1/*` para o ALB, então o painel chama a API no próprio domínio, sem CORS (T-015) |
| DNS e certificados | Route 53 + ACM | `api.<dominio>`, `admin.<dominio>`, `app.<dominio>` (universal links). Cada ambiente tem zona própria (staging: subdomínio delegado, ex.: `staging.<dominio>`); o certificado do admin fica na `us-east-1`, exigência do CloudFront. `app.<dominio>` entra com os universal links |
| Infra como código | Terraform em `infra/` | `bootstrap/` (estado e OIDC do GitHub, uma vez por conta), os módulos `modulos/ambiente` (produção) e `modulos/servidor-unico` (staging, T-156) e uma pasta por ambiente em `ambientes/`, cada uma com o próprio estado. Ver [infra/README.md](../../infra/README.md) |

### Staging num servidor só (T-156, ADR-010)

Para gastar o mínimo enquanto o uso é pequeno, o staging não usa o desenho acima: tudo roda num EC2 (`infra/modulos/servidor-unico`).

```mermaid
flowchart LR
  U[App / Admin] --> CF[CloudFront<br/>HTTPS *.cloudfront.net]
  CF -->|"/"| S3A[(S3 do painel)]
  CF -->|"/v1/*, porta 80"| EC2
  subgraph EC2[EC2 t4g.small, Docker]
    API[api] --> PG[(Postgres 18)]
    WRK[worker] --> PG
    API --> VK[(Valkey 8)]
    WRK --> VK
  end
  EC2 --> S3[(S3 dos arquivos)]
  EC2 --> CW[CloudWatch Logs]
```

| Peça | Como fica | Observação |
|---|---|---|
| Servidor | EC2 `t4g.small` (2 vCPU ARM, 2 GB + 2 GB de swap), disco gp3 de 20 GB, Elastic IP | A porta 80 só aceita o CloudFront (lista de IPs gerenciada pela AWS). Sem SSH: o acesso é pelo Session Manager do SSM |
| API, worker | Containers da mesma imagem (arm64), `--restart unless-stopped`, log no CloudWatch | O deploy troca a API, confere `/v1/health` e volta para a anterior se falhar |
| Banco e filas | Postgres 18 e Valkey 8 (AOF, `noeviction`) em containers, dados no disco do servidor | Sem porta publicada: só a rede do Docker alcança |
| Backup | Snapshot diário do disco (DLM, 03:00 de Brasília), 7 guardados | Volta como de uma queda de energia; até 24 horas de perda |
| HTTPS | O certificado do próprio CloudFront | Com o domínio, entra um certificado do ACM no CloudFront |
| Configuração | Parameter Store do SSM: `/mony/staging/config` (Terraform) e `/mony/staging/app` (chaves, cifrado; a RevenueCat entra aqui: `LOJA_PROVEDOR`, `REVENUECAT_CHAVE_API`, `REVENUECAT_SEGREDO_WEBHOOK`, T-166) | Sem custo, ao contrário do Secrets Manager |
| Recuperação | Alarmes do EC2: falha de sistema → `recover`; falha da instância → `reboot` | Mais os alarmes do worker (T-142) |

Custo em São Paulo (preços sob demanda de outubro de 2026): EC2 US$ 19,56, disco US$ 3,04, IPv4 US$ 3,65, snapshots ~US$ 0,50, e o resto (CloudFront, CloudWatch, SSM, ECR, S3) dentro do nível sempre gratuito ou em centavos. **Total: ~US$ 27 por mês.** Um Savings Plan de 1 ano tira ~30% do EC2.

Alternativa equivalente em Google Cloud (Cloud Run + Cloud SQL + Memorystore + GCS) aceita pelo PDF; o desenho não muda.

## CI/CD (GitHub Actions)

| Gatilho | Jobs |
|---|---|
| PR | `lint`, `typecheck`, testes unitários e de integração (Testcontainers), checagem de migração Prisma, geração do cliente OpenAPI sem diff, avaliação da Mony se `modulos/mony/**` mudou, Kotlin e testes JUnit dos módulos nativos se `modules/**` mudou (`modulos-nativos.yml`, T-022) |
| Merge em `main` | Build da imagem Docker arm64 num runner ARM → ECR (tag do commit e tag `staging`) → `infra/servidor/atualizar.sh` no servidor pelo SSM Run Command: `prisma migrate deploy && prisma db seed`, troca da API com health check e volta para a anterior, troca do worker (`deploy-staging.yml`, T-156); build do admin → bucket → invalidação do CloudFront quando o admin muda (`deploy-admin-staging.yml`); EAS Update no canal `staging` quando o app muda (`eas-update-staging.yml`, T-016) |
| Tag `api-vX.Y.Z` | Deploy da API em produção com aprovação manual |
| Tag `mobile-vX.Y.Z` ou manual | iPhone: `eas build --profile production --auto-submit` no Linux do GitHub, que entrega ao TestFlight (`eas-build-ios.yml`, T-146c; no Windows o fingerprint não bate com o do EAS). Android: `eas build --profile production` no Linux do GitHub (`eas-build-android.yml`, T-146d), que deixa o `.aab` no EAS; o primeiro sobe à mão no Play Console, e os seguintes podem ir por `eas submit` com a chave de conta de serviço do Google. As chaves públicas da RevenueCat (T-166) ficam no `env` dos perfis `preview` e `production` do `eas.json`, porque o servidor do EAS não recebe as variáveis do GitHub e a configuração diferente muda o fingerprint (o build 17 caiu por isso); o `eas-update-staging.yml` lê as mesmas das variáveis do GitHub `REVENUECAT_CHAVE_IOS` e `REVENUECAT_CHAVE_ANDROID` |
| Correção só de JS | `eas update --channel production` (respeitando `runtimeVersion` por fingerprint) |

Migrações: sempre compatíveis com a versão anterior (expandir → migrar → contrair), porque API velha e nova convivem durante o deploy e apps antigos continuam no ar.

## App: EAS

`eas.json` com perfis:

| Perfil | Distribuição | API | Canal de update |
|---|---|---|---|
| `development` | Interna (dev client) | dev/local | — |
| `preview` | Interna (APK / ad hoc) | staging | `staging` |
| `production` | Lojas | produção | `production` |

- TestFlight e teste interno do Play para homologação (do PDF).
- OTA (EAS Update) só para JS/assets, dentro das regras das lojas. Mudança nativa = novo binário.
- Staging: todo merge que mexe no app publica no canal `staging` (`eas update --environment preview`, com as variáveis do ambiente `preview` do EAS). Produção: `eas update --channel production` à mão, para correção só de JS.
- Atualização do SDK do Expo: pelo menos uma vez por ano, em branch própria, com regressão completa.

## Monitoramento (do PDF)

| Item | Ferramenta |
|---|---|
| Erros do app e do servidor | Sentry (projetos `mobile`, `api`, `worker`, `admin`) com releases e source maps |
| Logs centralizados | CloudWatch Logs (JSON do pino) com `requestId`, `usuarioId` (hash) e rota |
| Métricas | Tempo de resposta e falhas por rota, tamanho e falhas de filas (BullMQ → CloudWatch), custo de IA por dia. Ver "Métricas (T-142d)" abaixo |
| Painel de filas | Bull Board protegido no admin |
| Analítica de produto | PostHog: cadastros, conclusão do onboarding, uso da Mony, retenção, conversão |

### Sentry (T-142c)

- **O que vai:** na API, o 500 e o 5xx que não vem de regra de negócio (o `ErroDominio` de 503, como provedor sem configuração, fica de fora), com o `requestId`. No worker, a falha definitiva de qualquer job (acabaram as tentativas), com a fila e o nome do job. Também os erros inesperados que o código trata sem derrubar a resposta: o streaming da Mony, as ferramentas dela, o WebSocket das listas e os alertas. No painel, o erro que derruba a tela e o que um error boundary pega.
- **O que não vai (doc 11):** a versão 11 do SDK coleta quase tudo por padrão; a `COLETA_MINIMA` de `@mony/shared/sentry` desliga cabeçalhos, cookies, corpos, query strings, dados das consultas, argumentos dos jobs, entradas e saídas de IA e variáveis locais. O `beforeSend` ainda tira o que sobrar. Sem rastreamento de desempenho.
- **Releases e source maps:** a release é o commit. A imagem da API leva os IDs de depuração (`sentry-cli sourcemaps inject` no Dockerfile) e o deploy envia os mapas para os projetos `api` e `worker`. O painel gera mapas escondidos, e o deploy os envia e apaga antes de publicar o site. Só com `SENTRY_AUTH_TOKEN`.
- **Ligar:** `SENTRY_DSN` por serviço no Terraform, `STAGING_SENTRY_DSN_ADMIN` no GitHub; passo a passo em `infra/README.md`, "Sentry".

### Métricas (T-142d)

- **Por rota:** o log de cada requisição da API (pino-http) leva `rota`, o padrão da rota (ex.: `/v1/transacoes/:id`), além de `responseTime` e `res.statusCode`. Tempo de resposta e falhas por rota saem do CloudWatch Logs Insights, nas consultas salvas `mony-<ambiente>/tempo-de-resposta-por-rota` e `mony-<ambiente>/falhas-por-rota`. Uma métrica por rota custaria uns US$ 0,30 por métrica por mês, vezes as rotas; a consulta só cobra quando roda.
- **Filas e custo de IA:** a rotina `monitorar` escreve no log do worker, no Embedded Metric Format, as métricas `Aguardando` e `Falhos` por `Fila` e `CustoIaHojeCentavosDolar` (o custo acumulado do dia em São Paulo: o máximo do dia é o custo do dia), no namespace `Mony/<ambiente>` (`METRICAS_NAMESPACE`). O CloudWatch Logs cria as métricas a partir do log, sem chamada à API.
- **Painel:** o painel `mony-<ambiente>` do CloudWatch (output `painel`) junta tempo de resposta e 5xx do ALB, as filas, o custo de IA por dia e as duas consultas por rota.

### Alertas para o responsável técnico

- API fora do ar (health check do ALB e uptime externo).
- Fila parada ou crescendo sem consumo.
- Falha em webhook da Stripe ou do agregador (taxa de erro ou fila de falhas > 0).
- Custo de IA do dia acima do limite configurado.
- Taxa de erro 5xx acima de 1% por 5 minutos.
- Backup diário não encontrado.

**Pelo worker (T-142a).** A rotina `monitorar` (módulo `monitoramento`, a cada 5 minutos) cuida de três destes alertas:

| Alerta | Quando | Repete |
|---|---|---|
| Fila parada | O job mais antigo da lista `wait` de qualquer fila espera há mais que o limite do painel (15 min por padrão). Pega worker fora do ar e fila crescendo sem consumo | De hora em hora, enquanto continuar |
| Falha em webhook | As filas `webhooks` (Stripe) e `open-finance` (agregador) têm jobs que esgotaram as tentativas | Só quando o número de falhas cresce; zerou, a próxima falha avisa |
| Custo de IA | O custo do dia (São Paulo) pela tabela de preços do painel (T-141e) chega ao limite do painel (US$ 50,00 por padrão; 0 desliga). Modelo sem preço fica fora da conta e é citado no alerta | Uma vez por dia |

- Cada alerta vai para o log como erro com `evento: "alerta_tecnico"` (com `tipo` e `chave`) e por e-mail para `ALERTAS_TECNICOS_EMAILS` (variável `emails_alertas` do Terraform), direto no provedor de e-mail, sem a fila `emails`: se ela for a parada, o aviso ainda sai. Sem destinatário, só o log. Se nenhum e-mail sair, a próxima volta tenta de novo.
- O que já foi avisado fica no Redis (chaves `monitoramento:*`).
- Cada volta escreve `evento: "monitoramento_executado"` no log; um alerta cujo e-mail não saiu escreve `evento: "alerta_tecnico_sem_email"`.

**Pela AWS (T-142b).** `infra/modulos/ambiente/alarmes.tf`, todos no tópico SNS `mony-<ambiente>-alertas`, com e-mail para `emails_alertas` (a mesma lista vai para o worker):

| Alarme | Métrica | Dispara |
|---|---|---|
| API fora do ar | `HealthyHostCount` do grupo de destino do ALB | Nenhuma tarefa saudável por 2 minutos (sem dado também conta) |
| 5xx | `HTTPCode_Target_5XX_Count` + `HTTPCode_ELB_5XX_Count` sobre `RequestCount` | Acima de 1% em 5 minutos, com pelo menos 20 requisições no período |
| Monitoramento parado | Filtro `monitoramento_executado` no log do worker | Nenhuma volta em 15 minutos: worker, fila `rotinas` ou Redis parados |
| Alerta técnico sem e-mail | Filtro `alerta_tecnico_sem_email` no log do worker | Qualquer um em 5 minutos |
| Backup não encontrado | Regra do EventBridge para `RDS-EVENT-0002` (backup automático concluído) → grupo de logs → filtro | Nenhum backup concluído em 24 horas |

- O uptime externo (alguém de fora chamando `/v1/health`) fica para quando houver domínio: o alarme do ALB não pega o DNS ou o próprio ALB fora.

## Ambiente local

```
docker compose up -d --wait   # postgres, redis, seaweedfs (S3), mailpit
pnpm i
pnpm --filter api prisma migrate dev && pnpm --filter api seed
pnpm dev                 # api + worker + admin
pnpm --filter mobile start  # dev client no aparelho/emulador
```
