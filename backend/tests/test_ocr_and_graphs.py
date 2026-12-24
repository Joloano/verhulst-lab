import json
from pathlib import Path
from typing import Any

import httpx
import pytest

from app.core.config import Settings
from app.core.errors import AppError, Forbidden, ServiceUnavailable
from app.services.ocr import build_ocr_provider, gemini_vision
from app.services.ocr.gemini_vision import GeminiVisionOCRProvider
from app.services.ocr.local_onnx import LocalOnnxOCRProvider
from app.services.ocr.systems import as_system
from tests.conftest import Account, ClassroomFixture
from tests.test_classroom_flow import LATEX, PDF, png

RECT = {"x": 0.15, "y": 0.2, "w": 0.4, "h": 0.1}


async def read(account: Account, content: bytes | None = None, **headers: str) -> httpx.Response:
    files = {"image": ("crop.png", content or png(), "image/png")}
    response: httpx.Response = await account.post("/ocr/equation", files=files, headers=headers)
    return response


# ---------------------------------------------------------------------------------- endpoint


async def test_ocr_returns_editable_latex_and_parsed_math(classroom: ClassroomFixture) -> None:
    body = (await read(classroom.student)).json()
    assert body["raw_latex"] == LATEX
    assert body["parsed_math"]["rhs_expression"] == "r * P * (1 - P / K)"
    assert body["warnings"] == []


async def test_ocr_keeps_latex_when_reading_is_ambiguous(classroom: ClassroomFixture) -> None:
    headers = {"X-Mock-Latex": r"\frac{dP}{dt} = r \foo P", "X-Mock-Confidence": "0.4"}
    body = (await read(classroom.student, **headers)).json()
    assert body["raw_latex"] == headers["X-Mock-Latex"]
    assert body["parsed_math"] is None
    assert len(body["warnings"]) == 2


@pytest.mark.parametrize(("confidence", "warns"), [("0.85", True), ("0.95", False)])
async def test_ocr_warns_about_an_uncertain_reading(
    classroom: ClassroomFixture, confidence: str, warns: bool
) -> None:
    headers = {"X-Mock-Latex": LATEX, "X-Mock-Confidence": confidence}
    warnings = (await read(classroom.student, **headers)).json()["warnings"]
    assert [text.startswith("Leitura incerta") for text in warnings] == [True] * warns


@pytest.mark.parametrize(
    ("read_as", "rows"),
    [
        # Como o leitor local transcreveu imagens de sistemas; a segunda, sem o começo do ambiente.
        (
            r"\left\{\begin{array}{l l}{{x^{\prime}=3x-y}}\\ {{y^{\prime}=2x-y}}\end{array}\right.",
            [r"x^{\prime}=3x-y", r"y^{\prime}=2x-y"],
        ),
        (
            r"\left\{{\frac{d x}{d t}}=a x-b x y}\\ {{\frac{d y}{d t}=-c y}}\end{array}\right.",
            [r"{\frac{d x}{d t}}=a x-b x y", r"\frac{d y}{d t}=-c y"],
        ),
        (r"\begin{aligned}x'&=y,\\[4pt]y'&=-x.\end{aligned}", ["x' =y", "y' =-x"]),
        (r"\begin{cases}x'=y\\y'=-x\end{cases}", ["x'=y", "y'=-x"]),
        # Uma linha a mais aparece para a pessoa decidir.
        (r"\begin{array}{l}x'=y\\y'=-x\\x(0)=1\end{array}", ["x'=y", "y'=-x", "x(0)=1"]),
    ],
)
def test_ocr_writes_every_system_the_same_way(read_as: str, rows: list[str]) -> None:
    assert as_system(read_as) == rf"\begin{{cases}}{r'\\'.join(rows)}\end{{cases}}"


@pytest.mark.parametrize(
    ("read_as", "latex"),
    [
        (LATEX, LATEX),
        (r"\begin{array}{l}{{x^{\prime}=x}}\end{array}", r"x^{\prime}=x"),
        (r"\begin{array}{l}\end{array}", r"\begin{array}{l}\end{array}"),
        (r"\frac{\{x\}}{2}", r"\frac{\{x\}}{2}"),
        ("", ""),
    ],
)
def test_ocr_leaves_a_single_equation_alone(read_as: str, latex: str) -> None:
    assert as_system(read_as) == latex


async def test_ocr_reads_a_system(classroom: ClassroomFixture) -> None:
    headers = {
        "X-Mock-Latex": r"\left\{\begin{array}{l}{x'=ax-bxy}\\{y'=-cy+kxy}\end{array}\right."
    }
    body = (await read(classroom.student, **headers)).json()
    assert body["raw_latex"] == r"\begin{cases}x'=ax-bxy\\y'=-cy+kxy\end{cases}"
    assert body["parsed_math"]["equation_type"] == "SYSTEM"
    assert body["parsed_math"]["second"] == {
        "dependent_var": "y",
        "rhs_expression": "-c * y + k * x * y",
    }
    assert body["warnings"] == []


async def test_ocr_failures(classroom: ClassroomFixture) -> None:
    assert (await read(classroom.student, **{"X-Mock-Latex": ""})).status_code == 422
    assert (await read(classroom.student, PDF)).status_code == 422
    anonymous = Account(httpx.AsyncClient(transport=classroom.student.http._transport), "")
    anonymous.http.base_url = classroom.student.http.base_url
    assert (await read(anonymous)).status_code == 401
    codes = [(await read(classroom.student)).status_code for _ in range(20)]
    assert codes[-1] == 429


# --------------------------------------------------------------------------------- providers


def gemini(handler: Any) -> GeminiVisionOCRProvider:
    return GeminiVisionOCRProvider("chave", "modelo", httpx.MockTransport(handler))


def answer(text: str) -> httpx.Response:
    return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": text}]}}]})


async def test_gemini_sends_image_and_reads_structured_answer() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["x-goog-api-key"] == "chave"
        assert "chave" not in str(request.url)
        payload = json.loads(request.content)
        assert payload["contents"][0]["parts"][1]["inline_data"]["mime_type"] == "image/png"
        return answer(json.dumps({"latex": "$y'=y$", "confidence": 0.9}))

    result = await gemini(handler).extract_latex(png())
    assert (result.latex, result.confidence) == ("y'=y", 0.9)


async def test_gemini_recovers_backslashes_lost_in_the_json() -> None:
    # O texto que a API devolveu de verdade, com uma barra só; e uma quebra de linha comum.
    raw = r'{"latex": "\frac{dS}{dt} = -\frac{\beta IS}{N}\theta\rho \n\t x", "confidence": 0.95}'
    result = await gemini(lambda _: answer(raw)).extract_latex(png())
    assert result.latex == "\\frac{dS}{dt} = -\\frac{\\beta IS}{N}\\theta\\rho \n\t x"


async def test_gemini_retries_when_the_service_is_busy(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(gemini_vision, "PAUSES", (0, 0))
    replies = [httpx.Response(503), httpx.Response(503), answer('{"latex": "y", "confidence": 1}')]
    result = await gemini(lambda _: replies.pop(0)).extract_latex(png())
    assert (result.latex, replies) == ("y", [])


@pytest.mark.parametrize(("status", "tries"), [(503, 3), (429, 1), (500, 1)])
async def test_gemini_only_insists_when_it_may_help(
    status: int, tries: int, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(gemini_vision, "PAUSES", (0, 0))
    calls: list[httpx.Request] = []

    def refuse(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        return httpx.Response(status)

    with pytest.raises(AppError):
        await gemini(refuse).extract_latex(png())
    assert len(calls) == tries


async def test_gemini_gives_up_before_the_proxy_does(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(gemini_vision, "PAUSES", (5, 5))
    monkeypatch.setattr(gemini_vision, "TOTAL_TIMEOUT", 0.05)
    calls: list[httpx.Request] = []

    def slow(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        raise httpx.ReadTimeout("30 s")

    def busy(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        return httpx.Response(503)

    # A espera longa também não se repete: a pessoa já ficou meio minuto na frente da tela.
    for handler in (busy, slow):
        calls.clear()
        with pytest.raises(ServiceUnavailable, match="Tente de novo em instantes"):
            await gemini(handler).extract_latex(png())
        assert len(calls) == 1


async def test_gemini_says_when_the_daily_quota_is_over() -> None:
    quota = {"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"}
    refusal = {"error": {"code": 429, "details": [{"violations": [quota]}]}}
    with pytest.raises(Forbidden, match="limite de leituras de hoje"):
        await gemini(lambda _: httpx.Response(429, json=refusal)).extract_latex(png())


@pytest.mark.parametrize(
    ("response", "status"),
    [
        (httpx.Response(500), 502),
        (httpx.Response(429), 503),
        (httpx.Response(200, json={}), 502),
        (answer("não é json"), 502),
        (answer('{"latex": "", "confidence": 0}'), 422),
    ],
)
async def test_gemini_failures_become_clear_errors(response: httpx.Response, status: int) -> None:
    with pytest.raises(AppError) as error:
        await gemini(lambda _: response).extract_latex(png())
    assert error.value.status == status


async def test_local_ocr_without_dependency_explains_itself(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setitem(__import__("sys").modules, "rapid_latex_ocr", None)
    with pytest.raises(AppError, match="não está instalado") as error:
        await LocalOnnxOCRProvider().extract_latex(png())
    assert error.value.status == 503


def test_provider_selection() -> None:
    gemini_settings = Settings(env="test", ocr_provider="gemini", gemini_api_key="x")
    assert build_ocr_provider(gemini_settings).name == "gemini"
    assert build_ocr_provider(Settings(env="test", ocr_provider="local_onnx")).name == "local_onnx"
    with pytest.raises(ValueError, match="GEMINI_API_KEY"):
        Settings(env="test", ocr_provider="gemini", gemini_api_key=None)
    with pytest.raises(ValueError, match="mock"):
        Settings(env="prod", ocr_provider="mock")


# ---------------------------------------------------------------------------------- gráficos


async def publish_pdf(classroom: ClassroomFixture) -> str:
    response = await classroom.professor.post(
        f"/classrooms/{classroom.id}/exercises",
        data={"title": "Lista"},
        files={"file": ("lista.pdf", PDF, "application/pdf")},
    )
    return str(response.json()["attachments"][0]["id"])


async def save(
    account: Account, classroom: ClassroomFixture, snapshot: bytes | None = None, **data: Any
) -> httpx.Response:
    response: httpx.Response = await account.post(
        f"/classrooms/{classroom.id}/graphs",
        data={"title": "Logística", "confirmed_latex": LATEX, **data},
        files={"snapshot": ("s.png", snapshot or png(), "image/png")},
    )
    return response


async def test_saved_crop_is_anchored_and_reopens_for_the_class(
    classroom: ClassroomFixture,
) -> None:
    attachment = await publish_pdf(classroom)
    saved = await save(
        classroom.student,
        classroom,
        source_attachment_id=attachment,
        source_page_number=2,
        crop_rect=json.dumps(RECT),
        raw_ocr_latex="bruto",
        params_json='{"values": {"r": 0.9}}',
        view_config_json='{"view": "phase"}',
    )
    assert saved.status_code == 201, saved.text

    [graph] = (await classroom.other_student.get(f"/attachments/{attachment}/graphs")).json()
    assert graph["crop_rect"] == RECT
    assert graph["source_page_number"] == 2
    assert graph["params_json"] == {"values": {"r": 0.9}}
    assert graph["rhs_expression"] == "r * P * (1 - P / K)"
    assert (await classroom.other_student.get(f"/graphs/{graph['id']}")).json() == graph
    snapshot = await classroom.other_student.get(f"/graphs/{graph['id']}/snapshot")
    assert snapshot.content == png()

    metadata = await classroom.other_student.get(f"/attachments/{attachment}")
    assert metadata.json()["page_count"] == 2
    for path in (
        f"/attachments/{attachment}",
        f"/attachments/{attachment}/graphs",
        f"/graphs/{graph['id']}",
        f"/graphs/{graph['id']}/snapshot",
    ):
        assert (await classroom.outsider.get(path)).status_code == 403
    assert (await save(classroom.outsider, classroom)).status_code == 403


@pytest.mark.parametrize(
    "change",
    [
        {"crop_rect": json.dumps({"x": 120, "y": 40, "w": 300, "h": 80})},
        {"crop_rect": json.dumps({**RECT, "x": 0.8})},
        {"crop_rect": json.dumps({**RECT, "w": 0})},
        {"crop_rect": ""},
        {"source_page_number": 3},
        {"source_page_number": 0},
        {"source_attachment_id": ""},
        {"confirmed_latex": "y = eval(x)"},
    ],
)
async def test_rejects_invalid_graphs(
    classroom: ClassroomFixture, change: dict[str, Any], tmp_path: Path
) -> None:
    anchor = {
        "source_attachment_id": await publish_pdf(classroom),
        "source_page_number": 1,
        "crop_rect": json.dumps(RECT),
    }
    response = await save(classroom.student, classroom, **{**anchor, **change})
    assert response.status_code == 422, response.text
    assert not list(tmp_path.rglob("graphs/*"))


async def test_graph_on_private_submission_stays_private(classroom: ClassroomFixture) -> None:
    sent = await classroom.student.post(
        f"/classrooms/{classroom.id}/submissions",
        data={"kind": "IMAGE", "title": "Rascunho", "visibility": "PRIVATE"},
        files={"file": ("f.png", png(), "image/png")},
    )
    anchor = {
        "source_attachment_id": sent.json()["attachments"][0]["id"],
        "source_page_number": 1,
        "crop_rect": json.dumps(RECT),
    }
    assert (await save(classroom.other_student, classroom, **anchor)).status_code == 403
    graph = (await save(classroom.student, classroom, **anchor)).json()
    path = f"/classrooms/{classroom.id}/graphs"
    assert len((await classroom.student.get(path)).json()) == 1
    assert len((await classroom.professor.get(path)).json()) == 1
    assert (await classroom.other_student.get(path)).json() == []
    snapshot = f"/graphs/{graph['id']}/snapshot"
    assert (await classroom.other_student.get(snapshot)).status_code == 403


async def test_graph_from_studio_names_its_exercise(classroom: ClassroomFixture) -> None:
    exercise = await classroom.professor.post(
        f"/classrooms/{classroom.id}/exercises", data={"title": "Lista 7"}
    )
    saved = await save(classroom.student, classroom, exercise_id=exercise.json()["id"])
    assert saved.json()["exercise_title"] == "Lista 7"
    [listed] = (await classroom.student.get(f"/classrooms/{classroom.id}/graphs")).json()
    assert (listed["exercise_title"], listed["crop_rect"]) == ("Lista 7", None)


async def test_saves_a_heat_or_string_study(classroom: ClassroomFixture) -> None:
    study = {"field": {"model": "heat", "length": 40}}
    equation = r"\frac{\partial u}{\partial t}=\alpha\frac{\partial^2 u}{\partial x^2}"
    saved = await save(
        classroom.student, classroom, confirmed_latex=equation, params_json=json.dumps(study)
    )
    assert saved.status_code == 201, saved.text
    [graph] = (await classroom.other_student.get(f"/classrooms/{classroom.id}/graphs")).json()
    assert (graph["equation_type"], graph["rhs_expression"]) == ("PDE", "")
    assert (graph["confirmed_latex"], graph["params_json"]) == (equation, study)
    # Sem um estudo de verdade, a equação passa pelo leitor, que não a aceita.
    for params in ({}, {"field": {"model": "outro"}}, {"field": "heat"}):
        refused = await save(
            classroom.student, classroom, confirmed_latex=equation, params_json=json.dumps(params)
        )
        assert refused.status_code == 422


async def test_saves_a_system_of_equations(classroom: ClassroomFixture) -> None:
    latex = r"\begin{cases}x'=ax-bxy\\y'=-cy+dxy\end{cases}"
    graph = (await save(classroom.student, classroom, confirmed_latex=latex)).json()
    assert graph["equation_type"] == "SYSTEM"
    assert graph["rhs_expression"] == "a * x - b * x * y; -c * y + d * x * y"
    parsed = (await classroom.student.post("/math/parse", json={"latex": latex})).json()
    assert parsed["second"] == {"dependent_var": "y", "rhs_expression": "-c * y + d * x * y"}


async def test_only_author_or_professor_deletes(
    classroom: ClassroomFixture, tmp_path: Path
) -> None:
    first = (await save(classroom.student, classroom)).json()["id"]
    second = (await save(classroom.student, classroom)).json()["id"]
    assert (await classroom.other_student.delete(f"/graphs/{first}")).status_code == 403
    assert (await classroom.student.delete(f"/graphs/{first}")).status_code == 204
    assert (await classroom.professor.delete(f"/graphs/{second}")).status_code == 204
    assert (await classroom.student.get(f"/graphs/{first}/snapshot")).status_code == 404
    assert not list(tmp_path.rglob("*.png"))
