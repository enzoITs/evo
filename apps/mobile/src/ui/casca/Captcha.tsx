import { MSG_CAPTCHA_FALHOU, MSG_CAPTCHA_OBRIGATORIO } from '@evo/core';
import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { webBase } from '@/lib/web-url';
import { Aviso, Texto } from '@/ui/evo';

/** Chave pública do Turnstile (ADR 0038). Vazia = captcha desligado (dev local). */
const chave = process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY ?? '';
export const captchaAtivo = chave !== '' && webBase() !== null;

/**
 * Estado do captcha de uma tela do app. `widget` vai no formulário; `exigir()` devolve o aviso em português
 * quando ainda falta o token; `reiniciar()` pede um token novo (ele vale uma vez só).
 */
export function useCaptcha() {
  const [token, setToken] = useState<string | undefined>();
  const [rodada, setRodada] = useState(0);
  return {
    token,
    rodada,
    onToken: setToken,
    exigir: (): string | null => (captchaAtivo && !token ? MSG_CAPTCHA_OBRIGATORIO : null),
    reiniciar: () => {
      setToken(undefined);
      setRodada((r) => r + 1);
    },
  };
}

interface Props {
  onToken: (t: string | undefined) => void;
  /** Muda a cada `reiniciar()`: força a WebView a pedir outro desafio. */
  rodada: number;
}

/** Turnstile numa WebView que abre `/captcha` do sistema web e recebe o token por `postMessage`. */
export function Captcha({ onToken, rodada }: Props) {
  const [erro, setErro] = useState(false);
  const [pronto, setPronto] = useState(false);
  const url = useRef(`${webBase() ?? ''}/captcha`).current;

  const aoReceber = useCallback(
    (e: WebViewMessageEvent) => {
      try {
        const m = JSON.parse(e.nativeEvent.data) as { tipo?: string; token?: string };
        if (m.tipo === 'token' && m.token) {
          setErro(false);
          onToken(m.token);
        } else if (m.tipo === 'expirou') onToken(undefined);
      } catch {
        /* mensagem que não é nossa: ignora */
      }
    },
    [onToken],
  );

  if (!captchaAtivo) return null;
  return (
    <View accessibilityLabel="Verificação de segurança" className="gap-2">
      <View style={{ height: 70, minHeight: 44 }} className="overflow-hidden rounded-[14px]">
        <WebView
          key={rodada}
          source={{ uri: url }}
          onMessage={aoReceber}
          onLoadEnd={() => setPronto(true)}
          onError={() => setErro(true)}
          onHttpError={() => setErro(true)}
          javaScriptEnabled
          domStorageEnabled
          scrollEnabled={false}
          originWhitelist={['https://*', 'http://localhost*']}
          style={{ backgroundColor: 'transparent' }}
          accessibilityLabel="Verificação de que você não é um robô"
        />
      </View>
      {!pronto && !erro ? (
        <Texto v="legenda" cor="lavSuave">
          Verificando…
        </Texto>
      ) : null}
      {erro ? <Aviso tom="erro" texto={MSG_CAPTCHA_FALHOU} /> : null}
    </View>
  );
}
