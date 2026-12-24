from collections.abc import Iterator
from contextlib import contextmanager
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, StringConstraints

from app.api.deps import CurrentUser
from app.services.math_parser import EquationType, MathParseError
from app.services.math_process import math_processes, read_latex
from app.services.step_parser import Kind, Relation, Subject, parse_step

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


class SecondOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    dependent_var: str
    rhs_expression: str


class ParsedMathOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    equation_type: EquationType
    dependent_var: str
    independent_var: str
    rhs_expression: str
    analytic_closed_form: str | None
    detected_parameters: list[ParameterOut]
    # A equação com a derivada isolada; nulo se ela já foi escrita assim.
    isolated_latex: str | None
    # A outra equação, em um sistema.
    second: SecondOut | None


Letter = Annotated[str, StringConstraints(pattern=r"^[A-Za-z]$")]


class StepRequest(ParseRequest):
    # Do que trata a equação que a pessoa resolve.
    dependent: Letter
    independent: Letter
    order: Literal[1, 2]
    second: Letter | None = None
    # Se d é uma constante da equação: aí, dx pode ser d vezes x.
    has_d: bool = False


class TermOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    kind: Kind
    expression: str
    variable: str | None


class RelationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    left: list[TermOut]
    right: list[TermOut]


class EqualityOut(BaseModel):
    """Uma equação ou solução, ou uma relação entre dois lados."""

    equation: ParsedMathOut | None = None
    relation: RelationOut | None = None


@contextmanager
def explained() -> Iterator[None]:
    """Uma conta que não dá para ler volta com a explicação."""
    try:
        yield
    except MathParseError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@router.post("/parse")
async def parse_math(request: Request, payload: ParseRequest, user: CurrentUser) -> ParsedMathOut:
    await request.app.state.math_limiter.check(str(user.id))
    with explained():
        return ParsedMathOut.model_validate(await read_latex(payload.latex, user.id))


@router.post("/step")
async def parse_solution_step(
    request: Request, payload: StepRequest, user: CurrentUser
) -> list[EqualityOut]:
    """Lê as igualdades de um passo da resolução, que pode ter integrais e formas implícitas."""
    await request.app.state.math_limiter.check(str(user.id))
    subject = Subject(**payload.model_dump(exclude={"latex"}))
    with explained():
        found = await math_processes.run(user.id, parse_step, payload.latex, subject)
    return [
        EqualityOut(relation=RelationOut.model_validate(equality))
        if isinstance(equality, Relation)
        else EqualityOut(equation=ParsedMathOut.model_validate(equality))
        for equality in found
    ]
