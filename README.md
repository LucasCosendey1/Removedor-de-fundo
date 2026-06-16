# ✂️ Removedor de Fundo

Removedor de fundo de imagens que roda **inteiramente no navegador**, sem servidor, sem IA na nuvem e sem upload de imagens para terceiros. Tudo é processado localmente via [OpenCV.js](https://docs.opencv.org/) (WebAssembly).

## Como funciona

1. **Detecção automática**: ao carregar uma imagem, o algoritmo **GrabCut** (visão computacional clássica do OpenCV) identifica o sujeito principal e remove o fundo automaticamente.
2. **Edição manual**: como nenhum algoritmo automático é perfeito, o app oferece ferramentas para refinar o resultado pixel a pixel:
   - **🧽 Borracha** — apaga manualmente uma área, livre.
   - **✨🧽 Borracha mágica** — clique em uma região e tudo que tiver cor parecida e estiver conectado àquele ponto é removido (tipo balde de tinta). Ideal para limpar resquícios de fundo (parede, chão) com cor uniforme.
   - **✨🖊️ Caneta mágica** — "repinta" de volta qualquer parte que tenha sido removida por engano, restaurando a imagem original naquele ponto.
3. **Desfazer/Refazer**: `Ctrl+Z` e `Ctrl+Y` (ou `Cmd+Z`/`Cmd+Y` no Mac) navegam pelo histórico de edições.
4. **Exportação**: baixe o resultado como PNG com fundo transparente.

## Por que sem IA?

Por design. Em vez de depender de modelos de deep learning (pesados, exigem download de centenas de MB) ou APIs pagas de terceiros, o projeto usa **GrabCut**, um algoritmo clássico de segmentação por grafos que já vem embutido no OpenCV. O trade-off: funciona muito bem em fotos com um sujeito central e fundo relativamente uniforme, mas pode precisar de ajuste manual em cenas mais complexas — por isso as ferramentas de edição existem.

## Rodando localmente

Não tem build, não tem dependências para instalar. Basta abrir o `index.html` em um navegador, ou subir os 3 arquivos em qualquer servidor estático (GitHub Pages, Netlify, Vercel, etc).

```
index.html   → estrutura da página
style.css    → estilos
script.js    → lógica (GrabCut, editor, undo/redo)
```

## Stack

- HTML, CSS e JavaScript puro (sem frameworks)
- [OpenCV.js](https://docs.opencv.org/4.8.0/opencv.js) via CDN, rodando em WebAssembly no navegador

## Limitações conhecidas

- Imagens são redimensionadas para no máximo 800px no maior lado antes do processamento (questão de performance).
- O GrabCut assume que o sujeito está aproximadamente centralizado na imagem (a área de início é definida automaticamente como quase toda a imagem, com uma margem mínima de 2%).
- Cenas com fundo muito complexo ou pouco contraste com o sujeito exigem mais uso das ferramentas manuais.
