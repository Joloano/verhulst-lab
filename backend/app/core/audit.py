import json
import logging
from pathlib import Path

logger = logging.getLogger("verhulst.audit")
# Saída do processo principal do contêiner: só ela aparece em `docker compose logs`.
CONTAINER_LOG = Path("/proc/1/fd/2")


def audit(event: str, **fields: object) -> None:
    """Registra um evento de segurança.

    Só identificadores internos e IP: nunca nome, matrícula, e-mail, senha ou token.
    """
    logger.info(json.dumps({"event": event, **{k: str(v) for k, v in fields.items()}}))


def start_logging() -> None:
    """O uvicorn não configura loggers da aplicação; sem isto, a auditoria se perderia."""
    logging.basicConfig(level=logging.WARNING)
    logger.setLevel(logging.INFO)


def start_command_logging() -> None:
    """Para um comando avulso: o que ele escreve na tela não fica nos registros do contêiner."""
    start_logging()
    try:
        handler = logging.StreamHandler(CONTAINER_LOG.open("a", encoding="utf-8"))
    except OSError:
        return  # Fora de um contêiner, a própria tela basta.
    handler.setFormatter(logging.Formatter(logging.BASIC_FORMAT))
    logger.addHandler(handler)
    logger.propagate = False
