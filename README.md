# Parque Solar

Jogo 2D isométrico de gestão de parque de diversões feito com **React**, **TypeScript**, **Tailwind CSS v4** e **HTML5 Canvas**. Construa caminhos, atrações, lojas e paisagismo, gerencie preços e equipe, cumpra missões e acompanhe seu parque ganhar vida dia e noite.

## Principais Recursos

- **Modos de jogo e 3 espaços de salvamento**:
  - **Modo Carreira**: comece com orçamento inicial, ganhe XP, desbloqueie novas construções e expanda o terreno comprando novos lotes.
  - **Modo Livre (Sandbox)**: comece com R$ 50.000, todo o terreno liberado e todas as construções desbloqueadas.
  - Salvamento automático a cada 30 segundos e salvamento manual em até 3 espaços independentes no navegador.
- **Catálogo de construção**:
  - **Caminhos**: 3 estilos de piso (Pedra, Tijolo e Madeira).
  - **7 Atrações**: Carrossel, Xícaras, Roda-Gigante, Carrinhos Bate-Bate, Barco Viking, Torre de Queda e Montanha-Russa.
  - **7 Serviços e Lojas**: Lanchonete, Bebidas, Banheiro, Lixeira, Sorveteria, Loja de Lembranças e Pizzaria.
  - **8 Itens de Paisagismo**: canteiros, árvores, bancos, cercas vivas, postes de luz, arco, fonte e estátua.
  - Ferramentas para **mover** construções sem custo, **rotacionar** estruturas e **demolir** com reembolso parcial.
- **Gestão completa**:
  - Ajuste do ingresso do parque e de cada atração/loja com indicação de preço justo.
  - Evolução de atrações e lojas até o **Nível 3**, controle de desgaste/reparo e gestão de estoque.
  - Contratação de **equipe** (Zelador, Mecânico e Repositor) e upgrades de serviços.
  - Painéis de **Finanças** (com histórico e gráfico de lucro diário), **Missões**, **Progressão de Níveis** e **Avaliações** dos visitantes.
- **Simulação dinâmica**:
  - Visitantes com pathfinding, filas, humor, pensamentos e necessidades individuais (fome, sede, diversão e banheiro).
  - Ciclo de **dia, entardecer e noite** (com iluminação dos postes), clima dinâmico (**sol e chuva**) e eventos especiais.
  - Mapa 18×18 dividido em 9 lotes expansíveis (6×6 cada) e câmera com rotação em 4 ângulos.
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
- Renderização 2D isométrica em **HTML5 Canvas** e áudio procedural com **Web Audio API**

## Estrutura do Projeto

```text
parque-solar/
├── public/
│   ├── icons/                # Ícones PWA (192x192, 512x512, Apple Touch)
│   ├── manifest.webmanifest  # Manifesto PWA
│   └── sw.js                 # Service Worker
├── src/
│   ├── components/           # Tela inicial, HUD, barra de construção, painéis e modal de pausa
│   ├── game/                 # Motor da simulação, renderizador isométrico, pathfinding, catálogo, áudio e saves
│   ├── App.tsx               # Loop principal, câmera, entradas de mouse/teclado/toque e overlays
│   ├── index.css             # Estilos base e variantes responsivas (landscape-short, touch/desktop)
│   └── main.tsx              # Entrypoint e registro do Service Worker
├── index.html
├── package.json
└── vite.config.ts
```

## Como Executar Localmente

**Pré-requisitos:** Node.js (v18+)

1. Instale as dependências:
   ```bash
   npm install
   ```
2. Inicie o servidor de desenvolvimento:
   ```bash
   npm run dev
   ```
3. Acesse `http://localhost:3000` no navegador.

### Outros scripts

| Comando | Descrição |
| --- | --- |
| `npm run dev` | Inicia o servidor Vite em modo desenvolvimento (porta 3000) |
| `npm run build` | Gera o build de produção em `dist/` |
| `npm run preview` | Pré-visualiza o build de produção localmente |
| `npm run lint` | Verifica a tipagem TypeScript (`tsc --noEmit`) |
