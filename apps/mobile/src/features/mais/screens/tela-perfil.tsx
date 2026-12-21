import * as WebBrowser from 'expo-web-browser';
import { useRouter } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, ScrollView, Switch, View } from 'react-native';

import { usePlano } from '@/features/planos/hooks/use-plano';
import {
  confirmarBiometria,
  situacaoBiometria,
  type SituacaoBiometria,
} from '@/lib/auth/biometria';
import { cofre } from '@/lib/auth/cofre';
import { alarmes } from '@/lib/alarmes';
import { sair } from '@/lib/auth/sessao';
import { configApp, urlDocumento } from '@/lib/config';
import { usoDeApps } from '@/lib/uso-de-apps';
import { useSessao } from '@/stores/sessao';
import { Cabecalho, Card, Etiqueta, Icone, Tela, Texto } from '@/ui';
import { cores } from '@/ui/tokens';

import { dataNoFuso } from '@mony/shared/datas';

import { useDataCurta } from '@/lib/datas-texto';

import { FolhaExcluirConta } from '../components/folha-excluir-conta';
import { FolhaExportarDados } from '../components/folha-exportar-dados';
import { FotoDoPerfil } from '../components/foto-do-perfil';
import { Linha } from '../components/linha';
import { useExclusaoConta } from '../hooks/use-exclusao-conta';
import { usePerfil } from '../hooks/use-perfil';

function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <Texto variante="legenda" cor="suave" className="font-forte" accessibilityRole="header">
        {titulo.toUpperCase()}
      </Texto>
      <Card className="py-1">{children}</Card>
    </View>
  );
}

/**
 * Perfil e configurações (design, página 9): a foto (T-162), dados pessoais, seu plano (T-100), biometria (RN-005),
 * alertas da Mony (T-087), permissões, rever o tutorial, exportar os dados (RN-160), sair e excluir
 * a conta (RN-161); o modo escuro não existe (o app é só escuro, T-017).
 */
export default function TelaPerfil() {
  const { t } = useTranslation();
  const router = useRouter();
  const nome = useSessao((estado) => estado.usuario?.nome ?? '');
  const perfil = usePerfil();
  // O selo "Teste grátis" na linha do plano (T-101).
  const emTeste = usePlano().data?.plano === 'teste';
  // Tela de teste da PoC do alarme (T-023a): só no build de desenvolvimento do Android.
  const testeDoAlarme = configApp.ambiente === 'development' && alarmes !== null;
  const [biometria, definirBiometria] = useState<SituacaoBiometria>('sem-sensor');
  const [ligada, definirLigada] = useState(false);
  const [saindo, definirSaindo] = useState(false);
  const [exportando, definirExportando] = useState(false);
  const [excluindo, definirExcluindo] = useState(false);
  const { agendadaPara } = useExclusaoConta();
  const dataCurta = useDataCurta();
  const fuso = perfil.data?.fusoHorario ?? 'America/Sao_Paulo';

  // T-034a: confere de novo quando o app volta para a frente: a pessoa sai para cadastrar a digital
  // nas configurações do celular e volta para ligar aqui.
  useEffect(() => {
    async function conferir() {
      const [situacao, estaLigada] = await Promise.all([
        situacaoBiometria(),
        cofre.biometriaLigada(),
      ]);
      definirBiometria(situacao);
      definirLigada(estaLigada);
    }
    void conferir();
    const assinatura = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') void conferir();
    });
    return () => {
      assinatura.remove();
    };
  }, []);

  async function mudarBiometria(ligar: boolean) {
    // Ligar pede a biometria uma vez, para confirmar que é a pessoa e que o sensor funciona.
    if (
      ligar &&
      !(await confirmarBiometria(
        t('mais.perfilTela.biometriaMotivo'),
        t('mais.perfilTela.cancelar'),
      ))
    ) {
      return;
    }
    await cofre.ligarBiometria(ligar);
    definirLigada(ligar);
  }

  return (
    <Tela className="px-4 pt-2">
      <Cabecalho
        titulo={t('mais.perfilTela.titulo')}
        aoVoltar={() => {
          router.dismissTo('/mais');
        }}
      />
      <ScrollView contentContainerClassName="gap-4 pb-8 pt-2">
        <View className="items-center gap-1">
          <FotoDoPerfil nome={nome} />
          <Texto variante="titulo">{nome}</Texto>
          {perfil.data ? (
            <Texto variante="corpo-sm" cor="suave">
              {perfil.data.email}
            </Texto>
          ) : null}
        </View>

        <Secao titulo={t('mais.perfilTela.conta')}>
          <Linha
            primeira
            titulo={t('mais.perfilTela.dadosPessoais')}
            aoPressionar={() => {
              router.push('/mais/dados-pessoais');
            }}
          />
          <Linha
            titulo={t('mais.perfilTela.plano')}
            ajuda={t('mais.perfilTela.planoAjuda')}
            direita={
              emTeste ? (
                <View className="flex-row items-center gap-2">
                  <Etiqueta texto={t('planos.nomes.teste')} tom="primaria" />
                  <Icone nome="chevron-right" tamanho={18} cor={cores['texto-suave']} />
                </View>
              ) : undefined
            }
            aoPressionar={() => {
              router.push('/mais/plano');
            }}
          />
          {/* Com sensor e sem digital cadastrada, a linha aparece e diz o que falta (T-034a). */}
          {biometria !== 'sem-sensor' ? (
            <Linha
              titulo={t('mais.perfilTela.biometria')}
              ajuda={t(
                biometria === 'pronta'
                  ? 'mais.perfilTela.biometriaAjuda'
                  : 'mais.perfilTela.biometriaSemCadastro',
              )}
              direita={
                <Switch
                  accessibilityLabel={t('mais.perfilTela.biometria')}
                  value={ligada}
                  disabled={biometria !== 'pronta' && !ligada}
                  accessibilityState={{ disabled: biometria !== 'pronta' && !ligada }}
                  onValueChange={(valor) => void mudarBiometria(valor)}
                  trackColor={{ true: cores.primaria, false: cores.borda }}
                />
              }
            />
          ) : null}
        </Secao>

        <Secao titulo={t('mais.perfilTela.preferencias')}>
          <Linha
            primeira
            titulo={t('mais.perfilTela.alertas')}
            ajuda={t('mais.perfilTela.alertasAjuda')}
            aoPressionar={() => {
              router.push('/mais/alertas');
            }}
          />
          <Linha
            titulo={t('mais.perfilTela.permissoes')}
            aoPressionar={() => {
              router.push('/mais/permissoes');
            }}
          />
          {usoDeApps ? (
            <Linha
              titulo={t('appsDeCompra.atalho')}
              ajuda={t('appsDeCompra.atalhoAjuda')}
              aoPressionar={() => {
                router.push('/mais/apps-de-compra');
              }}
            />
          ) : null}
          <Linha
            titulo={t('mais.perfilTela.tutorial')}
            aoPressionar={() => {
              router.push('/tutorial');
            }}
          />
          {testeDoAlarme ? (
            <Linha
              titulo={t('alarmes.poc.atalho')}
              ajuda={t('alarmes.poc.atalhoAjuda')}
              aoPressionar={() => {
                router.push('/poc-alarmes');
              }}
            />
          ) : null}
        </Secao>

        <Secao titulo={t('mais.perfilTela.privacidade')}>
          <Linha
            primeira
            titulo={t('mais.perfilTela.exportar')}
            ajuda={t('mais.perfilTela.exportarAjuda')}
            aoPressionar={() => {
              definirExportando(true);
            }}
          />
          {/* T-140g: os textos aceitos no cadastro, nas páginas públicas. */}
          <Linha
            titulo={t('mais.perfilTela.termos')}
            aoPressionar={() => void WebBrowser.openBrowserAsync(urlDocumento('termos'))}
          />
          <Linha
            titulo={t('mais.perfilTela.politica')}
            aoPressionar={() => void WebBrowser.openBrowserAsync(urlDocumento('privacidade'))}
          />
          <Linha
            titulo={t('mais.perfilTela.sair')}
            ajuda={t('mais.perfilTela.sairAjuda')}
            aoPressionar={
              saindo
                ? undefined
                : () => {
                    definirSaindo(true);
                    void sair().finally(() => {
                      definirSaindo(false);
                    });
                  }
            }
          />
          <Linha
            titulo={
              agendadaPara === null
                ? t('mais.perfilTela.excluir')
                : t('mais.perfilTela.exclusaoAgendada', {
                    data: dataCurta(dataNoFuso(new Date(agendadaPara), fuso)),
                  })
            }
            ajuda={
              agendadaPara === null
                ? t('mais.perfilTela.excluirAjuda')
                : t('mais.perfilTela.exclusaoAgendadaAjuda')
            }
            aoPressionar={() => {
              definirExcluindo(true);
            }}
          />
        </Secao>
      </ScrollView>
      <FolhaExcluirConta
        visivel={excluindo}
        temSenha={perfil.data?.temSenha ?? true}
        fuso={fuso}
        aoFechar={() => {
          definirExcluindo(false);
        }}
      />
      <FolhaExportarDados
        visivel={exportando}
        aoFechar={() => {
          definirExportando(false);
        }}
      />
    </Tela>
  );
}
