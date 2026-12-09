# Auditoria de telas (Impeccable 4.13.1) — 2026-12-09

Alvo: telas do Tres1 (apps/OpenSign/src/tres1, entrada pelo link) e login, em 390x844.
Relatório guardado só no projeto (envio ao site do Impeccable e estatísticas desligados).

| Dimensão | Nota | Achado principal |
|---|---|---|
| Acessibilidade | 3 → 4 | Botões laranja com texto azul (4,3:1) e câmera da selfie fora do teclado — corrigidos |
| Desempenho | 3 | Sem problemas medidos nas telas do Tres1 |
| Cores e tema | 3 | Cores ainda escritas direto em tres1.css (não usam as variáveis da marca) |
| Celular | 4 | Sem rolagem lateral; botões com altura de toque adequada |
| Coerência | 4 | Um só estilo de botão, link e cartão |
| **Total** | **17 → 18/20** | Bom → Excelente |

Corrigido:
- [P1] Contraste dos botões laranja com texto azul (Entrar e botões de destaque): texto passa a #1d120a (6:1) — index.css, variável --os-on-red.
- [P1] "Abrir a câmera" da selfie inacessível pelo teclado e leitor de tela: campo de arquivo agora fica escondido só visualmente (.t1-escondido) com contorno de foco.

Fica para depois:
- [P2] tres1.css usa cores fixas (#f56806, #14346b...) em vez das variáveis --os-*.
- [P3] Animação de chegada do mascote usa efeito de "quique" (já para com movimento reduzido).
- [P3] Palavras sozinhas na última linha de dois textos da página de venda.
