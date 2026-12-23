from app.core.config import Settings
from app.services.ocr.base import EquationOCRProvider, OCRResult, UnreadableEquation
from app.services.ocr.gemini_vision import GeminiVisionOCRProvider
from app.services.ocr.local_onnx import LocalOnnxOCRProvider
from app.services.ocr.mock import MockOCRProvider

__all__ = [
    "EquationOCRProvider",
    "MockOCRProvider",
    "OCRResult",
    "UnreadableEquation",
    "build_ocr_provider",
]


def build_ocr_provider(settings: Settings) -> EquationOCRProvider:
    if settings.ocr_provider == "gemini" and settings.gemini_api_key:
        key = settings.gemini_api_key.get_secret_value()
        return GeminiVisionOCRProvider(key, settings.gemini_model)
    if settings.ocr_provider == "local_onnx":
        return LocalOnnxOCRProvider()
    return MockOCRProvider()
