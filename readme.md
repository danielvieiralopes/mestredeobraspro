👷 Mestre de Obras Pro

Aplicação web desenvolvida para facilitar o dia a dia de mestres de obras e pedreiros, permitindo a criação ágil de orçamentos, controle financeiro e gestão de equipe diretamente pelo celular.

🎓 Sobre o Projeto

Este projeto faz parte do Programa de Extensão (PEX) da Faculdade Descomplica, com o objetivo de desenvolver uma aplicação web para gerenciamento de obras para o mestre de obras. A iniciativa visa aplicar conhecimentos de Engenharia de Software e Desenvolvimento Web para solucionar problemas reais da construção civil através da tecnologia.

🚀 Funcionalidades

O sistema foi projetado para ser Mobile First (focado no uso pelo celular) e funciona offline, utilizando o armazenamento do navegador.

📝 Orçamentos: Cadastro personalizado de serviços e geração automática de valores.

📲 Integração com WhatsApp: Envio de orçamentos formatados e profissionais com um clique.

📂 Histórico: Salvamento e edição de orçamentos anteriores.

💰 Fluxo de Caixa: Controle simples de entradas (recebimentos) e saídas (gastos com material).

📎 Comprovantes: Anexe comprovantes Pix ou bancários em imagem/PDF, revise os dados lidos localmente e salve o arquivo em armazenamento privado do Supabase.

🏗️ Obras: Separe orçamentos, caixa, comprovantes e equipe por obra; arquive e reative obras sem apagar o histórico.

👷 Gestão de Equipe: Controle de diárias trabalhadas e gerenciamento de vales/adiantamentos para cálculo automático de pagamentos.

🛠 Tecnologias Utilizadas

HTML5 & CSS3: Estrutura e estilização.

Tailwind CSS: Framework para design responsivo e moderno.

JavaScript (Vanilla): Lógica da aplicação.

Supabase Auth e Database: Login com Google e sincronização dos dados da conta.

👨‍💻 Autor

Desenvolvido por Daniel Vieira Lopes Faculdade Descomplica – Ciência da Computação

Projeto PEX – 2025

## Configuração do Supabase

O app continua funcionando localmente quando o Supabase não está configurado. Para ativar login Google e salvar os dados na nuvem:

1. Crie um projeto no [Supabase](https://supabase.com/) e habilite o provedor Google em **Authentication → Providers**. Configure também as credenciais OAuth do Google e as URLs de redirecionamento autorizadas em **Authentication → URL Configuration** (incluindo a URL local de desenvolvimento e a URL publicada).
2. No **SQL Editor** do Supabase, execute o conteúdo de `supabase-schema.sql`. O script cria a tabela e o bucket privado dos comprovantes, com políticas para que cada usuário só acesse os próprios dados e arquivos. Se já executou uma versão anterior do script, execute-o novamente para criar o bucket e as políticas do Storage.
3. Copie a URL do projeto e a chave **publishable** (ou `anon` legada; nunca use `service_role`/`secret`) para `url` e `anonKey` em `supabase-config.js`.
4. Para desenvolvimento local, execute `python -m http.server 8000` na pasta do projeto e abra `http://localhost:8000`. Inclua `http://localhost:8000/**` na lista de URLs de redirecionamento do Supabase. Em produção, publique em HTTPS e autorize também a URL publicada; o fluxo OAuth não funciona corretamente abrindo `index.html` diretamente como arquivo.

Após o login, os serviços, orçamentos, fluxo de caixa, equipe, logo, preferências e rascunho são sincronizados por conta. O estado local existente é usado como ponto inicial quando a conta ainda não tem dados salvos. A leitura dos comprovantes é feita no navegador; confira e corrija os campos reconhecidos antes de salvar. O arquivo só é enviado ao bucket privado do Supabase quando o lançamento é confirmado.

O catálogo de serviços e as preferências da empresa são compartilhados entre as obras. Os registros antigos são migrados automaticamente para uma obra chamada **Obra atual**; não é necessário alterar a tabela do Supabase para usar o gerenciamento por obra.