from app.services.ocr.base import OCRResult, UnreadableEquation

DEFAULT_LATEX = r"\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)"


class MockOCRProvider:
    """Resposta determinística para testes e desenvolvimento sem rede."""

    name = "mock"

    def __init__(self, latex: str = DEFAULT_LATEX, confidence: float = 0.99) -> None:
        self.latex = latex
        self.confidence = confidence

    async def extract_latex(self, image_bytes: bytes) -> OCRResult:
        if not self.latex.strip():
            raise UnreadableEquation
        return OCRResult(self.latex, self.confidence)
