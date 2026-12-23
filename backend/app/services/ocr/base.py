from dataclasses import dataclass
from typing import Protocol

from app.core.errors import Invalid


@dataclass(frozen=True, slots=True)
class OCRResult:
    latex: str
    # `None` quando o provider não informa confiança.
    confidence: float | None


class UnreadableEquation(Invalid):
    def __init__(self) -> None:
        super().__init__("Nenhuma equação reconhecida neste recorte. Digite-a ou recorte de novo.")


class EquationOCRProvider(Protocol):
    name: str

    async def extract_latex(self, image_bytes: bytes) -> OCRResult: ...
