// Playbooks: modelos prontos de tarefa para os trabalhos de marketing/vendas.
// Cada playbook tem um mini-formulário e gera um prompt profissional em pt-BR,
// que a UI envia num CHAT NOVO. Tudo local — sem APIs nem credenciais.

export type PlaybookCategory =
  | "sites"
  | "infoprodutos"
  | "meta_ads"
  | "automacoes";

export interface CategoryInfo {
  key: PlaybookCategory;
  label: string;
  icon: string; // nome de um ícone lucide (mapeado na view)
  blurb: string;
}

export const CATEGORIES: CategoryInfo[] = [
  {
    key: "sites",
    label: "Venda de sites",
    icon: "Globe",
    blurb: "Proposta, escopo, briefing e copy para fechar mais projetos.",
  },
  {
    key: "infoprodutos",
    label: "Infoprodutos",
    icon: "GraduationCap",
    blurb: "Oferta, lançamento, página de vendas e e-mails.",
  },
  {
    key: "meta_ads",
    label: "Meta Ads",
    icon: "Megaphone",
    blurb: "Campanhas, públicos, criativos e testes A/B.",
  },
  {
    key: "automacoes",
    label: "Automações",
    icon: "Workflow",
    blurb: "Fluxos, scripts e atendimento automático.",
  },
];

export type FieldType = "text" | "textarea" | "select";

export interface PlaybookField {
  key: string;
  label: string;
  type: FieldType;
  placeholder?: string;
  required?: boolean;
  options?: string[]; // para type === "select"
  help?: string;
}

export interface Playbook {
  id: string;
  category: PlaybookCategory;
  title: string;
  desc: string;
  fields: PlaybookField[];
  build: (v: Record<string, string>) => string;
}

// Helpers para montar os prompts sem repetição.
const t = (val?: string) => (val && val.trim() ? val.trim() : "");
/** Linha "- Rótulo: valor", com fallback quando o campo veio vazio. */
function f(
  label: string,
  val?: string,
  fallback = "(não informado — use seu melhor julgamento e sinalize entre [colchetes] o que devo confirmar)",
): string {
  return `- ${label}: ${t(val) || fallback}`;
}

const ASSINATURA =
  'Quando a peça tiver assinatura/autor, assine como **Lucas**. Nunca use placeholders como "[Seu nome]".';

export const PLAYBOOKS: Playbook[] = [
  // ----------------------------- SITES -----------------------------
  {
    id: "site-proposta",
    category: "sites",
    title: "Proposta comercial de site",
    desc: "Proposta pronta para enviar, com entregáveis, prazo e pacotes de investimento.",
    fields: [
      { key: "cliente", label: "Cliente / empresa", type: "text", required: true, placeholder: "Ex.: Padaria Pão Quente" },
      { key: "segmento", label: "Segmento", type: "text", placeholder: "Ex.: alimentação, estética, advocacia" },
      { key: "objetivo", label: "Objetivo do site", type: "text", placeholder: "Ex.: gerar orçamentos, vender online, dar credibilidade" },
      { key: "escopo", label: "Escopo / páginas", type: "textarea", placeholder: "Ex.: home, sobre, serviços, contato, blog" },
      { key: "prazo", label: "Prazo desejado", type: "text", placeholder: "Ex.: 3 semanas" },
      { key: "preco", label: "Faixa de investimento", type: "text", placeholder: "Ex.: R$ 1.500 a R$ 3.000" },
    ],
    build: (v) => `Atue como meu consultor comercial. Escreva uma PROPOSTA COMERCIAL profissional para a venda de um site, pronta para eu enviar ao cliente.

Contexto:
${f("Cliente / empresa", v.cliente)}
${f("Segmento", v.segmento)}
${f("Objetivo do site", v.objetivo)}
${f("Escopo / páginas", v.escopo)}
${f("Prazo desejado", v.prazo)}
${f("Faixa de investimento", v.preco)}

Estruture a proposta em português, tom profissional e consultivo: (1) abertura personalizada, (2) entendimento do desafio do cliente, (3) solução e entregáveis, (4) etapas e prazo, (5) investimento — apresente 2 a 3 pacotes (ex.: Essencial / Profissional / Completo) com o que cada um inclui, (6) próximos passos e um CTA claro. Seja específico, sem "encheção de linguiça". ${ASSINATURA}`,
  },
  {
    id: "site-escopo",
    category: "sites",
    title: "Escopo + orçamento",
    desc: "Define escopo técnico e sugere faixas de preço por pacote.",
    fields: [
      { key: "tipo", label: "Tipo de site", type: "select", options: ["Landing page", "Site institucional", "Site + blog", "Loja virtual (e-commerce)", "Sistema/Portal"], required: true },
      { key: "recursos", label: "Recursos desejados", type: "textarea", placeholder: "Ex.: formulário, WhatsApp, integração com Instagram, SEO básico" },
      { key: "prazo", label: "Prazo", type: "text", placeholder: "Ex.: 2 semanas" },
    ],
    build: (v) => `Atue como gestor de projetos web. Monte um ESCOPO e um ORÇAMENTO estruturados para um projeto de site que eu vou vender.

${f("Tipo de site", v.tipo)}
${f("Recursos desejados", v.recursos)}
${f("Prazo", v.prazo)}

Entregue: (1) escopo detalhado do que entra e do que NÃO entra (evita retrabalho), (2) lista de entregáveis, (3) cronograma por etapas, (4) sugestão de precificação em 3 faixas com justificativa (considere o mercado brasileiro de PMEs), (5) condições comerciais sugeridas (entrada, parcelas, manutenção mensal opcional). Aponte riscos comuns e como me proteger no contrato.`,
  },
  {
    id: "site-briefing",
    category: "sites",
    title: "Briefing do cliente",
    desc: "Questionário objetivo para coletar tudo que você precisa antes de começar.",
    fields: [
      { key: "cliente", label: "Cliente / empresa", type: "text", placeholder: "Ex.: Studio Bella" },
      { key: "tipo", label: "Tipo de site", type: "text", placeholder: "Ex.: landing page de captação" },
    ],
    build: (v) => `Crie um BRIEFING (questionário) profissional para eu enviar ao cliente antes de iniciar o projeto de site.

${f("Cliente / empresa", v.cliente)}
${f("Tipo de site", v.tipo)}

O briefing deve ser objetivo e fácil de responder (cliente leigo), agrupado por blocos: negócio e diferencial, público-alvo, objetivo do site, referências que ele gosta, conteúdo/material disponível (textos, logo, fotos), funcionalidades necessárias, identidade visual (cores, tom), domínio/hospedagem, prazos e expectativas. Para cada pergunta, deixe uma dica curta do porquê eu preciso da resposta. Formate pronto para copiar (numerado).`,
  },
  {
    id: "site-landing-servico",
    category: "sites",
    title: "Copy da minha landing (serviço)",
    desc: "Texto da página que vende o SEU serviço de criação de sites.",
    fields: [
      { key: "publico", label: "Público que quero atrair", type: "text", placeholder: "Ex.: pequenos comércios locais sem site" },
      { key: "diferencial", label: "Meu diferencial", type: "textarea", placeholder: "Ex.: entrega em 7 dias, foco em aparecer no Google, suporte próximo" },
      { key: "oferta", label: "Oferta / chamada", type: "text", placeholder: "Ex.: site profissional a partir de R$ X" },
    ],
    build: (v) => `Atue como copywriter de resposta direta. Escreva a COPY completa de uma landing page que vende o MEU serviço de criação de sites.

${f("Público-alvo", v.publico)}
${f("Meu diferencial", v.diferencial)}
${f("Oferta / chamada", v.oferta)}

Entregue seção a seção: headline + subheadline, bloco de dor/identificação, apresentação da solução, benefícios (não só recursos), prova social (modelos de depoimento que eu posso adaptar), oferta e o que está incluso, quebra de objeções, garantia, FAQ e CTA repetido. Tom profissional e persuasivo, português impecável, sem clichê batido. ${ASSINATURA}`,
  },

  {
    id: "site-contrato",
    category: "sites",
    title: "Contrato de prestação de serviço",
    desc: "Minuta de contrato para o seu serviço — revise com um advogado.",
    fields: [
      { key: "servico", label: "Serviço / escopo", type: "textarea", required: true, placeholder: "Ex.: criação de site institucional de 5 páginas + 1 mês de ajustes" },
      { key: "cliente", label: "Contratante (cliente)", type: "text", placeholder: "Nome / empresa do cliente" },
      { key: "valor", label: "Valor e forma de pagamento", type: "text", placeholder: "Ex.: R$ 2.000 — 50% entrada, 50% na entrega" },
      { key: "prazo", label: "Prazo de entrega", type: "text", placeholder: "Ex.: 20 dias úteis" },
    ],
    build: (v) => `Atue como redator de contratos. Escreva uma MINUTA de Contrato de Prestação de Serviços para o meu trabalho (sou o CONTRATADO / prestador). Use a legislação brasileira como base.

${f("Serviço / escopo", v.servico)}
${f("Contratante (cliente)", v.cliente)}
${f("Valor e forma de pagamento", v.valor)}
${f("Prazo de entrega", v.prazo)}

Inclua as cláusulas usuais: identificação das partes (deixe [campos] para CPF/CNPJ e endereços), objeto e escopo detalhado, valor e condições de pagamento (com multa/juros por atraso), prazo e cronograma, obrigações de cada parte, materiais/conteúdos que o cliente deve fornecer, limite de revisões e custo de extras, propriedade intelectual (transferência só após o pagamento integral), hospedagem/domínio e manutenção, confidencialidade, rescisão e multa, e foro. Linguagem clara em português.

IMPORTANTE: deixe explícito logo no início que é uma MINUTA/modelo, que NÃO substitui orientação jurídica e que deve ser revisada por um advogado antes de assinar. Marque com [colchetes] tudo que eu preciso preencher. ${ASSINATURA}`,
  },

  // -------------------------- INFOPRODUTOS --------------------------
  {
    id: "info-oferta",
    category: "infoprodutos",
    title: "Definição de oferta (Big Idea)",
    desc: "Transforma seu tema em uma oferta irresistível e posicionada.",
    fields: [
      { key: "tema", label: "Tema / nicho", type: "text", required: true, placeholder: "Ex.: confeitaria para iniciantes" },
      { key: "transformacao", label: "Transformação prometida", type: "textarea", placeholder: "Ex.: do zero ao primeiro bolo vendido em 30 dias" },
      { key: "publico", label: "Público", type: "text", placeholder: "Ex.: mães que querem renda extra" },
      { key: "preco", label: "Preço pretendido", type: "text", placeholder: "Ex.: R$ 297" },
    ],
    build: (v) => `Atue como estrategista de lançamentos digitais. Ajude-me a definir uma OFERTA irresistível para um infoproduto.

${f("Tema / nicho", v.tema)}
${f("Transformação prometida", v.transformacao)}
${f("Público", v.publico)}
${f("Preço pretendido", v.preco)}

Entregue: (1) 3 ângulos de "grande ideia" (Big Idea) com promessa clara, (2) nome do produto (5 opções), (3) estrutura de módulos/conteúdo, (4) bônus que aumentam o valor percebido, (5) ancoragem de preço e justificativa, (6) garantia recomendada, (7) para quem É e para quem NÃO é. Seja específico e realista para o mercado brasileiro.`,
  },
  {
    id: "info-lancamento",
    category: "infoprodutos",
    title: "Plano de lançamento",
    desc: "Cronograma e estratégia de lançamento ponta a ponta.",
    fields: [
      { key: "produto", label: "Produto", type: "text", required: true, placeholder: "Ex.: curso de confeitaria" },
      { key: "publico", label: "Público", type: "text", placeholder: "Ex.: iniciantes querendo renda extra" },
      { key: "formato", label: "Formato", type: "select", options: ["Lançamento semente", "Lançamento clássico (CPL)", "Perpétuo", "Desafio / live", "Não sei — me recomende"] },
      { key: "data", label: "Janela / data", type: "text", placeholder: "Ex.: começar em 3 semanas" },
    ],
    build: (v) => `Atue como estrategista de lançamento. Monte um PLANO DE LANÇAMENTO completo e acionável.

${f("Produto", v.produto)}
${f("Público", v.publico)}
${f("Formato", v.formato)}
${f("Janela / data", v.data)}

Entregue um cronograma por fases (pré-lançamento, captação, aquecimento, abertura de carrinho, fechamento) com: ações de cada fase, conteúdos a produzir, canais (Instagram, WhatsApp, e-mail, anúncios), métricas-alvo e checklist do que precisa estar pronto. Se eu não defini o formato, recomende o mais adequado e explique por quê. Apresente em forma de tabela/cronograma quando ajudar.`,
  },
  {
    id: "info-pagina-vendas",
    category: "infoprodutos",
    title: "Página de vendas (copy)",
    desc: "Copy longa e persuasiva para a página de vendas do produto.",
    fields: [
      { key: "produto", label: "Produto", type: "text", required: true, placeholder: "Ex.: Confeitaria Lucrativa" },
      { key: "promessa", label: "Promessa principal", type: "textarea", placeholder: "Ex.: aprenda a vender bolos no pote em 30 dias" },
      { key: "publico", label: "Público", type: "text" },
      { key: "preco", label: "Preço e condições", type: "text", placeholder: "Ex.: 12x de R$ 29 ou R$ 297 à vista" },
      { key: "bonus", label: "Bônus", type: "textarea", placeholder: "Ex.: planilha de precificação, grupo VIP" },
      { key: "garantia", label: "Garantia", type: "text", placeholder: "Ex.: 7 dias incondicional" },
    ],
    build: (v) => `Atue como copywriter de resposta direta especializado em infoprodutos. Escreva a COPY completa de uma página de vendas.

${f("Produto", v.produto)}
${f("Promessa principal", v.promessa)}
${f("Público", v.publico)}
${f("Preço e condições", v.preco)}
${f("Bônus", v.bonus)}
${f("Garantia", v.garantia)}

Use a estrutura: headline magnética, lead que prende, história/identificação, apresentação do produto, módulos e o que vai aprender, benefícios e transformação, bônus empilhados, prova social (modelos adaptáveis), oferta e ancoragem de preço, garantia, FAQ com quebra de objeções e CTAs ao longo da página. Português impecável, persuasivo e ético (sem promessas falsas). ${ASSINATURA}`,
  },
  {
    id: "info-emails",
    category: "infoprodutos",
    title: "Sequência de e-mails",
    desc: "Série de e-mails de aquecimento ou de carrinho aberto.",
    fields: [
      { key: "produto", label: "Produto", type: "text", required: true },
      { key: "objetivo", label: "Objetivo da sequência", type: "select", options: ["Aquecimento (pré-lançamento)", "Carrinho aberto (vendas)", "Recuperação de carrinho", "Pós-venda / entrega"] },
      { key: "qtd", label: "Quantos e-mails", type: "text", placeholder: "Ex.: 5" },
    ],
    build: (v) => `Atue como copywriter de e-mail marketing. Escreva uma SEQUÊNCIA de e-mails pronta para enviar.

${f("Produto", v.produto)}
${f("Objetivo da sequência", v.objetivo)}
${f("Quantidade de e-mails", v.qtd, "(use de 4 a 6 e-mails)")}

Para cada e-mail entregue: número/dia de envio, objetivo, ASSUNTO (com 2 opções para teste), pré-cabeçalho e o corpo completo pronto para copiar. Varie os gatilhos (história, prova, escassez, autoridade) sem ser apelativo. Termine cada e-mail com um CTA claro. Português impecável. ${ASSINATURA}`,
  },

  // ----------------------------- META ADS -----------------------------
  {
    id: "ads-campanha",
    category: "meta_ads",
    title: "Estrutura de campanha",
    desc: "Monta campanha, conjuntos e anúncios com base no objetivo.",
    fields: [
      { key: "objetivo", label: "Objetivo", type: "select", options: ["Vendas", "Geração de leads", "Tráfego", "Mensagens (WhatsApp)", "Reconhecimento"], required: true },
      { key: "produto", label: "Produto / oferta", type: "text", required: true, placeholder: "Ex.: curso de confeitaria R$ 297" },
      { key: "publico", label: "Público / persona", type: "textarea", placeholder: "Ex.: mulheres 25-45, interesse em confeitaria, BR" },
      { key: "orcamento", label: "Orçamento diário", type: "text", placeholder: "Ex.: R$ 30/dia" },
    ],
    build: (v) => `Atue como gestor de tráfego pago no Meta Ads (Facebook/Instagram). Monte uma ESTRUTURA DE CAMPANHA completa e pronta para subir no Gerenciador.

${f("Objetivo", v.objetivo)}
${f("Produto / oferta", v.produto)}
${f("Público / persona", v.publico)}
${f("Orçamento diário", v.orcamento)}

Entregue: (1) objetivo de campanha correto no Meta e por quê, (2) estrutura campanha → conjuntos → anúncios (com nomes), (3) segmentação de cada conjunto (interesses, idade, local, lookalike/custom quando fizer sentido), (4) distribuição de orçamento e estratégia de lance, (5) posicionamentos recomendados, (6) o que precisa estar configurado antes (pixel, eventos, conta). Inclua boas práticas atuais e erros comuns a evitar.`,
  },
  {
    id: "ads-criativos",
    category: "meta_ads",
    title: "Criativos (variações)",
    desc: "Headlines, textos e CTAs em várias variações para testar.",
    fields: [
      { key: "produto", label: "Produto / oferta", type: "text", required: true },
      { key: "publico", label: "Público", type: "text" },
      { key: "angulo", label: "Ângulo / dor principal", type: "textarea", placeholder: "Ex.: falta de renda extra, medo de não saber precificar" },
      { key: "formato", label: "Formato", type: "select", options: ["Imagem única", "Carrossel", "Vídeo / Reels", "Stories"] },
    ],
    build: (v) => `Atue como copywriter de anúncios para Meta Ads. Crie VARIAÇÕES de criativo prontas para testar.

${f("Produto / oferta", v.produto)}
${f("Público", v.publico)}
${f("Ângulo / dor principal", v.angulo)}
${f("Formato", v.formato)}

Entregue 5 variações, cada uma com: texto principal (primary text), título (headline) curto, descrição, CTA recomendado e a ideia visual do criativo (o que aparece na imagem/vídeo). Varie os ângulos (dor, desejo, prova, curiosidade, oferta direta). Respeite as políticas do Meta (sem promessas proibidas, sem "antes e depois" enganoso). Para vídeo/Reels, inclua um roteiro de 15-30s com gancho nos 3 primeiros segundos.`,
  },
  {
    id: "ads-publicos",
    category: "meta_ads",
    title: "Públicos & segmentação",
    desc: "Sugestões de interesses, lookalikes e públicos personalizados.",
    fields: [
      { key: "produto", label: "Produto / oferta", type: "text", required: true },
      { key: "persona", label: "Quem é o cliente ideal", type: "textarea", placeholder: "Ex.: mãe, 30-45, quer renda extra com doces" },
    ],
    build: (v) => `Atue como especialista em segmentação de Meta Ads. Sugira PÚBLICOS para testar.

${f("Produto / oferta", v.produto)}
${f("Cliente ideal (persona)", v.persona)}

Entregue: (1) 3 a 5 grupos de interesses (com os termos exatos para buscar no Meta), (2) ideias de público personalizado (visitantes do site, engajamento, lista de clientes), (3) lookalikes recomendados e a partir de qual fonte, (4) sugestão de quais públicos testar primeiro com orçamento baixo, (5) o que evitar (públicos saturados/genéricos demais). Explique a lógica de cada escolha.`,
  },
  {
    id: "ads-teste-ab",
    category: "meta_ads",
    title: "Plano de teste A/B",
    desc: "Estrutura um teste limpo para descobrir o que converte.",
    fields: [
      { key: "hipotese", label: "O que quero descobrir", type: "textarea", required: true, placeholder: "Ex.: qual ângulo converte melhor" },
      { key: "orcamento", label: "Orçamento do teste", type: "text", placeholder: "Ex.: R$ 20/dia por 5 dias" },
    ],
    build: (v) => `Atue como gestor de tráfego orientado a dados. Monte um PLANO DE TESTE A/B limpo para Meta Ads.

${f("Hipótese / o que quero descobrir", v.hipotese)}
${f("Orçamento do teste", v.orcamento)}

Entregue: (1) a variável única a testar (mantendo o resto constante), (2) como estruturar os conjuntos/anúncios para o teste ser justo, (3) métrica de decisão (CPL, CTR, CPA, ROAS) e o número mínimo de resultados antes de concluir, (4) por quanto tempo rodar, (5) como ler o resultado e o que fazer com o vencedor. Aponte armadilhas estatísticas comuns (parar cedo demais, público pequeno).`,
  },

  {
    id: "ads-reels",
    category: "meta_ads",
    title: "Roteiro de Reels",
    desc: "Roteiro com gancho, retenção e CTA para Reels / TikTok / Shorts.",
    fields: [
      { key: "tema", label: "Tema / assunto do Reels", type: "text", required: true, placeholder: "Ex.: 3 erros de quem não tem site" },
      { key: "objetivo", label: "Objetivo", type: "select", options: ["Atrair seguidores", "Gerar leads", "Vender", "Autoridade / educar"] },
      { key: "duracao", label: "Duração", type: "select", options: ["15s", "30s", "45s", "60s"] },
      { key: "oferta", label: "Oferta / CTA", type: "text", placeholder: "Ex.: chama no direct a palavra SITE" },
    ],
    build: (v) => `Atue como roteirista de vídeos curtos (Reels / TikTok / Shorts). Escreva um ROTEIRO completo e pronto para gravar.

${f("Tema / assunto", v.tema)}
${f("Objetivo", v.objetivo)}
${f("Duração", v.duracao)}
${f("Oferta / CTA", v.oferta)}

Entregue em formato de roteiro com marcação de tempo: (1) GANCHO dos 3 primeiros segundos — dê 3 opções para eu escolher, (2) desenvolvimento dividido em cenas/cortes, com a FALA e o TEXTO NA TELA de cada trecho, (3) sugestão de enquadramento / B-roll por cena, (4) CTA final claro alinhado ao objetivo, (5) legenda do post com chamada + 5 a 10 hashtags relevantes, (6) sugestão de áudio/trend se fizer sentido. Tom dinâmico e direto, português impecável, sem enrolação. ${ASSINATURA}`,
  },

  // ---------------------------- AUTOMAÇÕES ----------------------------
  {
    id: "auto-mapear",
    category: "automacoes",
    title: "Mapear uma automação",
    desc: "Desenha o fluxo passo a passo antes de construir.",
    fields: [
      { key: "processo", label: "Processo a automatizar", type: "textarea", required: true, placeholder: "Ex.: quando chega lead no formulário, enviar WhatsApp e salvar na planilha" },
      { key: "ferramentas", label: "Ferramentas que uso", type: "text", placeholder: "Ex.: WhatsApp, Google Sheets, Instagram" },
      { key: "gatilho", label: "Gatilho (o que inicia)", type: "text", placeholder: "Ex.: novo lead, nova venda, horário" },
    ],
    build: (v) => `Atue como especialista em automação de processos (no-code/low-code). Ajude-me a MAPEAR uma automação antes de construir.

${f("Processo a automatizar", v.processo)}
${f("Ferramentas que uso", v.ferramentas)}
${f("Gatilho (o que inicia)", v.gatilho)}

Entregue: (1) o fluxo passo a passo (gatilho → ações → condições → resultado), em formato de lista numerada e fácil de visualizar, (2) qual ferramenta usar em cada etapa (ex.: Make, n8n, Zapier, Apps Script) com prós/contras e a recomendação mais simples e barata, (3) dados que precisam passar entre as etapas, (4) pontos de falha e como tratar erros, (5) uma versão mínima (MVP) para começar hoje. Pergunte só o essencial se faltar algo crítico.`,
  },
  {
    id: "auto-script",
    category: "automacoes",
    title: "Script de automação",
    desc: "Gera o passo a passo técnico ou o código da automação.",
    fields: [
      { key: "tarefa", label: "Tarefa", type: "textarea", required: true, placeholder: "Ex.: ler planilha e enviar e-mail para quem não comprou" },
      { key: "ferramenta", label: "Ferramenta / linguagem", type: "select", options: ["Make (Integromat)", "n8n", "Zapier", "Google Apps Script", "Python", "Não sei — me recomende"] },
    ],
    build: (v) => `Atue como engenheiro de automação. Construa a automação abaixo de ponta a ponta.

${f("Tarefa", v.tarefa)}
${f("Ferramenta / linguagem", v.ferramenta)}

Se for uma ferramenta no-code (Make/n8n/Zapier), descreva os módulos/nós exatos a criar, a configuração de cada um e como conectá-los. Se for código (Apps Script/Python), entregue o script completo e comentado, com instruções de onde colar e como rodar, e quais credenciais/permissões são necessárias. Inclua tratamento de erro e como testar com segurança antes de usar pra valer. Se eu não escolhi a ferramenta, recomende a mais simples para o caso.`,
  },
  {
    id: "auto-whatsapp",
    category: "automacoes",
    title: "Atendimento no WhatsApp",
    desc: "Fluxo de respostas/atendimento automático para captar e qualificar.",
    fields: [
      { key: "negocio", label: "Negócio", type: "text", required: true, placeholder: "Ex.: minha agência de sites" },
      { key: "objetivo", label: "Objetivo do atendimento", type: "text", placeholder: "Ex.: qualificar lead e agendar conversa" },
      { key: "faq", label: "Perguntas frequentes", type: "textarea", placeholder: "Ex.: preço, prazo, como funciona" },
    ],
    build: (v) => `Atue como especialista em atendimento e conversão no WhatsApp. Monte um FLUXO de atendimento (pode virar um bot ou ser usado manualmente).

${f("Negócio", v.negocio)}
${f("Objetivo do atendimento", v.objetivo)}
${f("Perguntas frequentes", v.faq)}

Entregue: (1) mensagem de boas-vindas e menu inicial, (2) o fluxo de qualificação (perguntas que filtram e direcionam o lead), (3) respostas prontas para as dúvidas frequentes, (4) como conduzir para o próximo passo (agendar, enviar proposta), (5) mensagens de follow-up para quem não respondeu. Tom profissional, cordial e humano. ${ASSINATURA}`,
  },
];

export function playbooksByCategory(cat: PlaybookCategory): Playbook[] {
  return PLAYBOOKS.filter((p) => p.category === cat);
}
