# The remote MCP service (backplane-mcp-remote), built from this package's
# own lockfile. Used by docker-compose.remote-mcp.yml.
FROM python:3.13-slim

RUN pip install --no-cache-dir uv==0.9.7

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    PATH="/opt/venv/bin:$PATH"

WORKDIR /app
COPY pyproject.toml uv.lock README.md LICENSE ./
RUN uv sync --frozen --no-dev --no-install-project
COPY src ./src
RUN uv sync --frozen --no-dev --no-editable

RUN useradd --no-create-home appuser
USER appuser

EXPOSE 8001
CMD ["backplane-mcp-remote"]
