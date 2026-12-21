import { resetRequestSchema, type ResetRequestValues } from '@evo/core';
import { AuthError, useAuth } from '@evo/data';
import { zodResolver } from '@hookform/resolvers/zod';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';

import { rota } from '@/lib/ir';
import { Captcha, useCaptcha } from '@/ui/casca/Captcha';
import { LinkEntrada, TelaEntrada } from '@/ui/casca/TelaEntrada';
import { Aviso, Botao, Campo } from '@/ui/evo';

export default function Recuperar() {
  const router = useRouter();
  const { resetPassword } = useAuth();
  const [enviado, setEnviado] = useState('');
  const [erroGeral, setErroGeral] = useState('');
  const cap = useCaptcha();
  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetRequestValues>({ resolver: zodResolver(resetRequestSchema), defaultValues: { email: '' } });

  const enviar = handleSubmit(async (v) => {
    setErroGeral('');
    const aviso = cap.exigir();
    if (aviso) return setErroGeral(aviso);
    try {
      await resetPassword(v.email, Linking.createURL('/nova-senha'), cap.token);
      setEnviado(v.email.trim().toLowerCase());
    } catch (e) {
      setErroGeral(e instanceof AuthError ? e.message : 'Não deu para enviar agora. Tente de novo em instantes.');
    } finally {
      cap.reiniciar();
    }
  });

  return (
    <TelaEntrada titulo="Esqueci a senha" sub="Digite o e-mail da sua conta. Eu te mando um link para criar uma senha nova.">
      <Controller
        control={control}
        name="email"
        render={({ field }) => <Campo ref={field.ref} tom="escuro" rotulo="E-mail" value={field.value} onChangeText={field.onChange} keyboardType="email-address" autoCapitalize="none" autoComplete="email" placeholder="voce@email.com" erro={errors.email?.message} />}
      />
      {enviado ? <Aviso tom="sucesso" texto={`Confira seu e-mail. Se existir uma conta com ${enviado}, você vai receber um link para criar uma senha nova.`} /> : null}
      {erroGeral ? <Aviso tom="erro" texto={erroGeral} /> : null}
      <Captcha onToken={cap.onToken} rodada={cap.rodada} />
      <Botao titulo="Enviar link" cheio tamanho="lg" onPress={enviar} carregando={isSubmitting} />
      <View className="items-center">
        <LinkEntrada texto="Voltar para o login" onPress={() => router.push(rota('/entrar'))} />
      </View>
    </TelaEntrada>
  );
}
