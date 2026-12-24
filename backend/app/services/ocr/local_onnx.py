import asyncio
from typing import Any

from app.core.errors import BadGateway, ServiceUnavailable
from app.services.ocr.base import OCRResult, UnreadableEquation


class LocalOnnxOCRProvider:
    """`rapid-latex-ocr` em CPU: bom para PDFs tipografados, sem custo de API."""

    name = "local_onnx"

    def __init__(self) -> None:
        self._model: Any = None
        self._lock = asyncio.Lock()

    async def _load(self) -> Any:
        async with self._lock:
            if self._model is None:
                try:
                    from onnxruntime import disable_telemetry_events
                    from rapid_latex_ocr import LaTeXOCR
                except ImportError as error:
                    raise ServiceUnavailable(
                        "O OCR local não está instalado no servidor. Digite a equação."
                    ) from error
                # Quem escolhe o leitor local espera que nada saia do servidor.
                disable_telemetry_events()
                self._model = await asyncio.to_thread(LaTeXOCR)
        return self._model

    async def extract_latex(self, image_bytes: bytes) -> OCRResult:
        model = await self._load()
        try:
            # O modelo já usa todos os núcleos: ler várias ao mesmo tempo só somaria memória.
            async with self._lock:
                latex, _elapsed = await asyncio.to_thread(model, image_bytes)
        except Exception as error:  # o pacote não documenta os tipos de erro
            raise BadGateway("O leitor de equações falhou. Digite a equação.") from error
        if not str(latex).strip():
            raise UnreadableEquation
        return OCRResult(str(latex).strip(), None)
