import {
  activeDependents,
  isModuleKey,
  missingDependencies,
  moduleInfo,
  type ModuleKey,
} from '@evo/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { AuthError } from './auth';
import { useCompany } from './company';

/** Chaves dos módulos ativos da empresa em uso. */
export function useModules() {
  const { client, active } = useCompany();
  const companyId = active?.id ?? null;
  const query = useQuery({
    queryKey: ['modules', companyId],
    enabled: !!companyId,
    queryFn: async (): Promise<ModuleKey[]> => {
      const { data, error } = await client
        .from('company_modules')
        .select('module_key')
        .eq('company_id', companyId!);
      if (error)
        throw new AuthError('Não deu para carregar os módulos agora. Tente de novo em instantes.');
      return (data ?? []).map((r) => r.module_key).filter(isModuleKey);
    },
  });
  const keys = query.data ?? [];
  return {
    modules: keys,
    loading: !!companyId && query.isLoading,
    error: query.isError,
    refetch: () => void query.refetch(),
    has: (key: ModuleKey) => keys.includes(key),
  };
}

function nomes(keys: { label: string }[]) {
  return keys.map((k) => k.label).join(', ');
}

/**
 * Liga ou desliga um módulo (só o dono). Desligar não apaga dados.
 * Cliques seguidos entram numa fila (um de cada vez) e a tela muda na hora; se o banco recusar,
 * o módulo volta ao estado de antes e o aviso aparece. Nenhum clique se perde em silêncio.
 */
export function useSetModule() {
  const { client, active } = useCompany();
  const queryClient = useQueryClient();
  const companyId = active?.id ?? null;
  const chave = ['modules', companyId];
  return useMutation({
    scope: { id: `modules-${companyId ?? 'nenhuma'}` },
    // Confere as dependências contra a lista de agora (já com os cliques anteriores) e aplica a mudança na tela.
    onMutate: async ({ key, enabled }: { key: ModuleKey; enabled: boolean }) => {
      if (!companyId) throw new AuthError('Escolha uma empresa primeiro.');
      await queryClient.cancelQueries({ queryKey: chave });
      const antes = queryClient.getQueryData<ModuleKey[]>(chave) ?? [];
      if (enabled) {
        const falta = missingDependencies(key, antes);
        if (falta.length)
          throw new AuthError(
            `Ligue antes: ${nomes(falta)}. ${moduleInfo(key)?.label} depende disso.`,
          );
      } else {
        const dependentes = activeDependents(key, antes);
        if (dependentes.length)
          throw new AuthError(
            `Desligue antes: ${nomes(dependentes)}. Dependem de ${moduleInfo(key)?.label}.`,
          );
      }
      queryClient.setQueryData<ModuleKey[]>(
        chave,
        enabled ? [...antes.filter((k) => k !== key), key] : antes.filter((k) => k !== key),
      );
      return { antes };
    },
    mutationFn: async ({ key, enabled }: { key: ModuleKey; enabled: boolean }) => {
      const { error } = await client.rpc('set_company_module', {
        p_company: companyId!,
        p_key: key,
        p_enabled: enabled,
      });
      if (error) {
        if (error.code === '42501')
          throw new AuthError('Só o dono da empresa pode ligar ou desligar módulos.');
        throw new AuthError('Não deu para mudar o módulo agora. Tente de novo em instantes.');
      }
    },
    onError: (_e, { key, enabled }, contexto) => {
      // Desfaz só este módulo (e não a lista toda), para não apagar cliques seguintes que deram certo.
      if (!contexto) return;
      queryClient.setQueryData<ModuleKey[]>(chave, (atual = []) =>
        enabled ? atual.filter((k) => k !== key) : [...atual.filter((k) => k !== key), key],
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: chave }),
  });
}
