# Fase 6 — Automação Inteligente e Agentes de IA

## 1. Agentes Implementados (5 especialistas)
1. **Assistente Central (`central_assistant`)** — Coordenador: interpreta solicitações em linguagem natural, decompõe tarefas, aciona os especialistas, consulta memória operacional, registra decisões em `ai_agent_logs` e bloqueia ações externas sem aprovação humana.
2. **Agente Radar (`radar_agent`)** — Especialista em Ofertas: analisa `offer_discoveries`, `offer_scores`, `price_history`, `product_monitoring` e `coupons`, classifica oportunidades por prioridade e aponta quedas comprovadas, ofertas vencidas e cupons expirados.
3. **Agente de Marketing (`marketing_agent`)** — Especialista em Divulgação: seleciona produtos reais com links de afiliado válidos, gera campanhas em lote (`smart_campaigns` + `smart_campaign_products`) com rascunhos de Feed, Stories, WhatsApp e especificação de arte, encaminhando tudo para `ai_approvals` (sem publicar automaticamente).
4. **Agente Analista (`analyst_agent`)** — Inteligência de Resultados: analisa vendas atribuídas, comissões, cliques, canais e campanhas (diário, semanal e mensal), diferenciando explicitamente **Fatos**, **Estimativas** e **Hipóteses**.
5. **Agente de Operações (`operations_agent`)** — Monitoramento Operacional: audita contas sociais desconectadas, tokens expirados, publicações com erro, agendamentos pendentes, falhas no Radar/importação, produtos desatualizados e limites de orçamento de IA. Nunca altera credenciais sem autorização.

## 2. Rotinas Agendadas (`America/Sao_Paulo`)
- `morning_radar` (08:00 BRT): Radar + cupons + saúde operacional.
- `intraday_monitor` (a cada 240 min entre 06:00 e 23:00 BRT): monitoramento de quedas de preço, alertas e publicações.
- `end_of_day_summary` (20:00 BRT): resumo diário de resultados, falhas e prioridades.
- Endpoint `/api/agents/routines/run` agendado em `vercel.json` (`0 * * * *`).

## 3. Workflows Orientados a Eventos (5 padrão + criação livre)
- `price_drop` → analisa oferta e gera recomendação.
- `high_score_offer` (nota >= 90) → prepara rascunho de achadinho e solicita aprovação humana.
- `publication_error` → diagnostica erro e sugere reprocessamento com aprovação.
- `top_product_performance` → prepara rascunho de campanha de reaproveitamento para aprovação.
- `coupon_expired` → alerta revisão de conteúdo e notifica administrador.

## 4. Segurança, Autonomia e Custos
- 3 níveis de autonomia (`1` Assistido, `2` Semiautomático, `3` Automação Controlada) + botão global **PAUSAR TODAS AS AUTOMAÇÕES**.
- Mesmo no Nível 3: publicações externas, mensagens, alterações de credenciais/integrações, gastos adicionais e exclusões irreversíveis exigem aprovação humana.
- Proteção contra prompt injection (`detectPromptInjection` + `<UNTRUSTED_DATA>`), allowlist de ferramentas por agente, deduplicação de tarefas e workflows, controle de orçamento diário/mensal e roteamento de modelos (`gemini-2.5-flash-lite` para tarefas simples, `gemini-2.5-flash` para análises complexas).

## 5. Migrations
- `supabase/migrations/20261128000005_phase6_ai_agents_automation.sql`
- `supabase/apply_phase6_all.sql`
- `supabase/apply_phases_2_to_6_all.sql` (consolidado 1 clique Fases 2 a 6)
