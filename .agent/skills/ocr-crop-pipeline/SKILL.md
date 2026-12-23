---
name: ocr-crop-pipeline
description: Use ao alterar o visualizador de documentos, o recorte de equações, os providers de OCR ou os pinos de gráficos salvos.
---
# Recorte e OCR
Leia antes: Knowledge 02 (seção 4) e Knowledge 03 (seção 3).

1. Converta pixels em `crop_rect` normalizado assim que o arraste terminar. Pixels de viewport nunca saem do componente.
2. Valide `0 <= x,y`, `0 < w,h`, `x + w <= 1` e `y + h <= 1` no cliente, no Pydantic e no banco.
3. Fonte do recorte: PDF renderizado em escala >= 2; foto em `naturalWidth x naturalHeight`.
4. Todo OCR passa por `EquationOCRProvider`. Testes usam `mock`; nenhum teste acessa a rede.
5. O LaTeX reconhecido é sempre editável, inclusive com confiança baixa ou erro de parsing.
6. Confira o acesso ao anexo antes de listar ou salvar gráficos ancorados nele.

Pronto quando: recortar, salvar e recarregar mostra o pino na mesma região em qualquer zoom.
