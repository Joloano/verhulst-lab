from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict

from app.api.deps import CurrentUser
from app.services.math_parser import MathParseError, parse_equation

router = APIRouter(prefix="/math", tags=["math"])


class ParseRequest(BaseModel):
    latex: str


class ParameterOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: str
    default: float
    min: float
    max: float
    step: float


class ParsedMathOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    equation_type: Literal["ODE_1ST", "ODE_2ND", "EXPLICIT_FN"]
    dependent_var: str
    independent_var: str
    rhs_expression: str
    analytic_closed_form: str | None
    detected_parameters: list[ParameterOut]
    # A equação com a derivada isolada; nulo se ela já foi escrita assim.
    isolated_latex: str | None


@router.post("/parse")
async def parse_math(request: Request, payload: ParseRequest, user: CurrentUser) -> ParsedMathOut:
    await request.app.state.math_limiter.check(str(user.id))
    try:
        # O SymPy ocupa CPU; no threadpool, não trava o event loop.
        parsed = await run_in_threadpool(parse_equation, payload.latex)
    except MathParseError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    return ParsedMathOut.model_validate(parsed)
