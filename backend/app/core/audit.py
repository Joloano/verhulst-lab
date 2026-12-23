import json
import logging

logger = logging.getLogger("verhulst.audit")


def audit(event: str, **fields: object) -> None:
    """Registra um evento de segurança.

    Só identificadores internos e IP: nunca nome, matrícula, e-mail, senha ou token.
    """
    logger.info(json.dumps({"event": event, **{k: str(v) for k, v in fields.items()}}))
