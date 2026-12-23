import asyncio
from typing import Annotated

from fastapi import APIRouter, File, Header, Request, UploadFile
from pydantic import BaseModel

from app.api.deps import AppSettings, CurrentUser
from app.api.math import ParsedMathOut
from app.core.errors import Invalid
from app.services.math_parser import MathParseError, parse_equation
from app.services.ocr import EquationOCRProvider, MockOCRProvider
from app.services.uploads import validate_upload

router = APIRouter(prefix="/ocr", tags=["ocr"])

LOW_CONFIDENCE = 0.7


class OCROut(BaseModel):
    raw_latex: str
    confidence: float | None
    parsed_math: ParsedMathOut | None
    warnings: list[str]


@router.post("/equation")
async def read_equation(
    request: Request,
    user: CurrentUser,
    settings: AppSettings,
    image: Annotated[UploadFile, File()],
    x_mock_latex: Annotated[str | None, Header()] = None,
    x_mock_confidence: Annotated[float, Header(ge=0, le=1)] = 0.99,
) -> OCROut:
    await request.app.state.ocr_limiter.check(str(user.id))
    file = await validate_upload(image, settings.max_upload_mb)
    if not file.mime_type.startswith("image/"):
        raise Invalid("Envie o recorte como imagem.")
    provider: EquationOCRProvider = request.app.state.ocr
    if settings.env == "test" and x_mock_latex is not None:
        provider = MockOCRProvider(x_mock_latex, x_mock_confidence)

    result = await provider.extract_latex(file.data)
    warnings: list[str] = []
    if provider.name == "mock" and settings.env != "test":
        warnings.append("Leitura simulada: configure OCR_PROVIDER para ler o recorte de verdade.")
    if result.confidence is not None and result.confidence < LOW_CONFIDENCE:
        warnings.append("Leitura incerta. Confira a equação com o recorte.")
    parsed: ParsedMathOut | None = None
    try:
        parsed = ParsedMathOut.model_validate(await asyncio.to_thread(parse_equation, result.latex))
    except MathParseError as error:
        # O LaTeX volta mesmo assim: a pessoa corrige no campo editável.
        warnings.append(str(error))
    return OCROut(
        raw_latex=result.latex,
        confidence=result.confidence,
        parsed_math=parsed,
        warnings=warnings,
    )
