"""Contas em outro processo: nenhuma delas para a API nem deixa as outras pessoas esperando."""

import asyncio
import os
import time
from pathlib import Path
from uuid import uuid4

import pytest

from app.services import math_process
from app.services.math_parser import MathParseError, parse_equation
from app.services.math_process import MathProcesses

from .conftest import Register


async def test_a_long_calculation_is_interrupted_and_the_next_one_works() -> None:
    processes = MathProcesses(seconds=0.5)
    ana, bia = uuid4(), uuid4()
    await processes.run(ana, parse_equation, "y'=y")  # Já com o processo pronto.
    start = time.perf_counter()
    with pytest.raises(MathParseError, match="complexa demais"):
        await processes.run(ana, time.sleep, 60)
    assert time.perf_counter() - start < 3
    for person in (ana, bia):
        found = await processes.run(person, parse_equation, r"\frac{dP}{dt}=rP")
        assert found.rhs_expression == "r * P"


async def test_a_process_that_falls_is_replaced() -> None:
    processes = MathProcesses(count=1)
    ana = uuid4()
    with pytest.raises(MathParseError, match="complexa demais"):
        await processes.run(ana, os._exit, 1)
    # Também quando ele cai parado, entre uma conta e outra.
    pid = await processes.run(ana, os.getpid)
    os.kill(pid, 9)
    assert (await processes.run(ana, parse_equation, "y'=y")).dependent_var == "y"
    assert await processes.run(ana, os.getpid) != pid


async def test_running_out_of_memory_does_not_bring_the_api_down() -> None:
    pytest.importorskip("resource")
    processes = MathProcesses(count=1)
    with pytest.raises(MathParseError, match="complexa demais"):
        await processes.run(uuid4(), bytearray, 2 * math_process.MEMORY_LIMIT)
    assert (await processes.run(uuid4(), parse_equation, "y'=y")).dependent_var == "y"


async def test_each_person_takes_one_process_at_a_time() -> None:
    processes = MathProcesses(count=2)
    ana, bia = uuid4(), uuid4()
    await asyncio.gather(*(processes.run(uuid4(), time.sleep, 0.1) for _ in range(2)))
    order: list[str] = []

    async def take(name: str, person: object, seconds: float) -> None:
        await processes.run(person, time.sleep, seconds)  # type: ignore[arg-type]
        order.append(name)

    await asyncio.gather(
        take("ana 1", ana, 0.6), take("ana 2", ana, 0.6), take("ana 3", ana, 0), take("bia", bia, 0)
    )
    assert order == ["bia", "ana 1", "ana 2", "ana 3"]


async def test_keeps_the_parser_message() -> None:
    with pytest.raises(MathParseError) as here:
        parse_equation("y'=1/0")
    with pytest.raises(MathParseError) as there:
        await MathProcesses(count=1).run(uuid4(), parse_equation, "y'=1/0")
    assert str(there.value) == str(here.value)


def never_ends(latex: str) -> None:
    time.sleep(60)


async def test_the_person_gets_an_explanation(
    register: Register, monkeypatch: pytest.MonkeyPatch
) -> None:
    ana = await register("Ana", "STUDENT")
    monkeypatch.setattr(math_process, "math_processes", MathProcesses(seconds=0.5))
    monkeypatch.setattr(math_process, "parse_equation", never_ends)
    reply = await ana.post("/math/parse", json={"latex": "y'=y"})
    assert reply.status_code == 422
    assert reply.json()["detail"] == math_process.TOO_COMPLEX


def test_no_route_reads_an_equation_in_the_api_process() -> None:
    routes = Path(math_process.__file__).parents[1] / "api"
    assert [path.name for path in routes.glob("*.py") if "parse_equation" in path.read_text()] == []
