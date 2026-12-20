import { expect, test } from "@playwright/test";
import { SENHA, cadastrar, cadastrarSemConfirmar, codigoDoEmail, contaComEmpresa, digitarCodigo, entrar, limparSessao, linkDoEmail, chegouEmail, unique, APP_URL } from "./helpers";

test("cadastro cria a conta, leva a criar a empresa e mantém a sessão ao recarregar", async ({ page }) => {
  await contaComEmpresa(page, unique(), "Loja da Maria");
  await page.reload();
  await expect(page).toHaveURL(APP_URL);
});

test("login com senha certa entra e com senha errada mostra o erro em português", async ({ page }) => {
  const email = unique();
  await contaComEmpresa(page, email, "Loja da Maria");
  await limparSessao(page);

  await entrar(page, email, "senha-errada-999");
  await expect(page.getByText(/E-mail ou senha incorretos/)).toBeVisible();

  await page.getByLabel("Senha", { exact: true }).fill(SENHA);
  await page.getByRole("button", { name: /^entrar$/i }).click();
  await expect(page).toHaveURL(APP_URL, { timeout: 20_000 });
});

test("sem sessão, uma tela do sistema manda para o login", async ({ page }) => {
  await page.goto("/vendas");
  await expect(page).toHaveURL(/\/login\?voltar=%2Fvendas/);
});

test("conta sem empresa é levada a criar uma antes de ver o painel", async ({ page }) => {
  await cadastrar(page, unique());
  await expect(page).toHaveURL(/\/empresa/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/empresa/, { timeout: 20_000 });
});

test("recuperação de senha: link do e-mail leva à senha nova e o login passa a usar ela", async ({ page }) => {
  const email = unique();
  await contaComEmpresa(page, email, "Loja da Maria");
  await limparSessao(page);

  await page.goto("/login");
  await page.getByRole("button", { name: /esqueci a senha/i }).click();
  await page.getByLabel("E-mail").last().fill(email);
  await page.getByRole("button", { name: /enviar link/i }).click();
  await expect(page.getByText(/confira seu e-mail/i)).toBeVisible();

  await page.goto(await linkDoEmail(email, /reset|recover|senha|password/i));
  await expect(page).toHaveURL(/\/nova-senha/, { timeout: 20_000 });
  await page.getByLabel("Senha nova").fill("outra-senha-456");
  await page.getByLabel("Repita a senha").fill("outra-senha-456");
  await page.getByRole("button", { name: /salvar senha nova/i }).click();
  await expect(page).toHaveURL(APP_URL, { timeout: 20_000 });
  expect(await chegouEmail(email, /senha foi alterada/i)).toBe(true);

  await limparSessao(page);
  await entrar(page, email, "outra-senha-456");
  await expect(page).toHaveURL(APP_URL, { timeout: 20_000 });
});

test("cadastro pede o código do e-mail e com código errado mostra o erro em português", async ({ page }) => {
  const email = unique();
  await cadastrarSemConfirmar(page, email);
  await expect(page.getByText(/enviamos um código de 6 números/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /reenviar código em \d+ s/i })).toBeDisabled();

  await page.getByLabel("Código").fill("000000");
  await page.getByRole("button", { name: /confirmar e-mail/i }).click();
  await expect(page.getByText(/código incorreto|venceu/i)).toBeVisible();

  await digitarCodigo(page, email);
  await expect(page).toHaveURL(/\/empresa/, { timeout: 20_000 });
});

test("trocar e-mail no passo do código volta ao formulário", async ({ page }) => {
  await cadastrarSemConfirmar(page, unique());
  await page.getByRole("button", { name: /trocar e-mail/i }).click();
  await expect(page.getByRole("button", { name: /criar minha conta/i })).toBeVisible();
});

test("login de conta sem confirmar abre o passo do código, com reenvio, e confirma", async ({ page }) => {
  const email = unique();
  await cadastrarSemConfirmar(page, email);

  await entrar(page, email);
  await expect(page.getByText(/enviamos um código de 6 números/i)).toBeVisible({ timeout: 20_000 });
  // Pedir outro código logo depois do primeiro esbarra no intervalo do servidor.
  await page.getByRole("button", { name: /^reenviar código$/i }).click();
  await expect(page.getByText(/espere alguns segundos/i)).toBeVisible({ timeout: 20_000 });

  await digitarCodigo(page, email);
  await expect(page).toHaveURL(/\/empresa/, { timeout: 20_000 });
});

/** O e-mail local aponta para a porta 3000; a página de teste roda em outra. */
const doMesmoSite = (link: string, base: string) => {
  const l = new URL(link);
  return `${base}${l.pathname}${l.search}`;
};

test("link do e-mail (/confirmar) confirma e entra; usar de novo mostra o erro", async ({ page, baseURL }) => {
  const email = unique();
  await cadastrarSemConfirmar(page, email);
  const link = doMesmoSite(await linkDoEmail(email, /código/i), baseURL!);
  expect(link).toContain("/confirmar?token_hash=");

  await page.goto(link);
  await expect(page).toHaveURL(/\/empresa/, { timeout: 20_000 });

  await limparSessao(page);
  await page.goto(link);
  await expect(page.getByText(/venceu ou já foi usado/i)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: /mandar outro código/i })).toBeVisible();
});

test("/confirmar sem link válido mostra o erro e deixa pedir outro código", async ({ page }) => {
  const email = unique();
  await cadastrarSemConfirmar(page, email);

  await page.goto("/confirmar?token_hash=invalido&type=signup");
  await expect(page.getByText(/venceu ou já foi usado|inválido/i)).toBeVisible({ timeout: 20_000 });

  await page.getByLabel("Seu e-mail").fill(email);
  await page.getByRole("button", { name: /mandar outro código/i }).click();
  // Logo depois do cadastro o servidor ainda segura o reenvio; o erro aparece em português.
  await expect(page.getByText(/espere alguns segundos|enviamos um código/i)).toBeVisible({ timeout: 20_000 });
  expect(await codigoDoEmail(email, 0)).toMatch(/^\d{6}$/);
});

test("/confirmar aberto no celular oferece abrir o app depois de confirmar", async ({ browser, page, baseURL }) => {
  const email = unique();
  await cadastrarSemConfirmar(page, email);
  const link = doMesmoSite(await linkDoEmail(email, /código/i), baseURL!);

  const celular = await browser.newContext({
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
    viewport: { width: 390, height: 780 },
  });
  const tela = await celular.newPage();
  await tela.goto(link);
  await expect(tela.getByText(/agora é só entrar/i)).toBeVisible({ timeout: 20_000 });
  await expect(tela.getByRole("link", { name: /abrir o app/i })).toHaveAttribute("href", "evo://entrar");
  await tela.getByRole("button", { name: /continuar no navegador/i }).click();
  await expect(tela).toHaveURL(/\/empresa/, { timeout: 20_000 });
  await celular.close();
});
