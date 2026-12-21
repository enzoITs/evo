import { REENVIO_CODIGO_SEGUNDOS, verifyCodeSchema } from '@evo/core';
import { AuthError, useAuth } from '@evo/data';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Captcha, useCaptcha } from '@/ui/casca/Captcha';
import { LinkEntrada } from '@/ui/casca/TelaEntrada';
import { Aviso, Botao, Campo, Texto } from '@/ui/evo';

/**
 * Passo "Confirme seu e-mail" do cadastro e do login: campo do código de 6 números, reenvio com contador e
 * troca de e-mail. Com o código certo a sessão começa e o guarda de rotas leva a pessoa para dentro.
 */
export function PassoCodigo({ email, inicial = REENVIO_CODIGO_SEGUNDOS, aoTrocarEmail }: { email: string; /** Segundos até liberar o reenvio: 60 depois do cadastro, 0 quando chega pelo login. */ inicial?: number; aoTrocarEmail: () => void }) {
  const { verifySignupCode, resendConfirmation } = useAuth();
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [reenviando, setReenviando] = useState(false);
  const [espera, setEspera] = useState(inicial);
  const cap = useCaptcha();

  useEffect(() => {
    if (espera <= 0) return;
    const t = setTimeout(() => setEspera((e) => e - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);

  const confirmar = async () => {
    setErro('');
    setAviso('');
    const r = verifyCodeSchema.safeParse({ code: codigo });
    if (!r.success) return setErro(r.error.issues[0]?.message ?? 'Digite os 6 números que enviamos por e-mail');
    setEnviando(true);
    try {
      await verifySignupCode(email, r.data.code);
    } catch (e) {
      setErro(e instanceof AuthError ? e.message : 'Não deu para confirmar agora. Tente de novo em instantes.');
    } finally {
      setEnviando(false);
    }
  };

  const reenviar = async () => {
    setErro('');
    setAviso('');
    const avisoCap = cap.exigir();
    if (avisoCap) return setErro(avisoCap);
    setReenviando(true);
    try {
      await resendConfirmation(email, undefined, cap.token);
      setAviso('Mandamos outro código para o seu e-mail.');
    } catch (e) {
      setErro(e instanceof AuthError ? e.message : 'Não deu para reenviar agora. Tente de novo em instantes.');
    } finally {
      setEspera(REENVIO_CODIGO_SEGUNDOS);
      setReenviando(false);
      cap.reiniciar();
    }
  };

  return (
    <View className="gap-4">
      <Texto v="corpo" cor="lavSuave">
        Enviamos um código de 6 números para {email}. Digite abaixo. Se não achar a mensagem, olhe o spam.
      </Texto>
      <Campo
        tom="escuro"
        rotulo="Código"
        value={codigo}
        onChangeText={(t) => setCodigo(t.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={6}
        placeholder="000000"
        mono
        autoFocus
      />
      {aviso ? <Aviso tom="sucesso" texto={aviso} /> : null}
      {erro ? <Aviso tom="erro" texto={erro} /> : null}
      <Captcha onToken={cap.onToken} rodada={cap.rodada} />
      <Botao titulo="Confirmar e-mail" cheio tamanho="lg" onPress={confirmar} carregando={enviando} />
      <View className="items-center">
        <LinkEntrada texto={espera > 0 ? `Reenviar código em ${espera} s` : reenviando ? 'Reenviando…' : 'Reenviar código'} onPress={() => (espera > 0 || reenviando ? undefined : void reenviar())} />
        <LinkEntrada texto="Trocar e-mail" onPress={aoTrocarEmail} />
      </View>
    </View>
  );
}
