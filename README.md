# Parque Solar

Jogo **3D** de gestão de parque de diversões feito com **React**, **TypeScript**, **Three.js** e **Tailwind CSS v4**. Construa caminhos, atrações, lojas e paisagismo, gerencie preços e equipe, cumpra missões e acompanhe seu parque ganhar vida dia e noite.

## Principais Recursos

- **Modos de jogo e 3 espaços de salvamento**:
  - **Modo Carreira**: comece com orçamento inicial, ganhe XP, desbloqueie novas construções e expanda o terreno comprando novos lotes.
  - **Modo Livre (Sandbox)**: comece com R$ 50.000, todo o terreno liberado e todas as construções desbloqueadas.
  - Salvamento automático a cada 30 segundos e salvamento manual em até 3 espaços independentes no navegador, com sincronização opcional na nuvem (Supabase, login com Google) quando configurada.
- **Catálogo de construção**:
  - **Caminhos**: 4 estilos de piso (Pedra, Tijolo, Madeira e Ponte).
  - **19 Atrações**: do Carrossel e Roda-Gigante à Montanha-Russa, Kamikaze, Cinema 4D e Mega Looping.
  - **7 Serviços e Lojas**: Lanchonete, Bebidas, Banheiro, Lixeira, Sorveteria, Loja de Lembranças e Pizzaria.
  - **17 Itens de Paisagismo**: canteiros, árvores, bancos, cercas vivas, postes de luz, arco, fontes, lago de carpas, gazebo e estátua.
  - Ferramentas para **mover** construções sem custo, **rotacionar** estruturas e **demolir** com reembolso parcial.
- **Gestão completa**:
  - Ajuste do ingresso do parque e de cada atração/loja com indicação de preço justo.
  - Evolução de atrações e lojas até o **Nível 3**, controle de desgaste/reparo e gestão de estoque.
  - Contratação de **equipe** (Zelador, Mecânico e Repositor) e upgrades de serviços.
  - Painéis de **Finanças** (com histórico e gráfico de lucro diário), **Missões**, **Progressão de Níveis** e **Avaliações** dos visitantes.
- **Simulação dinâmica**:
  - Visitantes com pathfinding, filas, humor, pensamentos e necessidades individuais (fome, sede, diversão e banheiro).
  - Ciclo de **dia, entardecer e noite** (com iluminação dos postes), clima dinâmico (**sol, chuva e neve**) e eventos especiais.
  - Terreno em lotes de 6×6 expansíveis em anéis ao redor do parque inicial e câmera 3D orbital livre (girar, aproximar e passear pelo parque).
- **PWA e Responsividade Mobile**:
  - Suporte a instalação como **PWA** (Manifest + Service Worker com cache do app shell).
  - Interface adaptada para **desktop**, **celular em retrato** e **celular em tela deitada (paisagem)** com layout compacto e respeito às áreas seguras (`safe-area-inset`).

## Controles

### Desktop
| Tecla / Ação | Função |
| --- | --- |
| `W` `A` `S` `D` ou Setas | Mover câmera |
| Scroll / `+` `-` | Aproximar / afastar zoom |
| `,` / `.` | Girar o terreno |
| `C` | Centralizar câmera |
| `R` | Girar construção selecionada ou em posicionamento |
| `Q` / `1`–`9` / `M` / `X` | Inspecionar / Caminho / Itens da categoria / Mover / Demolir |
| `Tab` | Alternar categoria (Atrações, Serviços, Paisagem) |
| `Espaço` | Pausar / retomar simulação |
| `F` / `O` / `P` / `E` / `V` | Abrir Finanças, Missões, Níveis, Equipe ou Avaliações |
| `Esc` | Cancelar ferramenta, fechar painel ou abrir menu de pausa |

### Celular / Toque
- **Arrastar com 1 ou 2 dedos**: mover a câmera
- **Pinça com 2 dedos**: aproximar ou afastar o zoom
- **Toque rápido**: inspecionar visitantes/obras, construir ou expandir terrenos bloqueados

### Controle / Gamepad (Xbox, PlayStation, Switch Pro, Steam Deck)
Suporte nativo via **Gamepad API** com mira central estilo console, vibração (*rumble*) e navegação completa em menus e painéis:

| Controle (Xbox / PS) | Função |
| --- | --- |
| Analógico esquerdo | Mover câmera / mirar no grid (e navegar nos menus) |
| Analógico direito (↑ / ↓) | Zoom (ou rolar painel aberto) |
| `A` / `✕` | Inspecionar, construir, confirmar (segure para pintar caminho ou demolir) |
| `B` / `○` | Cancelar ferramenta, fechar painel ou voltar |
| `X` / `□` | Girar construção ou alternar estilo do piso |
| `Y` / `△` | Trocar categoria de construção (ou aba no painel aberto) |
| D-Pad `←` / `→` | Alternar ferramenta na barra de construção |
| D-Pad `↑` / `↓` | Alterar velocidade do jogo (ou navegar botões no painel aberto) |
| `LB` / `RB` (`L1` / `R1`) | Girar terreno (ou ajustar preço no inspetor) |
| `LT` / `RT` (`L2` / `R2`) | Alternar painéis (Finanças, Missões, Níveis, Equipe, Avaliações) |
| `L3` | Centralizar câmera |
| `View` / `Create` | Abrir/fechar inspetor da entrada |
| `Menu` / `Options` | Pausar / retomar |

## Tecnologias

- [React 19](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/)
- [Vite 8](https://vite.dev/)
- [Tailwind CSS v4](https://tailwindcss.com/)
- [Lucide React](https://lucide.dev/)
- [Three.js](https://threejs.org/) para a renderização **3D** (WebGL) e áudio procedural com **Web Audio API**
- [Supabase](https://supabase.com/) (opcional) para login com Google e sincronização dos saves na nuvem

## Estrutura do Projeto

```text
parque-solar/
├── public/
│   ├── icons/                # Ícones PWA (192x192, 512x512, Apple Touch)
│   ├── manifest.webmanifest  # Manifesto PWA
│   └── sw.js                 # Service Worker
├── src/
│   ├── components/           # Tela inicial, HUD, barra de construção, painéis e modal de pausa
│   ├── game/                 # Motor da simulação, renderizador 3D (renderer3d.ts), pathfinding, catálogo, áudio e saves
│   ├── lib/                  # Cliente Supabase (save na nuvem opcional)
│   ├── App.tsx               # Loop principal, câmera 3D, entradas de mouse/teclado/toque/gamepad e overlays
│   ├── index.css             # Estilos base e variantes responsivas (landscape-short, touch/desktop)
│   └── main.tsx              # Entrypoint e registro do Service Worker
├── index.html
├── package.json
└── vite.config.ts
```

## Como Executar Localmente

**Pré-requisitos:** Node.js `^20.19.0` ou `>=22.12.0` (exigência do Vite 8)

1. Instale as dependências:
   ```bash
   npm install
   ```
2. Inicie o servidor de desenvolvimento:
   ```bash
   npm run dev
   ```
3. Acesse `http://localhost:3000` no navegador.

> O save na nuvem é opcional: sem configuração, o jogo salva apenas no navegador. Para ativá-lo, crie um arquivo `.env` com `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` do seu projeto Supabase.

### Outros scripts

| Comando | Descrição |
| --- | --- |
| `npm run dev` | Inicia o servidor Vite em modo desenvolvimento (porta 3000) |
| `npm run build` | Gera o build de produção em `dist/` |
| `npm run preview` | Pré-visualiza o build de produção localmente |
| `npm run lint` | Verifica a tipagem TypeScript (`tsc --noEmit`) |
