FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv/backend

# Extras opcionais: "s3", "local-ocr" ou "s3,local-ocr".
ARG EXTRAS=s3
COPY backend/pyproject.toml ./
COPY backend/app ./app
RUN pip install --no-cache-dir ".[${EXTRAS}]" && pip uninstall --yes verhulst-lab-backend
# O leitor local baixaria os modelos no primeiro uso, mas o contêiner é somente leitura.
COPY deploy/ocr-models.sha256 /tmp/
RUN case ",${EXTRAS}," in *,local-ocr,*) \
  apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
  && rm -rf /var/lib/apt/lists/* \
  && python -c "from rapid_latex_ocr import LaTeXOCR; LaTeXOCR()" \
  && cd "$(python -c 'import rapid_latex_ocr as r; print(r.__path__[0])')/models" \
  && sha256sum -c /tmp/ocr-models.sha256 ;; esac
COPY backend/alembic.ini ./
COPY backend/alembic ./alembic

# Sem privilégios: uma falha na aplicação não dá controle do contêiner. O chmod vale para quando o
# servidor baixa o código sem permitir que outros usuários o leiam.
RUN useradd --system --uid 10001 verhulst && install -d -o verhulst /srv/storage \
  && chmod -R a+rX /srv/backend
USER verhulst

EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=6s --start-period=20s CMD ["python", "-c", \
  "from http.client import HTTPConnection as C; c = C('127.0.0.1', 8000, timeout=5); c.request('GET', '/health'); exit(c.getresponse().status != 200)"]
# O nginx já registra os acessos. Aqui ficam só a auditoria e os erros.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*", "--no-access-log"]
