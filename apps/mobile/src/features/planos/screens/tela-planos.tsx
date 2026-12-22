import { dataNoFuso } from '@mony/shared/datas';
import type { PlanoPago } from '@mony/shared/enums';
import type { UsoPlano } from '@mony/shared/planos';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Platform, Pressable, ScrollView, View } from 'react-native';

import { useAssinar, usePacotesDaLoja, useRestaurar } from '@/features/planos/hooks/use-cobranca';
import { usePlano } from '@/features/planos/hooks/use-plano';
import { urlDocumento } from '@/lib/config';
import { useFusoDoUsuario } from '@/lib/fuso';
import { lojaDisponivel, type PacoteDaLoja } from '@/lib/loja';
import { relogio } from '@/lib/relogio';
import {
  Botao,
  BotaoIcone,
  Card,
  Erro,
  Etiqueta,
  Icone,
  juntarClasses,
  Skeleton,
  Tela,
  Texto,
} from '@/ui';
import { cores } from '@/ui/tokens';

const MS_POR_DIA = 86_400_000;

/** Dias de calendário, no fuso do usuário, de hoje até o fim do teste (0 = termina hoje). */
export function diasAteOFim(fim: Date, agora: Date, fuso: string): number {
  const dia = (data: string) => Date.parse(`${data}T00:00:00Z`);
  return Math.max(
    0,
    Math.round((dia(dataNoFuso(fim, fuso)) - dia(dataNoFuso(agora, fuso))) / MS_POR_DIA),
  );
}

function SeloDoTeste({ testeFim }: { testeFim: string }) {
  const { t } = useTranslation();
  const fuso = useFusoDoUsuario();
  const dias = diasAteOFim(new Date(testeFim), relogio.agora(), fuso);
  const texto =
    dias === 0
      ? t('planos.venda.testeHoje')
      : dias === 1
        ? t('planos.venda.testeAmanha')
        : t('planos.venda.testeDias', { dias });
  return (
    <View className="rounded-total border border-vidro-forte bg-vidro px-4 py-2">
      <Texto variante="corpo-sm" className="font-forte">
        {texto}
      </Texto>
    </View>
  );
}

interface PropsOpcaoPlano {
  titulo: string;
  ajuda: string | null;
  valor: string;
  periodo: string;
  selecionado: boolean;
  selo?: string;
  aoEscolher: () => void;
}

/** Um plano para escolher, com o círculo de seleção do design. */
function OpcaoPlano({
  titulo,
  ajuda,
  valor,
  periodo,
  selecionado,
  selo,
  aoEscolher,
}: PropsOpcaoPlano) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={`${titulo}, ${valor}${periodo}`}
      accessibilityState={{ checked: selecionado }}
      onPress={aoEscolher}
      className={juntarClasses(
        'flex-row items-center gap-4 rounded-lg border-2 bg-superficie px-4 py-4 active:opacity-80',
        selecionado ? 'border-claro' : 'border-borda',
      )}
    >
      <View
        className={juntarClasses(
          'h-6 w-6 items-center justify-center rounded-total border-2',
          selecionado ? 'border-claro' : 'border-texto-fraco',
        )}
      >
        {selecionado ? <View className="h-3 w-3 rounded-total bg-claro" /> : null}
      </View>
      <View className="flex-1 gap-0.5">
        <View className="flex-row items-center gap-2">
          <Texto variante="titulo">{titulo}</Texto>
          {selo ? <Etiqueta texto={selo} tom="receita" alinhamento="inicio" /> : null}
        </View>
        {ajuda ? (
          <Texto variante="corpo-sm" cor="suave">
            {ajuda}
          </Texto>
        ) : null}
      </View>
      <Texto variante="titulo">
        {valor}
        <Texto variante="corpo-sm" cor="suave">
          {periodo}
        </Texto>
      </Texto>
    </Pressable>
  );
}

/** Restaurar compras e o que a Apple pede na tela de compra: quem cobra, renovação e documentos. */
function Rodape() {
  const { t } = useTranslation();
  const { restaurar, restaurando, resultado } = useRestaurar();
  const abrir = (documento: 'termos' | 'privacidade') => {
    void WebBrowser.openBrowserAsync(urlDocumento(documento));
  };
  return (
    <View className="gap-2">
      <Texto variante="legenda" cor="suave" className="text-center">
        {t(
          Platform.OS === 'ios'
            ? 'planos.venda.cobrancaAppStore'
            : 'planos.venda.cobrancaPlayStore',
        )}
      </Texto>
      <View className="flex-row flex-wrap justify-center gap-x-4">
        <Pressable
          accessibilityRole="link"
          onPress={() => {
            abrir('termos');
          }}
        >
          <Texto variante="legenda" className="underline">
            {t('planos.venda.termos')}
          </Texto>
        </Pressable>
        <Pressable
          accessibilityRole="link"
          onPress={() => {
            abrir('privacidade');
          }}
        >
          <Texto variante="legenda" className="underline">
            {t('planos.venda.privacidade')}
          </Texto>
        </Pressable>
      </View>
      <Botao
        titulo={t('planos.venda.restaurar')}
        variante="fantasma"
        carregando={restaurando}
        aoPressionar={restaurar}
      />
      {resultado !== null && resultado !== 'restaurado' ? (
        <Texto
          variante="corpo-sm"
          cor={resultado === 'erro' ? 'perigo' : 'suave'}
          className="text-center"
          accessibilityLiveRegion="polite"
        >
          {t(
            resultado === 'erro' ? 'planos.venda.erroRestaurar' : 'planos.venda.nadaParaRestaurar',
          )}
        </Texto>
      ) : null}
      {resultado === 'restaurado' ? <IrParaSeuPlano /> : null}
    </View>
  );
}

function ConteudoPlanos({ pacotes, uso }: { pacotes: PacoteDaLoja[]; uso: UsoPlano }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [escolhido, definirEscolhido] = useState<PlanoPago>('anual');
  const { etapa, erro, assinar } = useAssinar();
  const pacote = (plano: PlanoPago) => pacotes.find((item) => item.plano === plano) ?? null;
  const anual = pacote('anual');
  const mensal = pacote('mensal');
  const paraAssinar = pacote(escolhido) ?? anual ?? mensal;
  const beneficios = t('planos.venda.beneficios', { returnObjects: true });

  if (etapa === 'pago') return <IrParaSeuPlano />;

  const fechar = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <View className="flex-1">
      <ScrollView contentContainerClassName="gap-5 pb-6 pt-2">
        <View className="flex-row items-center justify-between">
          <BotaoIcone icone="x" rotulo={t('planos.venda.fechar')} aoPressionar={fechar} />
          {uso.plano === 'teste' && uso.testeFim ? <SeloDoTeste testeFim={uso.testeFim} /> : null}
        </View>
        <Texto variante="titulo-xl" accessibilityRole="header">
          {t('planos.venda.titulo')}
        </Texto>
        {pacotes.length === 0 ? (
          <Texto cor="suave">{t('planos.venda.indisponivel')}</Texto>
        ) : (
          <View className="gap-3" accessibilityRole="radiogroup">
            {anual ? (
              <OpcaoPlano
                titulo={t('planos.venda.anual')}
                selo={t('planos.venda.melhorValor')}
                ajuda={
                  anual.precoPorMes
                    ? t('planos.venda.equivale', { valor: anual.precoPorMes })
                    : null
                }
                valor={anual.preco}
                periodo={t('planos.venda.porAno')}
                selecionado={paraAssinar?.plano === 'anual'}
                aoEscolher={() => {
                  definirEscolhido('anual');
                }}
              />
            ) : null}
            {mensal ? (
              <OpcaoPlano
                titulo={t('planos.venda.mensal')}
                ajuda={t('planos.venda.canceleQuandoQuiser')}
                valor={mensal.preco}
                periodo={t('planos.venda.porMes')}
                selecionado={paraAssinar?.plano === 'mensal'}
                aoEscolher={() => {
                  definirEscolhido('mensal');
                }}
              />
            ) : null}
          </View>
        )}
        <Card className="gap-3">
          <Texto variante="legenda" cor="suave" className="font-forte" accessibilityRole="header">
            {t('planos.venda.incluso').toUpperCase()}
          </Texto>
          {beneficios.map((beneficio) => (
            <View key={beneficio} className="flex-row items-center gap-3">
              <Icone nome="check" tamanho={18} cor={cores.receita} />
              <Texto className="flex-1 font-forte">{beneficio}</Texto>
            </View>
          ))}
        </Card>
        {pacotes.length > 0 ? <Rodape /> : null}
      </ScrollView>
      <View className="gap-3 pb-4 pt-2">
        {etapa === 'confirmando' ? (
          <View
            className="flex-row items-center justify-center gap-2"
            accessibilityLiveRegion="polite"
          >
            <ActivityIndicator color={cores.texto} />
            <Texto>{t('planos.venda.confirmando')}</Texto>
          </View>
        ) : etapa === 'demorando' || etapa === 'pendente' ? (
          <View className="gap-3" accessibilityLiveRegion="polite">
            <Texto className="text-center">
              {t(etapa === 'pendente' ? 'planos.venda.pendente' : 'planos.venda.demorando')}
            </Texto>
            <Botao
              titulo={t('planos.venda.verSeuPlano')}
              larguraTotal
              aoPressionar={() => {
                irParaSeuPlano(router);
              }}
            />
          </View>
        ) : (
          <>
            {erro ? (
              <Texto
                variante="corpo-sm"
                cor="perigo"
                className="text-center"
                accessibilityLiveRegion="polite"
              >
                {t('planos.venda.erroCheckout')}
              </Texto>
            ) : null}
            {paraAssinar ? (
              <>
                <Botao
                  titulo={
                    paraAssinar.plano === 'anual'
                      ? t('planos.venda.assinarAnual')
                      : t('planos.venda.assinarMensal')
                  }
                  larguraTotal
                  carregando={etapa === 'abrindo'}
                  aoPressionar={() => {
                    assinar(paraAssinar);
                  }}
                />
                <Texto variante="legenda" cor="suave" className="text-center">
                  {t('planos.venda.rodape')}
                </Texto>
              </>
            ) : null}
            <Botao
              titulo={t('planos.venda.continuarGratuito')}
              variante="fantasma"
              aoPressionar={fechar}
            />
          </>
        )}
      </View>
    </View>
  );
}

/**
 * Planos (`/planos`, T-103), como no design do cliente: anual (escolhido) e mensal com os preços da
 * loja do aparelho, o que os pagos liberam e o [Assinar], que abre a janela de compra da loja
 * (T-166). Embaixo, o que a Apple pede: quem cobra, a renovação, os termos, a política e o
 * [Restaurar compras]. Sem a chave da loja no build, diz que a assinatura não está disponível. É
 * onde o [Ver planos] leva (Mony, limites, relatórios, avisos do teste). Quem já assina vai para
 * "Seu plano", onde gerencia a assinatura.
 */
export default function TelaPlanos() {
  const { t } = useTranslation();
  const pacotes = usePacotesDaLoja();
  const uso = usePlano();
  const pago = uso.data?.plano === 'mensal' || uso.data?.plano === 'anual';
  if (pago) return <IrParaSeuPlano />;
  const prontos = lojaDisponivel() ? pacotes.data : [];
  return (
    <Tela className="px-4 pt-2" bordas={['top', 'bottom']}>
      {prontos && uso.data ? (
        <ConteudoPlanos pacotes={prontos} uso={uso.data} />
      ) : pacotes.isError || uso.isError ? (
        <Erro
          mensagem={t(pacotes.isError ? 'planos.venda.erroLoja' : 'planos.venda.erro')}
          aoTentarDeNovo={() => {
            void pacotes.refetch();
            void uso.refetch();
          }}
        />
      ) : (
        <View className="gap-4 pt-16">
          <Skeleton altura={120} />
          <Skeleton altura={80} />
          <Skeleton altura={80} />
          <Skeleton altura={220} />
        </View>
      )}
    </Tela>
  );
}

/**
 * Abre o Seu plano (`/mais/plano`) com a lista do Mais embaixo (T-010b). Ir direto da tela de
 * planos (que fica fora das abas) deixava o Seu plano sozinho na pilha do Mais: o voltar não fazia
 * nada e tocar no Mais não saía dele.
 */
function irParaSeuPlano(router: ReturnType<typeof useRouter>) {
  router.replace('/mais/plano', { withAnchor: true });
}

function IrParaSeuPlano() {
  const router = useRouter();
  useEffect(() => {
    irParaSeuPlano(router);
  }, [router]);
  return null;
}
